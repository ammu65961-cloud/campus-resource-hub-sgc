import React, { useEffect, useMemo, useState } from 'react';
import {
  GraduationCap,
  ShieldCheck,
  UserCheck,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  MailCheck,
  KeyRound,
  RefreshCw,
} from 'lucide-react';
import type { AuthBootstrapStatus, UserProfile, UserRole } from '../types.ts';
import { api, ApiError } from '../lib/api.ts';

interface AuthPortalProps {
  bootstrap: AuthBootstrapStatus;
  onAuthenticated: (token: string, user: UserProfile) => void;
  onBootstrapRefresh: () => void;
}

const OFFICIAL_LOGO = '/assets/aistudio/Campus_Resource_Hub_Emblem_d15e74f5.png';
const LIBRARY_IMAGE = '/src/assets/images/campus_library_architecture_1797482057281.jpg';
const DEFAULT_COLLEGE_NAME = 'SARADHA GANGADHARAN COLLEGE';
const APP_NAME = 'CAMPUS RESOURCE HUB';
const STUDENT_EMAIL_ERROR = 'Students must use a valid Gmail address (@gmail.com).';
const FACULTY_EMAIL_ERROR =
  'Faculty members must use their official @sgcpdy.com college email address.';

function validateEmailForRole(role: UserRole, rawEmail: string): string | null {
  const normalized = rawEmail.trim().toLowerCase();
  const atIdx = normalized.indexOf('@');
  if (atIdx <= 0 || atIdx !== normalized.lastIndexOf('@') || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized)) {
    return 'Please enter a valid email address.';
  }
  const domain = normalized.slice(atIdx + 1);
  if (role === 'STUDENT' && domain !== 'gmail.com') {
    return STUDENT_EMAIL_ERROR;
  }
  if (role === 'FACULTY' && domain !== 'sgcpdy.com') {
    return FACULTY_EMAIL_ERROR;
  }
  return null;
}

type AuthMode = 'login' | 'register' | 'forgot' | 'reset' | 'verify_pending';

export function AuthPortal({ bootstrap, onAuthenticated, onBootstrapRefresh }: AuthPortalProps) {
  const collegeName = bootstrap.college?.name || DEFAULT_COLLEGE_NAME;
  const [roleTab, setRoleTab] = useState<UserRole>('STUDENT');
  const [mode, setMode] = useState<AuthMode>('login');
  const [imageError, setImageError] = useState(false);

  // Login & Registration fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Registration & Admin Claim fields
  const [fullName, setFullName] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [departmentId, setDepartmentId] = useState<string>('');
  const [facultyDepartmentIds, setFacultyDepartmentIds] = useState<number[]>([]);
  const [semesterId, setSemesterId] = useState<string>('');
  const [facultyId, setFacultyId] = useState('');

  // Email verification & password reset states
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState('');
  const [pendingVerifyMessage, setPendingVerifyMessage] = useState('');
  const [pendingVerifySent, setPendingVerifySent] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [unverifiedLoginEmail, setUnverifiedLoginEmail] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  // Handle ?verify_token= and ?reset_token= links cleanly on load
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const verifyTok = params.get('verify_token');
    const resetTok = params.get('reset_token');

    if (verifyTok) {
      window.history.replaceState({}, document.title, window.location.pathname);
      setSubmitting(true);
      setError(null);
      api
        .verifyEmail(verifyTok)
        .then((res) => {
          setSuccessNotice(res.message);
          setRoleTab(res.user.role);
          setEmail(res.user.email);
          setMode('login');
        })
        .catch((err) => {
          setError(err instanceof Error ? err.message : 'Email verification link is invalid or expired.');
        })
        .finally(() => setSubmitting(false));
    } else if (resetTok) {
      window.history.replaceState({}, document.title, window.location.pathname);
      setResetToken(resetTok);
      setMode('reset');
    }
  }, []);

  const selectedDepartment = useMemo(
    () => bootstrap.departments.find((d) => String(d.id) === departmentId) ?? null,
    [bootstrap.departments, departmentId]
  );

  const filteredSemesters = useMemo(() => {
    const dId = Number(departmentId);
    if (!dId) return [];
    return bootstrap.semesters
      .filter((s) => s.department_id === dId)
      .sort((a, b) => a.number - b.number);
  }, [bootstrap.semesters, departmentId]);

  const showAdminFirstRunClaim = roleTab === 'ADMIN' && !bootstrap.admin_configured;
  const isStudentRegister = roleTab === 'STUDENT' && mode === 'register';

  const handleRoleChange = (nextRole: UserRole) => {
    setRoleTab(nextRole);
    setError(null);
    setSuccessNotice(null);
    setUnverifiedLoginEmail(null);
    if (nextRole === 'ADMIN') {
      setMode('login');
    } else if (mode === 'forgot' || mode === 'reset' || mode === 'verify_pending') {
      setMode('login');
    }
  };

  const handleResendVerification = async (targetEmail: string) => {
    setResending(true);
    setError(null);
    setSuccessNotice(null);
    try {
      const res = await api.resendVerification(targetEmail);
      setSuccessNotice(res.message);
      setPendingVerifySent(res.email_sent);
      setPendingVerifyMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resend verification email.');
    } finally {
      setResending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessNotice(null);
    setUnverifiedLoginEmail(null);

    if (mode === 'forgot') {
      if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
        setError('Please enter your registered email address.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await api.forgotPassword(email.trim());
        setSuccessNotice(res.message);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to process password reset request.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'reset') {
      if (!resetToken.trim()) {
        setError('Password reset token is missing. Please request a new reset link.');
        return;
      }
      if (password.length < 8) {
        setError('New password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('New password and Confirm Password do not match.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await api.resetPassword({ token: resetToken.trim(), new_password: password });
        setSuccessNotice(res.message);
        setPassword('');
        setConfirmPassword('');
        setResetToken('');
        setMode('login');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to reset password.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Client-side validation mirroring backend rules
    if (roleTab === 'STUDENT' && mode === 'login') {
      const domainError = validateEmailForRole('STUDENT', email);
      if (domainError) {
        setError(domainError);
        return;
      }
      if (!password) {
        setError('Please enter your password.');
        return;
      }
    } else if (isStudentRegister) {
      if (fullName.trim().length < 2) {
        setError('Please enter your full name (at least 2 characters).');
        return;
      }
      const domainError = validateEmailForRole('STUDENT', email);
      if (domainError) {
        setError(domainError);
        return;
      }
      if (!departmentId) {
        setError('Please select your department.');
        return;
      }
      if (!semesterId) {
        setError('Please select your current semester.');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Password and Confirm Password do not match.');
        return;
      }
    } else if (roleTab === 'FACULTY') {
      const domainError = validateEmailForRole('FACULTY', email);
      if (domainError) {
        setError(domainError);
        return;
      }
      if (mode === 'register') {
        if (fullName.trim().length < 2) {
          setError('Please enter your full name.');
          return;
        }
        if (facultyDepartmentIds.length === 0) {
          setError('Please select at least one department you teach in.');
          return;
        }
        if (password.length < 8) {
          setError('Password must be at least 8 characters long.');
          return;
        }
        if (password !== confirmPassword) {
          setError('Password and Confirm Password do not match.');
          return;
        }
      } else if (!password) {
        setError('Please enter your password.');
        return;
      }
    } else if (roleTab === 'ADMIN') {
      if (showAdminFirstRunClaim && fullName.trim().length < 2) {
        setError('Please enter your full name.');
        return;
      }
      const domainError = validateEmailForRole('ADMIN', email);
      if (domainError) {
        setError(domainError);
        return;
      }
      if (!password) {
        setError('Please enter your administrator password or passcode.');
        return;
      }
      if (showAdminFirstRunClaim && password.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
    }

    setSubmitting(true);

    try {
      if (showAdminFirstRunClaim) {
        if (password !== confirmPassword) {
          throw new Error('Passwords do not match.');
        }
        const res = await api.claimAdmin({
          full_name: fullName.trim(),
          email: email.trim(),
          password,
        });
        onBootstrapRefresh();
        onAuthenticated(res.token, res.user);
        return;
      }

      if (mode === 'register' && (roleTab === 'STUDENT' || roleTab === 'FACULTY')) {
        const res = await api.register({
          full_name: fullName.trim(),
          email: email.trim(),
          password,
          role: roleTab,
          department_id: roleTab === 'STUDENT' && departmentId ? Number(departmentId) : null,
          department_ids: roleTab === 'FACULTY' ? facultyDepartmentIds : undefined,
          semester_id: roleTab === 'STUDENT' && semesterId ? Number(semesterId) : null,
          enrollment_no: roleTab === 'FACULTY' ? facultyId.trim() || undefined : undefined,
        });
        setPendingVerifyEmail(res.user.email);
        setPendingVerifyMessage(res.message);
        setPendingVerifySent(res.email_sent);
        setPassword('');
        setConfirmPassword('');
        setMode('verify_pending');
        return;
      }

      const res = await api.login({
        email: email.trim(),
        password,
        role: roleTab,
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      if (err instanceof ApiError && err.emailVerificationRequired) {
        setUnverifiedLoginEmail(email.trim().toLowerCase());
      }
      setError(err instanceof Error ? err.message : 'Unable to complete authentication.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F9FC] flex flex-col">
      {/* Top Bar Contract: 3 clean zones with official emblem */}
      <header className="bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-10 h-16 flex items-center justify-between gap-4 sm:gap-8 shrink-0">
        <div className="flex items-center gap-2.5 sm:gap-3 whitespace-nowrap shrink-0">
          <img
            src={OFFICIAL_LOGO}
            alt="CAMPUS RESOURCE HUB Official Emblem"
            className="h-9 sm:h-10 w-auto object-contain shrink-0"
          />
          <span className="text-sm sm:text-base font-bold tracking-tight text-[#0B2A63] font-[var(--font-display)]">
            {APP_NAME}
          </span>
        </div>

        <nav className="hidden md:flex items-center gap-4 text-sm text-slate-600 min-w-0">
          <span className="font-bold text-[#0B2A63] tracking-tight truncate">{collegeName}</span>
          <span aria-hidden="true" className="text-[#E5A812] font-bold">·</span>
          <span className="whitespace-nowrap shrink-0 tabular-nums text-slate-600">
            {bootstrap.departments.length} Departments
          </span>
        </nav>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {roleTab !== 'ADMIN' && (
            <button
              type="button"
              onClick={() => {
                setMode(mode === 'login' ? 'register' : 'login');
                setError(null);
                setSuccessNotice(null);
              }}
              className="px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-[#0B2A63] bg-[#F7F9FC] border border-[#0B2A63]/20 hover:bg-[#EEF4FC] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {mode === 'login' ? 'Create Account' : 'Sign In'}
            </button>
          )}
        </div>
      </header>

      {/* Main Split Institutional Layout */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
        {/* Left Editorial Visual Column with Official Emblem Showcase */}
        <section className="hidden lg:flex lg:col-span-6 relative rounded-xl overflow-hidden bg-[#0B2A63] min-h-[620px] flex-col justify-between border border-slate-200">
          {!imageError ? (
            <img
              src={LIBRARY_IMAGE}
              alt="Modern college academic library atrium with oak bookshelves and natural daylight"
              referrerPolicy="no-referrer"
              onError={() => setImageError(true)}
              className="absolute inset-0 w-full h-full object-cover"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-[#0B2A63] via-[#103A84] to-[#071D46]" />
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-[#0B2A63]/80 via-[#0B2A63]/65 to-[#071D46]/95" />

          {/* Prominent Official Logo Presentation */}
          <div className="relative z-10 p-10 pb-0 flex flex-col items-center text-center">
            <div className="w-44 h-44 rounded-2xl bg-white p-3 shadow-lg border-2 border-[#E5A812] flex items-center justify-center">
              <img
                src={OFFICIAL_LOGO}
                alt="SARADHA GANGADHARAN COLLEGE — CAMPUS RESOURCE HUB Official Logo"
                className="w-full h-full object-contain"
              />
            </div>
          </div>

          <div className="relative z-10 p-10 pt-6 text-white space-y-6">
            <div className="space-y-3">
              <div className="space-y-1">
                <p className="text-sm font-bold tracking-wide text-[#F4C44E]">
                  {collegeName}
                </p>
                <p className="text-xs font-semibold tracking-wider text-blue-100">
                  {APP_NAME}
                </p>
              </div>
              <h1 className="text-3xl font-bold leading-tight text-white max-w-md">
                One organised library for every department, semester, and subject.
              </h1>
              <p className="text-sm text-slate-200 leading-relaxed max-w-md">
                Official digital academic repository for {collegeName}. Covering all{' '}
                {bootstrap.departments.length} UG and PG departments with administrator-verified
                lecture notes, question papers, and lab manuals.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-4 pt-5 border-t border-[#E5A812]/35 text-left">
              <div>
                <p className="text-xs text-[#F4C44E] font-medium">Students</p>
                <p className="text-sm font-semibold text-white mt-0.5">Gmail Verified</p>
              </div>
              <div>
                <p className="text-xs text-[#F4C44E] font-medium">Faculty</p>
                <p className="text-sm font-semibold text-white mt-0.5">Upload & Version</p>
              </div>
              <div>
                <p className="text-xs text-[#F4C44E] font-medium">Admins</p>
                <p className="text-sm font-semibold text-white mt-0.5">Review & Publish</p>
              </div>
            </div>
          </div>
        </section>

        {/* Right Authentication Form Column */}
        <section className="lg:col-span-6 bg-white border border-slate-200 border-t-2 border-t-[#E5A812] rounded-xl p-5 sm:p-8 lg:p-10 flex flex-col justify-center">
          <div className="space-y-6">
            {/* Compact Mobile Logo Header */}
            <div className="flex lg:hidden items-center gap-3.5 pb-4 border-b border-slate-200">
              <img
                src={OFFICIAL_LOGO}
                alt="CAMPUS RESOURCE HUB Logo"
                className="h-14 w-auto object-contain shrink-0"
              />
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#9A6800] tracking-wide truncate">{collegeName}</p>
                <p className="text-sm font-bold text-[#0B2A63] truncate">{APP_NAME}</p>
                <p className="text-[11px] text-slate-500">{bootstrap.departments.length} Official Departments</p>
              </div>
            </div>

            {/* Verification Pending Screen */}
            {mode === 'verify_pending' ? (
              <div className="space-y-5">
                <div className="w-12 h-12 rounded-xl bg-[#EEF4FC] border border-[#1565C0]/20 flex items-center justify-center text-[#0B2A63]">
                  <MailCheck className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-[#0B2A63]">Verify Your Email Address</h2>
                  <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                    Your account for <span className="font-semibold text-slate-900">{pendingVerifyEmail}</span> has been
                    created, but cannot be accessed until email verification is completed.
                  </p>
                </div>

                <div
                  className={`p-4 rounded-lg border text-sm leading-relaxed ${
                    pendingVerifySent
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  {pendingVerifyMessage}
                </div>

                {!bootstrap.smtp_configured && (
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
                    <span className="font-semibold text-slate-800">Email delivery note:</span> Outbound SMTP email
                    service is not yet configured on this server. A college administrator can either configure SMTP
                    credentials or manually verify your account from the Admin Users portal.
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800"
                  >
                    <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
                    <span>{error}</span>
                  </div>
                )}

                {successNotice && (
                  <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
                    <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" />
                    <span>{successNotice}</span>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-3">
                  <button
                    type="button"
                    disabled={resending}
                    onClick={() => handleResendVerification(pendingVerifyEmail)}
                    className="flex-1 h-11 px-4 rounded-lg border border-[#0B2A63] text-[#0B2A63] hover:bg-[#EEF4FC] disabled:opacity-60 text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <RefreshCw className={`w-4 h-4 ${resending ? 'animate-spin' : ''}`} />
                    <span>{resending ? 'Sending...' : 'Resend Verification Email'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEmail(pendingVerifyEmail);
                      setMode('login');
                      setError(null);
                    }}
                    className="flex-1 h-11 px-4 rounded-lg bg-[#0B2A63] hover:bg-[#103A84] text-white text-sm font-semibold cursor-pointer"
                  >
                    Back to Sign In
                  </button>
                </div>
              </div>
            ) : mode === 'forgot' || mode === 'reset' ? (
              <div className="space-y-5">
                <div className="w-11 h-11 rounded-xl bg-[#EEF4FC] border border-[#1565C0]/20 flex items-center justify-center text-[#0B2A63]">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-[#0B2A63]">
                    {mode === 'forgot' ? 'Reset Your Password' : 'Choose a New Password'}
                  </h2>
                  <p className="text-sm text-slate-600 mt-1">
                    {mode === 'forgot'
                      ? 'Enter your registered email address to request an expiring password reset link.'
                      : 'Enter a strong new password (at least 8 characters) to complete your password reset.'}
                  </p>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800"
                  >
                    <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
                    <span>{error}</span>
                  </div>
                )}

                {successNotice && (
                  <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
                    <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" />
                    <span>{successNotice}</span>
                  </div>
                )}

                <form onSubmit={handleSubmit} noValidate className="space-y-4">
                  {mode === 'forgot' ? (
                    <div>
                      <label htmlFor="reset-email" className="block text-sm font-medium text-slate-700 mb-1.5">
                        Registered Email Address <span className="text-red-600">*</span>
                      </label>
                      <input
                        id="reset-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="student@gmail.com or faculty@sgcpdy.com"
                        className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#DBEAFE] focus:outline-none"
                      />
                    </div>
                  ) : (
                    <>
                      <div>
                        <label htmlFor="new-pw" className="block text-sm font-medium text-slate-700 mb-1.5">
                          New Password <span className="text-red-600">*</span>
                        </label>
                        <input
                          id="new-pw"
                          type="password"
                          required
                          minLength={8}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Minimum 8 characters"
                          className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#DBEAFE] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label htmlFor="confirm-new-pw" className="block text-sm font-medium text-slate-700 mb-1.5">
                          Confirm New Password <span className="text-red-600">*</span>
                        </label>
                        <input
                          id="confirm-new-pw"
                          type="password"
                          required
                          minLength={8}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter new password"
                          className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#DBEAFE] focus:outline-none"
                        />
                      </div>
                    </>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-11 px-5 rounded-lg bg-[#0B2A63] hover:bg-[#103A84] disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <span>
                      {submitting
                        ? 'Processing...'
                        : mode === 'forgot'
                        ? 'Send Password Reset Link'
                        : 'Update Password'}
                    </span>
                    <ArrowRight className="w-4 h-4 text-[#F4C44E]" />
                  </button>
                </form>

                <div className="pt-3 border-t border-slate-200 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError(null);
                      setSuccessNotice(null);
                    }}
                    className="text-sm font-semibold text-[#1565C0] hover:text-[#0B2A63] cursor-pointer"
                  >
                    Back to Sign In
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Role Selector Segmented Control */}
                <div>
                  <p className="text-xs font-medium text-slate-500 mb-2">Select Portal Role</p>
                  <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                    {(
                      [
                        { id: 'STUDENT', label: 'Student', icon: GraduationCap },
                        { id: 'FACULTY', label: 'Faculty', icon: UserCheck },
                        { id: 'ADMIN', label: 'Admin', icon: ShieldCheck },
                      ] as const
                    ).map(({ id, label, icon: Icon }) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => handleRoleChange(id)}
                        className={`flex items-center justify-center gap-1.5 sm:gap-2 py-2.5 px-2 sm:px-3 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          roleTab === id
                            ? 'bg-[#0B2A63] text-white shadow-xs'
                            : 'text-slate-600 hover:text-[#0B2A63]'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Contextual Form Heading */}
                <div>
                  <p className="text-xs font-bold text-[#9A6800] tracking-wide">
                    {collegeName}
                  </p>
                  <p className="text-xs font-semibold text-[#1565C0] mt-0.5 mb-1.5">
                    {APP_NAME}
                  </p>
                  <h2 className="text-xl font-bold text-[#0B2A63]">
                    {showAdminFirstRunClaim
                      ? 'Initialise Administrator Account'
                      : mode === 'register' && roleTab !== 'ADMIN'
                      ? `Register ${roleTab === 'STUDENT' ? 'Student' : 'Faculty'} Account`
                      : `${roleTab === 'STUDENT' ? 'Student' : roleTab === 'FACULTY' ? 'Faculty' : 'Administrator'} Sign In`}
                  </h2>
                  <p className="text-sm text-slate-600 mt-1">
                    {showAdminFirstRunClaim
                      ? 'No administrator account has been configured yet. Create the primary college administrator credentials below.'
                      : isStudentRegister
                      ? `Register with your Gmail address (@gmail.com) and select your department at ${collegeName}.`
                      : mode === 'register' && roleTab === 'FACULTY'
                      ? 'Register with your official @sgcpdy.com email and select all departments you teach in.'
                      : roleTab === 'ADMIN' && bootstrap.admin_env_override
                      ? 'Sign in with your administrator email and the configured server passcode.'
                      : roleTab === 'STUDENT'
                      ? 'Sign in with your verified Gmail address (@gmail.com) and password.'
                      : roleTab === 'FACULTY'
                      ? 'Sign in with your verified official @sgcpdy.com email address and password.'
                      : 'Enter your administrator email and password to continue.'}
                  </p>
                </div>

                {successNotice && (
                  <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
                    <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" />
                    <span>{successNotice}</span>
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="space-y-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
                      <span>{error}</span>
                    </div>
                    {unverifiedLoginEmail && (
                      <div className="pl-6">
                        <button
                          type="button"
                          disabled={resending}
                          onClick={() => handleResendVerification(unverifiedLoginEmail)}
                          className="text-xs font-semibold text-[#0B2A63] underline hover:text-[#1565C0] cursor-pointer"
                        >
                          {resending ? 'Sending verification email...' : 'Request a new verification email'}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <form onSubmit={handleSubmit} noValidate className="space-y-4">
                  {/* Full Name (Registration / First-Run Admin) */}
                  {(showAdminFirstRunClaim || (mode === 'register' && roleTab !== 'ADMIN')) && (
                    <div>
                      <label htmlFor="auth-fullname" className="block text-sm font-medium text-slate-700 mb-1.5">
                        Full Name <span className="text-red-600">*</span>
                      </label>
                      <input
                        id="auth-fullname"
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder={
                          roleTab === 'ADMIN'
                            ? 'Dr. Suresh Menon'
                            : roleTab === 'FACULTY'
                            ? 'Prof. Ananya Iyer'
                            : 'Priya Sharma'
                        }
                        className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#DBEAFE] focus:outline-none"
                      />
                    </div>
                  )}

                  {/* Email Field (All Roles — Students use @gmail.com, Faculty use @sgcpdy.com) */}
                  <div>
                    <label htmlFor="auth-email" className="block text-sm font-medium text-slate-700 mb-1.5">
                      {roleTab === 'STUDENT'
                        ? 'Gmail Address (@gmail.com)'
                        : roleTab === 'FACULTY'
                        ? 'Official College Email (@sgcpdy.com)'
                        : 'Administrator Email'}{' '}
                      <span className="text-red-600">*</span>
                    </label>
                    <input
                      id="auth-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={
                        roleTab === 'ADMIN'
                          ? 'admin@sgcpdy.com'
                          : roleTab === 'FACULTY'
                          ? 'faculty@sgcpdy.com'
                          : 'student@gmail.com'
                      }
                      className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#DBEAFE] focus:outline-none"
                    />
                    {roleTab === 'STUDENT' && (
                      <p className="text-xs text-slate-500 mt-1">
                        {mode === 'register'
                          ? 'Must end in @gmail.com. Email verification is required before activation.'
                          : 'Sign in using your verified @gmail.com email address.'}
                      </p>
                    )}
                    {roleTab === 'FACULTY' && (
                      <p className="text-xs text-slate-500 mt-1">
                        Must end in @sgcpdy.com
                        {mode === 'register' ? ' · Email verification and admin department approval required.' : ''}
                      </p>
                    )}
                  </div>

                  {/* Department & Current Semester (Student Registration) */}
                  {mode === 'register' && roleTab === 'STUDENT' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="auth-department" className="block text-sm font-medium text-slate-700 mb-1.5">
                          Select Your Department <span className="text-red-600">*</span>
                        </label>
                        <select
                          id="auth-department"
                          required
                          value={departmentId}
                          onChange={(e) => {
                            setDepartmentId(e.target.value);
                            setSemesterId('');
                          }}
                          className="w-full h-11 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#DBEAFE] focus:outline-none"
                        >
                          <option value="">Select Your Department</option>
                          {bootstrap.departments.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name} ({d.level})
                            </option>
                          ))}
                        </select>
                        {selectedDepartment ? (
                          <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                            {selectedDepartment.level} · {selectedDepartment.duration_years} yrs · {filteredSemesters.length} semesters
                          </p>
                        ) : (
                          <p className="text-xs text-slate-500 mt-1">
                            Locked after registration. Only an administrator can change your department.
                          </p>
                        )}
                      </div>

                      <div>
                        <label htmlFor="auth-sem" className="block text-sm font-medium text-slate-700 mb-1.5">
                          Current Semester <span className="text-red-600">*</span>
                        </label>
                        <select
                          id="auth-sem"
                          required
                          value={semesterId}
                          onChange={(e) => setSemesterId(e.target.value)}
                          disabled={!departmentId}
                          className="w-full h-11 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 disabled:bg-slate-50 disabled:text-slate-400 focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#DBEAFE] focus:outline-none"
                        >
                          <option value="">
                            {departmentId ? 'Select semester' : 'Choose department first'}
                          </option>
                          {filteredSemesters.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}

                  {/* Multi-Department Selection & Faculty ID (Faculty Registration) */}
                  {mode === 'register' && roleTab === 'FACULTY' && (
                    <div className="space-y-4">
                      <div>
                        <label htmlFor="auth-emp" className="block text-sm font-medium text-slate-700 mb-1.5">
                          Faculty ID (Optional)
                        </label>
                        <input
                          id="auth-emp"
                          type="text"
                          value={facultyId}
                          onChange={(e) => setFacultyId(e.target.value)}
                          placeholder="FAC-CS-204"
                          className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#DBEAFE] focus:outline-none"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="block text-sm font-medium text-slate-700">
                            Select Your Department(s) <span className="text-red-600">*</span>
                          </label>
                          <span className="text-xs font-mono tabular-nums text-[#0B2A63] font-semibold">
                            {facultyDepartmentIds.length} selected
                          </span>
                        </div>
                        <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-300 bg-white divide-y divide-slate-100">
                          {bootstrap.departments.map((d) => {
                            const checked = facultyDepartmentIds.includes(d.id);
                            return (
                              <label
                                key={d.id}
                                className={`flex items-center gap-2.5 px-3 py-2 text-xs cursor-pointer transition-colors ${
                                  checked ? 'bg-[#EEF4FC] text-[#0B2A63]' : 'text-slate-800 hover:bg-slate-50'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setFacultyDepartmentIds((prev) => (prev.includes(d.id) ? prev : [...prev, d.id]));
                                    } else {
                                      setFacultyDepartmentIds((prev) => prev.filter((id) => id !== d.id));
                                    }
                                  }}
                                  className="rounded border-slate-300 text-[#0B2A63] focus:ring-[#1565C0]"
                                />
                                <span className="font-medium flex-1">{d.name}</span>
                                <span className="font-mono text-[11px] text-slate-500 shrink-0">{d.level}</span>
                              </label>
                            );
                          })}
                        </div>
                        <p className="text-xs text-slate-500 mt-1.5">
                          You can select multiple departments under one faculty account. Requested departments start in{' '}
                          <span className="font-semibold text-amber-700">Pending Approval</span> until approved by an
                          administrator.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Password & Confirm Password */}
                  <div
                    className={
                      showAdminFirstRunClaim || (mode === 'register' && roleTab !== 'ADMIN')
                        ? 'grid grid-cols-1 sm:grid-cols-2 gap-4'
                        : ''
                    }
                  >
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label htmlFor="auth-password" className="block text-sm font-medium text-slate-700">
                          {roleTab === 'ADMIN' && bootstrap.admin_env_override ? 'Administrator Passcode' : 'Password'}{' '}
                          <span className="text-red-600">*</span>
                        </label>
                        {mode === 'login' && !showAdminFirstRunClaim && !(roleTab === 'ADMIN' && bootstrap.admin_env_override) && (
                          <button
                            type="button"
                            onClick={() => {
                              setMode('forgot');
                              setError(null);
                              setSuccessNotice(null);
                            }}
                            className="text-xs font-medium text-[#1565C0] hover:text-[#0B2A63] cursor-pointer"
                          >
                            Forgot password?
                          </button>
                        )}
                      </div>
                      <input
                        id="auth-password"
                        type="password"
                        required
                        minLength={roleTab === 'ADMIN' && bootstrap.admin_env_override ? 1 : 8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Minimum 8 characters"
                        className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#DBEAFE] focus:outline-none"
                      />
                    </div>

                    {(showAdminFirstRunClaim || (mode === 'register' && roleTab !== 'ADMIN')) && (
                      <div>
                        <label htmlFor="auth-confirm" className="block text-sm font-medium text-slate-700 mb-1.5">
                          Confirm Password <span className="text-red-600">*</span>
                        </label>
                        <input
                          id="auth-confirm"
                          type="password"
                          required
                          minLength={8}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter password"
                          className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#DBEAFE] focus:outline-none"
                        />
                      </div>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-11 px-5 rounded-lg bg-[#0B2A63] hover:bg-[#103A84] disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <span>
                      {submitting
                        ? 'Verifying...'
                        : showAdminFirstRunClaim
                        ? 'Create Administrator Account'
                        : mode === 'register' && roleTab !== 'ADMIN'
                        ? `Register as ${roleTab === 'STUDENT' ? 'Student' : 'Faculty'}`
                        : 'Sign In to Portal'}
                    </span>
                    <ArrowRight className="w-4 h-4 text-[#F4C44E]" />
                  </button>
                </form>

                {roleTab !== 'ADMIN' && (
                  <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="text-slate-600">
                      {mode === 'login' ? 'New to the academic portal?' : 'Already have an account?'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setMode(mode === 'login' ? 'register' : 'login');
                        setError(null);
                        setSuccessNotice(null);
                      }}
                      className="font-semibold text-[#1565C0] hover:text-[#0B2A63] cursor-pointer"
                    >
                      {mode === 'login'
                        ? `Register ${roleTab === 'STUDENT' ? 'Student' : 'Faculty'} Account`
                        : 'Back to Sign In'}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
