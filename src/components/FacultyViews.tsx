import React, { useEffect, useMemo, useState } from 'react';
import {
  Upload,
  Eye,
  Edit3,
  FileText,
  AlertCircle,
  CheckCircle2,
  X,
  Building2,
  Clock,
  Plus,
  XCircle,
  BookOpen,
  History,
} from 'lucide-react';
import type {
  AcademicResource,
  Department,
  RequestStatus,
  ResourceCategory,
  ResourceRequest,
  ResourceStatus,
  ResourceVersionItem,
  Semester,
  Subject,
  UserProfile,
} from '../types.ts';
import {
  api,
  fetchResourceVersionPreviewBlobUrl,
  formatBytes,
  formatDate,
  formatDateTime,
  readFileAsBase64,
} from '../lib/api.ts';

export type FacultySection = 'dashboard' | 'subjects' | 'upload' | 'uploads' | 'requests' | 'notifications' | 'profile';

function getCurrentAcademicYear(): string {
  const now = new Date();
  const y = now.getFullYear();
  return now.getMonth() >= 5 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}

interface FacultyViewsProps {
  section: FacultySection;
  user: UserProfile;
  departments: Department[];
  allCollegeDepartments: Department[];
  semesters: Semester[];
  subjects: Subject[];
  categories: ResourceCategory[];
  myResources: AcademicResource[];
  requests: ResourceRequest[];
  onNavigate: (section: FacultySection) => void;
  onPreviewResource: (res: AcademicResource) => void;
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}

export function FacultyViews({
  section,
  user,
  departments,
  allCollegeDepartments,
  semesters,
  subjects,
  categories,
  myResources,
  requests,
  onNavigate,
  onPreviewResource,
  onRefresh,
  onNotify,
}: FacultyViewsProps) {
  // Active department switcher across faculty workspace ('ALL' or specific approved department_id)
  const [activeDeptFilter, setActiveDeptFilter] = useState<number | 'ALL'>('ALL');

  // Request access to an additional department
  const [requestDeptId, setRequestDeptId] = useState<string>('');
  const [requestDeptBusy, setRequestDeptBusy] = useState(false);

  // Upload form state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [academicYear, setAcademicYear] = useState(getCurrentAcademicYear());
  const [keywords, setKeywords] = useState('');
  const [deptId, setDeptId] = useState<string>(departments[0] ? String(departments[0].id) : '');
  const [semId, setSemId] = useState<string>('');
  const [subjId, setSubjId] = useState<string>('');
  const [catId, setCatId] = useState<string>(categories[0] ? String(categories[0].id) : '');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Faculty Subject Creation (both on My Subjects page and inline on Upload Resource page)
  const [localSubjects, setLocalSubjects] = useState<Subject[]>([]);
  const [showInlineSubjectForm, setShowInlineSubjectForm] = useState(false);
  const [inlineSubjCode, setInlineSubjCode] = useState('');
  const [inlineSubjName, setInlineSubjName] = useState('');
  const [inlineSubjCredits, setInlineSubjCredits] = useState('4');
  const [inlineSubjSaving, setInlineSubjSaving] = useState(false);
  const [inlineSubjError, setInlineSubjError] = useState<string | null>(null);

  const [newSubjDeptId, setNewSubjDeptId] = useState<string>(departments[0] ? String(departments[0].id) : '');
  const [newSubjSemId, setNewSubjSemId] = useState<string>('');
  const [newSubjCode, setNewSubjCode] = useState('');
  const [newSubjName, setNewSubjName] = useState('');
  const [newSubjCredits, setNewSubjCredits] = useState('4');
  const [newSubjSaving, setNewSubjSaving] = useState(false);
  const [newSubjError, setNewSubjError] = useState<string | null>(null);

  // My Uploads filter & Edit / New Version modal
  const [statusFilter, setStatusFilter] = useState<'ALL' | ResourceStatus>('ALL');
  const [editingResource, setEditingResource] = useState<AcademicResource | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editAcademicYear, setEditAcademicYear] = useState('');
  const [editKeywords, setEditKeywords] = useState('');
  const [editChangeNotes, setEditChangeNotes] = useState('');
  const [editCatId, setEditCatId] = useState('');
  const [editFile, setEditFile] = useState<File | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Version History Modal state
  const [versionModalResource, setVersionModalResource] = useState<AcademicResource | null>(null);
  const [versionItems, setVersionItems] = useState<ResourceVersionItem[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [versionsError, setVersionsError] = useState<string | null>(null);
  const [versionPreviewUrl, setVersionPreviewUrl] = useState<string | null>(null);
  const [versionPreviewLabel, setVersionPreviewLabel] = useState<string | null>(null);

  // Request status update state
  const [noteDrafts, setNoteDrafts] = useState<Record<number, string>>({});
  const [statusDrafts, setStatusDrafts] = useState<Record<number, RequestStatus>>({});
  const [updatingReqId, setUpdatingReqId] = useState<number | null>(null);

  // Keep upload form deptId valid when approved departments or active switcher change
  useEffect(() => {
    const approvedIds = new Set(departments.map((d) => d.id));
    if (activeDeptFilter !== 'ALL' && !approvedIds.has(activeDeptFilter)) {
      setActiveDeptFilter('ALL');
    }
    if (deptId && !approvedIds.has(Number(deptId))) {
      setDeptId(departments[0] ? String(departments[0].id) : '');
      setSemId('');
      setSubjId('');
    } else if (!deptId && departments.length > 0) {
      setDeptId(String(departments[0].id));
    }
    if (newSubjDeptId && !approvedIds.has(Number(newSubjDeptId))) {
      setNewSubjDeptId(departments[0] ? String(departments[0].id) : '');
      setNewSubjSemId('');
    } else if (!newSubjDeptId && departments.length > 0) {
      setNewSubjDeptId(String(departments[0].id));
    }
  }, [departments, activeDeptFilter, deptId, newSubjDeptId]);

  // Clear local optimistic subjects once refreshed server list includes them
  useEffect(() => {
    if (localSubjects.length === 0) return;
    const serverIds = new Set(subjects.map((s) => s.id));
    const remaining = localSubjects.filter((s) => !serverIds.has(s.id));
    if (remaining.length !== localSubjects.length) {
      setLocalSubjects(remaining);
    }
  }, [subjects, localSubjects]);

  const mergedSubjects = useMemo(() => {
    if (localSubjects.length === 0) return subjects;
    const seen = new Set(subjects.map((s) => s.id));
    return [...subjects, ...localSubjects.filter((s) => !seen.has(s.id))];
  }, [subjects, localSubjects]);

  const facultyAssignments = user.faculty_department_assignments ?? [];
  const pendingAssignments = useMemo(
    () => facultyAssignments.filter((a) => a.approval_status === 'PENDING'),
    [facultyAssignments]
  );
  const rejectedAssignments = useMemo(
    () => facultyAssignments.filter((a) => a.approval_status === 'REJECTED'),
    [facultyAssignments]
  );

  // Departments that the faculty member can still request (not currently APPROVED or PENDING)
  const requestableDepartments = useMemo(() => {
    const blocked = new Set(
      facultyAssignments
        .filter((a) => a.approval_status === 'APPROVED' || a.approval_status === 'PENDING')
        .map((a) => a.department_id)
    );
    return allCollegeDepartments.filter((d) => d.is_active !== false && !blocked.has(d.id));
  }, [allCollegeDepartments, facultyAssignments]);

  const activeDepartmentObj = useMemo(
    () => (activeDeptFilter === 'ALL' ? null : departments.find((d) => d.id === activeDeptFilter) ?? null),
    [departments, activeDeptFilter]
  );

  const handleSelectActiveDept = (next: number | 'ALL') => {
    setActiveDeptFilter(next);
    if (next !== 'ALL') {
      setDeptId(String(next));
      setSemId('');
      setSubjId('');
    }
  };

  const handleRequestAdditionalDept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requestDeptId) return;
    setRequestDeptBusy(true);
    try {
      await api.requestFacultyDepartment(Number(requestDeptId));
      setRequestDeptId('');
      onNotify('Department access request submitted for administrator approval.');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to submit department request.');
    } finally {
      setRequestDeptBusy(false);
    }
  };

  const formSemesters = useMemo(() => {
    const id = Number(deptId);
    if (!id) return [];
    return semesters.filter((s) => s.department_id === id).sort((a, b) => a.number - b.number);
  }, [semesters, deptId]);

  const formSubjects = useMemo(() => {
    const dId = Number(deptId);
    const sId = Number(semId);
    if (!dId || !sId) return [];
    return mergedSubjects.filter((s) => s.department_id === dId && s.semester_id === sId);
  }, [mergedSubjects, deptId, semId]);

  const newSubjSemesters = useMemo(() => {
    const id = Number(newSubjDeptId);
    if (!id) return [];
    return semesters.filter((s) => s.department_id === id).sort((a, b) => a.number - b.number);
  }, [semesters, newSubjDeptId]);

  const scopedSubjects = useMemo(() => {
    const base =
      activeDeptFilter === 'ALL'
        ? mergedSubjects
        : mergedSubjects.filter((s) => s.department_id === activeDeptFilter);
    return base.slice().sort((a, b) => {
      if (a.department_id !== b.department_id) return a.department_id - b.department_id;
      if (a.semester_id !== b.semester_id) return a.semester_id - b.semester_id;
      return a.code.localeCompare(b.code);
    });
  }, [mergedSubjects, activeDeptFilter]);

  const handleCreateInlineSubject = async () => {
    setInlineSubjError(null);
    if (!deptId || !semId) {
      setInlineSubjError('Select your department and semester first.');
      return;
    }
    const cleanCode = inlineSubjCode.trim().toUpperCase();
    const cleanName = inlineSubjName.trim();
    if (cleanCode.length < 2) {
      setInlineSubjError('Enter a valid subject code (e.g. CS305).');
      return;
    }
    if (cleanName.length < 2) {
      setInlineSubjError('Enter a valid subject name.');
      return;
    }
    setInlineSubjSaving(true);
    try {
      const res = await api.createSubject({
        department_id: Number(deptId),
        semester_id: Number(semId),
        code: cleanCode,
        name: cleanName,
        credits: Number(inlineSubjCredits) || 3,
      });
      setLocalSubjects((prev) => [...prev, res.subject]);
      setSubjId(String(res.subject.id));
      setInlineSubjCode('');
      setInlineSubjName('');
      setInlineSubjCredits('4');
      setShowInlineSubjectForm(false);
      onNotify(`Subject "${res.subject.code} — ${res.subject.name}" created and selected for upload.`);
      onRefresh();
    } catch (err) {
      setInlineSubjError(err instanceof Error ? err.message : 'Unable to create subject.');
    } finally {
      setInlineSubjSaving(false);
    }
  };

  const handleCreateSubjectPage = async (e: React.FormEvent) => {
    e.preventDefault();
    setNewSubjError(null);
    if (!newSubjDeptId || !newSubjSemId) {
      setNewSubjError('Please select an approved department and semester.');
      return;
    }
    setNewSubjSaving(true);
    try {
      const res = await api.createSubject({
        department_id: Number(newSubjDeptId),
        semester_id: Number(newSubjSemId),
        code: newSubjCode.trim().toUpperCase(),
        name: newSubjName.trim(),
        credits: Number(newSubjCredits) || 3,
      });
      setLocalSubjects((prev) => [...prev, res.subject]);
      setNewSubjCode('');
      setNewSubjName('');
      setNewSubjCredits('4');
      onNotify(`Subject "${res.subject.code} — ${res.subject.name}" created. You can now upload resources to it.`);
      onRefresh();
    } catch (err) {
      setNewSubjError(err instanceof Error ? err.message : 'Unable to create subject.');
    } finally {
      setNewSubjSaving(false);
    }
  };

  const handleUploadForSubject = (subj: Subject) => {
    setDeptId(String(subj.department_id));
    setSemId(String(subj.semester_id));
    setSubjId(String(subj.id));
    setShowInlineSubjectForm(false);
    onNavigate('upload');
  };

  const scopedMyResources = useMemo(() => {
    if (activeDeptFilter === 'ALL') return myResources;
    return myResources.filter((r) => r.department_id === activeDeptFilter);
  }, [myResources, activeDeptFilter]);

  const scopedRequests = useMemo(() => {
    if (activeDeptFilter === 'ALL') return requests;
    return requests.filter((r) => r.department_id === activeDeptFilter);
  }, [requests, activeDeptFilter]);

  const counts = useMemo(() => {
    return {
      total: scopedMyResources.length,
      pending: scopedMyResources.filter((r) => r.status === 'PENDING').length,
      approved: scopedMyResources.filter((r) => r.status === 'APPROVED').length,
      rejected: scopedMyResources.filter((r) => r.status === 'REJECTED').length,
    };
  }, [scopedMyResources]);

  const filteredMyResources = useMemo(() => {
    if (statusFilter === 'ALL') return scopedMyResources;
    return scopedMyResources.filter((r) => r.status === statusFilter);
  }, [scopedMyResources, statusFilter]);

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError(null);
    if (!selectedFile) {
      setUploadError('Please select a PDF or PowerPoint file (.pdf, .ppt, .pptx) to upload.');
      return;
    }
    if (selectedFile.size > 15 * 1024 * 1024) {
      setUploadError('Selected file exceeds the 15 MB upload limit.');
      return;
    }

    setUploading(true);
    try {
      const fileData = await readFileAsBase64(selectedFile);
      await api.uploadResource({
        title: title.trim(),
        description: description.trim(),
        academic_year: academicYear.trim() || undefined,
        keywords: keywords.trim() || undefined,
        department_id: Number(deptId),
        semester_id: Number(semId),
        subject_id: Number(subjId),
        category_id: Number(catId),
        filename: selectedFile.name,
        file_data: fileData,
      });
      setTitle('');
      setDescription('');
      setKeywords('');
      setSelectedFile(null);
      onNotify('Document uploaded and submitted to the administrator approval queue.');
      onRefresh();
      onNavigate('uploads');
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const openEditModal = (res: AcademicResource) => {
    setEditingResource(res);
    setEditTitle(res.title);
    setEditDesc(res.description);
    setEditAcademicYear(res.academic_year || getCurrentAcademicYear());
    setEditKeywords(res.keywords || '');
    setEditChangeNotes('');
    setEditCatId(String(res.category_id));
    setEditFile(null);
    setEditError(null);
    if (section !== 'uploads') {
      onNavigate('uploads');
    }
  };

  const handleEditSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingResource) return;
    setEditSaving(true);
    setEditError(null);
    try {
      const payload: Parameters<typeof api.updateResource>[1] = {
        title: editTitle.trim(),
        description: editDesc.trim(),
        academic_year: editAcademicYear.trim() || undefined,
        keywords: editKeywords.trim(),
        change_notes: editChangeNotes.trim() || undefined,
        category_id: Number(editCatId),
      };
      if (editFile) {
        if (editFile.size > 15 * 1024 * 1024) {
          throw new Error('Replacement file exceeds 15 MB limit.');
        }
        payload.filename = editFile.name;
        payload.file_data = await readFileAsBase64(editFile);
      }
      const res = await api.updateResource(editingResource.id, payload);
      onNotify(
        res.message ||
          (editingResource.status === 'APPROVED'
            ? 'New resource version submitted for administrator review. Live version remains active until approved.'
            : 'Submission updated.')
      );
      setEditingResource(null);
      onRefresh();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Could not update submission.');
    } finally {
      setEditSaving(false);
    }
  };

  const closeVersionModal = () => {
    if (versionPreviewUrl) URL.revokeObjectURL(versionPreviewUrl);
    setVersionPreviewUrl(null);
    setVersionPreviewLabel(null);
    setVersionModalResource(null);
    setVersionItems([]);
    setVersionsError(null);
  };

  const openVersionHistory = async (res: AcademicResource) => {
    if (versionPreviewUrl) URL.revokeObjectURL(versionPreviewUrl);
    setVersionPreviewUrl(null);
    setVersionPreviewLabel(null);
    setVersionModalResource(res);
    setVersionsLoading(true);
    setVersionsError(null);
    try {
      const data = await api.getResourceVersions(res.id);
      setVersionItems(data.versions);
    } catch (err) {
      setVersionsError(err instanceof Error ? err.message : 'Unable to load version history.');
    } finally {
      setVersionsLoading(false);
    }
  };

  const handlePreviewVersion = async (resId: number, v: ResourceVersionItem) => {
    if (versionPreviewUrl) URL.revokeObjectURL(versionPreviewUrl);
    setVersionPreviewUrl(null);
    setVersionsError(null);
    try {
      const url = await fetchResourceVersionPreviewBlobUrl(resId, v.id);
      setVersionPreviewUrl(url);
      setVersionPreviewLabel(`v${v.version_number} · ${v.original_filename}`);
    } catch (err) {
      setVersionsError(err instanceof Error ? err.message : 'Unable to preview this version.');
    }
  };

  const handleUpdateRequest = async (req: ResourceRequest) => {
    setUpdatingReqId(req.id);
    try {
      const status = statusDrafts[req.id] ?? req.status;
      const staff_note = noteDrafts[req.id] !== undefined ? noteDrafts[req.id] : req.staff_note ?? '';
      await api.updateResourceRequest(req.id, { status, staff_note });
      onNotify(`Updated request "${req.title}" to ${status.replace('_', ' ')}.`);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update request.');
    } finally {
      setUpdatingReqId(null);
    }
  };

  const statusTextClass = (status: ResourceStatus) => {
    if (status === 'APPROVED') return 'text-emerald-700 font-semibold';
    if (status === 'PENDING') return 'text-amber-700 font-semibold';
    if (status === 'REJECTED') return 'text-red-700 font-semibold';
    return 'text-slate-600 font-semibold';
  };

  // Shared Approved Department Switcher Bar
  const renderDepartmentSwitcher = () => {
    if (departments.length === 0) return null;
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => handleSelectActiveDept('ALL')}
          className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
            activeDeptFilter === 'ALL'
              ? 'bg-[#0B2A63] text-white border-[#0B2A63]'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          All Approved Departments ({departments.length})
        </button>
        {departments.map((d) => {
          const isSelected = activeDeptFilter === d.id;
          return (
            <button
              key={d.id}
              type="button"
              onClick={() => handleSelectActiveDept(d.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-[#1565C0] text-white border-[#1565C0]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span className="font-mono mr-1.5 opacity-80">{d.code}</span>
              <span>{d.name}</span>
            </button>
          );
        })}
      </div>
    );
  };

  // =========================================================================
  // 1. FACULTY DASHBOARD
  // =========================================================================
  if (section === 'dashboard') {
    const openRequests = scopedRequests.filter((r) => r.status === 'PENDING' || r.status === 'IN_PROGRESS');

    return (
      <div className="space-y-8">
        <section className="bg-white border border-slate-200 border-t-2 border-t-[#E5A812] rounded-xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-bold tracking-wide text-[#9A6800]">
              {user.college_name || 'SARADHA GANGADHARAN COLLEGE'} · CAMPUS RESOURCE HUB
            </p>
            <h1 className="text-2xl font-bold text-[#0B2A63]">Welcome, {user.full_name}</h1>
            <p className="text-sm text-slate-600">
              Faculty Workspace
              {activeDepartmentObj
                ? ` · Active Department: ${activeDepartmentObj.name}`
                : departments.length > 0
                ? ` · ${departments.length} Approved ${departments.length === 1 ? 'Department' : 'Departments'}`
                : ' · Awaiting Administrator Department Approval'}{' '}
              — Upload course materials for administrator review and respond to student resource requests.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={departments.length === 0}
              onClick={() => onNavigate('subjects')}
              className="h-11 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-[#0B2A63] text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <BookOpen className="w-4 h-4 text-[#1565C0]" />
              <span>My Subjects</span>
            </button>
            <button
              type="button"
              disabled={departments.length === 0}
              onClick={() => {
                if (activeDeptFilter !== 'ALL') {
                  setDeptId(String(activeDeptFilter));
                }
                onNavigate('upload');
              }}
              className="h-11 px-5 rounded-lg bg-[#0B2A63] hover:bg-[#103A84] disabled:opacity-50 text-white text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-4 h-4 text-[#F4C44E]" />
              <span>Upload New Resource</span>
            </button>
          </div>
        </section>

        {/* Pending / Zero Approved Departments Banner */}
        {departments.length === 0 && (
          <section className="flex items-start gap-3 p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900">
            <Clock className="w-5 h-5 mt-0.5 shrink-0 text-amber-700" />
            <div className="space-y-1">
              <p className="font-semibold">Your department assignments are awaiting administrator approval.</p>
              <p className="text-xs text-amber-800">
                {pendingAssignments.length > 0
                  ? `Pending approval for: ${pendingAssignments.map((a) => a.department_name).join(', ')}. Once an administrator approves at least one department, you can upload materials and manage student requests for that department.`
                  : 'You do not currently have an approved department assignment. Request a department below or contact your college administrator.'}
              </p>
            </div>
          </section>
        )}

        {/* Multi-Department Switcher & Assignment Status Panel */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[#0F2442] flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#1565C0]" />
                <span>My Authorised Departments</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Switch between your administrator-approved departments to filter uploads, requests, and pre-fill the upload form.
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-600">
              {departments.length} Approved · {pendingAssignments.length} Pending
              {rejectedAssignments.length > 0 ? ` · ${rejectedAssignments.length} Rejected` : ''}
            </span>
          </div>

          {departments.length > 0 && renderDepartmentSwitcher()}

          {/* Pending / Rejected Status List */}
          {(pendingAssignments.length > 0 || rejectedAssignments.length > 0) && (
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <p className="text-xs font-semibold text-slate-600">Other Department Requests</p>
              <div className="flex flex-wrap gap-2">
                {pendingAssignments.map((a) => (
                  <div
                    key={a.assignment_id}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900"
                  >
                    <Clock className="w-3.5 h-3.5 text-amber-700" />
                    <span className="font-medium">{a.department_name}</span>
                    <span className="font-mono text-[11px] font-semibold text-amber-700">· PENDING</span>
                  </div>
                ))}
                {rejectedAssignments.map((a) => (
                  <div
                    key={a.assignment_id}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-900"
                  >
                    <XCircle className="w-3.5 h-3.5 text-red-700" />
                    <span className="font-medium">{a.department_name}</span>
                    <span className="font-mono text-[11px] font-semibold text-red-700">· REJECTED</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Request Access to an Additional Department */}
          {requestableDepartments.length > 0 && (
            <form
              onSubmit={handleRequestAdditionalDept}
              className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center gap-2.5"
            >
              <label htmlFor="faculty-request-dept" className="text-xs font-medium text-slate-600 whitespace-nowrap">
                Teach in another department?
              </label>
              <select
                id="faculty-request-dept"
                value={requestDeptId}
                onChange={(e) => setRequestDeptId(e.target.value)}
                className="flex-1 max-w-md h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
              >
                <option value="">Select Your Department to request access</option>
                {requestableDepartments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.level})
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={!requestDeptId || requestDeptBusy}
                className="h-9 px-3.5 rounded-lg border border-[#0B2A63]/30 text-[#0B2A63] hover:bg-[#EEF4FC] disabled:opacity-50 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{requestDeptBusy ? 'Requesting...' : 'Request Approval'}</span>
              </button>
            </form>
          )}
        </section>

        {/* 4-Column KPI Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Total Uploaded</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-[#0F2442] mt-1">{counts.total}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Pending Review</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-amber-700 mt-1">{counts.pending}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Approved & Live</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">{counts.approved}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Needs Revision</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-red-700 mt-1">{counts.rejected}</p>
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Recent Submissions */}
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0F2442]">
                Recent Submissions{activeDepartmentObj ? ` — ${activeDepartmentObj.code}` : ''}
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('uploads')}
                className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
              >
                Manage all uploads
              </button>
            </div>
            {scopedMyResources.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <FileText className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-sm font-semibold text-slate-900">
                  {activeDepartmentObj ? `No uploads yet for ${activeDepartmentObj.name}` : 'No uploads yet'}
                </p>
                <p className="text-xs text-slate-500">
                  Upload your first lecture note, lab manual, or question paper to submit it for review.
                </p>
                {departments.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onNavigate('upload')}
                    className="px-4 py-2 rounded-lg bg-[#0F2442] text-white text-xs font-medium cursor-pointer"
                  >
                    Upload Resource
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {scopedMyResources.slice(0, 6).map((res) => (
                  <div key={res.id} className="px-5 py-4 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-xs text-slate-500">
                        <span className="font-semibold text-[#0B2A63]">{res.department_name}</span> ·{' '}
                        <span className="font-mono font-medium text-[#0F2442]">{res.subject_code}</span> ·{' '}
                        {res.category_name} · <span className={statusTextClass(res.status)}>{res.status}</span>
                      </p>
                      <p className="text-sm font-semibold text-slate-900 truncate mt-0.5">{res.title}</p>
                      {res.rejection_comment && (
                        <p className="text-xs text-red-700 mt-1 line-clamp-1">Note: {res.rejection_comment}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onPreviewResource(res)}
                        className="h-8 px-2.5 rounded-md border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                      >
                        Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(res)}
                        className="h-8 px-2.5 rounded-md border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Open Student Resource Requests */}
          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0F2442]">
                Open Student Requests{activeDepartmentObj ? ` — ${activeDepartmentObj.code}` : ''}
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('requests')}
                className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
              >
                View all ({scopedRequests.length})
              </button>
            </div>
            {openRequests.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">No pending student requests right now.</div>
            ) : (
              <div className="divide-y divide-slate-200">
                {openRequests.slice(0, 5).map((r) => (
                  <div key={r.id} className="px-5 py-4 space-y-1">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span className="font-mono font-medium text-[#0F2442]">
                        {r.department_code} · {r.subject_code}
                      </span>
                      <span className="font-semibold text-amber-700">{r.status.replace('_', ' ')}</span>
                    </div>
                    <p className="text-xs text-slate-500">{r.department_name}</p>
                    <p className="text-sm font-semibold text-slate-900">{r.title}</p>
                    <p className="text-xs text-slate-600 line-clamp-2">{r.description}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 1B. MY SUBJECTS (CREATE & MANAGE SUBJECTS IN APPROVED DEPARTMENTS)
  // =========================================================================
  if (section === 'subjects') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold tracking-wide text-[#9A6800]">
              {user.college_name || 'SARADHA GANGADHARAN COLLEGE'} · CAMPUS RESOURCE HUB
            </p>
            <h1 className="text-2xl font-bold text-[#0B2A63] mt-0.5">My Subjects</h1>
            <p className="text-sm text-slate-600 mt-1">
              Add subjects to your administrator-approved departments and upload course materials directly to them.
            </p>
          </div>
          <button
            type="button"
            disabled={departments.length === 0}
            onClick={() => onNavigate('upload')}
            className="h-10 px-4 rounded-lg bg-[#0B2A63] hover:bg-[#103A84] disabled:opacity-50 text-white text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-4 h-4 text-[#F4C44E]" />
            <span>Upload Resource</span>
          </button>
        </div>

        {departments.length === 0 && (
          <div className="flex items-start gap-2.5 p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900">
            <Clock className="w-5 h-5 mt-0.5 shrink-0 text-amber-700" />
            <span>
              You can create subjects once an administrator approves at least one of your department assignments.
            </span>
          </div>
        )}

        {/* Create New Subject Card */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Plus className="w-4 h-4 text-[#1565C0]" />
            <h2 className="text-base font-bold text-[#0B2A63]">Add New Subject</h2>
          </div>

          {newSubjError && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
              <span>{newSubjError}</span>
            </div>
          )}

          <form onSubmit={handleCreateSubjectPage} className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-end">
            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">Approved Department</label>
              <select
                required
                disabled={departments.length === 0}
                value={newSubjDeptId}
                onChange={(e) => {
                  setNewSubjDeptId(e.target.value);
                  setNewSubjSemId('');
                }}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm disabled:bg-slate-50 focus:border-[#1D4ED8] focus:outline-none"
              >
                <option value="">Select Your Department</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Semester</label>
              <select
                required
                disabled={!newSubjDeptId}
                value={newSubjSemId}
                onChange={(e) => setNewSubjSemId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm disabled:bg-slate-50 focus:border-[#1D4ED8] focus:outline-none"
              >
                <option value="">Select semester</option>
                {newSubjSemesters.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Subject Code</label>
              <input
                type="text"
                required
                disabled={departments.length === 0}
                value={newSubjCode}
                onChange={(e) => setNewSubjCode(e.target.value.toUpperCase())}
                placeholder="e.g. CS305"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono uppercase focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">Subject Name</label>
              <input
                type="text"
                required
                disabled={departments.length === 0}
                value={newSubjName}
                onChange={(e) => setNewSubjName(e.target.value)}
                placeholder="e.g. Artificial Intelligence"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div className="md:col-span-1">
              <label className="block text-xs font-medium text-slate-700 mb-1">Credits</label>
              <input
                type="number"
                min={1}
                max={10}
                disabled={departments.length === 0}
                value={newSubjCredits}
                onChange={(e) => setNewSubjCredits(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-sm font-mono tabular-nums focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div className="md:col-span-1">
              <button
                type="submit"
                disabled={newSubjSaving || departments.length === 0}
                className="w-full h-10 px-3 rounded-lg bg-[#0B2A63] hover:bg-[#103A84] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{newSubjSaving ? '...' : 'Add'}</span>
              </button>
            </div>
          </form>
        </section>

        {/* Department Filter */}
        {departments.length > 0 && (
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
            <p className="text-xs font-semibold text-slate-500">Filter by Approved Department</p>
            {renderDepartmentSwitcher()}
          </section>
        )}

        {/* Subjects Table */}
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-base font-bold text-[#0F2442]">
              Subjects in Your Approved Departments ({scopedSubjects.length})
            </h2>
          </div>

          {scopedSubjects.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <BookOpen className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-medium text-slate-700">No subjects found for this filter yet.</p>
              <p className="text-xs text-slate-500">
                Use the Add New Subject form above to add your course subject and start uploading materials.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-6">Code</th>
                    <th className="py-3 px-4">Subject Name</th>
                    <th className="py-3 px-4">Department</th>
                    <th className="py-3 px-4">Semester</th>
                    <th className="py-3 px-4 text-right">Resources</th>
                    <th className="py-3 px-6 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {scopedSubjects.map((s) => {
                    const deptObj = departments.find((d) => d.id === s.department_id);
                    const semObj = semesters.find((sm) => sm.id === s.semester_id);
                    return (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-6 font-mono font-semibold text-[#0B2A63] whitespace-nowrap">
                          {s.code}
                        </td>
                        <td className="py-3.5 px-4 font-medium text-slate-900">
                          {s.name}
                          <span className="ml-2 text-xs text-slate-400 font-mono">{s.credits} cr</span>
                        </td>
                        <td className="py-3.5 px-4 text-xs font-medium text-slate-700">
                          {s.department_name ?? deptObj?.name ?? '—'}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                          {s.semester_label ?? semObj?.label ?? '—'}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs text-slate-600">
                          {s.resource_count ?? 0}
                        </td>
                        <td className="py-3.5 px-6 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleUploadForSubject(s)}
                            className="px-3 py-1.5 rounded-lg bg-[#EEF4FC] hover:bg-[#DBEAFE] text-[#0B2A63] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>Upload Resource</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    );
  }

  // =========================================================================
  // 2. UPLOAD RESOURCE FORM
  // =========================================================================
  if (section === 'upload') {
    return (
      <div className="max-w-3xl space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[#0F2442]">Upload Academic Resource</h1>
          <p className="text-sm text-slate-600 mt-1">
            Submitted documents enter Pending Approval and become visible to students once verified by an administrator.
          </p>
        </div>

        <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
          {uploadError && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
              <span>{uploadError}</span>
            </div>
          )}

          {departments.length === 0 && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" />
              <span>
                {pendingAssignments.length > 0
                  ? `Your requested department assignment(s) (${pendingAssignments.map((a) => a.department_name).join(', ')}) are currently pending administrator approval. Uploads are enabled once approved.`
                  : 'No approved departments are currently assigned to your faculty account. Contact your college administrator to approve your department(s) before uploading materials.'}
              </span>
            </div>
          )}

          <form onSubmit={handleUploadSubmit} className="space-y-5">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Document Title</label>
              <input
                type="text"
                required
                minLength={3}
                maxLength={180}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Unit 4 Concurrency Control & Recovery Lecture Notes"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#DBEAFE] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">Select Your Department</label>
                <select
                  required
                  value={deptId}
                  disabled={departments.length === 0}
                  onChange={(e) => {
                    setDeptId(e.target.value);
                    setSemId('');
                    setSubjId('');
                  }}
                  className="w-full h-11 px-3 rounded-lg border border-slate-300 bg-white text-sm disabled:bg-slate-50 focus:border-[#1D4ED8] focus:outline-none"
                >
                  <option value="">Select Your Department</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.level})
                    </option>
                  ))}
                </select>
                <p className="text-xs text-slate-500 mt-1">
                  Showing only administrator-approved department(s) you are authorised to upload for.
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">Semester</label>
                <select
                  required
                  value={semId}
                  disabled={!deptId}
                  onChange={(e) => {
                    setSemId(e.target.value);
                    setSubjId('');
                  }}
                  className="w-full h-11 px-3 rounded-lg border border-slate-300 bg-white text-sm disabled:bg-slate-50 focus:border-[#1D4ED8] focus:outline-none"
                >
                  <option value="">Select semester</option>
                  {formSemesters.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-sm font-medium text-slate-700">Subject</label>
                  {deptId && semId && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowInlineSubjectForm((v) => !v);
                        setInlineSubjError(null);
                      }}
                      className="text-xs font-semibold text-[#1565C0] hover:text-[#0B2A63] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{showInlineSubjectForm ? 'Cancel' : 'Add New Subject'}</span>
                    </button>
                  )}
                </div>
                <select
                  required
                  value={subjId}
                  disabled={!semId}
                  onChange={(e) => setSubjId(e.target.value)}
                  className="w-full h-11 px-3 rounded-lg border border-slate-300 bg-white text-sm disabled:bg-slate-50 focus:border-[#1D4ED8] focus:outline-none"
                >
                  <option value="">
                    {!semId
                      ? 'Select semester first'
                      : formSubjects.length === 0
                      ? 'No subjects yet — click "+ Add New Subject"'
                      : 'Select subject'}
                  </option>
                  {formSubjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} — {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">Resource Category</label>
                <select
                  required
                  value={catId}
                  onChange={(e) => setCatId(e.target.value)}
                  className="w-full h-11 px-3 rounded-lg border border-slate-300 bg-white text-sm focus:border-[#1D4ED8] focus:outline-none"
                >
                  <option value="">Select category</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {showInlineSubjectForm && deptId && semId && (
              <div className="p-4 rounded-xl bg-[#F7FAFF] border border-[#BFDBFE] space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-[#0B2A63]">
                    Quick Add Subject for {departments.find((d) => String(d.id) === deptId)?.name} ·{' '}
                    {formSemesters.find((s) => String(s.id) === semId)?.label}
                  </p>
                </div>
                {inlineSubjError && (
                  <p className="text-xs font-medium text-red-700">{inlineSubjError}</p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-medium text-slate-700 mb-1">Code</label>
                    <input
                      type="text"
                      value={inlineSubjCode}
                      onChange={(e) => setInlineSubjCode(e.target.value.toUpperCase())}
                      placeholder="e.g. CS305"
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-mono uppercase focus:border-[#1D4ED8] focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-5">
                    <label className="block text-xs font-medium text-slate-700 mb-1">Subject Name</label>
                    <input
                      type="text"
                      value={inlineSubjName}
                      onChange={(e) => setInlineSubjName(e.target.value)}
                      placeholder="e.g. Cloud Computing"
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs focus:border-[#1D4ED8] focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">Credits</label>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={inlineSubjCredits}
                      onChange={(e) => setInlineSubjCredits(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono focus:border-[#1D4ED8] focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <button
                      type="button"
                      disabled={inlineSubjSaving}
                      onClick={handleCreateInlineSubject}
                      className="w-full h-9 px-3 rounded-lg bg-[#0B2A63] hover:bg-[#103A84] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                    >
                      {inlineSubjSaving ? 'Saving...' : 'Save Subject'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Description</label>
              <textarea
                rows={4}
                required
                minLength={10}
                maxLength={1200}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Summarize the syllabus units, exam topics, or practical procedures covered..."
                className="w-full p-3.5 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#DBEAFE] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">Academic Year</label>
                <input
                  type="text"
                  value={academicYear}
                  onChange={(e) => setAcademicYear(e.target.value)}
                  placeholder="e.g. 2026-2027"
                  maxLength={20}
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm font-mono focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">Search Keywords (Optional)</label>
                <input
                  type="text"
                  value={keywords}
                  onChange={(e) => setKeywords(e.target.value)}
                  placeholder="e.g. unit 4, SQL, normalization, 2026"
                  maxLength={250}
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                Document File (PDF, PPT, PPTX — max 15 MB)
              </label>
              <div className="border border-dashed border-slate-300 rounded-xl p-6 bg-slate-50/70 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="text-sm text-slate-600">
                  {selectedFile ? (
                    <div className="space-y-0.5">
                      <p className="font-semibold text-[#0F2442]">{selectedFile.name}</p>
                      <p className="text-xs font-mono tabular-nums text-slate-500">
                        {formatBytes(selectedFile.size)}
                      </p>
                    </div>
                  ) : (
                    <p>Choose a verified academic PDF or PowerPoint file from your computer.</p>
                  )}
                </div>
                <label className="px-4 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-sm font-medium text-slate-800 whitespace-nowrap cursor-pointer">
                  <span>{selectedFile ? 'Change File' : 'Select File'}</span>
                  <input
                    type="file"
                    accept=".pdf,.ppt,.pptx,application/pdf,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation"
                    onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                    className="sr-only"
                  />
                </label>
              </div>
              <p className="text-xs text-slate-500 mt-1.5">
                File signature and size are validated server-side. Stored securely outside public directories.
              </p>
            </div>

            <div className="pt-2 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => onNavigate('uploads')}
                className="h-11 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={uploading || departments.length === 0}
                className="h-11 px-6 rounded-lg bg-[#0F2442] hover:bg-[#17335C] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>{uploading ? 'Uploading & Validating...' : 'Submit for Approval'}</span>
              </button>
            </div>
          </form>
        </section>
      </div>
    );
  }

  // =========================================================================
  // 3. MY UPLOADS (Track Pending / Approved / Rejected & Edit)
  // =========================================================================
  if (section === 'uploads') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F2442]">My Uploaded Resources</h1>
            <p className="text-sm text-slate-600 mt-1">
              Track approval status, read administrator feedback, and revise pending or rejected submissions.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('upload')}
            className="h-10 px-4 rounded-lg bg-[#0F2442] hover:bg-[#17335C] text-white text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>Upload Resource</span>
          </button>
        </div>

        {/* Department Switcher & Status Segmented Tabs */}
        {departments.length > 1 && renderDepartmentSwitcher()}

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
          {(['ALL', 'PENDING', 'APPROVED', 'REJECTED', 'ARCHIVED'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                statusFilter === st ? 'bg-white text-[#0F2442] shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {st === 'ALL' ? 'All Submissions' : st.charAt(0) + st.slice(1).toLowerCase()}
            </button>
          ))}
        </div>

        {/* Table */}
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {filteredMyResources.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <FileText className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm font-semibold text-slate-900">No submissions match this filter</p>
              <p className="text-xs text-slate-500">Upload a resource or switch the department/status filter above.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Document</th>
                    <th className="py-3 px-4">Department</th>
                    <th className="py-3 px-4">Subject & Semester</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Downloads</th>
                    <th className="py-3 px-4 text-right">Updated</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filteredMyResources.map((res) => (
                    <tr key={res.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4 max-w-md">
                        <p className="font-semibold text-slate-900">{res.title}</p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {res.category_name} · <span className="font-mono">{formatBytes(res.file_size)}</span> ·{' '}
                          <span className="font-mono">v{res.version}</span>
                          {res.academic_year ? ` · ${res.academic_year}` : ''}
                        </p>
                        {res.has_pending_version && (
                          <p className="text-xs font-semibold text-amber-700 mt-1">
                            v{res.pending_version_number} update awaiting admin review (v{res.version} remains live)
                          </p>
                        )}
                        {res.rejection_comment && (
                          <p className="text-xs text-red-700 mt-1">
                            Rejection feedback: {res.rejection_comment}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-700">
                        <p className="font-semibold text-[#0B2A63]">{res.department_name}</p>
                        <p className="font-mono text-[11px] text-slate-500">{res.department_code}</p>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap text-xs text-slate-600">
                        <span className="font-mono font-medium text-[#0F2442]">{res.subject_code}</span>
                        <div className="text-slate-500">{res.semester_label}</div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap text-xs">
                        <span className={statusTextClass(res.status)}>{res.status}</span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                        {res.download_count}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                        {formatDate(res.updated_at)}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onPreviewResource(res)}
                            className="h-8 px-2.5 rounded-md border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Preview</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openVersionHistory(res)}
                            className="h-8 px-2.5 rounded-md border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <History className="w-3.5 h-3.5" />
                            <span>Versions</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(res)}
                            className="h-8 px-2.5 rounded-md border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>
                              {res.status === 'APPROVED'
                                ? 'New Version'
                                : res.status === 'REJECTED'
                                ? 'Revise'
                                : 'Edit'}
                            </span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Edit / New Version Modal */}
        {editingResource && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-xl">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-[#0F2442]">
                  {editingResource.status === 'APPROVED'
                    ? `Upload Updated Version (v${editingResource.version + 1})`
                    : 'Edit Submission'}
                </h2>
                <button
                  type="button"
                  onClick={() => setEditingResource(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {editingResource.status === 'APPROVED' ? (
                <p className="text-xs text-[#0B2A63] bg-[#EEF4FC] border border-[#1565C0]/25 rounded-lg p-3 leading-relaxed">
                  <strong>Version-Safe Publishing:</strong> Version v{editingResource.version} stays live for students
                  while your updated version awaits administrator approval. Once approved, previous versions remain in
                  version history.
                </p>
              ) : editingResource.status === 'REJECTED' ? (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
                  Saving revisions to a rejected submission will return it to Pending Approval for administrator review.
                </p>
              ) : null}

              {editError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{editError}</div>
              )}

              <form onSubmit={handleEditSave} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Title</label>
                  <input
                    type="text"
                    required
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                    <select
                      value={editCatId}
                      onChange={(e) => setEditCatId(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm focus:border-[#1D4ED8] focus:outline-none"
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Academic Year</label>
                    <input
                      type="text"
                      value={editAcademicYear}
                      onChange={(e) => setEditAcademicYear(e.target.value)}
                      placeholder="2026-2027"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono focus:border-[#1D4ED8] focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                  <textarea
                    rows={3}
                    required
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                    className="w-full p-3 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Keywords</label>
                  <input
                    type="text"
                    value={editKeywords}
                    onChange={(e) => setEditKeywords(e.target.value)}
                    placeholder="Comma-separated search keywords"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                {editingResource.status === 'APPROVED' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Version Change Notes (Shown to Admin)
                    </label>
                    <input
                      type="text"
                      value={editChangeNotes}
                      onChange={(e) => setEditChangeNotes(e.target.value)}
                      placeholder="e.g. Updated Unit 3 solved examples and corrected diagram"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {editingResource.status === 'APPROVED'
                      ? 'Upload Updated File (optional — PDF, PPT, PPTX)'
                      : 'Replace File (optional — PDF, PPT, PPTX)'}
                  </label>
                  <input
                    type="file"
                    accept=".pdf,.ppt,.pptx"
                    onChange={(e) => setEditFile(e.target.files?.[0] ?? null)}
                    className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-slate-300 file:bg-white file:text-slate-700 hover:file:bg-slate-50"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingResource(null)}
                    className="h-10 px-4 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={editSaving}
                    className="h-10 px-4 rounded-lg bg-[#0F2442] hover:bg-[#17335C] disabled:opacity-60 text-white text-sm font-medium cursor-pointer"
                  >
                    {editSaving
                      ? 'Submitting...'
                      : editingResource.status === 'APPROVED'
                      ? 'Submit Version for Approval'
                      : 'Save Changes'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Version History Modal */}
        {versionModalResource && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-mono text-slate-500">
                    {versionModalResource.department_code} · {versionModalResource.subject_code}
                  </p>
                  <h2 className="text-base font-bold text-[#0B2A63] truncate">
                    Version History — {versionModalResource.title}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={closeVersionModal}
                  className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-4">
                {versionsError && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                    {versionsError}
                  </div>
                )}

                {versionPreviewUrl && (
                  <div className="border border-slate-200 rounded-lg overflow-hidden">
                    <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#0B2A63]">Previewing {versionPreviewLabel}</span>
                      <button
                        type="button"
                        onClick={() => {
                          URL.revokeObjectURL(versionPreviewUrl);
                          setVersionPreviewUrl(null);
                          setVersionPreviewLabel(null);
                        }}
                        className="text-slate-600 hover:text-slate-900 font-medium cursor-pointer"
                      >
                        Close Preview
                      </button>
                    </div>
                    <iframe
                      src={versionPreviewUrl}
                      title={versionPreviewLabel || 'Version Preview'}
                      className="w-full h-96 bg-white"
                    />
                  </div>
                )}

                {versionsLoading ? (
                  <p className="text-xs text-slate-500 py-8 text-center">Loading version records...</p>
                ) : versionItems.length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">No version records found.</p>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                    {versionItems.map((v) => (
                      <div
                        key={v.id}
                        className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-[#0B2A63]">v{v.version_number}</span>
                            <span
                              className={`px-2 py-0.5 rounded font-semibold text-[11px] ${
                                v.status === 'APPROVED'
                                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                  : v.status === 'PENDING'
                                  ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                  : v.status === 'REJECTED'
                                  ? 'bg-red-50 text-red-800 border border-red-200'
                                  : 'bg-slate-100 text-slate-600 border border-slate-200'
                              }`}
                            >
                              {v.status}
                            </span>
                            <span className="font-mono text-slate-500">{formatBytes(v.file_size)}</span>
                            <span className="text-slate-500">{v.academic_year}</span>
                          </div>
                          <p className="font-semibold text-slate-900">{v.title}</p>
                          <p className="text-slate-500 font-mono truncate">{v.original_filename}</p>
                          {v.change_notes && (
                            <p className="text-slate-700">
                              <span className="font-semibold">Change notes:</span> {v.change_notes}
                            </p>
                          )}
                          {v.rejection_reason && (
                            <p className="text-red-700">
                              <span className="font-semibold">Rejection reason:</span> {v.rejection_reason}
                            </p>
                          )}
                          <p className="text-[11px] text-slate-400">
                            Uploaded by {v.uploader_name} on {formatDateTime(v.created_at)}
                            {v.reviewed_at && v.reviewer_name
                              ? ` · Reviewed by ${v.reviewer_name} on ${formatDateTime(v.reviewed_at)}`
                              : ''}
                          </p>
                        </div>
                        <div className="shrink-0">
                          {v.mime_type === 'application/pdf' && (
                            <button
                              type="button"
                              onClick={() => handlePreviewVersion(versionModalResource.id, v)}
                              className="h-8 px-2.5 rounded-md border border-slate-200 hover:bg-slate-50 text-slate-700 font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Preview PDF</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // 4. STUDENT RESOURCE REQUESTS MANAGEMENT
  // =========================================================================
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0F2442]">Student Resource Requests</h1>
        <p className="text-sm text-slate-600 mt-1">
          Review missing study materials requested by students and update progress notes as you prepare uploads.
        </p>
      </div>

      {departments.length > 1 && renderDepartmentSwitcher()}

      <section className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
        {scopedRequests.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            {departments.length === 0
              ? 'Student requests will appear once an administrator approves your department assignment(s).'
              : 'No student resource requests match this department yet.'}
          </div>
        ) : (
          scopedRequests.map((req) => {
            const draftStatus = statusDrafts[req.id] ?? req.status;
            const draftNote = noteDrafts[req.id] !== undefined ? noteDrafts[req.id] : req.staff_note ?? '';

            return (
              <div key={req.id} className="p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                      <span className="font-semibold text-[#0B2A63]">{req.department_name}</span>
                      <span>·</span>
                      <span className="font-mono font-medium text-[#0F2442]">{req.subject_code}</span>
                      <span>·</span>
                      <span>{req.semester_label}</span>
                      <span>·</span>
                      <span>{req.category_name}</span>
                      <span>·</span>
                      <span>Requested by {req.student_name}</span>
                      <span>·</span>
                      <span className="font-mono tabular-nums">{formatDate(req.created_at)}</span>
                    </div>
                    <h3 className="text-base font-semibold text-slate-900">{req.title}</h3>
                    <p className="text-sm text-slate-600">{req.description}</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-slate-100">
                  <div className="md:col-span-3">
                    <select
                      value={draftStatus}
                      onChange={(e) =>
                        setStatusDrafts((prev) => ({ ...prev, [req.id]: e.target.value as RequestStatus }))
                      }
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm focus:border-[#1D4ED8] focus:outline-none"
                    >
                      <option value="PENDING">Pending</option>
                      <option value="IN_PROGRESS">In Progress</option>
                      <option value="COMPLETED">Completed</option>
                      <option value="REJECTED">Rejected</option>
                    </select>
                  </div>
                  <div className="md:col-span-7">
                    <input
                      type="text"
                      value={draftNote}
                      onChange={(e) => setNoteDrafts((prev) => ({ ...prev, [req.id]: e.target.value }))}
                      placeholder="Add faculty progress update or link note..."
                      className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <button
                      type="button"
                      disabled={updatingReqId === req.id}
                      onClick={() => handleUpdateRequest(req)}
                      className="w-full h-10 px-3 rounded-lg bg-[#0F2442] hover:bg-[#17335C] disabled:opacity-60 text-white text-sm font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{updatingReqId === req.id ? 'Saving...' : 'Update'}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
