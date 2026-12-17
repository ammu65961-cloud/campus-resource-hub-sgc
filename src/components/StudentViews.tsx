import React, { useMemo, useState } from 'react';
import {
  Search,
  Bookmark,
  Download,
  Eye,
  FolderOpen,
  ArrowRight,
  Plus,
  CheckCircle2,
  Clock,
  FileText,
  Lock,
} from 'lucide-react';
import type {
  AcademicResource,
  Department,
  RecentDownloadItem,
  ResourceCategory,
  ResourceRequest,
  Semester,
  Subject,
  UserProfile,
} from '../types.ts';
import { api, downloadResourceFile, formatBytes, formatDate } from '../lib/api.ts';

export type StudentSection = 'dashboard' | 'library' | 'favourites' | 'requests' | 'notifications' | 'profile';

interface StudentViewsProps {
  section: StudentSection;
  user: UserProfile;
  departments: Department[];
  semesters: Semester[];
  subjects: Subject[];
  categories: ResourceCategory[];
  resources: AcademicResource[];
  favourites: AcademicResource[];
  recentDownloads: RecentDownloadItem[];
  requests: ResourceRequest[];
  onNavigate: (section: StudentSection) => void;
  onPreviewResource: (res: AcademicResource) => void;
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}

export function StudentViews({
  section,
  user,
  departments,
  semesters,
  subjects,
  categories,
  resources,
  favourites,
  recentDownloads,
  requests,
  onNavigate,
  onPreviewResource,
  onRefresh,
  onNotify,
}: StudentViewsProps) {
  const ownDept = useMemo(
    () => departments.find((d) => d.id === user.department_id) ?? departments[0] ?? null,
    [departments, user.department_id]
  );

  // Library drill-down & advanced filter state (locked strictly to student's registered department)
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSem, setSelectedSem] = useState<number | ''>('');
  const [selectedSubject, setSelectedSubject] = useState<number | ''>('');
  const [selectedCategory, setSelectedCategory] = useState<number | ''>('');
  const [selectedAcademicYear, setSelectedAcademicYear] = useState<string>('');
  const [selectedFileType, setSelectedFileType] = useState<'' | 'PDF' | 'PPT' | 'PPTX'>('');
  const [sortBy, setSortBy] = useState<'recent' | 'popular' | 'title'>('recent');

  // Request submission state (locked strictly to student's registered department)
  const [reqSemId, setReqSemId] = useState<string>(user.semester_id ? String(user.semester_id) : '');
  const [reqSubjId, setReqSubjId] = useState<string>('');
  const [reqCatId, setReqCatId] = useState<string>(categories[0] ? String(categories[0].id) : '');
  const [reqTitle, setReqTitle] = useState('');
  const [reqDesc, setReqDesc] = useState('');
  const [reqSubmitting, setReqSubmitting] = useState(false);
  const [reqError, setReqError] = useState<string | null>(null);
  const [showMineOnly, setShowMineOnly] = useState(true);

  const visibleSemesters = useMemo(() => {
    if (!user.department_id) return [];
    return semesters
      .filter((s) => s.department_id === user.department_id)
      .sort((a, b) => a.number - b.number);
  }, [semesters, user.department_id]);

  const visibleSubjects = useMemo(() => {
    return subjects.filter((s) => {
      if (user.department_id && s.department_id !== user.department_id) return false;
      if (selectedSem && s.semester_id !== selectedSem) return false;
      return true;
    });
  }, [subjects, user.department_id, selectedSem]);

  const getResourceFileType = (res: AcademicResource): 'PDF' | 'PPT' | 'PPTX' => {
    const lower = res.original_filename.toLowerCase();
    if (lower.endsWith('.pptx')) return 'PPTX';
    if (lower.endsWith('.ppt')) return 'PPT';
    if (res.mime_type.includes('presentationml')) return 'PPTX';
    if (res.mime_type.includes('ms-powerpoint')) return 'PPT';
    return 'PDF';
  };

  const availableAcademicYears = useMemo(() => {
    const years = new Set<string>();
    for (const r of resources) {
      if (r.academic_year) years.add(r.academic_year);
    }
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [resources]);

  const filteredResources = useMemo(() => {
    const tokens = searchQuery
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    const list = resources.filter((r) => {
      if (user.department_id && r.department_id !== user.department_id) return false;
      if (selectedSem && r.semester_id !== selectedSem) return false;
      if (selectedSubject && r.subject_id !== selectedSubject) return false;
      if (selectedCategory && r.category_id !== selectedCategory) return false;
      if (selectedAcademicYear && (r.academic_year ?? '') !== selectedAcademicYear) return false;
      if (selectedFileType && getResourceFileType(r) !== selectedFileType) return false;
      if (tokens.length > 0) {
        const hay = `${r.title} ${r.description} ${r.keywords ?? ''} ${r.subject_code} ${r.subject_name} ${r.semester_label} ${r.academic_year ?? ''} ${r.department_code} ${r.category_name} ${r.uploader_name} ${r.original_filename}`.toLowerCase();
        if (!tokens.every((tok) => hay.includes(tok))) return false;
      }
      return true;
    });

    if (sortBy === 'popular') {
      return [...list].sort((a, b) => b.download_count - a.download_count);
    }
    if (sortBy === 'title') {
      return [...list].sort((a, b) => a.title.localeCompare(b.title));
    }
    return [...list].sort((a, b) => b.created_at.localeCompare(a.created_at));
  }, [
    resources,
    user.department_id,
    searchQuery,
    selectedSem,
    selectedSubject,
    selectedCategory,
    selectedAcademicYear,
    selectedFileType,
    sortBy,
  ]);

  const popularResources = useMemo(
    () => [...resources].sort((a, b) => b.download_count - a.download_count).slice(0, 4),
    [resources]
  );

  const recentResources = useMemo(
    () => [...resources].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5),
    [resources]
  );

  const reqSemesters = visibleSemesters;

  const reqSubjects = useMemo(() => {
    const sId = Number(reqSemId);
    if (!user.department_id || !sId) return [];
    return subjects.filter((s) => s.department_id === user.department_id && s.semester_id === sId);
  }, [subjects, user.department_id, reqSemId]);

  const displayedRequests = useMemo(() => {
    if (!showMineOnly) return requests;
    return requests.filter((r) => r.student_id === user.id);
  }, [requests, showMineOnly, user.id]);

  const handleToggleFav = async (res: AcademicResource) => {
    try {
      if (res.is_favourite) {
        await api.removeFavourite(res.id);
        onNotify(`Removed "${res.title}" from favourites.`);
      } else {
        await api.addFavourite(res.id);
        onNotify(`Saved "${res.title}" to favourites.`);
      }
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update favourite.');
    }
  };

  const handleDownload = async (res: AcademicResource) => {
    try {
      await downloadResourceFile(res);
      onNotify(`Downloaded ${res.original_filename}`);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user.department_id) {
      setReqError('Your account is not assigned to a department. Contact your college administrator.');
      return;
    }
    setReqError(null);
    setReqSubmitting(true);
    try {
      await api.createResourceRequest({
        department_id: user.department_id,
        semester_id: Number(reqSemId),
        subject_id: Number(reqSubjId),
        category_id: Number(reqCatId),
        title: reqTitle.trim(),
        description: reqDesc.trim(),
      });
      setReqTitle('');
      setReqDesc('');
      onNotify('Resource request submitted to your department faculty.');
      onRefresh();
    } catch (err) {
      setReqError(err instanceof Error ? err.message : 'Could not submit request.');
    } finally {
      setReqSubmitting(false);
    }
  };

  const renderResourceRow = (res: AcademicResource) => (
    <div
      key={res.id}
      className="py-4 px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/80 transition-colors border-b border-slate-200 last:border-b-0"
    >
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
          <span className="font-mono font-medium text-[#0F2442]">{res.department_code}</span>
          <span aria-hidden="true">·</span>
          <span>{res.semester_label}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono">{res.subject_code}</span>
          <span aria-hidden="true">·</span>
          <span>{res.category_name}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono font-semibold text-[#1565C0]">{getResourceFileType(res)}</span>
          {res.academic_year && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{res.academic_year}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span className="font-mono">v{res.version}</span>
        </div>
        <button
          type="button"
          onClick={() => onPreviewResource(res)}
          className="text-left text-sm font-semibold text-slate-900 hover:text-[#1D4ED8] transition-colors cursor-pointer"
        >
          {res.title}
        </button>
        <p className="text-xs text-slate-600 line-clamp-1 max-w-2xl">{res.description}</p>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 pt-0.5">
          <span>{res.uploader_name}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{formatBytes(res.file_size)}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{res.download_count} downloads</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{formatDate(res.created_at)}</span>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => handleToggleFav(res)}
          aria-label={res.is_favourite ? 'Remove from favourites' : 'Save to favourites'}
          className={`h-9 w-9 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
            res.is_favourite
              ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
              : 'border-slate-200 bg-white text-slate-500 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <Bookmark className={`w-4 h-4 ${res.is_favourite ? 'fill-current' : ''}`} />
        </button>
        <button
          type="button"
          onClick={() => onPreviewResource(res)}
          className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5" />
          <span>Preview</span>
        </button>
        <button
          type="button"
          onClick={() => handleDownload(res)}
          className="h-9 px-3.5 rounded-lg bg-[#0F2442] hover:bg-[#17335C] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Download</span>
        </button>
      </div>
    </div>
  );

  // =========================================================================
  // 1. STUDENT DASHBOARD
  // =========================================================================
  if (section === 'dashboard') {
    const myRequestsCount = requests.filter((r) => r.student_id === user.id).length;

    return (
      <div className="space-y-8">
        {/* Welcome Header & Instant Search */}
        <section className="bg-white border border-slate-200 border-t-2 border-t-[#E5A812] rounded-xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <p className="text-xs font-bold tracking-wide text-[#9A6800]">
              {user.college_name || 'SARADHA GANGADHARAN COLLEGE'} · CAMPUS RESOURCE HUB
            </p>
            <h1 className="text-2xl font-bold text-[#0B2A63]">Welcome back, {user.full_name}</h1>
            <p className="text-sm text-slate-600 max-w-xl">
              {user.department_name ? `${user.department_name}` : 'Student Academic Portal'}
              {user.semester_label ? ` · ${user.semester_label}` : ''} — Search approved lecture notes, previous year
              question papers, and lab manuals verified by your faculty.
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              onNavigate('library');
            }}
            className="w-full lg:w-96 flex items-center gap-2"
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search subject, code, or topic..."
                className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1565C0] focus:ring-2 focus:ring-[#DBEAFE] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="h-11 px-4 rounded-lg bg-[#0B2A63] hover:bg-[#103A84] text-white text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              Search
            </button>
          </form>
        </section>

        {/* 4-Column KPI Summary Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Department Materials</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-[#0F2442] mt-1">{resources.length}</p>
            <p className="text-xs text-slate-500 mt-1 truncate">
              {user.department_name ?? 'Assigned department only'}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Saved Favourites</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-[#0F2442] mt-1">{favourites.length}</p>
            <button
              type="button"
              onClick={() => onNavigate('favourites')}
              className="text-xs font-medium text-[#1D4ED8] hover:underline mt-1 cursor-pointer"
            >
              View saved list
            </button>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Recently Accessed</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-[#0F2442] mt-1">{recentDownloads.length}</p>
            <p className="text-xs text-slate-500 mt-1">Downloaded this term</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">My Requests</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-[#0F2442] mt-1">{myRequestsCount}</p>
            <button
              type="button"
              onClick={() => onNavigate('requests')}
              className="text-xs font-medium text-[#1D4ED8] hover:underline mt-1 cursor-pointer"
            >
              Request material
            </button>
          </div>
        </section>

        {/* Registered Department Semester Quick Grid */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#0F2442]">
                {ownDept ? `${ownDept.name} — Browse by Semester` : 'My Department Semesters'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Access is strictly scoped to approved academic resources for your registered department.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedSem('');
                setSelectedSubject('');
                onNavigate('library');
              }}
              className="text-xs font-semibold text-[#1D4ED8] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Open department library</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {visibleSemesters.map((sem) => {
              const semSubjects = subjects.filter((sub) => sub.semester_id === sem.id);
              const semResourcesCount = resources.filter((r) => r.semester_id === sem.id).length;
              const isCurrent = user.semester_id === sem.id;
              return (
                <button
                  key={sem.id}
                  type="button"
                  onClick={() => {
                    setSelectedSem(sem.id);
                    setSelectedSubject('');
                    onNavigate('library');
                  }}
                  className={`text-left bg-white border rounded-xl p-4 transition-colors cursor-pointer group ${
                    isCurrent
                      ? 'border-[#1565C0] ring-1 ring-[#1565C0]/20'
                      : 'border-slate-200 hover:border-[#1565C0]'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="font-mono font-semibold text-[#0B2A63]">
                      {ownDept?.code ?? 'DEPT'}
                    </span>
                    <span className="font-mono tabular-nums">{semResourcesCount} files</span>
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900 group-hover:text-[#1565C0] mt-1.5">
                    {sem.label}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {semSubjects.length} {semSubjects.length === 1 ? 'subject' : 'subjects'}
                    {isCurrent ? ' · Current' : ''}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Recently Added + Popular Split */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0F2442]">Recently Added Materials</h2>
              <button
                type="button"
                onClick={() => onNavigate('library')}
                className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
              >
                View all
              </button>
            </div>
            <div>
              {recentResources.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">No approved materials published yet.</div>
              ) : (
                recentResources.map(renderResourceRow)
              )}
            </div>
          </section>

          <section className="lg:col-span-4 space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h2 className="text-sm font-bold text-[#0F2442]">Popular Resources</h2>
              </div>
              <div className="divide-y divide-slate-200">
                {popularResources.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => onPreviewResource(r)}
                    className="w-full text-left px-5 py-3.5 hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <p className="text-xs text-slate-500">
                      <span className="font-mono font-medium text-[#0F2442]">{r.subject_code}</span> · {r.category_name}
                    </p>
                    <p className="text-sm font-medium text-slate-900 mt-0.5 line-clamp-1">{r.title}</p>
                    <p className="text-xs font-mono tabular-nums text-slate-500 mt-1">
                      {r.download_count} downloads
                    </p>
                  </button>
                ))}
              </div>
            </div>

            {recentDownloads.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200">
                  <h2 className="text-sm font-bold text-[#0F2442]">Recently Downloaded</h2>
                </div>
                <div className="divide-y divide-slate-200">
                  {recentDownloads.slice(0, 4).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onPreviewResource(item.resource)}
                      className="w-full text-left px-5 py-3 hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <p className="text-sm font-medium text-slate-900 line-clamp-1">{item.resource.title}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {item.resource.subject_code} · Accessed {formatDate(item.downloaded_at)}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 2. STUDENT RESOURCE LIBRARY (Locked to Registered Department)
  // =========================================================================
  if (section === 'library') {
    const activeSemObj = visibleSemesters.find((s) => s.id === selectedSem);
    const activeSubjObj = subjects.find((s) => s.id === selectedSubject);

    return (
      <div className="space-y-6">
        {/* Hierarchical Breadcrumb Path */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F2442]">Department Resource Library</h1>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 mt-1">
              <button
                type="button"
                onClick={() => {
                  setSelectedSem('');
                  setSelectedSubject('');
                }}
                className="font-semibold text-[#0B2A63] hover:text-[#1D4ED8] inline-flex items-center gap-1 cursor-pointer"
              >
                <Lock className="w-3 h-3 text-[#9A6800]" />
                <span>{user.department_name ?? 'My Department'}</span>
              </button>
              {activeSemObj && (
                <>
                  <span>/</span>
                  <button
                    type="button"
                    onClick={() => setSelectedSubject('')}
                    className="hover:text-[#1D4ED8] cursor-pointer"
                  >
                    {activeSemObj.label}
                  </button>
                </>
              )}
              {activeSubjObj && (
                <>
                  <span>/</span>
                  <span className="font-medium text-[#0F2442]">
                    {activeSubjObj.code} {activeSubjObj.name}
                  </span>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('requests')}
            className="h-10 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Request Missing Material</span>
          </button>
        </div>

        {/* Advanced Filter & Search Bar (Strictly within Registered Department) */}
        <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3.5">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-6 relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Search ${ownDept?.code ?? 'department'} by title, subject name, code, keywords, or faculty...`}
                className="w-full h-10 pl-10 pr-3 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#DBEAFE] focus:outline-none"
              />
            </div>

            <div className="md:col-span-3">
              <select
                aria-label="Filter by semester"
                value={selectedSem}
                onChange={(e) => {
                  const val = e.target.value ? Number(e.target.value) : '';
                  setSelectedSem(val);
                  setSelectedSubject('');
                }}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
              >
                <option value="">All Semesters</option>
                {visibleSemesters.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <select
                aria-label="Filter by subject"
                value={selectedSubject}
                onChange={(e) => setSelectedSubject(e.target.value ? Number(e.target.value) : '')}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
              >
                <option value="">All Department Subjects</option>
                {visibleSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <select
                aria-label="Filter by academic year"
                value={selectedAcademicYear}
                onChange={(e) => setSelectedAcademicYear(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
              >
                <option value="">All Academic Years</option>
                {availableAcademicYears.map((yr) => (
                  <option key={yr} value={yr}>
                    Academic Year {yr}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <select
                aria-label="Filter by file type"
                value={selectedFileType}
                onChange={(e) => setSelectedFileType(e.target.value as '' | 'PDF' | 'PPT' | 'PPTX')}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
              >
                <option value="">All File Types (PDF, PPT, PPTX)</option>
                <option value="PDF">PDF Documents (.pdf)</option>
                <option value="PPTX">PowerPoint (.pptx)</option>
                <option value="PPT">PowerPoint 97-2003 (.ppt)</option>
              </select>
            </div>

            <div>
              <select
                aria-label="Sort resources"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'recent' | 'popular' | 'title')}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
              >
                <option value="recent">Sort: Newest First</option>
                <option value="popular">Sort: Most Downloaded</option>
                <option value="title">Sort: Title (A-Z)</option>
              </select>
            </div>
          </div>

          {/* Interactive Category Filter Buttons */}
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setSelectedCategory('')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                selectedCategory === ''
                  ? 'bg-[#0F2442] text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              All Categories
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  selectedCategory === cat.id
                    ? 'bg-[#0F2442] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>
        </section>

        {/* Results List */}
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span className="font-mono tabular-nums">
              Showing {filteredResources.length} approved {filteredResources.length === 1 ? 'document' : 'documents'} in{' '}
              {ownDept?.name ?? 'your department'}
            </span>
            {(selectedSem ||
              selectedSubject ||
              selectedCategory ||
              selectedAcademicYear ||
              selectedFileType ||
              searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedSem('');
                  setSelectedSubject('');
                  setSelectedCategory('');
                  setSelectedAcademicYear('');
                  setSelectedFileType('');
                  setSearchQuery('');
                }}
                className="font-medium text-[#1D4ED8] hover:underline cursor-pointer"
              >
                Reset all filters
              </button>
            )}
          </div>

          {filteredResources.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <FolderOpen className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-900">
                  No matching approved resources found in {ownDept?.name ?? 'your department'}
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Try adjusting your search keywords, semester, academic year, file type, or category filter — or submit
                  a request so your department faculty can upload the missing material.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {(selectedSem ||
                  selectedSubject ||
                  selectedCategory ||
                  selectedAcademicYear ||
                  selectedFileType ||
                  searchQuery) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSem('');
                      setSelectedSubject('');
                      setSelectedCategory('');
                      setSelectedAcademicYear('');
                      setSelectedFileType('');
                      setSearchQuery('');
                    }}
                    className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium cursor-pointer"
                  >
                    Clear Filters
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate('requests')}
                  className="px-4 py-2 rounded-lg bg-[#0F2442] hover:bg-[#17335C] text-white text-xs font-medium cursor-pointer"
                >
                  Submit a Resource Request
                </button>
              </div>
            </div>
          ) : (
            <div>{filteredResources.map(renderResourceRow)}</div>
          )}
        </section>
      </div>
    );
  }

  // =========================================================================
  // 3. FAVOURITE RESOURCES
  // =========================================================================
  if (section === 'favourites') {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-[#0F2442]">Saved Favourites</h1>
            <p className="text-sm text-slate-600 mt-1">
              Quick access to study notes, question papers, and manuals you bookmarked for revision.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('library')}
            className="h-10 px-4 rounded-lg bg-[#0F2442] hover:bg-[#17335C] text-white text-sm font-medium whitespace-nowrap cursor-pointer"
          >
            Browse Library
          </button>
        </div>

        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {favourites.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <Bookmark className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-900">No saved resources yet</p>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  Use the bookmark icon next to any document in the Resource Library to keep it pinned here.
                </p>
              </div>
            </div>
          ) : (
            <div>{favourites.map(renderResourceRow)}</div>
          )}
        </section>
      </div>
    );
  }

  // =========================================================================
  // 4. RESOURCE REQUESTS (Submit & Track)
  // =========================================================================
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0F2442]">Resource Requests</h1>
        <p className="text-sm text-slate-600 mt-1">
          Cannot find a question paper, lecture note, or lab manual? Request it directly from your department faculty.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Request Form */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-bold text-[#0F2442]">Submit a New Request</h2>

          {reqError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{reqError}</div>
          )}

          <form onSubmit={handleSubmitRequest} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="flex items-center gap-1 text-xs font-medium text-slate-700 mb-1">
                  <span>Department</span>
                  <Lock className="w-3 h-3 text-slate-400" />
                </label>
                <div className="h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-700 flex items-center truncate">
                  {user.department_name ?? 'Not assigned'}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Semester</label>
                <select
                  required
                  value={reqSemId}
                  disabled={!user.department_id}
                  onChange={(e) => {
                    setReqSemId(e.target.value);
                    setReqSubjId('');
                  }}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm disabled:bg-slate-50 focus:border-[#1D4ED8] focus:outline-none"
                >
                  <option value="">Select semester</option>
                  {reqSemesters.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Subject</label>
                <select
                  required
                  value={reqSubjId}
                  disabled={!reqSemId}
                  onChange={(e) => setReqSubjId(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm disabled:bg-slate-50 focus:border-[#1D4ED8] focus:outline-none"
                >
                  <option value="">Select subject</option>
                  {reqSubjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} — {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                <select
                  required
                  value={reqCatId}
                  onChange={(e) => setReqCatId(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm focus:border-[#1D4ED8] focus:outline-none"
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

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Requested Material Title</label>
              <input
                type="text"
                required
                minLength={4}
                value={reqTitle}
                onChange={(e) => setReqTitle(e.target.value)}
                placeholder="e.g. DBMS 2024 End-Semester Question Paper"
                className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Details & Topics Needed</label>
              <textarea
                rows={4}
                required
                minLength={10}
                value={reqDesc}
                onChange={(e) => setReqDesc(e.target.value)}
                placeholder="Specify exam year, unit numbers, or lab experiment details..."
                className="w-full p-3 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={reqSubmitting}
              className="w-full h-10 px-4 rounded-lg bg-[#0F2442] hover:bg-[#17335C] disabled:opacity-60 text-white text-sm font-medium cursor-pointer"
            >
              {reqSubmitting ? 'Submitting...' : 'Submit Request'}
            </button>
          </form>
        </section>

        {/* Request Tracker */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <h2 className="text-sm font-bold text-[#0F2442]">Request Tracker</h2>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setShowMineOnly(true)}
                className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  showMineOnly ? 'bg-white text-[#0F2442] shadow-xs' : 'text-slate-600'
                }`}
              >
                My Requests
              </button>
              <button
                type="button"
                onClick={() => setShowMineOnly(false)}
                className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  !showMineOnly ? 'bg-white text-[#0F2442] shadow-xs' : 'text-slate-600'
                }`}
              >
                Department Requests
              </button>
            </div>
          </div>

          {displayedRequests.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <FileText className="w-7 h-7 text-slate-400 mx-auto" />
              <p className="text-sm font-semibold text-slate-900">No resource requests found</p>
              <p className="text-xs text-slate-500">Use the form on the left to request missing study materials.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {displayedRequests.map((req) => (
                <div key={req.id} className="p-5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                      <span className="font-mono font-medium text-[#0F2442]">{req.subject_code}</span>
                      <span>·</span>
                      <span>{req.department_code}</span>
                      <span>·</span>
                      <span>{req.category_name}</span>
                      <span>·</span>
                      <span className="font-mono tabular-nums">{formatDate(req.created_at)}</span>
                    </div>
                    <span
                      className={`text-xs font-semibold inline-flex items-center gap-1 ${
                        req.status === 'COMPLETED'
                          ? 'text-emerald-700'
                          : req.status === 'IN_PROGRESS'
                          ? 'text-[#1D4ED8]'
                          : req.status === 'REJECTED'
                          ? 'text-red-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {req.status === 'COMPLETED' ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <Clock className="w-3.5 h-3.5" />
                      )}
                      {req.status.replace('_', ' ')}
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900">{req.title}</h3>
                  <p className="text-xs text-slate-600 leading-relaxed">{req.description}</p>
                  {req.staff_note && (
                    <div className="pt-2 text-xs text-slate-700">
                      <span className="font-semibold text-[#0F2442]">Faculty / Admin Note: </span>
                      {req.staff_note}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
