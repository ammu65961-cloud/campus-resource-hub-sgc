import React, { useMemo, useState } from 'react';
import { CheckCircle2, AlertCircle, Lock, MailCheck } from 'lucide-react';
import type { Department, Semester, UserProfile } from '../types.ts';
import { api, formatDate } from '../lib/api.ts';

interface ProfileViewProps {
  user: UserProfile;
  departments: Department[];
  semesters: Semester[];
  onProfileUpdated: (user: UserProfile) => void;
  onNotify: (msg: string) => void;
}

export function ProfileView({ user, semesters, onProfileUpdated, onNotify }: ProfileViewProps) {
  const [fullName, setFullName] = useState(user.full_name);
  const [enrollmentNo, setEnrollmentNo] = useState(user.enrollment_no ?? '');
  const [semesterId, setSemesterId] = useState<string>(user.semester_id ? String(user.semester_id) : '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filteredSemesters = useMemo(() => {
    if (!user.department_id) return [];
    return semesters
      .filter((s) => s.department_id === user.department_id)
      .sort((a, b) => a.number - b.number);
  }, [semesters, user.department_id]);

  const facultyDeptSummary = useMemo(() => {
    if (user.authorised_department_names && user.authorised_department_names.length > 0) {
      return user.authorised_department_names.join(', ');
    }
    return user.department_name ?? 'Not assigned — contact administrator';
  }, [user.authorised_department_names, user.department_name]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await api.updateProfile({
        full_name: fullName.trim(),
        ...(user.role !== 'STUDENT' ? { enrollment_no: enrollmentNo.trim() || null } : {}),
        semester_id: user.role === 'STUDENT' && semesterId ? Number(semesterId) : undefined,
        current_password: newPassword ? currentPassword : undefined,
        new_password: newPassword || undefined,
      });
      onProfileUpdated(res.user);
      setCurrentPassword('');
      setNewPassword('');
      onNotify('Profile settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0F2442]">Account Profile</h1>
        <p className="text-sm text-slate-600 mt-1">
          Manage your institutional identity, semester details, and account password.
        </p>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200 text-xs text-slate-500">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-slate-900 break-all">{user.email}</p>
              {user.email_verified && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                  <MailCheck className="w-3.5 h-3.5" />
                  Verified
                </span>
              )}
            </div>
            <p className="mt-1">
              {user.college_name} · Role: <span className="font-semibold text-[#0F2442]">{user.role}</span> · Joined{' '}
              <span className="font-mono tabular-nums">{formatDate(user.created_at)}</span>
            </p>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Full Name</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>

          <div className={`grid grid-cols-1 ${user.role !== 'STUDENT' && user.role !== 'ADMIN' ? 'sm:grid-cols-2' : ''} gap-4`}>
            {user.role !== 'STUDENT' && (
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Staff / Admin ID
                </label>
                <input
                  type="text"
                  value={enrollmentNo}
                  onChange={(e) => setEnrollmentNo(e.target.value)}
                  placeholder="FAC-CS-301"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm font-mono focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
            )}

            {user.role !== 'ADMIN' && (
              <div>
                <label className="flex items-center gap-1.5 text-sm font-medium text-slate-700 mb-1.5">
                  <span>{user.role === 'FACULTY' ? 'Department Assignments' : 'Registered Department'}</span>
                  <Lock className="w-3.5 h-3.5 text-slate-400" />
                </label>
                {user.role === 'FACULTY' &&
                user.faculty_department_assignments &&
                user.faculty_department_assignments.length > 0 ? (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 divide-y divide-slate-200">
                    {user.faculty_department_assignments.map((a) => (
                      <div key={a.assignment_id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-slate-800">{a.department_name}</span>
                        <span
                          className={`font-semibold shrink-0 ${
                            a.approval_status === 'APPROVED'
                              ? 'text-emerald-700'
                              : a.approval_status === 'PENDING'
                              ? 'text-amber-700'
                              : 'text-red-700'
                          }`}
                        >
                          {a.approval_status}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="min-h-11 px-3.5 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-sm font-medium text-slate-700 flex items-center">
                    {user.role === 'FACULTY'
                      ? facultyDeptSummary
                      : user.department_name ?? 'Not assigned — contact administrator'}
                  </div>
                )}
                <p className="text-xs text-slate-500 mt-1">
                  {user.role === 'STUDENT'
                    ? 'Students cannot change their department. Contact your college administrator for a transfer.'
                    : 'Only administrator-approved departments grant resource upload access.'}
                </p>
              </div>
            )}
          </div>

          {user.role === 'STUDENT' && (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Current Semester</label>
              <select
                value={semesterId}
                disabled={!user.department_id}
                onChange={(e) => setSemesterId(e.target.value)}
                className="w-full h-11 px-3 rounded-lg border border-slate-300 bg-white text-sm disabled:bg-slate-50 focus:border-[#1D4ED8] focus:outline-none"
              >
                <option value="">Select semester</option>
                {filteredSemesters.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="pt-4 border-t border-slate-200 space-y-4">
            <h2 className="text-sm font-semibold text-[#0F2442]">Change Password (Optional)</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Current Password</label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">New Password (min 8 chars)</label>
                <input
                  type="password"
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="h-10 px-5 rounded-lg bg-[#0F2442] hover:bg-[#17335C] disabled:opacity-60 text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{saving ? 'Saving...' : 'Save Profile'}</span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
