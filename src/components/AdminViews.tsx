import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Eye,
  Archive,
  Plus,
  Trash2,
  UserPlus,
  Search,
  AlertCircle,
  Pencil,
  Power,
  Layers,
  List,
  X,
  History,
  Megaphone,
  MailCheck,
  BarChart3,
} from 'lucide-react';
import type {
  AcademicResource,
  AdminStats,
  ApprovalHistoryItem,
  AuditLogItem,
  Department,
  FacultyDepartmentApprovalStatus,
  FacultyDepartmentAssignment,
  ProgrammeLevel,
  RequestStatus,
  ResourceCategory,
  ResourceRequest,
  ResourceStatus,
  ResourceVersionItem,
  Semester,
  Subject,
  UserProfile,
  UserRole,
} from '../types.ts';
import {
  api,
  fetchResourceVersionPreviewBlobUrl,
  formatBytes,
  formatDate,
  formatDateTime,
} from '../lib/api.ts';
import { AdminAnalyticsView } from './AdminAnalyticsView.tsx';
import { AdminBackupsView } from './AdminBackupsView.tsx';

export type AdminSection =
  | 'dashboard'
  | 'approvals'
  | 'faculty-departments'
  | 'resources'
  | 'analytics'
  | 'structure'
  | 'users'
  | 'backups'
  | 'history'
  | 'requests'
  | 'notifications'
  | 'profile';

interface AdminViewsProps {
  section: AdminSection;
  currentUser: UserProfile;
  stats: AdminStats | null;
  departments: Department[];
  semesters: Semester[];
  subjects: Subject[];
  categories: ResourceCategory[];
  allResources: AcademicResource[];
  pendingResources: AcademicResource[];
  pendingVersions: ResourceVersionItem[];
  users: UserProfile[];
  facultyAssignments: FacultyDepartmentAssignment[];
  approvalHistory: ApprovalHistoryItem[];
  auditLogs: AuditLogItem[];
  requests: ResourceRequest[];
  onNavigate: (section: AdminSection) => void;
  onPreviewResource: (res: AcademicResource) => void;
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}

export function AdminViews({
  section,
  currentUser,
  stats,
  departments,
  semesters,
  subjects,
  categories,
  allResources,
  pendingResources,
  pendingVersions,
  users,
  facultyAssignments,
  approvalHistory,
  auditLogs,
  requests,
  onNavigate,
  onPreviewResource,
  onRefresh,
  onNotify,
}: AdminViewsProps) {
  // Pending approvals quick reject input state
  const [rejectingId, setRejectingId] = useState<number | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [reviewBusyId, setReviewBusyId] = useState<number | null>(null);

  // Pending version approvals & version history viewer state
  const [versionRejectingId, setVersionRejectingId] = useState<number | null>(null);
  const [versionRejectReason, setVersionRejectReason] = useState('');
  const [versionBusyId, setVersionBusyId] = useState<number | null>(null);
  const [versionHistoryResource, setVersionHistoryResource] = useState<AcademicResource | null>(null);
  const [versionHistoryItems, setVersionHistoryItems] = useState<ResourceVersionItem[]>([]);
  const [versionHistoryLoading, setVersionHistoryLoading] = useState(false);
  const [versionPreviewUrl, setVersionPreviewUrl] = useState<string | null>(null);
  const [versionPreviewLabel, setVersionPreviewLabel] = useState<string | null>(null);

  // Official Announcement Composer state
  const [annTitle, setAnnTitle] = useState('');
  const [annMessage, setAnnMessage] = useState('');
  const [annTargetRole, setAnnTargetRole] = useState<'ALL' | 'STUDENT' | 'FACULTY'>('ALL');
  const [annDeptId, setAnnDeptId] = useState('');
  const [annSending, setAnnSending] = useState(false);
  const [annError, setAnnError] = useState<string | null>(null);

  // User email verify action state
  const [verifyingUserId, setVerifyingUserId] = useState<number | null>(null);

  // Faculty department assignment review state
  const [facAssignStatusFilter, setFacAssignStatusFilter] = useState<'ALL' | FacultyDepartmentApprovalStatus>('ALL');
  const [facAssignFacultyId, setFacAssignFacultyId] = useState<string>('');
  const [facAssignDeptId, setFacAssignDeptId] = useState<string>('');
  const [facAssignBusyId, setFacAssignBusyId] = useState<number | null>(null);
  const [facAssignAddBusy, setFacAssignAddBusy] = useState(false);
  const [facAssignError, setFacAssignError] = useState<string | null>(null);

  // All resources filter state
  const [resSearch, setResSearch] = useState('');
  const [resStatus, setResStatus] = useState<'ALL' | ResourceStatus>('ALL');
  const [resDeptFilter, setResDeptFilter] = useState<string>('');

  // Academic structure sub-tab & forms
  const [structTab, setStructTab] = useState<'departments' | 'semesters' | 'subjects' | 'categories'>('departments');
  const [structError, setStructError] = useState<string | null>(null);

  const [deptName, setDeptName] = useState('');
  const [deptCode, setDeptCode] = useState('');
  const [deptLevel, setDeptLevel] = useState<ProgrammeLevel>('UG');
  const [deptDurationYears, setDeptDurationYears] = useState('4');
  const [deptTotalSemesters, setDeptTotalSemesters] = useState('8');
  const [deptDesc, setDeptDesc] = useState('');

  // Programme edit modal state
  const [editingProg, setEditingProg] = useState<Department | null>(null);
  const [editProgName, setEditProgName] = useState('');
  const [editProgCode, setEditProgCode] = useState('');
  const [editProgLevel, setEditProgLevel] = useState<ProgrammeLevel>('UG');
  const [editProgDuration, setEditProgDuration] = useState('4');
  const [editProgSemesters, setEditProgSemesters] = useState('8');
  const [editProgDesc, setEditProgDesc] = useState('');
  const [editProgBusy, setEditProgBusy] = useState(false);

  const [semDeptId, setSemDeptId] = useState<string>(departments[0] ? String(departments[0].id) : '');
  const [semNumber, setSemNumber] = useState('1');
  const [semLabel, setSemLabel] = useState('');

  const [subjDeptId, setSubjDeptId] = useState<string>(departments[0] ? String(departments[0].id) : '');
  const [subjSemId, setSubjSemId] = useState<string>('');
  const [subjCode, setSubjCode] = useState('');
  const [subjName, setSubjName] = useState('');
  const [subjCredits, setSubjCredits] = useState('4');

  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');

  // User management state
  const [userRoleFilter, setUserRoleFilter] = useState<'ALL' | UserRole>('ALL');
  const [userSearch, setUserSearch] = useState('');
  const [userProgFilter, setUserProgFilter] = useState<string>('');
  const [userSemFilter, setUserSemFilter] = useState<string>('');
  const [userViewMode, setUserViewMode] = useState<'table' | 'grouped'>('table');
  const [selectedUserDetail, setSelectedUserDetail] = useState<UserProfile | null>(null);
  const [assignDeptUser, setAssignDeptUser] = useState<UserProfile | null>(null);
  const [assignDeptId, setAssignDeptId] = useState<string>('');
  const [assignSemId, setAssignSemId] = useState<string>('');
  const [assignFacultyDeptIds, setAssignFacultyDeptIds] = useState<number[]>([]);
  const [assignDeptBusy, setAssignDeptBusy] = useState(false);
  const [assignDeptError, setAssignDeptError] = useState<string | null>(null);

  const [showAddUser, setShowAddUser] = useState(false);
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserRole, setNewUserRole] = useState<UserRole>('FACULTY');
  const [newUserDept, setNewUserDept] = useState<string>('');
  const [newUserFacultyDeptIds, setNewUserFacultyDeptIds] = useState<number[]>([]);
  const [newUserSem, setNewUserSem] = useState<string>('');
  const [newUserRoll, setNewUserRoll] = useState('');
  const [userError, setUserError] = useState<string | null>(null);

  // Requests update state
  const [reqStatusDrafts, setReqStatusDrafts] = useState<Record<number, RequestStatus>>({});
  const [reqNoteDrafts, setReqNoteDrafts] = useState<Record<number, string>>({});

  // SMTP Diagnostics & Test Email state (Admin-only)
  const [smtpVerifying, setSmtpVerifying] = useState(false);
  const [smtpVerifyStatus, setSmtpVerifyStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [smtpTestRecipient, setSmtpTestRecipient] = useState('');
  const [smtpTestSending, setSmtpTestSending] = useState(false);
  const [smtpTestStatus, setSmtpTestStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const subjFormSemesters = useMemo(() => {
    const dId = Number(subjDeptId);
    if (!dId) return [];
    return semesters.filter((s) => s.department_id === dId).sort((a, b) => a.number - b.number);
  }, [semesters, subjDeptId]);

  const newUserFormSemesters = useMemo(() => {
    const dId = Number(newUserDept);
    if (!dId) return [];
    return semesters.filter((s) => s.department_id === dId).sort((a, b) => a.number - b.number);
  }, [semesters, newUserDept]);

  const userFilterSemesters = useMemo(() => {
    const dId = Number(userProgFilter);
    if (!dId) return [];
    return semesters.filter((s) => s.department_id === dId).sort((a, b) => a.number - b.number);
  }, [semesters, userProgFilter]);

  const assignDeptSemesters = useMemo(() => {
    const dId = Number(assignDeptId);
    if (!dId) return [];
    return semesters.filter((s) => s.department_id === dId).sort((a, b) => a.number - b.number);
  }, [semesters, assignDeptId]);

  const filteredResources = useMemo(() => {
    const q = resSearch.trim().toLowerCase();
    return allResources.filter((r) => {
      if (resStatus !== 'ALL' && r.status !== resStatus) return false;
      if (resDeptFilter && String(r.department_id) !== resDeptFilter) return false;
      if (q) {
        const hay = `${r.title} ${r.subject_code} ${r.department_code} ${r.department_name} ${r.uploader_name} ${r.category_name}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allResources, resSearch, resStatus, resDeptFilter]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (userRoleFilter !== 'ALL' && u.role !== userRoleFilter) return false;
      if (userProgFilter) {
        const filterNum = Number(userProgFilter);
        const matchesPrimary = u.department_id === filterNum;
        const matchesAuthorised =
          u.role === 'FACULTY' && Array.isArray(u.authorised_department_ids)
            ? u.authorised_department_ids.includes(filterNum)
            : false;
        if (!matchesPrimary && !matchesAuthorised) return false;
      }
      if (userSemFilter && String(u.semester_id ?? '') !== userSemFilter) return false;
      if (q) {
        const hay = `${u.full_name} ${u.enrollment_no ?? ''} ${u.email} ${u.department_name ?? ''} ${(u.authorised_department_names ?? []).join(' ')} ${u.semester_label ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [users, userRoleFilter, userProgFilter, userSemFilter, userSearch]);

  const groupedStudents = useMemo(() => {
    const studentList = filteredUsers.filter((u) => u.role === 'STUDENT');
    const byProg = new Map<
      string,
      {
        programmeName: string;
        semesters: Map<string, UserProfile[]>;
      }
    >();

    for (const s of studentList) {
      const deptKey = s.department_name || 'Unassigned Department';
      const semKey = s.semester_label || 'Unassigned Semester';
      let deptGroup = byProg.get(deptKey);
      if (!deptGroup) {
        deptGroup = { programmeName: deptKey, semesters: new Map() };
        byProg.set(deptKey, deptGroup);
      }
      const list = deptGroup.semesters.get(semKey) ?? [];
      list.push(s);
      deptGroup.semesters.set(semKey, list);
    }

    return Array.from(byProg.values())
      .sort((a, b) => a.programmeName.localeCompare(b.programmeName))
      .map((pg) => ({
        departmentName: pg.programmeName,
        total: Array.from(pg.semesters.values()).reduce((sum, arr) => sum + arr.length, 0),
        semesterGroups: Array.from(pg.semesters.entries())
          .sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))
          .map(([semesterLabel, students]) => ({
            semesterLabel,
            students: students.slice().sort((a, b) => a.full_name.localeCompare(b.full_name)),
          })),
      }));
  }, [filteredUsers]);

  const facultyUsers = useMemo(
    () => users.filter((u) => u.role === 'FACULTY').sort((a, b) => a.full_name.localeCompare(b.full_name)),
    [users]
  );

  const pendingFacultyAssignmentsCount = useMemo(
    () => facultyAssignments.filter((a) => a.approval_status === 'PENDING').length,
    [facultyAssignments]
  );

  const filteredFacultyAssignments = useMemo(() => {
    if (facAssignStatusFilter === 'ALL') return facultyAssignments;
    return facultyAssignments.filter((a) => a.approval_status === facAssignStatusFilter);
  }, [facultyAssignments, facAssignStatusFilter]);

  const handleReviewFacultyAssignment = async (
    assignment: FacultyDepartmentAssignment,
    nextStatus: 'APPROVED' | 'REJECTED'
  ) => {
    setFacAssignBusyId(assignment.assignment_id);
    setFacAssignError(null);
    try {
      await api.reviewAdminFacultyAssignment(assignment.assignment_id, nextStatus);
      onNotify(
        `${nextStatus === 'APPROVED' ? 'Approved' : 'Rejected'} ${assignment.faculty_name} for ${assignment.department_name}.`
      );
      onRefresh();
    } catch (err) {
      setFacAssignError(err instanceof Error ? err.message : 'Unable to update department assignment.');
    } finally {
      setFacAssignBusyId(null);
    }
  };

  const handleRemoveFacultyAssignment = async (assignment: FacultyDepartmentAssignment) => {
    setFacAssignBusyId(assignment.assignment_id);
    setFacAssignError(null);
    try {
      await api.deleteAdminFacultyAssignment(assignment.assignment_id);
      onNotify(`Removed ${assignment.department_name} assignment from ${assignment.faculty_name}.`);
      onRefresh();
    } catch (err) {
      setFacAssignError(err instanceof Error ? err.message : 'Unable to remove department assignment.');
    } finally {
      setFacAssignBusyId(null);
    }
  };

  const handleAddFacultyAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!facAssignFacultyId || !facAssignDeptId) return;
    setFacAssignAddBusy(true);
    setFacAssignError(null);
    try {
      await api.addAdminFacultyAssignment({
        faculty_id: Number(facAssignFacultyId),
        department_id: Number(facAssignDeptId),
      });
      setFacAssignDeptId('');
      onNotify('Department assigned and approved for faculty member.');
      onRefresh();
    } catch (err) {
      setFacAssignError(err instanceof Error ? err.message : 'Unable to add department assignment.');
    } finally {
      setFacAssignAddBusy(false);
    }
  };

  const handleQuickApprove = async (res: AcademicResource) => {
    setReviewBusyId(res.id);
    try {
      await api.approveResource(res.id, 'Approved and published to student library.');
      onNotify(`Approved "${res.title}".`);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Approval failed.');
    } finally {
      setReviewBusyId(null);
    }
  };

  const handleQuickReject = async (res: AcademicResource) => {
    if (rejectReason.trim().length < 5) {
      onNotify('Enter at least 5 characters explaining the rejection reason.');
      return;
    }
    setReviewBusyId(res.id);
    try {
      await api.rejectResource(res.id, rejectReason.trim());
      setRejectingId(null);
      setRejectReason('');
      onNotify(`Rejected "${res.title}".`);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Rejection failed.');
    } finally {
      setReviewBusyId(null);
    }
  };

  const handleArchive = async (res: AcademicResource) => {
    setReviewBusyId(res.id);
    try {
      await api.archiveResource(res.id, 'Archived by administrator.');
      onNotify(`Archived "${res.title}".`);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Archive failed.');
    } finally {
      setReviewBusyId(null);
    }
  };

  const handleApproveVersion = async (v: ResourceVersionItem) => {
    setVersionBusyId(v.id);
    try {
      await api.approveResourceVersion(v.id, 'Approved updated resource version for publication.');
      onNotify(`Published version v${v.version_number} of "${v.title}".`);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Version approval failed.');
    } finally {
      setVersionBusyId(null);
    }
  };

  const handleRejectVersion = async (v: ResourceVersionItem) => {
    if (versionRejectReason.trim().length < 5) {
      onNotify('Enter at least 5 characters explaining why this version is rejected.');
      return;
    }
    setVersionBusyId(v.id);
    try {
      await api.rejectResourceVersion(v.id, versionRejectReason.trim());
      setVersionRejectingId(null);
      setVersionRejectReason('');
      onNotify(`Rejected version v${v.version_number} of "${v.title}".`);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Version rejection failed.');
    } finally {
      setVersionBusyId(null);
    }
  };

  const closeVersionViewer = () => {
    if (versionPreviewUrl) URL.revokeObjectURL(versionPreviewUrl);
    setVersionPreviewUrl(null);
    setVersionPreviewLabel(null);
    setVersionHistoryResource(null);
    setVersionHistoryItems([]);
  };

  const handleOpenResourceVersions = async (res: AcademicResource) => {
    if (versionPreviewUrl) URL.revokeObjectURL(versionPreviewUrl);
    setVersionPreviewUrl(null);
    setVersionPreviewLabel(null);
    setVersionHistoryResource(res);
    setVersionHistoryLoading(true);
    try {
      const data = await api.getResourceVersions(res.id);
      setVersionHistoryItems(data.versions);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load version history.');
    } finally {
      setVersionHistoryLoading(false);
    }
  };

  const handlePreviewVersionPdf = async (resourceId: number, v: ResourceVersionItem) => {
    if (versionPreviewUrl) URL.revokeObjectURL(versionPreviewUrl);
    setVersionPreviewUrl(null);
    try {
      const url = await fetchResourceVersionPreviewBlobUrl(resourceId, v.id);
      setVersionPreviewUrl(url);
      setVersionPreviewLabel(`v${v.version_number} · ${v.original_filename}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to preview this version PDF.');
    }
  };

  const handleAdminVerifyEmail = async (target: UserProfile) => {
    setVerifyingUserId(target.id);
    try {
      await api.adminVerifyUserEmail(target.id);
      onNotify(`Verified email for ${target.full_name} (${target.email}).`);
      if (selectedUserDetail && selectedUserDetail.id === target.id) {
        setSelectedUserDetail({ ...selectedUserDetail, email_verified: true });
      }
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to verify user email.');
    } finally {
      setVerifyingUserId(null);
    }
  };

  const handleSendAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    setAnnError(null);
    setAnnSending(true);
    try {
      const res = await api.sendAdminAnnouncement({
        title: annTitle.trim(),
        message: annMessage.trim(),
        audience: annDeptId ? 'DEPARTMENT' : annTargetRole,
        department_id: annDeptId ? Number(annDeptId) : null,
      });
      setAnnTitle('');
      setAnnMessage('');
      setAnnDeptId('');
      onNotify(`Announcement sent to ${res.recipient_count} recipient(s).`);
      onRefresh();
    } catch (err) {
      setAnnError(err instanceof Error ? err.message : 'Failed to broadcast announcement.');
    } finally {
      setAnnSending(false);
    }
  };

  const handleVerifySmtp = async () => {
    setSmtpVerifying(true);
    setSmtpVerifyStatus(null);
    try {
      const res = await api.verifyAdminSmtp();
      setSmtpVerifyStatus({
        ok: true,
        message: `Connected successfully to ${res.host}:${res.port} (${res.secure ? 'TLS/SSL' : 'STARTTLS'}${res.from_configured ? ', sender configured' : ''}).`,
      });
      onRefresh();
    } catch (err) {
      setSmtpVerifyStatus({
        ok: false,
        message: err instanceof Error ? err.message : 'SMTP connection verification failed.',
      });
    } finally {
      setSmtpVerifying(false);
    }
  };

  const handleSendTestEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!smtpTestRecipient.trim()) return;
    setSmtpTestSending(true);
    setSmtpTestStatus(null);
    try {
      const res = await api.sendAdminTestEmail(smtpTestRecipient.trim());
      setSmtpTestStatus({
        ok: true,
        message: res.message,
      });
      onNotify(res.message);
      onRefresh();
    } catch (err) {
      setSmtpTestStatus({
        ok: false,
        message: err instanceof Error ? err.message : 'Failed to send test email.',
      });
    } finally {
      setSmtpTestSending(false);
    }
  };

  const handleCreateDept = async (e: React.FormEvent) => {
    e.preventDefault();
    setStructError(null);
    const totalSems = Number(deptTotalSemesters) || (deptLevel === 'PG' ? 4 : 8);
    const durationYrs = Number(deptDurationYears) || Math.max(1, Math.ceil(totalSems / 2));
    try {
      await api.createDepartment({
        name: deptName.trim(),
        code: deptCode.trim().toUpperCase(),
        level: deptLevel,
        duration_years: durationYrs,
        total_semesters: totalSems,
        description: deptDesc.trim(),
        auto_create_semesters: true,
      });
      setDeptName('');
      setDeptCode('');
      setDeptDesc('');
      onNotify(`Department created with Semesters 1–${totalSems} initialised.`);
      onRefresh();
    } catch (err) {
      setStructError(err instanceof Error ? err.message : 'Could not create department.');
    }
  };

  const openEditDepartment = (dept: Department) => {
    setEditingProg(dept);
    setEditProgName(dept.name);
    setEditProgCode(dept.code);
    setEditProgLevel(dept.level ?? 'UG');
    setEditProgDuration(String(dept.duration_years ?? 4));
    setEditProgSemesters(String(dept.total_semesters ?? dept.semester_count ?? 8));
    setEditProgDesc(dept.description ?? '');
    setStructError(null);
  };

  const handleSaveEditDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProg) return;
    setEditProgBusy(true);
    setStructError(null);
    try {
      await api.updateDepartment(editingProg.id, {
        name: editProgName.trim(),
        code: editProgCode.trim().toUpperCase(),
        level: editProgLevel,
        duration_years: Number(editProgDuration) || 4,
        total_semesters: Number(editProgSemesters) || 8,
        description: editProgDesc.trim(),
      });
      onNotify(`Updated department "${editProgName.trim()}".`);
      setEditingProg(null);
      onRefresh();
    } catch (err) {
      setStructError(err instanceof Error ? err.message : 'Could not update department.');
    } finally {
      setEditProgBusy(false);
    }
  };

  const handleToggleDepartmentActive = async (dept: Department) => {
    setStructError(null);
    const nextActive = dept.is_active === false;
    try {
      await api.updateDepartment(dept.id, { is_active: nextActive });
      onNotify(`${dept.name} is now ${nextActive ? 'active' : 'deactivated'}.`);
      onRefresh();
    } catch (err) {
      setStructError(err instanceof Error ? err.message : 'Could not update department status.');
    }
  };

  const handleCreateSemester = async (e: React.FormEvent) => {
    e.preventDefault();
    setStructError(null);
    try {
      await api.createSemester({
        department_id: Number(semDeptId),
        number: Number(semNumber),
        label: semLabel.trim() || `Semester ${semNumber}`,
      });
      setSemLabel('');
      onNotify('Semester added.');
      onRefresh();
    } catch (err) {
      setStructError(err instanceof Error ? err.message : 'Could not add semester.');
    }
  };

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    setStructError(null);
    try {
      await api.createSubject({
        department_id: Number(subjDeptId),
        semester_id: Number(subjSemId),
        code: subjCode.trim().toUpperCase(),
        name: subjName.trim(),
        credits: Number(subjCredits) || 3,
      });
      setSubjCode('');
      setSubjName('');
      onNotify('Subject created.');
      onRefresh();
    } catch (err) {
      setStructError(err instanceof Error ? err.message : 'Could not create subject.');
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setStructError(null);
    try {
      await api.createCategory({ name: catName.trim(), description: catDesc.trim() });
      setCatName('');
      setCatDesc('');
      onNotify('Resource category added.');
      onRefresh();
    } catch (err) {
      setStructError(err instanceof Error ? err.message : 'Could not create category.');
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setUserError(null);
    try {
      await api.createAdminUser({
        full_name: newUserName.trim(),
        email: newUserEmail.trim(),
        password: newUserPassword,
        role: newUserRole,
        department_id:
          newUserRole === 'STUDENT'
            ? newUserDept
              ? Number(newUserDept)
              : null
            : newUserRole === 'FACULTY'
            ? newUserFacultyDeptIds[0] ?? null
            : null,
        authorised_department_ids: newUserRole === 'FACULTY' ? newUserFacultyDeptIds : undefined,
        semester_id: newUserRole === 'STUDENT' && newUserSem ? Number(newUserSem) : null,
        enrollment_no: newUserRole !== 'STUDENT' ? newUserRoll.trim() || undefined : undefined,
      });
      setShowAddUser(false);
      setNewUserName('');
      setNewUserEmail('');
      setNewUserPassword('');
      setNewUserDept('');
      setNewUserFacultyDeptIds([]);
      setNewUserSem('');
      setNewUserRoll('');
      onNotify(`Created ${newUserRole.toLowerCase()} account.`);
      onRefresh();
    } catch (err) {
      setUserError(err instanceof Error ? err.message : 'Could not create user.');
    }
  };

  const openAssignDeptModal = (target: UserProfile) => {
    setAssignDeptUser(target);
    setAssignDeptId(target.department_id ? String(target.department_id) : '');
    setAssignSemId(target.semester_id ? String(target.semester_id) : '');
    setAssignFacultyDeptIds(
      target.role === 'FACULTY'
        ? target.authorised_department_ids && target.authorised_department_ids.length > 0
          ? [...target.authorised_department_ids]
          : target.department_id
          ? [target.department_id]
          : []
        : []
    );
    setAssignDeptError(null);
  };

  const handleSaveAssignDept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignDeptUser) return;
    setAssignDeptError(null);
    setAssignDeptBusy(true);
    try {
      if (assignDeptUser.role === 'STUDENT') {
        if (!assignDeptId) {
          throw new Error('Please select a department for the student.');
        }
        await api.updateAdminUserDepartments(assignDeptUser.id, {
          department_id: Number(assignDeptId),
          semester_id: assignSemId ? Number(assignSemId) : undefined,
        });
        onNotify(`Updated department assignment for ${assignDeptUser.full_name}.`);
      } else if (assignDeptUser.role === 'FACULTY') {
        const uniqueIds = Array.from(
          new Set([
            ...assignFacultyDeptIds,
            ...(assignDeptId ? [Number(assignDeptId)] : []),
          ])
        );
        await api.updateAdminUserDepartments(assignDeptUser.id, {
          department_id: assignDeptId ? Number(assignDeptId) : uniqueIds[0] ?? null,
          authorised_department_ids: uniqueIds,
        });
        onNotify(`Updated authorised departments for ${assignDeptUser.full_name}.`);
      }
      setAssignDeptUser(null);
      setSelectedUserDetail(null);
      onRefresh();
    } catch (err) {
      setAssignDeptError(err instanceof Error ? err.message : 'Unable to update department assignment.');
    } finally {
      setAssignDeptBusy(false);
    }
  };

  const handleToggleUser = async (target: UserProfile) => {
    try {
      await api.toggleUserStatus(target.id, !target.is_active);
      onNotify(`${target.full_name} is now ${!target.is_active ? 'active' : 'deactivated'}.`);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update user status.');
    }
  };

  const handleUpdateRequest = async (req: ResourceRequest) => {
    try {
      const status = reqStatusDrafts[req.id] ?? req.status;
      const staff_note = reqNoteDrafts[req.id] !== undefined ? reqNoteDrafts[req.id] : req.staff_note ?? '';
      await api.updateResourceRequest(req.id, { status, staff_note });
      onNotify(`Updated request "${req.title}".`);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update request.');
    }
  };

  const statusColor = (status: string) => {
    if (status === 'APPROVED' || status === 'COMPLETED') return 'text-emerald-700 font-semibold';
    if (status === 'PENDING' || status === 'SUBMITTED' || status === 'RESUBMITTED') return 'text-amber-700 font-semibold';
    if (status === 'REJECTED') return 'text-red-700 font-semibold';
    return 'text-slate-600 font-semibold';
  };

  // =========================================================================
  // 1. ADMINISTRATOR DASHBOARD
  // =========================================================================
  if (section === 'dashboard') {
    const totalPendingQueue = pendingResources.length + pendingVersions.length;
    const kpis = [
      { label: 'Total Students', value: stats?.total_students ?? 0 },
      { label: 'Faculty Members', value: stats?.total_faculty ?? 0 },
      { label: 'Departments', value: stats?.total_departments ?? departments.length },
      { label: 'Subjects', value: stats?.total_subjects ?? subjects.length },
      { label: 'Total Resources', value: stats?.total_resources ?? allResources.length },
      {
        label: 'Pending Approvals',
        value: (stats?.pending_approvals ?? pendingResources.length) + (stats?.pending_version_approvals ?? pendingVersions.length),
        highlight: totalPendingQueue > 0 ? 'amber' : undefined,
      },
      {
        label: 'Faculty Dept Requests',
        value: stats?.pending_faculty_assignments ?? pendingFacultyAssignmentsCount,
        highlight: pendingFacultyAssignmentsCount > 0 ? 'amber' : undefined,
      },
      { label: 'Total Downloads', value: stats?.total_downloads ?? 0 },
    ];

    return (
      <div className="space-y-8">
        <section className="bg-white border border-slate-200 border-t-2 border-t-[#E5A812] rounded-xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-bold tracking-wide text-[#9A6800]">
              {currentUser.college_name || 'SARADHA GANGADHARAN COLLEGE'} · CAMPUS RESOURCE HUB
            </p>
            <h1 className="text-2xl font-bold text-[#0B2A63]">Campus Governance Overview</h1>
            <p className="text-sm text-slate-600">
              Administration Console — Monitor academic department coverage, approve faculty department requests, review
              resource &amp; version submissions, and manage institutional backups.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="h-11 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[#0B2A63] text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <BarChart3 className="w-4 h-4 text-[#1565C0]" />
              <span>Analytics</span>
            </button>
            {pendingFacultyAssignmentsCount > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('faculty-departments')}
                className="h-11 px-4 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <span>Faculty Dept Requests ({pendingFacultyAssignmentsCount})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('approvals')}
              className="h-11 px-5 rounded-lg bg-[#0B2A63] hover:bg-[#103A84] text-white text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <span>Review Pending Queue ({totalPendingQueue})</span>
            </button>
          </div>
        </section>

        {/* 8-Metric Grid */}
        <section className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {kpis.map((item) => (
            <div key={item.label} className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500">{item.label}</p>
              <p
                className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
                  item.highlight === 'amber'
                    ? 'text-amber-700'
                    : item.highlight === 'emerald'
                    ? 'text-emerald-700'
                    : 'text-[#0F2442]'
                }`}
              >
                {item.value}
              </p>
            </div>
          ))}
        </section>

        {/* Department Coverage + Recent Activity */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0F2442]">Department Library Coverage</h2>
              <button
                type="button"
                onClick={() => onNavigate('structure')}
                className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
              >
                Manage Departments
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Department</th>
                    <th className="py-3 px-4 text-right">Approved</th>
                    <th className="py-3 px-4 text-right">Pending</th>
                    <th className="py-3 px-4 text-right">Downloads</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {(stats?.by_department ?? []).map((row) => (
                    <tr key={row.department_id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <span className="font-mono text-xs font-semibold text-[#0F2442] mr-2">{row.code}</span>
                        <span className="text-slate-800">{row.name}</span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 font-medium">
                        {row.approved_count}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700 font-medium">
                        {row.pending_count}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {row.download_count}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0F2442]">Recent Platform Activity</h2>
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
              >
                Full audit log
              </button>
            </div>
            <div className="divide-y divide-slate-200">
              {(stats?.recent_activity ?? approvalHistory).slice(0, 7).map((ev) => (
                <div key={ev.id} className="px-5 py-3.5 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className={statusColor(ev.action)}>{ev.action}</span>
                    <span className="font-mono tabular-nums text-slate-500">{formatDateTime(ev.created_at)}</span>
                  </div>
                  <p className="text-sm font-medium text-slate-900 line-clamp-1">{ev.resource_title}</p>
                  <p className="text-slate-500">
                    {ev.reviewer_name} · {ev.subject_code}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 2. PENDING APPROVALS QUEUE (New Uploads + Pending Version Updates)
  // =========================================================================
  if (section === 'approvals') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[#0F2442]">Pending Document &amp; Version Approvals</h1>
          <p className="text-sm text-slate-600 mt-1">
            Preview new faculty uploads and updated resource versions before publishing them to the student resource library.
          </p>
        </div>

        {versionPreviewUrl && (
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
            <div className="px-4 py-2.5 bg-[#EEF4FC] border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="font-semibold text-[#0B2A63]">Inspecting Version PDF: {versionPreviewLabel}</span>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(versionPreviewUrl);
                  setVersionPreviewUrl(null);
                  setVersionPreviewLabel(null);
                }}
                className="font-semibold text-slate-700 hover:text-slate-950 cursor-pointer"
              >
                Close Preview
              </button>
            </div>
            <iframe src={versionPreviewUrl} title={versionPreviewLabel || 'Version Preview'} className="w-full h-[460px] bg-white" />
          </section>
        )}

        {/* Pending Updated Versions */}
        {pendingVersions.length > 0 && (
          <section className="bg-white border border-amber-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-amber-50 border-b border-amber-200 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-amber-950">
                  Pending Resource Version Updates ({pendingVersions.length})
                </h2>
                <p className="text-xs text-amber-800">
                  Previous approved versions remain live for students until these updates are approved.
                </p>
              </div>
            </div>
            <div className="divide-y divide-slate-200">
              {pendingVersions.map((v) => (
                <div key={v.id} className="p-6 space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                        <span className="font-mono font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-900">
                          v{v.version_number} Update
                        </span>
                        {v.department_code && <span className="font-mono font-semibold text-[#0F2442]">{v.department_code}</span>}
                        {v.subject_code && (
                          <>
                            <span>·</span>
                            <span className="font-mono">{v.subject_code}</span>
                          </>
                        )}
                        <span>·</span>
                        <span className="font-mono tabular-nums">{formatBytes(v.file_size)}</span>
                        <span>·</span>
                        <span className="font-mono">{v.academic_year}</span>
                      </div>
                      <h3 className="text-base font-bold text-slate-900">{v.title}</h3>
                      <p className="text-sm text-slate-600 max-w-3xl">{v.description}</p>
                      {v.change_notes && (
                        <p className="text-xs text-[#0B2A63] bg-[#EEF4FC] px-3 py-1.5 rounded-lg inline-block">
                          <strong>Change Notes:</strong> {v.change_notes}
                        </p>
                      )}
                      <p className="text-xs text-slate-500">
                        Submitted by <span className="font-medium text-slate-700">{v.uploader_name}</span> on{' '}
                        <span className="font-mono tabular-nums">{formatDateTime(v.created_at)}</span> ·{' '}
                        <span className="font-mono">{v.original_filename}</span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {v.mime_type === 'application/pdf' && (
                        <button
                          type="button"
                          onClick={() => handlePreviewVersionPdf(v.resource_id, v)}
                          className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Inspect v{v.version_number}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={versionBusyId === v.id}
                        onClick={() => handleApproveVersion(v)}
                        className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Approve v{v.version_number}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setVersionRejectingId(versionRejectingId === v.id ? null : v.id);
                          setVersionRejectReason('');
                        }}
                        className="h-9 px-3.5 rounded-lg border border-red-300 bg-red-50 hover:bg-red-100 text-red-800 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </button>
                    </div>
                  </div>

                  {versionRejectingId === v.id && (
                    <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row gap-3">
                      <input
                        type="text"
                        value={versionRejectReason}
                        onChange={(e) => setVersionRejectReason(e.target.value)}
                        placeholder="Required rejection comment for this updated version..."
                        className="flex-1 h-10 px-3.5 rounded-lg border border-red-300 text-sm focus:border-red-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={versionBusyId === v.id}
                        onClick={() => handleRejectVersion(v)}
                        className="h-10 px-4 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                      >
                        Confirm Version Rejection
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Pending New Submissions */}
        <section className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
          {pendingResources.length === 0 && pendingVersions.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
              <p className="text-sm font-semibold text-slate-900">Approval queue is clear</p>
              <p className="text-xs text-slate-500">All submitted faculty resources and version updates have been reviewed.</p>
            </div>
          ) : pendingResources.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No new resource submissions pending review.
            </div>
          ) : (
            pendingResources.map((res) => (
              <div key={res.id} className="p-6 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-[#0F2442]">{res.department_code}</span>
                      <span>·</span>
                      <span>{res.semester_label}</span>
                      <span>·</span>
                      <span className="font-mono">{res.subject_code}</span>
                      <span>·</span>
                      <span>{res.category_name}</span>
                      <span>·</span>
                      <span className="font-mono tabular-nums">{formatBytes(res.file_size)}</span>
                      <span>·</span>
                      <span>v{res.version}</span>
                      {res.academic_year && (
                        <>
                          <span>·</span>
                          <span className="font-mono">{res.academic_year}</span>
                        </>
                      )}
                    </div>
                    <h2 className="text-base font-bold text-slate-900">{res.title}</h2>
                    <p className="text-sm text-slate-600 max-w-3xl">{res.description}</p>
                    <p className="text-xs text-slate-500">
                      Submitted by <span className="font-medium text-slate-700">{res.uploader_name}</span> ({res.uploader_email}) on{' '}
                      <span className="font-mono tabular-nums">{formatDateTime(res.updated_at)}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onPreviewResource(res)}
                      className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Inspect Document</span>
                    </button>
                    <button
                      type="button"
                      disabled={reviewBusyId === res.id}
                      onClick={() => handleQuickApprove(res)}
                      className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Approve & Publish</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRejectingId(rejectingId === res.id ? null : res.id);
                        setRejectReason('');
                      }}
                      className="h-9 px-3.5 rounded-lg border border-red-300 bg-red-50 hover:bg-red-100 text-red-800 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Reject</span>
                    </button>
                  </div>
                </div>

                {rejectingId === res.id && (
                  <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row gap-3">
                    <input
                      type="text"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Required rejection comment for the faculty uploader..."
                      className="flex-1 h-10 px-3.5 rounded-lg border border-red-300 text-sm focus:border-red-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={reviewBusyId === res.id}
                      onClick={() => handleQuickReject(res)}
                      className="h-10 px-4 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                    >
                      Confirm Rejection
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </section>
      </div>
    );
  }

  // =========================================================================
  // 2B. FACULTY DEPARTMENT ACCESS APPROVALS & ASSIGNMENTS
  // =========================================================================
  if (section === 'faculty-departments') {
    const statusCounts = {
      ALL: facultyAssignments.length,
      PENDING: facultyAssignments.filter((a) => a.approval_status === 'PENDING').length,
      APPROVED: facultyAssignments.filter((a) => a.approval_status === 'APPROVED').length,
      REJECTED: facultyAssignments.filter((a) => a.approval_status === 'REJECTED').length,
    };

    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[#0F2442]">Faculty Department Access & Approvals</h1>
          <p className="text-sm text-slate-600 mt-1">
            Review faculty department requests, approve or reject individual department assignments, and grant or revoke
            multi-department teaching access.
          </p>
        </div>

        {facAssignError && (
          <div className="flex items-start gap-2 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
            <span>{facAssignError}</span>
          </div>
        )}

        {/* Direct Admin Add Department Assignment Form */}
        <form
          onSubmit={handleAddFacultyAssignment}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
        >
          <h2 className="text-sm font-bold text-[#0F2442]">Assign Department to Faculty</h2>
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-5">
              <label className="block text-xs font-medium text-slate-700 mb-1">Faculty Member</label>
              <select
                required
                value={facAssignFacultyId}
                onChange={(e) => setFacAssignFacultyId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm focus:border-[#1D4ED8] focus:outline-none"
              >
                <option value="">Select faculty account</option>
                {facultyUsers.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.full_name} ({f.email})
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-5">
              <label className="block text-xs font-medium text-slate-700 mb-1">Select Department</label>
              <select
                required
                value={facAssignDeptId}
                onChange={(e) => setFacAssignDeptId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm focus:border-[#1D4ED8] focus:outline-none"
              >
                <option value="">Select department to approve</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.level})
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={facAssignAddBusy || !facAssignFacultyId || !facAssignDeptId}
                className="w-full h-10 px-4 rounded-lg bg-[#0B2A63] hover:bg-[#103A84] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{facAssignAddBusy ? 'Adding...' : 'Add & Approve'}</span>
              </button>
            </div>
          </div>
        </form>

        {/* Status Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
          {(['ALL', 'PENDING', 'APPROVED', 'REJECTED'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFacAssignStatusFilter(st)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                facAssignStatusFilter === st
                  ? 'bg-white text-[#0B2A63] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {st === 'ALL' ? 'All' : st.charAt(0) + st.slice(1).toLowerCase()} ({statusCounts[st]})
            </button>
          ))}
        </div>

        {/* Assignments Table */}
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {filteredFacultyAssignments.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
              <p className="text-sm font-semibold text-slate-900">No faculty department assignments match this filter</p>
              <p className="text-xs text-slate-500">
                New faculty registrations and department requests appear here for individual approval.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Faculty Member</th>
                    <th className="py-3 px-4">Department</th>
                    <th className="py-3 px-4">Approval Status</th>
                    <th className="py-3 px-4">Reviewed</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filteredFacultyAssignments.map((a) => {
                    const busy = facAssignBusyId === a.assignment_id;
                    return (
                      <tr key={a.assignment_id} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-slate-900">{a.faculty_name}</p>
                          <p className="text-xs text-slate-500">
                            {a.faculty_email}
                            {a.faculty_enrollment_no ? ` · ${a.faculty_enrollment_no}` : ''}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-xs">
                          <p className="font-semibold text-[#0B2A63]">{a.department_name}</p>
                          <p className="font-mono text-slate-500">
                            {a.department_code} · {a.department_level}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                          <span className={statusColor(a.approval_status)}>{a.approval_status}</span>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-500 whitespace-nowrap">
                          {a.approved_at ? (
                            <div>
                              <span className="font-mono tabular-nums">{formatDate(a.approved_at)}</span>
                              {a.approved_by_name && <div className="text-[11px]">{a.approved_by_name}</div>}
                            </div>
                          ) : (
                            <span>Awaiting review</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            {a.approval_status !== 'APPROVED' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleReviewFacultyAssignment(a, 'APPROVED')}
                                className="h-8 px-3 rounded-md bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Approve</span>
                              </button>
                            )}
                            {a.approval_status !== 'REJECTED' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleReviewFacultyAssignment(a, 'REJECTED')}
                                className="h-8 px-3 rounded-md border border-red-200 bg-red-50 hover:bg-red-100 disabled:opacity-60 text-red-800 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Reject</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleRemoveFacultyAssignment(a)}
                              aria-label={`Remove ${a.department_name} from ${a.faculty_name}`}
                              className="h-8 px-2.5 rounded-md border border-slate-200 hover:bg-red-50 hover:text-red-700 text-slate-600 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Remove</span>
                            </button>
                          </div>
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
  // 3. ALL RESOURCES MANAGEMENT
  // =========================================================================
  if (section === 'resources') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[#0F2442]">Resource Catalogue Management</h1>
          <p className="text-sm text-slate-600 mt-1">
            Audit, preview, publish, or archive academic documents across all departments.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={resSearch}
                onChange={(e) => setResSearch(e.target.value)}
                placeholder="Search title, subject, department, or uploader..."
                className="w-full h-10 pl-10 pr-3 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter resources by department"
              value={resDeptFilter}
              onChange={(e) => setResDeptFilter(e.target.value)}
              className="h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-800 focus:border-[#1D4ED8] focus:outline-none sm:w-64"
            >
              <option value="">All Departments ({departments.length})</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.resource_count ?? 0})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['ALL', 'PENDING', 'APPROVED', 'REJECTED', 'ARCHIVED'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setResStatus(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  resStatus === st ? 'bg-white text-[#0F2442] shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st === 'ALL' ? 'All' : st.charAt(0) + st.slice(1).toLowerCase()}
              </button>
            ))}
          </div>
        </div>

        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Document</th>
                  <th className="py-3 px-4">Academic Path</th>
                  <th className="py-3 px-4">Uploader</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Downloads</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredResources.map((res) => (
                  <tr key={res.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-4 max-w-sm">
                      <p className="font-semibold text-slate-900">{res.title}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {res.category_name} · <span className="font-mono">{formatBytes(res.file_size)}</span> ·{' '}
                        <span className="font-mono">v{res.version}</span>
                        {res.academic_year ? ` · ${res.academic_year}` : ''}
                      </p>
                      {res.has_pending_version && (
                        <p className="text-[11px] font-semibold text-amber-700 mt-0.5">
                          v{res.pending_version_number} update awaiting review
                        </p>
                      )}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap text-xs text-slate-600">
                      <span className="font-mono font-semibold text-[#0F2442]">{res.subject_code}</span>
                      <div className="text-slate-500">
                        {res.department_code} · {res.semester_label}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap text-xs text-slate-700">{res.uploader_name}</td>
                    <td className="py-3.5 px-4 whitespace-nowrap text-xs">
                      <span className={statusColor(res.status)}>{res.status}</span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                      {res.download_count}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onPreviewResource(res)}
                          className="h-8 px-2.5 rounded-md border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Review</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenResourceVersions(res)}
                          className="h-8 px-2.5 rounded-md border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <History className="w-3.5 h-3.5" />
                          <span>Versions</span>
                        </button>
                        {res.status === 'APPROVED' && (
                          <button
                            type="button"
                            disabled={reviewBusyId === res.id}
                            onClick={() => handleArchive(res)}
                            className="h-8 px-2.5 rounded-md border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-600 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Archive className="w-3.5 h-3.5" />
                            <span>Archive</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Admin Resource Version History Modal */}
        {versionHistoryResource && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-mono text-slate-500">
                    {versionHistoryResource.department_code} · {versionHistoryResource.subject_code}
                  </p>
                  <h2 className="text-base font-bold text-[#0B2A63] truncate">
                    Version History — {versionHistoryResource.title}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={closeVersionViewer}
                  className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 overflow-y-auto space-y-4">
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
                    <iframe src={versionPreviewUrl} title={versionPreviewLabel || 'Version PDF'} className="w-full h-96 bg-white" />
                  </div>
                )}

                {versionHistoryLoading ? (
                  <p className="text-xs text-slate-500 py-8 text-center">Loading version history...</p>
                ) : versionHistoryItems.length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">No version records found.</p>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                    {versionHistoryItems.map((v) => (
                      <div key={v.id} className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs">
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
                          <p className="font-mono text-slate-500 truncate">{v.original_filename}</p>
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
                            {v.reviewed_at && v.reviewer_name ? ` · Reviewed by ${v.reviewer_name}` : ''}
                          </p>
                        </div>
                        <div className="shrink-0 flex items-center gap-1.5">
                          {v.mime_type === 'application/pdf' && (
                            <button
                              type="button"
                              onClick={() => handlePreviewVersionPdf(versionHistoryResource.id, v)}
                              className="h-8 px-2.5 rounded-md border border-slate-200 hover:bg-slate-50 text-slate-700 font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Preview</span>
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
  // 3B. INSTITUTIONAL ANALYTICS DASHBOARD
  // =========================================================================
  if (section === 'analytics') {
    return <AdminAnalyticsView departments={departments} />;
  }

  // =========================================================================
  // 3C. DATABASE & FILE BACKUPS
  // =========================================================================
  if (section === 'backups') {
    return <AdminBackupsView onRestoredRefresh={onRefresh} onNotify={onNotify} />;
  }

  // =========================================================================
  // 4. ACADEMIC STRUCTURE MANAGEMENT
  // =========================================================================
  if (section === 'structure') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[#0F2442]">Manage Departments</h1>
          <p className="text-sm text-slate-600 mt-1">
            Configure the college hierarchy: College → Department → Semester → Subject → Resource Categories.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
          {(
            [
              { id: 'departments', label: `Departments (${departments.length})` },
              { id: 'semesters', label: `Semesters (${semesters.length})` },
              { id: 'subjects', label: `Subjects (${subjects.length})` },
              { id: 'categories', label: `Categories (${categories.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setStructTab(tab.id);
                setStructError(null);
              }}
              className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                structTab === tab.id ? 'bg-white text-[#0F2442] shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {structError && (
          <div className="flex items-start gap-2 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
            <span>{structError}</span>
          </div>
        )}

        {/* DEPARTMENTS */}
        {structTab === 'departments' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={handleCreateDept}
              className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
            >
              <h2 className="text-sm font-bold text-[#0F2442]">Add Department</h2>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Department Code</label>
                <input
                  type="text"
                  required
                  value={deptCode}
                  onChange={(e) => setDeptCode(e.target.value)}
                  placeholder="BSC-DS-H"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono uppercase focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Department Name</label>
                <input
                  type="text"
                  required
                  value={deptName}
                  onChange={(e) => setDeptName(e.target.value)}
                  placeholder="B.Sc Data Science – Honours"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Level</label>
                  <select
                    value={deptLevel}
                    onChange={(e) => {
                      const next = e.target.value as ProgrammeLevel;
                      setDeptLevel(next);
                      if (next === 'PG') {
                        setDeptDurationYears('2');
                        setDeptTotalSemesters('4');
                      } else if (next === 'DIPLOMA') {
                        setDeptDurationYears('1');
                        setDeptTotalSemesters('2');
                      } else {
                        setDeptDurationYears('4');
                        setDeptTotalSemesters('8');
                      }
                    }}
                    className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-sm focus:border-[#1D4ED8] focus:outline-none"
                  >
                    <option value="UG">UG</option>
                    <option value="PG">PG</option>
                    <option value="DIPLOMA">Diploma</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Years</label>
                  <input
                    type="number"
                    min={1}
                    max={6}
                    required
                    value={deptDurationYears}
                    onChange={(e) => setDeptDurationYears(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-sm font-mono focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Semesters</label>
                  <input
                    type="number"
                    min={1}
                    max={12}
                    required
                    value={deptTotalSemesters}
                    onChange={(e) => setDeptTotalSemesters(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-sm font-mono focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  rows={3}
                  value={deptDesc}
                  onChange={(e) => setDeptDesc(e.target.value)}
                  placeholder="Core academic focus areas..."
                  className="w-full p-3 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="w-full h-10 rounded-lg bg-[#0B2A63] hover:bg-[#103A84] text-white text-sm font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Create Department</span>
              </button>
            </form>

            <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
              {departments.map((d) => {
                const active = d.is_active !== false;
                return (
                  <div key={d.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-xs font-mono text-slate-600 flex flex-wrap items-center gap-x-1.5">
                        <span className="font-semibold text-[#0B2A63]">{d.code}</span>
                        <span>·</span>
                        <span className="font-semibold text-[#9A6800]">{d.level ?? 'UG'}</span>
                        <span>·</span>
                        <span>{d.duration_years ?? 4} yrs</span>
                        <span>·</span>
                        <span>{d.semester_count ?? d.total_semesters ?? 0} sem</span>
                        <span>·</span>
                        <span>{d.student_count ?? 0} students</span>
                        <span>·</span>
                        <span>{d.subject_count ?? 0} subjects</span>
                        <span>·</span>
                        <span>{d.resource_count ?? 0} resources</span>
                        <span>·</span>
                        <span className={active ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                          {active ? 'Active' : 'Inactive'}
                        </span>
                      </p>
                      <h3 className={`text-sm font-semibold mt-0.5 ${active ? 'text-slate-900' : 'text-slate-400 line-through'}`}>
                        {d.name}
                      </h3>
                      {d.description && <p className="text-xs text-slate-500 mt-0.5">{d.description}</p>}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditDepartment(d)}
                        className="h-8 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleDepartmentActive(d)}
                        className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                          active
                            ? 'border-amber-200 text-amber-800 hover:bg-amber-50'
                            : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" />
                        <span>{active ? 'Deactivate' : 'Activate'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setStructError(null);
                          try {
                            await api.deleteDepartment(d.id);
                            onNotify(`Deleted department ${d.code}.`);
                            onRefresh();
                          } catch (err) {
                            setStructError(err instanceof Error ? err.message : 'Cannot delete department.');
                          }
                        }}
                        aria-label={`Delete ${d.name}`}
                        className="h-8 w-8 rounded-lg border border-slate-200 hover:bg-red-50 hover:text-red-700 text-slate-500 flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </section>
          </div>
        )}

        {/* Edit Department Modal */}
        {editingProg && (
          <div className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <div>
                  <p className="text-xs font-mono text-slate-500">{editingProg.code}</p>
                  <h2 className="text-base font-bold text-[#0B2A63]">Edit Department</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingProg(null)}
                  className="h-8 w-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleSaveEditDepartment} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Department Code</label>
                    <input
                      type="text"
                      required
                      value={editProgCode}
                      onChange={(e) => setEditProgCode(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono uppercase focus:border-[#1D4ED8] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Level</label>
                    <select
                      value={editProgLevel}
                      onChange={(e) => setEditProgLevel(e.target.value as ProgrammeLevel)}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm focus:border-[#1D4ED8] focus:outline-none"
                    >
                      <option value="UG">UG</option>
                      <option value="PG">PG</option>
                      <option value="DIPLOMA">Diploma</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Department Name</label>
                  <input
                    type="text"
                    required
                    value={editProgName}
                    onChange={(e) => setEditProgName(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Duration (Years)</label>
                    <input
                      type="number"
                      min={1}
                      max={6}
                      required
                      value={editProgDuration}
                      onChange={(e) => setEditProgDuration(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono focus:border-[#1D4ED8] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Total Semesters</label>
                    <input
                      type="number"
                      min={1}
                      max={12}
                      required
                      value={editProgSemesters}
                      onChange={(e) => setEditProgSemesters(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono focus:border-[#1D4ED8] focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                  <textarea
                    rows={3}
                    value={editProgDesc}
                    onChange={(e) => setEditProgDesc(e.target.value)}
                    className="w-full p-3 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingProg(null)}
                    className="h-10 px-4 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={editProgBusy}
                    className="h-10 px-5 rounded-lg bg-[#0B2A63] hover:bg-[#103A84] disabled:opacity-60 text-white text-sm font-medium cursor-pointer"
                  >
                    {editProgBusy ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* SEMESTERS */}
        {structTab === 'semesters' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={handleCreateSemester}
              className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
            >
              <h2 className="text-sm font-bold text-[#0F2442]">Add Semester</h2>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Department</label>
                <select
                  required
                  value={semDeptId}
                  onChange={(e) => setSemDeptId(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm focus:border-[#1D4ED8] focus:outline-none"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Semester Number (1–12)</label>
                <input
                  type="number"
                  min={1}
                  max={12}
                  required
                  value={semNumber}
                  onChange={(e) => setSemNumber(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Display Label (Optional)</label>
                <input
                  type="text"
                  value={semLabel}
                  onChange={(e) => setSemLabel(e.target.value)}
                  placeholder={`Semester ${semNumber}`}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="w-full h-10 rounded-lg bg-[#0F2442] hover:bg-[#17335C] text-white text-sm font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Semester</span>
              </button>
            </form>

            <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto max-h-[520px]">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">Department</th>
                      <th className="py-3 px-4">Semester</th>
                      <th className="py-3 px-4 text-right">Subjects</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {semesters.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 text-xs">
                          <span className="font-mono font-semibold text-[#0F2442] mr-2">{s.department_code}</span>
                          <span className="text-slate-600">{s.department_name}</span>
                        </td>
                        <td className="py-2.5 px-4 text-sm font-medium text-slate-900">{s.label}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-600">
                          {s.subject_count ?? 0}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={async () => {
                              setStructError(null);
                              try {
                                await api.deleteSemester(s.id);
                                onNotify(`Removed ${s.label}.`);
                                onRefresh();
                              } catch (err) {
                                setStructError(err instanceof Error ? err.message : 'Cannot delete semester.');
                              }
                            }}
                            className="text-xs text-slate-500 hover:text-red-700 cursor-pointer"
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* SUBJECTS */}
        {structTab === 'subjects' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={handleCreateSubject}
              className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
            >
              <h2 className="text-sm font-bold text-[#0F2442]">Add Subject</h2>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Department</label>
                <select
                  required
                  value={subjDeptId}
                  onChange={(e) => {
                    setSubjDeptId(e.target.value);
                    setSubjSemId('');
                  }}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm focus:border-[#1D4ED8] focus:outline-none"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Semester</label>
                <select
                  required
                  value={subjSemId}
                  onChange={(e) => setSubjSemId(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm focus:border-[#1D4ED8] focus:outline-none"
                >
                  <option value="">Select semester</option>
                  {subjFormSemesters.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Subject Code</label>
                  <input
                    type="text"
                    required
                    value={subjCode}
                    onChange={(e) => setSubjCode(e.target.value)}
                    placeholder="CS504"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm uppercase font-mono focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Credits</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    required
                    value={subjCredits}
                    onChange={(e) => setSubjCredits(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Subject Title</label>
                <input
                  type="text"
                  required
                  value={subjName}
                  onChange={(e) => setSubjName(e.target.value)}
                  placeholder="Compiler Design"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="w-full h-10 rounded-lg bg-[#0F2442] hover:bg-[#17335C] text-white text-sm font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Create Subject</span>
              </button>
            </form>

            <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">Code</th>
                      <th className="py-3 px-4">Subject Name</th>
                      <th className="py-3 px-4">Placement</th>
                      <th className="py-3 px-4 text-right">Resources</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {subjects.map((sub) => (
                      <tr key={sub.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono text-xs font-semibold text-[#0F2442]">{sub.code}</td>
                        <td className="py-3 px-4 font-medium text-slate-900">
                          {sub.name}{' '}
                          <span className="text-xs text-slate-500 font-mono">({sub.credits} cr)</span>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                          {sub.department_code} · {sub.semester_label}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                          {sub.resource_count ?? 0}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={async () => {
                              setStructError(null);
                              try {
                                await api.deleteSubject(sub.id);
                                onNotify(`Deleted subject ${sub.code}.`);
                                onRefresh();
                              } catch (err) {
                                setStructError(err instanceof Error ? err.message : 'Cannot delete subject.');
                              }
                            }}
                            className="text-xs text-slate-500 hover:text-red-700 cursor-pointer"
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* CATEGORIES */}
        {structTab === 'categories' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={handleCreateCategory}
              className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
            >
              <h2 className="text-sm font-bold text-[#0F2442]">Add Resource Category</h2>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Category Name</label>
                <input
                  type="text"
                  required
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="Project Templates"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  rows={3}
                  value={catDesc}
                  onChange={(e) => setCatDesc(e.target.value)}
                  placeholder="Briefly describe what documents belong here..."
                  className="w-full p-3 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="w-full h-10 rounded-lg bg-[#0F2442] hover:bg-[#17335C] text-white text-sm font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Category</span>
              </button>
            </form>

            <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
              {categories.map((cat) => (
                <div key={cat.id} className="p-5 flex items-center justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      {cat.name}{' '}
                      <span className="font-mono text-xs font-normal text-slate-500">
                        · {cat.resource_count ?? 0} resources
                      </span>
                    </h3>
                    {cat.description && <p className="text-xs text-slate-500 mt-0.5">{cat.description}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      setStructError(null);
                      try {
                        await api.deleteCategory(cat.id);
                        onNotify(`Removed category "${cat.name}".`);
                        onRefresh();
                      } catch (err) {
                        setStructError(err instanceof Error ? err.message : 'Cannot delete category.');
                      }
                    }}
                    className="h-9 w-9 rounded-lg border border-slate-200 hover:bg-red-50 hover:text-red-700 text-slate-500 flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </section>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // 5. USER & STUDENT MANAGEMENT
  // =========================================================================
  if (section === 'users') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F2442]">User & Student Directory</h1>
            <p className="text-sm text-slate-600 mt-1">
              Search users by full name or email, verify accounts, group students by department and semester, and manage institutional access.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setShowAddUser(!showAddUser);
              setUserError(null);
            }}
            className="h-10 px-4 rounded-lg bg-[#0B2A63] hover:bg-[#103A84] text-white text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>{showAddUser ? 'Close Form' : 'Create User Account'}</span>
          </button>
        </div>

        {showAddUser && (
          <form
            onSubmit={handleCreateUser}
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <h2 className="text-sm font-bold text-[#0F2442]">Provision New Account</h2>
            {userError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{userError}</div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
                <select
                  value={newUserRole}
                  onChange={(e) => {
                    setNewUserRole(e.target.value as UserRole);
                    setNewUserSem('');
                    setNewUserRoll('');
                  }}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm focus:border-[#1D4ED8] focus:outline-none"
                >
                  <option value="FACULTY">Faculty</option>
                  <option value="STUDENT">Student</option>
                  <option value="ADMIN">Administrator</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              {newUserRole !== 'STUDENT' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Faculty / Staff ID (Optional)</label>
                  <input
                    type="text"
                    value={newUserRoll}
                    onChange={(e) => setNewUserRoll(e.target.value)}
                    placeholder="FAC-CS-301"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Email{' '}
                  {newUserRole === 'STUDENT'
                    ? '(@gmail.com required)'
                    : newUserRole === 'FACULTY'
                    ? '(@sgcpdy.com required)'
                    : '(any domain)'}
                </label>
                <input
                  type="email"
                  required
                  value={newUserEmail}
                  onChange={(e) => setNewUserEmail(e.target.value)}
                  placeholder={
                    newUserRole === 'STUDENT'
                      ? 'student@gmail.com'
                      : newUserRole === 'FACULTY'
                      ? 'faculty@sgcpdy.com'
                      : 'admin@sgcpdy.com'
                  }
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Temporary Password (min 8 chars)</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newUserPassword}
                  onChange={(e) => setNewUserPassword(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              {newUserRole === 'STUDENT' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Select Your Department</label>
                    <select
                      required
                      value={newUserDept}
                      onChange={(e) => {
                        setNewUserDept(e.target.value);
                        setNewUserSem('');
                      }}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm focus:border-[#1D4ED8] focus:outline-none"
                    >
                      <option value="">Select Your Department</option>
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.level})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Current Semester</label>
                    <select
                      required
                      value={newUserSem}
                      onChange={(e) => setNewUserSem(e.target.value)}
                      disabled={!newUserDept}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm disabled:bg-slate-50 focus:border-[#1D4ED8] focus:outline-none"
                    >
                      <option value="">Select semester</option>
                      {newUserFormSemesters.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}
              {newUserRole === 'FACULTY' && (
                <div className="md:col-span-3">
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Approved Departments ({newUserFacultyDeptIds.length} selected)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-40 overflow-y-auto p-3 rounded-lg border border-slate-200 bg-slate-50/50">
                    {departments.map((d) => {
                      const checked = newUserFacultyDeptIds.includes(d.id);
                      return (
                        <label
                          key={d.id}
                          className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setNewUserFacultyDeptIds((prev) => (prev.includes(d.id) ? prev : [...prev, d.id]));
                              } else {
                                setNewUserFacultyDeptIds((prev) => prev.filter((id) => id !== d.id));
                              }
                            }}
                            className="rounded border-slate-300 text-[#0B2A63]"
                          />
                          <span className="truncate">{d.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="h-10 px-5 rounded-lg bg-[#0B2A63] hover:bg-[#103A84] text-white text-sm font-medium cursor-pointer"
              >
                Create Account
              </button>
            </div>
          </form>
        )}

        {/* Filter & Search Bar */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
              {(['ALL', 'STUDENT', 'FACULTY', 'ADMIN'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => {
                    setUserRoleFilter(r);
                    if (r === 'FACULTY' || r === 'ADMIN') setUserViewMode('table');
                  }}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    userRoleFilter === r ? 'bg-white text-[#0B2A63] shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {r === 'ALL'
                    ? `All (${users.length})`
                    : `${r.charAt(0) + r.slice(1).toLowerCase()} (${users.filter((u) => u.role === r).length})`}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
              <button
                type="button"
                onClick={() => setUserViewMode('table')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 cursor-pointer ${
                  userViewMode === 'table' ? 'bg-white text-[#0B2A63] shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>Table View</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setUserViewMode('grouped');
                  if (userRoleFilter === 'FACULTY' || userRoleFilter === 'ADMIN') {
                    setUserRoleFilter('STUDENT');
                  }
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 cursor-pointer ${
                  userViewMode === 'grouped' ? 'bg-white text-[#0B2A63] shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Students by Department & Sem</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-5 relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search by full name, email address, or staff ID..."
                className="w-full h-10 pl-10 pr-3 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
            <div className="md:col-span-4">
              <select
                value={userProgFilter}
                onChange={(e) => {
                  setUserProgFilter(e.target.value);
                  setUserSemFilter('');
                }}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm focus:border-[#1D4ED8] focus:outline-none"
              >
                <option value="">All Departments</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-3">
              <select
                value={userSemFilter}
                onChange={(e) => setUserSemFilter(e.target.value)}
                disabled={!userProgFilter}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm disabled:bg-slate-50 disabled:text-slate-400 focus:border-[#1D4ED8] focus:outline-none"
              >
                <option value="">All Semesters</option>
                {userFilterSemesters.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* GROUPED BY DEPARTMENT & SEMESTER VIEW */}
        {userViewMode === 'grouped' ? (
          <div className="space-y-4">
            {groupedStudents.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
                No registered students match the selected department, semester, or search query.
              </div>
            ) : (
              groupedStudents.map((group) => (
                <section key={group.departmentName} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 bg-[#F7F9FC] border-b border-slate-200 flex items-center justify-between">
                    <h2 className="text-sm font-bold text-[#0B2A63]">{group.departmentName}</h2>
                    <span className="text-xs font-mono tabular-nums text-slate-600">
                      {group.total} {group.total === 1 ? 'student' : 'students'}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-200">
                    {group.semesterGroups.map((sg) => (
                      <div key={sg.semesterLabel} className="p-4 sm:px-5 space-y-2.5">
                        <p className="text-xs font-semibold text-[#9A6800]">
                          {sg.semesterLabel} · {sg.students.length} {sg.students.length === 1 ? 'student' : 'students'}
                        </p>
                        <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                          {sg.students.map((st) => (
                            <div
                              key={st.id}
                              className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm hover:bg-slate-50/70"
                            >
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-900">{st.full_name}</p>
                                <p className="text-xs text-slate-500">
                                  {st.email}
                                  {st.email_verified === false && (
                                    <span className="ml-2 text-amber-700 font-semibold">· Email Unverified</span>
                                  )}
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <span
                                  className={`text-xs ${
                                    st.is_active ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'
                                  }`}
                                >
                                  {st.is_active ? 'Active' : 'Deactivated'}
                                </span>
                                {st.email_verified === false && (
                                  <button
                                    type="button"
                                    disabled={verifyingUserId === st.id}
                                    onClick={() => handleAdminVerifyEmail(st)}
                                    className="h-8 px-2.5 rounded-md border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <MailCheck className="w-3.5 h-3.5" />
                                    <span>Verify Email</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openAssignDeptModal(st)}
                                  className="h-8 px-2.5 rounded-md border border-[#1565C0]/30 text-[#0B2A63] hover:bg-[#EEF4FC] text-xs font-medium cursor-pointer"
                                >
                                  Change Dept
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setSelectedUserDetail(st)}
                                  className="h-8 px-2.5 rounded-md border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
                                >
                                  Details
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleUser(st)}
                                  className={`h-8 px-2.5 rounded-md border text-xs font-medium cursor-pointer ${
                                    st.is_active
                                      ? 'border-red-200 text-red-700 hover:bg-red-50'
                                      : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                                  }`}
                                >
                                  {st.is_active ? 'Deactivate' : 'Activate'}
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              ))
            )}
          </div>
        ) : (
          /* STANDARD TABLE VIEW */
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">User &amp; Email</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Department &amp; Semester</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Registered</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filteredUsers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 px-4 text-center text-sm text-slate-500">
                        No accounts match your search or filter criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredUsers.map((u) => {
                      const facPending =
                        u.role === 'FACULTY'
                          ? (u.faculty_department_assignments ?? []).filter((a) => a.approval_status === 'PENDING')
                          : [];
                      return (
                      <tr key={u.id} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-slate-900">
                            {u.full_name}
                            {u.role !== 'STUDENT' && u.enrollment_no && (
                              <span className="ml-2 font-mono text-xs font-semibold text-[#0B2A63]">
                                {u.enrollment_no}
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-slate-500">{u.email}</p>
                        </td>
                        <td className="py-3.5 px-4 text-xs font-semibold text-[#0F2442]">{u.role}</td>
                        <td className="py-3.5 px-4 text-xs text-slate-600 max-w-xs">
                          {u.role === 'FACULTY' ? (
                            <div className="space-y-0.5">
                              <p>
                                {u.authorised_department_names && u.authorised_department_names.length > 0
                                  ? u.authorised_department_names.join(', ')
                                  : 'No approved department'}
                              </p>
                              {facPending.length > 0 && (
                                <p className="text-[11px] font-semibold text-amber-700">
                                  {facPending.length} pending approval ({facPending.map((p) => p.department_code).join(', ')})
                                </p>
                              )}
                            </div>
                          ) : (
                            <>
                              {u.department_name ?? 'Institution-wide'}
                              {u.semester_label ? ` · ${u.semester_label}` : ''}
                            </>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-xs space-y-0.5">
                          <div className={u.is_active ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                            {u.is_active ? 'Active' : 'Deactivated'}
                          </div>
                          <div className={u.email_verified === false ? 'text-amber-700 text-[11px] font-medium' : 'text-slate-500 text-[11px]'}>
                            {u.email_verified === false ? 'Email Unverified' : 'Email Verified'}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                          {formatDate(u.created_at)}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {u.email_verified === false && (
                              <button
                                type="button"
                                disabled={verifyingUserId === u.id}
                                onClick={() => handleAdminVerifyEmail(u)}
                                className="h-8 px-2.5 rounded-md border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                              >
                                <MailCheck className="w-3.5 h-3.5" />
                                <span>Verify</span>
                              </button>
                            )}
                            {u.role !== 'ADMIN' && (
                              <button
                                type="button"
                                onClick={() => openAssignDeptModal(u)}
                                className="h-8 px-2.5 rounded-md border border-[#1565C0]/30 text-[#0B2A63] hover:bg-[#EEF4FC] text-xs font-medium cursor-pointer"
                              >
                                {u.role === 'FACULTY' ? 'Assign Depts' : 'Change Dept'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setSelectedUserDetail(u)}
                              className="h-8 px-2.5 rounded-md border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
                            >
                              Details
                            </button>
                            {u.id === currentUser.id ? (
                              <span className="text-xs text-slate-400">Current</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleToggleUser(u)}
                                className={`h-8 px-3 rounded-md border text-xs font-medium cursor-pointer ${
                                  u.is_active
                                    ? 'border-red-200 text-red-700 hover:bg-red-50'
                                    : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                                }`}
                              >
                                {u.is_active ? 'Deactivate' : 'Activate'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Student / User Registration Details Modal */}
        {selectedUserDetail && (
          <div className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-5">
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
                <div>
                  <p className="text-xs font-bold text-[#9A6800]">{selectedUserDetail.role} REGISTRATION DETAILS</p>
                  <h2 className="text-lg font-bold text-[#0B2A63] mt-0.5">{selectedUserDetail.full_name}</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedUserDetail(null)}
                  className="h-8 w-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <dl className="grid grid-cols-1 gap-3 text-sm">
                {selectedUserDetail.role !== 'STUDENT' && (
                  <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                    <dt className="text-slate-500">Staff / Admin ID</dt>
                    <dd className="font-mono font-semibold text-[#0B2A63] text-right">
                      {selectedUserDetail.enrollment_no ?? 'Not assigned'}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                  <dt className="text-slate-500">Email Address</dt>
                  <dd className="font-medium text-slate-900 text-right break-all">{selectedUserDetail.email}</dd>
                </div>
                <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                  <dt className="text-slate-500">Email Verification</dt>
                  <dd
                    className={`font-semibold text-right ${
                      selectedUserDetail.email_verified === false ? 'text-amber-700' : 'text-emerald-700'
                    }`}
                  >
                    {selectedUserDetail.email_verified === false ? 'Pending Verification' : 'Verified'}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                  <dt className="text-slate-500">
                    {selectedUserDetail.role === 'FACULTY' ? 'Approved Dept(s)' : 'Department'}
                  </dt>
                  <dd className="font-medium text-slate-900 text-right">
                    {selectedUserDetail.role === 'FACULTY'
                      ? selectedUserDetail.authorised_department_names &&
                        selectedUserDetail.authorised_department_names.length > 0
                        ? selectedUserDetail.authorised_department_names.join(', ')
                        : 'Pending admin approval'
                      : selectedUserDetail.department_name ?? 'Institution-wide'}
                  </dd>
                </div>
                {selectedUserDetail.role === 'STUDENT' && (
                  <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                    <dt className="text-slate-500">Current Semester</dt>
                    <dd className="font-medium text-slate-900 text-right">
                      {selectedUserDetail.semester_label ?? 'Not assigned'}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                  <dt className="text-slate-500">College</dt>
                  <dd className="font-medium text-slate-900 text-right">{selectedUserDetail.college_name}</dd>
                </div>
                <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                  <dt className="text-slate-500">Account Status</dt>
                  <dd
                    className={`font-semibold text-right ${
                      selectedUserDetail.is_active ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {selectedUserDetail.is_active ? 'Active' : 'Deactivated'}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-1.5">
                  <dt className="text-slate-500">Registered On</dt>
                  <dd className="font-mono tabular-nums text-xs text-slate-700 text-right">
                    {formatDateTime(selectedUserDetail.created_at)}
                  </dd>
                </div>
              </dl>

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                {selectedUserDetail.email_verified === false && (
                  <button
                    type="button"
                    disabled={verifyingUserId === selectedUserDetail.id}
                    onClick={() => handleAdminVerifyEmail(selectedUserDetail)}
                    className="h-9 px-3.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold cursor-pointer"
                  >
                    Verify Email Now
                  </button>
                )}
                {selectedUserDetail.role !== 'ADMIN' && (
                  <button
                    type="button"
                    onClick={() => openAssignDeptModal(selectedUserDetail)}
                    className="h-9 px-3.5 rounded-lg border border-[#1565C0]/30 text-[#0B2A63] hover:bg-[#EEF4FC] text-xs font-semibold cursor-pointer"
                  >
                    {selectedUserDetail.role === 'FACULTY' ? 'Assign Departments' : 'Change Department'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedUserDetail(null)}
                  className="h-9 px-4 rounded-lg bg-[#0B2A63] hover:bg-[#103A84] text-white text-xs font-semibold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Administrator Department Assignment Modal */}
        {assignDeptUser && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-5 shadow-xl">
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
                <div>
                  <p className="text-xs font-bold text-[#9A6800]">
                    {assignDeptUser.role === 'STUDENT'
                      ? 'STUDENT DEPARTMENT TRANSFER'
                      : 'FACULTY DEPARTMENT AUTHORISATION'}
                  </p>
                  <h2 className="text-base font-bold text-[#0B2A63] mt-0.5">{assignDeptUser.full_name}</h2>
                  <p className="text-xs text-slate-500">
                    {assignDeptUser.role !== 'STUDENT' && assignDeptUser.enrollment_no
                      ? `${assignDeptUser.enrollment_no} · `
                      : ''}
                    {assignDeptUser.email}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAssignDeptUser(null)}
                  className="h-8 w-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {assignDeptError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {assignDeptError}
                </div>
              )}

              <form onSubmit={handleSaveAssignDept} className="space-y-4">
                {assignDeptUser.role === 'STUDENT' ? (
                  <>
                    <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
                      Students cannot change their own department. Reassigning this student immediately restricts their
                      library, search, downloads, previews, favourites, and requests to the newly selected department.
                    </p>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Assigned Department <span className="text-red-600">*</span>
                      </label>
                      <select
                        required
                        value={assignDeptId}
                        onChange={(e) => {
                          setAssignDeptId(e.target.value);
                          setAssignSemId('');
                        }}
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm focus:border-[#1D4ED8] focus:outline-none"
                      >
                        <option value="">Select Your Department</option>
                        {departments.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name} ({d.level})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Current Semester</label>
                      <select
                        value={assignSemId}
                        disabled={!assignDeptId}
                        onChange={(e) => setAssignSemId(e.target.value)}
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm disabled:bg-slate-50 focus:border-[#1D4ED8] focus:outline-none"
                      >
                        <option value="">Auto-match semester (or Semester 1)</option>
                        {assignDeptSemesters.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Primary Department</label>
                      <select
                        value={assignDeptId}
                        onChange={(e) => {
                          const val = e.target.value;
                          setAssignDeptId(val);
                          if (val) {
                            const num = Number(val);
                            setAssignFacultyDeptIds((prev) => (prev.includes(num) ? prev : [...prev, num]));
                          }
                        }}
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm focus:border-[#1D4ED8] focus:outline-none"
                      >
                        <option value="">Select primary department</option>
                        {departments.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name} ({d.level})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Authorised Upload Departments ({assignFacultyDeptIds.length} selected)
                      </label>
                      <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                        {departments.map((d) => {
                          const checked = assignFacultyDeptIds.includes(d.id);
                          return (
                            <label
                              key={d.id}
                              className="flex items-center gap-2.5 px-3 py-2 text-xs text-slate-800 hover:bg-slate-50 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setAssignFacultyDeptIds((prev) => (prev.includes(d.id) ? prev : [...prev, d.id]));
                                  } else {
                                    setAssignFacultyDeptIds((prev) => prev.filter((id) => id !== d.id));
                                    if (assignDeptId === String(d.id)) {
                                      setAssignDeptId('');
                                    }
                                  }
                                }}
                                className="rounded border-slate-300 text-[#0B2A63]"
                              />
                              <span className="font-medium">{d.name}</span>
                              <span className="ml-auto font-mono text-[11px] text-slate-500">{d.code}</span>
                            </label>
                          );
                        })}
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        Faculty can only upload resources and manage student requests for checked departments.
                      </p>
                    </div>
                  </>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setAssignDeptUser(null)}
                    className="h-9 px-4 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={assignDeptBusy}
                    className="h-9 px-4 rounded-lg bg-[#0B2A63] hover:bg-[#103A84] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                  >
                    {assignDeptBusy ? 'Saving...' : 'Save Department Access'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // 6. APPROVAL HISTORY, ANNOUNCEMENTS & SECURITY AUDIT LOGS
  // =========================================================================
  if (section === 'history') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[#0F2442]">Audit Logs, Announcements &amp; Reports</h1>
          <p className="text-sm text-slate-600 mt-1">
            Broadcast official academic announcements and review publication and security governance logs for{' '}
            {currentUser.college_name}.
          </p>
        </div>

        {/* Official Academic Announcement Broadcast */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-[#9A6800]" />
            <h2 className="text-sm font-bold text-[#0B2A63]">Broadcast Official Academic Announcement</h2>
          </div>
          {annError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{annError}</div>
          )}
          <form onSubmit={handleSendAnnouncement} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-6">
                <label className="block text-xs font-medium text-slate-700 mb-1">Announcement Title</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={140}
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  placeholder="e.g. Semester Examination Study Materials Updated"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">Audience</label>
                <select
                  value={annTargetRole}
                  onChange={(e) => setAnnTargetRole(e.target.value as 'ALL' | 'STUDENT' | 'FACULTY')}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                >
                  <option value="ALL">All Students &amp; Faculty</option>
                  <option value="STUDENT">Students Only</option>
                  <option value="FACULTY">Faculty Only</option>
                </select>
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">Department Scope</label>
                <select
                  value={annDeptId}
                  onChange={(e) => setAnnDeptId(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                >
                  <option value="">All 14 Departments</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Message</label>
              <textarea
                rows={2}
                required
                minLength={5}
                maxLength={1000}
                value={annMessage}
                onChange={(e) => setAnnMessage(e.target.value)}
                placeholder="Write the official notice to be delivered to users' notification panels (and email when SMTP is configured)..."
                className="w-full p-3 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={annSending}
                className="h-9 px-4 rounded-lg bg-[#0B2A63] hover:bg-[#103A84] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Megaphone className="w-3.5 h-3.5 text-[#F4C44E]" />
                <span>{annSending ? 'Sending...' : 'Send Announcement'}</span>
              </button>
            </div>
          </form>
        </section>

        {/* SMTP Email Connection & Test Delivery */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <MailCheck className="w-4 h-4 text-[#9A6800]" />
                <h2 className="text-sm font-bold text-[#0B2A63]">SMTP Email Connection &amp; Test Delivery</h2>
              </div>
              <p className="text-xs text-slate-600 mt-1">
                Verify live SMTP connectivity and send a confirmation test email using server environment credentials.
              </p>
            </div>
            <button
              type="button"
              onClick={handleVerifySmtp}
              disabled={smtpVerifying}
              className="h-9 px-4 rounded-lg border border-[#0B2A63] text-[#0B2A63] hover:bg-[#0B2A63]/5 disabled:opacity-60 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <MailCheck className="w-3.5 h-3.5" />
              <span>{smtpVerifying ? 'Verifying...' : 'Verify SMTP Connection'}</span>
            </button>
          </div>

          {smtpVerifyStatus && (
            <div
              className={`p-3 rounded-lg border text-xs ${
                smtpVerifyStatus.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {smtpVerifyStatus.message}
            </div>
          )}

          <form onSubmit={handleSendTestEmail} className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="email"
              required
              value={smtpTestRecipient}
              onChange={(e) => setSmtpTestRecipient(e.target.value)}
              placeholder="Enter recipient email address for test delivery..."
              className="flex-1 h-10 px-3 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
            />
            <button
              type="submit"
              disabled={smtpTestSending}
              className="h-10 px-4 rounded-lg bg-[#0B2A63] hover:bg-[#103A84] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <span>{smtpTestSending ? 'Sending...' : 'Send Test Email'}</span>
            </button>
          </form>

          {smtpTestStatus && (
            <div
              className={`p-3 rounded-lg border text-xs ${
                smtpTestStatus.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {smtpTestStatus.message}
            </div>
          )}
        </section>

        {/* Category Breakdown */}
        {stats && (
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-sm font-bold text-[#0F2442]">Approved Resources by Category</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {stats.by_category.map((c) => (
                <div key={c.category_id} className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-xs text-slate-600">{c.name}</p>
                  <p className="text-xl font-bold font-mono tabular-nums text-[#0F2442] mt-1">{c.resource_count}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Approval Audit Trail Table */}
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-sm font-bold text-[#0F2442]">Chronological Approval Audit Log</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Document</th>
                  <th className="py-3 px-4">Actor</th>
                  <th className="py-3 px-4">Comment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {approvalHistory.map((h) => (
                  <tr key={h.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {formatDateTime(h.created_at)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={statusColor(h.action)}>{h.action}</span>
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-mono font-semibold text-[#0F2442] mr-1.5">{h.subject_code}</span>
                      <span className="text-slate-900 font-medium">{h.resource_title}</span>
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{h.reviewer_name}</td>
                    <td className="py-3 px-4 text-slate-600 max-w-sm">{h.comment ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Security & Governance Audit Logs */}
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-sm font-bold text-[#0F2442]">Security &amp; Governance Activity Log ({auditLogs.length})</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Tracks logins, email verifications, password resets, account status updates, approvals, announcements, and backups.
            </p>
          </div>
          {auditLogs.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500">No security audit events recorded yet.</p>
          ) : (
            <div className="overflow-x-auto max-h-[460px]">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Timestamp</th>
                    <th className="py-3 px-4">Event</th>
                    <th className="py-3 px-4">Actor</th>
                    <th className="py-3 px-4">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {auditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {formatDateTime(log.created_at)}
                      </td>
                      <td className="py-2.5 px-4 font-mono font-semibold text-[#0B2A63] whitespace-nowrap">
                        {log.action}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                        {log.actor_name}
                        {log.actor_role ? <span className="text-slate-400"> · {log.actor_role}</span> : ''}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">{log.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    );
  }

  // =========================================================================
  // 7. ADMIN RESOURCE REQUESTS MANAGEMENT
  // =========================================================================
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0F2442]">Student Resource Requests</h1>
        <p className="text-sm text-slate-600 mt-1">
          Track missing material requests across all departments and coordinate fulfilment with faculty.
        </p>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
        {requests.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">No resource requests submitted yet.</div>
        ) : (
          requests.map((req) => {
            const draftStatus = reqStatusDrafts[req.id] ?? req.status;
            const draftNote = reqNoteDrafts[req.id] !== undefined ? reqNoteDrafts[req.id] : req.staff_note ?? '';

            return (
              <div key={req.id} className="p-6 space-y-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                    <span className="font-mono font-semibold text-[#0F2442]">{req.subject_code}</span>
                    <span>·</span>
                    <span>{req.department_code}</span>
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

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-slate-100">
                  <div className="md:col-span-3">
                    <select
                      value={draftStatus}
                      onChange={(e) =>
                        setReqStatusDrafts((prev) => ({ ...prev, [req.id]: e.target.value as RequestStatus }))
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
                      onChange={(e) => setReqNoteDrafts((prev) => ({ ...prev, [req.id]: e.target.value }))}
                      placeholder="Add administrator or faculty response note..."
                      className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm focus:border-[#1D4ED8] focus:outline-none"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <button
                      type="button"
                      onClick={() => handleUpdateRequest(req)}
                      className="w-full h-10 px-3 rounded-lg bg-[#0F2442] hover:bg-[#17335C] text-white text-sm font-medium cursor-pointer"
                    >
                      Save Status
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
