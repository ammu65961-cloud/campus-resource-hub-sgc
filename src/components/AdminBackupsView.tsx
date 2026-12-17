import React, { useCallback, useEffect, useState } from 'react';
import {
  Database,
  Download,
  HardDrive,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Plus,
  Info,
} from 'lucide-react';
import type { BackupRecord } from '../types.ts';
import { api, downloadAdminBackupSnapshot, formatBytes, formatDateTime } from '../lib/api.ts';

interface AdminBackupsViewProps {
  onRestoredRefresh: () => void;
  onNotify: (msg: string) => void;
}

export function AdminBackupsView({ onRestoredRefresh, onNotify }: AdminBackupsViewProps) {
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [storage, setStorage] = useState<{
    database_size_bytes: number;
    uploads_file_count: number;
    uploads_size_bytes: number;
    backups_count: number;
    backups_total_bytes: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [label, setLabel] = useState('');
  const [includeUploads, setIncludeUploads] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [restoreTarget, setRestoreTarget] = useState<BackupRecord | null>(null);
  const [restoreConfirm, setRestoreConfirm] = useState('');
  const [restoring, setRestoring] = useState(false);

  const loadBackups = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getAdminBackups();
      setBackups(res.backups);
      setStorage(res.storage);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load backup history.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBackups();
  }, [loadBackups]);

  const handleCreateBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const res = await api.createAdminBackup({
        label: label.trim() || undefined,
        include_uploads: includeUploads,
      });
      setLabel('');
      onNotify(`Backup "${res.backup.backup_name}" completed successfully.`);
      await loadBackups();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup creation failed.');
    } finally {
      setCreating(false);
    }
  };

  const handleRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restoreTarget) return;
    setRestoring(true);
    setError(null);
    try {
      const res = await api.restoreAdminBackup(restoreTarget.id, restoreConfirm.trim());
      setRestoreTarget(null);
      setRestoreConfirm('');
      onNotify(res.message);
      await loadBackups();
      onRestoredRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup restore failed.');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0B2A63]">Database &amp; File Backups</h1>
        <p className="text-sm text-slate-600 mt-1">
          Create private server-side snapshots of the college database and uploaded academic files, or restore an earlier verified backup.
        </p>
      </div>

      {/* Private Storage Summary */}
      {storage && (
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-[#EEF4FC] text-[#0B2A63] flex items-center justify-center shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">Live Database Size</p>
              <p className="text-lg font-bold font-mono text-[#0B2A63]">{formatBytes(storage.database_size_bytes)}</p>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-[#EEF4FC] text-[#0B2A63] flex items-center justify-center shrink-0">
              <HardDrive className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">Uploaded Study Files</p>
              <p className="text-lg font-bold font-mono text-[#0B2A63]">
                {storage.uploads_file_count} files · {formatBytes(storage.uploads_size_bytes)}
              </p>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">Private Backup Archives</p>
              <p className="text-lg font-bold font-mono text-emerald-700">
                {storage.backups_count} archives · {formatBytes(storage.backups_total_bytes)}
              </p>
            </div>
          </div>
        </section>
      )}

      {error && (
        <div role="alert" className="flex items-start gap-2.5 p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Create Manual Backup */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-sm font-bold text-[#0B2A63]">Create New Backup Snapshot</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Stored strictly in private server storage outside public web directories. Never exposed via public URLs.
          </p>
        </div>

        <form onSubmit={handleCreateBackup} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-6">
            <label className="block text-xs font-medium text-slate-700 mb-1">Backup Label (Optional)</label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              maxLength={80}
              placeholder="e.g. Pre-Semester Exam Snapshot"
              className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-3 flex items-center h-10">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeUploads}
                onChange={(e) => setIncludeUploads(e.target.checked)}
                className="rounded border-slate-300 text-[#0B2A63]"
              />
              <span>Include uploaded PDF/PPT files</span>
            </label>
          </div>
          <div className="sm:col-span-3">
            <button
              type="submit"
              disabled={creating}
              className="w-full h-10 px-4 rounded-lg bg-[#0B2A63] hover:bg-[#103A84] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{creating ? 'Creating Backup...' : 'Create Backup Now'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Honest Automated Schedule Guidance */}
      <section className="p-4 rounded-xl bg-[#EEF4FC] border border-[#1565C0]/20 flex items-start gap-3 text-xs text-slate-700 leading-relaxed">
        <Info className="w-4 h-4 text-[#0B2A63] shrink-0 mt-0.5" />
        <div>
          <p className="font-bold text-[#0B2A63]">Backup Schedule &amp; Off-Site Storage Recommendation</p>
          <p className="mt-1">
            Automatic scheduled backups are <strong>not</strong> active by default in this deployment—backups above are
            created on demand by administrators. For production institutional resilience, configure a daily server cron
            job (e.g. at 02:00 IST) to snapshot <code className="font-mono text-[#0B2A63]">data/</code> and{' '}
            <code className="font-mono text-[#0B2A63]">uploads/</code> and replicate encrypted archives to off-site cloud
            object storage (such as Google Cloud Storage or AWS S3 with 30-day retention).
          </p>
        </div>
      </section>

      {/* Backup History Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-bold text-[#0B2A63]">Backup History ({backups.length})</h2>
        </div>

        {loading && backups.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">Loading backup records...</div>
        ) : backups.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            No backups created yet. Click &ldquo;Create Backup Now&rdquo; above to capture your first snapshot.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase">
                  <th className="py-3 px-4">Backup Name</th>
                  <th className="py-3 px-4">Date &amp; Time</th>
                  <th className="py-3 px-4">Scope &amp; Size</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {backups.map((b) => (
                  <tr key={b.id}>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{b.backup_name}</p>
                      <p className="text-[11px] text-slate-500">By {b.created_by_name}</p>
                      {b.restored_at && (
                        <p className="text-[11px] text-emerald-700 mt-0.5">
                          Last restored {formatDateTime(b.restored_at)} by {b.restored_by_name}
                        </p>
                      )}
                      {b.error_message && (
                        <p className="text-[11px] text-red-700 mt-0.5">{b.error_message}</p>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {formatDateTime(b.created_at)}
                    </td>
                    <td className="py-3 px-4 text-slate-700">
                      <p className="font-mono font-semibold">{formatBytes(b.total_size_bytes)}</p>
                      <p className="text-[11px] text-slate-500">
                        DB {b.includes_uploads ? `+ ${Math.max(0, b.file_count - 1)} upload file(s)` : 'only'}
                      </p>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-semibold text-[11px] ${
                          b.status === 'COMPLETED'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : b.status === 'RESTORED'
                            ? 'bg-blue-50 text-blue-800 border border-blue-200'
                            : 'bg-red-50 text-red-800 border border-red-200'
                        }`}
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        {b.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                      {b.status !== 'FAILED' && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              downloadAdminBackupSnapshot(b).catch((err) =>
                                setError(err instanceof Error ? err.message : 'Download failed.')
                              )
                            }
                            className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>DB JSON</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRestoreTarget(b);
                              setRestoreConfirm('');
                              setError(null);
                            }}
                            className="h-8 px-2.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Restore</span>
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Safe Restore Confirmation Modal */}
      {restoreTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#0B2A63]">Confirm Safe Backup Restore</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  You are about to restore <strong>{restoreTarget.backup_name}</strong> ({formatDateTime(restoreTarget.created_at)}).
                  The system will automatically save a <strong>Pre-Restore Safety Snapshot</strong> of your current live database first.
                </p>
              </div>
            </div>

            <form onSubmit={handleRestore} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Type <code className="font-mono text-red-700">RESTORE</code> to confirm:
                </label>
                <input
                  type="text"
                  required
                  value={restoreConfirm}
                  onChange={(e) => setRestoreConfirm(e.target.value)}
                  placeholder="RESTORE"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono uppercase focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRestoreTarget(null);
                    setRestoreConfirm('');
                  }}
                  className="h-9 px-4 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={restoring || restoreConfirm.trim() !== 'RESTORE'}
                  className="h-9 px-4 rounded-lg bg-amber-700 hover:bg-amber-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  {restoring ? 'Restoring...' : 'Confirm & Restore'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
