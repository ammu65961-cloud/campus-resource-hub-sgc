import React, { useEffect, useState } from 'react';
import {
  X,
  Download,
  Bookmark,
  FileText,
  CheckCircle2,
  XCircle,
  Archive,
  Clock,
  AlertCircle,
} from 'lucide-react';
import type { AcademicResource, ApprovalHistoryItem, UserRole } from '../types.ts';
import {
  api,
  downloadResourceFile,
  fetchResourcePreviewBlobUrl,
  formatBytes,
  formatDate,
  formatDateTime,
} from '../lib/api.ts';

interface ResourcePreviewModalProps {
  resource: AcademicResource | null;
  userRole: UserRole;
  onClose: () => void;
  onUpdated: () => void;
  onNotify: (msg: string) => void;
}

export function ResourcePreviewModal({
  resource,
  userRole,
  onClose,
  onUpdated,
  onNotify,
}: ResourcePreviewModalProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [history, setHistory] = useState<ApprovalHistoryItem[]>([]);
  const [isFavourite, setIsFavourite] = useState(false);
  const [downloading, setDownloading] = useState(false);

  // Admin review controls
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reviewComment, setReviewComment] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!resource) return;
    setIsFavourite(Boolean(resource.is_favourite));
    setRejectOpen(false);
    setReviewComment('');
    setActionError(null);

    let revoked = false;
    let createdUrl: string | null = null;

    const loadDetailsAndPreview = async () => {
      setLoadingPreview(true);
      setPreviewError(null);
      try {
        const detail = await api.getResourceDetail(resource.id);
        if (!revoked) {
          setHistory(detail.history);
          setIsFavourite(Boolean(detail.resource.is_favourite));
        }

        if (resource.mime_type === 'application/pdf') {
          const url = await fetchResourcePreviewBlobUrl(resource.id);
          if (revoked) {
            URL.revokeObjectURL(url);
          } else {
            createdUrl = url;
            setBlobUrl(url);
          }
        } else {
          setBlobUrl(null);
        }
      } catch (err) {
        if (!revoked) {
          setPreviewError(err instanceof Error ? err.message : 'Unable to load preview.');
        }
      } finally {
        if (!revoked) setLoadingPreview(false);
      }
    };

    loadDetailsAndPreview();

    return () => {
      revoked = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
      setBlobUrl(null);
    };
  }, [resource]);

  if (!resource) return null;

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await downloadResourceFile(resource);
      onNotify(`Downloaded ${resource.original_filename}`);
      onUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloading(false);
    }
  };

  const handleToggleFavourite = async () => {
    try {
      if (isFavourite) {
        await api.removeFavourite(resource.id);
        setIsFavourite(false);
        onNotify('Removed from saved favourites.');
      } else {
        await api.addFavourite(resource.id);
        setIsFavourite(true);
        onNotify('Saved to your favourites.');
      }
      onUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not update favourites.');
    }
  };

  const handleApprove = async () => {
    setActionBusy(true);
    setActionError(null);
    try {
      await api.approveResource(resource.id, reviewComment.trim() || 'Approved for student publication.');
      onNotify(`Approved "${resource.title}" and published to the student library.`);
      onUpdated();
      onClose();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Approval failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleReject = async () => {
    if (reviewComment.trim().length < 5) {
      setActionError('Please enter a rejection explanation (at least 5 characters) for the uploader.');
      return;
    }
    setActionBusy(true);
    setActionError(null);
    try {
      await api.rejectResource(resource.id, reviewComment.trim());
      onNotify(`Rejected "${resource.title}" with feedback sent to faculty.`);
      onUpdated();
      onClose();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Rejection failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleArchive = async () => {
    setActionBusy(true);
    setActionError(null);
    try {
      await api.archiveResource(resource.id, 'Archived by administrator.');
      onNotify(`Archived "${resource.title}".`);
      onUpdated();
      onClose();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Archive failed.');
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="resource-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              <span className="font-mono font-medium text-[#0F2442]">{resource.department_code}</span>
              <span aria-hidden="true">·</span>
              <span>{resource.semester_label}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{resource.subject_code}</span>
              <span aria-hidden="true">·</span>
              <span>{resource.category_name}</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  resource.status === 'APPROVED'
                    ? 'font-semibold text-emerald-700'
                    : resource.status === 'PENDING'
                    ? 'font-semibold text-amber-700'
                    : resource.status === 'REJECTED'
                    ? 'font-semibold text-red-700'
                    : 'font-semibold text-slate-600'
                }
              >
                {resource.status}
              </span>
            </div>
            <h2 id="resource-modal-title" className="text-lg font-bold text-[#0F2442] mt-1">
              {resource.title}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {userRole === 'STUDENT' && (
              <button
                type="button"
                onClick={handleToggleFavourite}
                className={`h-10 px-3.5 rounded-lg border text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isFavourite
                    ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Bookmark className={`w-4 h-4 ${isFavourite ? 'fill-current' : ''}`} />
                <span>{isFavourite ? 'Saved' : 'Save'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleDownload}
              disabled={downloading}
              className="h-10 px-4 rounded-lg bg-[#0F2442] hover:bg-[#17335C] disabled:opacity-60 text-white text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{downloading ? 'Downloading...' : 'Download'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close document preview"
              className="h-10 w-10 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body Split: PDF Viewer + Metadata Sidebar */}
        <div className="flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          {/* Document Viewer */}
          <div className="lg:col-span-8 bg-slate-100 border-b lg:border-b-0 lg:border-r border-slate-200 min-h-[360px] flex flex-col">
            {loadingPreview ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-slate-500 text-sm gap-2">
                <Clock className="w-5 h-5 animate-spin text-[#1D4ED8]" />
                <span>Loading secure document preview...</span>
              </div>
            ) : previewError ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-3">
                <AlertCircle className="w-6 h-6 text-red-600" />
                <p className="text-sm text-slate-700 max-w-md">{previewError}</p>
              </div>
            ) : blobUrl ? (
              <iframe
                src={`${blobUrl}#toolbar=1&navpanes=0`}
                title={`Preview of ${resource.title}`}
                className="w-full h-full min-h-[420px] lg:min-h-[560px] bg-white"
              />
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-10 text-center gap-4">
                <div className="w-14 h-14 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-[#0F2442]">
                  <FileText className="w-7 h-7" />
                </div>
                <div className="space-y-1 max-w-md">
                  <h3 className="text-base font-semibold text-slate-900">{resource.original_filename}</h3>
                  <p className="text-sm text-slate-600">
                    Presentation decks (.ppt / .pptx) cannot be rendered natively inside the browser frame.
                    Download the verified file to open it in PowerPoint or LibreOffice Impress.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="px-4 py-2.5 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Download Presentation ({formatBytes(resource.file_size)})</span>
                </button>
              </div>
            )}
          </div>

          {/* Right Metadata & Review Column */}
          <aside className="lg:col-span-4 overflow-y-auto p-6 space-y-6 bg-white">
            {actionError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                {actionError}
              </div>
            )}

            <div>
              <h3 className="text-xs font-semibold text-slate-500 mb-2">Description</h3>
              <p className="text-sm text-slate-700 leading-relaxed">{resource.description}</p>
            </div>

            {resource.rejection_comment && (
              <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 space-y-1">
                <p className="text-xs font-semibold text-red-800">Administrator Rejection Note</p>
                <p className="text-sm text-red-700">{resource.rejection_comment}</p>
              </div>
            )}

            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 pt-4 border-t border-slate-200 text-xs">
              <div>
                <dt className="text-slate-500">Subject</dt>
                <dd className="font-medium text-slate-900 mt-0.5">{resource.subject_name}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Uploaded By</dt>
                <dd className="font-medium text-slate-900 mt-0.5">{resource.uploader_name}</dd>
              </div>
              <div>
                <dt className="text-slate-500">File Name</dt>
                <dd className="font-mono text-slate-800 mt-0.5 truncate" title={resource.original_filename}>
                  {resource.original_filename}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Size & Version</dt>
                <dd className="font-mono tabular-nums text-slate-800 mt-0.5">
                  {formatBytes(resource.file_size)} · v{resource.version}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Uploaded</dt>
                <dd className="font-mono tabular-nums text-slate-800 mt-0.5">{formatDate(resource.created_at)}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Academic Year</dt>
                <dd className="font-mono tabular-nums text-slate-800 mt-0.5">{resource.academic_year || '—'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Downloads</dt>
                <dd className="font-mono tabular-nums text-slate-800 mt-0.5">{resource.download_count}</dd>
              </div>
              {resource.keywords && (
                <div className="col-span-2">
                  <dt className="text-slate-500">Keywords</dt>
                  <dd className="text-slate-800 mt-0.5">{resource.keywords}</dd>
                </div>
              )}
            </dl>

            {/* Admin Moderation Controls */}
            {userRole === 'ADMIN' && (
              <div className="pt-5 border-t border-slate-200 space-y-3">
                <h3 className="text-xs font-semibold text-slate-500">Administrator Review</h3>
                <textarea
                  rows={3}
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder={
                    rejectOpen
                      ? 'Required: Explain what needs to be corrected before re-submission...'
                      : 'Optional approval note or required rejection comment...'
                  }
                  className="w-full p-3 rounded-lg border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#DBEAFE] focus:outline-none"
                />

                <div className="flex flex-wrap gap-2">
                  {resource.status !== 'APPROVED' && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={handleApprove}
                      className="flex-1 h-10 px-3.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-sm font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Approve</span>
                    </button>
                  )}
                  {resource.status !== 'REJECTED' && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => {
                        if (!rejectOpen && reviewComment.trim().length < 5) {
                          setRejectOpen(true);
                          setActionError('Enter a rejection comment above, then click Reject again.');
                          return;
                        }
                        handleReject();
                      }}
                      className="flex-1 h-10 px-3.5 rounded-lg border border-red-300 bg-red-50 hover:bg-red-100 disabled:opacity-60 text-red-800 text-sm font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <XCircle className="w-4 h-4" />
                      <span>Reject</span>
                    </button>
                  )}
                  {resource.status === 'APPROVED' && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={handleArchive}
                      className="flex-1 h-10 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-700 text-sm font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Archive className="w-4 h-4" />
                      <span>Archive</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Approval Audit History (visible to Admin & owning Faculty) */}
            {history.length > 0 && (
              <div className="pt-5 border-t border-slate-200 space-y-3">
                <h3 className="text-xs font-semibold text-slate-500">Approval Audit Trail</h3>
                <ol className="space-y-3">
                  {history.map((item) => (
                    <li key={item.id} className="text-xs space-y-0.5 pb-3 border-b border-slate-100 last:border-b-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800">{item.action}</span>
                        <span className="font-mono tabular-nums text-slate-500">
                          {formatDateTime(item.created_at)}
                        </span>
                      </div>
                      <p className="text-slate-600">{item.reviewer_name}</p>
                      {item.comment && <p className="text-slate-500">{item.comment}</p>}
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
