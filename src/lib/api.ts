import type {
  AcademicResource,
  AdminAnalyticsData,
  AdminStats,
  ApprovalHistoryItem,
  AuditLogItem,
  AuthBootstrapStatus,
  BackupRecord,
  Department,
  FacultyDepartmentApprovalStatus,
  FacultyDepartmentAssignment,
  NotificationItem,
  ProgrammeLevel,
  RecentDownloadItem,
  RequestStatus,
  ResourceCategory,
  ResourceRequest,
  ResourceVersionItem,
  Semester,
  Subject,
  UserProfile,
  UserRole,
} from '../types.ts';

// Session token lives strictly in JS memory — never stored in localStorage/sessionStorage.
let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export class ApiError extends Error {
  status: number;
  emailVerificationRequired?: boolean;
  smtpConfigured?: boolean;

  constructor(
    message: string,
    status: number,
    meta?: { email_verification_required?: boolean; smtp_configured?: boolean }
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.emailVerificationRequired = meta?.email_verification_required;
    this.smtpConfigured = meta?.smtp_configured;
  }
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'CampusResourceHub');
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers,
  });
  const contentType = res.headers.get('content-type') ?? '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `Request failed with status ${res.status}`;
    throw new ApiError(message, res.status, {
      email_verification_required:
        data && typeof data === 'object' && 'email_verification_required' in data
          ? Boolean((data as Record<string, unknown>).email_verification_required)
          : undefined,
      smtp_configured:
        data && typeof data === 'object' && 'smtp_configured' in data
          ? Boolean((data as Record<string, unknown>).smtp_configured)
          : undefined,
    });
  }
  return data as T;
}

export const api = {
  // Auth & Email Verification / Password Reset
  getAuthStatus: () => apiRequest<AuthBootstrapStatus>('/api/auth/status'),
  claimAdmin: (body: { full_name: string; email: string; password: string }) =>
    apiRequest<{ token: string; user: UserProfile }>('/api/auth/claim-admin', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  register: (body: {
    full_name: string;
    email: string;
    password: string;
    role: 'STUDENT' | 'FACULTY';
    department_id?: number | null;
    department_ids?: number[];
    semester_id?: number | null;
    enrollment_no?: string;
  }) =>
    apiRequest<{
      user: UserProfile;
      verification_required: boolean;
      email_sent: boolean;
      smtp_configured: boolean;
      message: string;
    }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  verifyEmail: (token: string) =>
    apiRequest<{ ok: boolean; user: UserProfile; message: string }>('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token }),
    }),
  resendVerification: (email: string) =>
    apiRequest<{
      ok: boolean;
      already_verified?: boolean;
      email_sent: boolean;
      smtp_configured: boolean;
      message: string;
    }>('/api/auth/resend-verification', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  forgotPassword: (email: string) =>
    apiRequest<{
      ok: boolean;
      email_sent: boolean;
      smtp_configured: boolean;
      message: string;
    }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  resetPassword: (body: { token: string; new_password: string }) =>
    apiRequest<{ ok: boolean; message: string }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  login: (body: { email: string; password: string; role?: UserRole }) =>
    apiRequest<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  logout: () => apiRequest<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  getMe: () => apiRequest<{ user: UserProfile }>('/api/auth/me'),
  updateProfile: (body: {
    full_name?: string;
    department_id?: number | null;
    semester_id?: number | null;
    enrollment_no?: string | null;
    current_password?: string;
    new_password?: string;
  }) =>
    apiRequest<{ user: UserProfile }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  // Academic Structure (Departments, Semesters, Subjects, Categories)
  getDepartments: () => apiRequest<{ departments: Department[] }>('/api/departments'),
  createDepartment: (body: {
    name: string;
    code: string;
    level?: ProgrammeLevel;
    duration_years?: number;
    total_semesters?: number;
    description: string;
    auto_create_semesters?: boolean;
  }) =>
    apiRequest<{ department: Department }>('/api/departments', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateDepartment: (
    id: number,
    body: {
      name?: string;
      code?: string;
      level?: ProgrammeLevel;
      duration_years?: number;
      total_semesters?: number;
      description?: string;
      is_active?: boolean;
    }
  ) =>
    apiRequest<{ department: Department }>(`/api/departments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteDepartment: (id: number) =>
    apiRequest<{ ok: boolean }>(`/api/departments/${id}`, { method: 'DELETE' }),

  getSemesters: (departmentId?: number) =>
    apiRequest<{ semesters: Semester[] }>(
      departmentId ? `/api/semesters?department_id=${departmentId}` : '/api/semesters'
    ),
  createSemester: (body: { department_id: number; number: number; label?: string }) =>
    apiRequest<{ semester: Semester }>('/api/semesters', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteSemester: (id: number) =>
    apiRequest<{ ok: boolean }>(`/api/semesters/${id}`, { method: 'DELETE' }),

  getSubjects: (filters?: { department_id?: number; semester_id?: number }) => {
    const params = new URLSearchParams();
    if (filters?.department_id) params.set('department_id', String(filters.department_id));
    if (filters?.semester_id) params.set('semester_id', String(filters.semester_id));
    const qs = params.toString();
    return apiRequest<{ subjects: Subject[] }>(qs ? `/api/subjects?${qs}` : '/api/subjects');
  },
  createSubject: (body: {
    department_id: number;
    semester_id: number;
    code: string;
    name: string;
    credits: number;
  }) =>
    apiRequest<{ subject: Subject }>('/api/subjects', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteSubject: (id: number) =>
    apiRequest<{ ok: boolean }>(`/api/subjects/${id}`, { method: 'DELETE' }),

  getCategories: () => apiRequest<{ categories: ResourceCategory[] }>('/api/categories'),
  createCategory: (body: { name: string; description: string }) =>
    apiRequest<{ category: ResourceCategory }>('/api/categories', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteCategory: (id: number) =>
    apiRequest<{ ok: boolean }>(`/api/categories/${id}`, { method: 'DELETE' }),

  // Resources & Versions
  getResources: (filters?: {
    department_id?: number;
    semester_id?: number;
    subject_id?: number;
    category_id?: number;
    academic_year?: string;
    file_type?: string;
    status?: string;
    mine?: boolean;
    q?: string;
    sort?: string;
  }) => {
    const params = new URLSearchParams();
    if (filters?.department_id) params.set('department_id', String(filters.department_id));
    if (filters?.semester_id) params.set('semester_id', String(filters.semester_id));
    if (filters?.subject_id) params.set('subject_id', String(filters.subject_id));
    if (filters?.category_id) params.set('category_id', String(filters.category_id));
    if (filters?.academic_year) params.set('academic_year', filters.academic_year);
    if (filters?.file_type) params.set('file_type', filters.file_type);
    if (filters?.status) params.set('status', filters.status);
    if (filters?.mine) params.set('mine', 'true');
    if (filters?.q) params.set('q', filters.q);
    if (filters?.sort) params.set('sort', filters.sort);
    const qs = params.toString();
    return apiRequest<{ resources: AcademicResource[] }>(qs ? `/api/resources?${qs}` : '/api/resources');
  },
  getResourceDetail: (id: number) =>
    apiRequest<{ resource: AcademicResource; history: ApprovalHistoryItem[] }>(`/api/resources/${id}`),
  getResourceVersions: (id: number) =>
    apiRequest<{ versions: ResourceVersionItem[] }>(`/api/resources/${id}/versions`),
  uploadResource: (body: {
    title: string;
    description: string;
    department_id: number;
    semester_id: number;
    subject_id: number;
    category_id: number;
    academic_year?: string;
    keywords?: string;
    filename: string;
    file_data: string;
  }) =>
    apiRequest<{ resource: AcademicResource }>('/api/resources', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateResource: (
    id: number,
    body: {
      title?: string;
      description?: string;
      department_id?: number;
      semester_id?: number;
      subject_id?: number;
      category_id?: number;
      academic_year?: string;
      keywords?: string;
      change_notes?: string;
      filename?: string;
      file_data?: string;
    }
  ) =>
    apiRequest<{
      resource: AcademicResource;
      pending_version?: ResourceVersionItem;
      message?: string;
    }>(`/api/resources/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  // Favourites & Recent
  getFavourites: () => apiRequest<{ resources: AcademicResource[] }>('/api/favourites'),
  addFavourite: (resourceId: number) =>
    apiRequest<{ ok: boolean; is_favourite: boolean }>(`/api/favourites/${resourceId}`, { method: 'POST' }),
  removeFavourite: (resourceId: number) =>
    apiRequest<{ ok: boolean; is_favourite: boolean }>(`/api/favourites/${resourceId}`, { method: 'DELETE' }),
  getRecentDownloads: () => apiRequest<{ recent: RecentDownloadItem[] }>('/api/recent-downloads'),

  // Notifications
  getNotifications: () =>
    apiRequest<{ notifications: NotificationItem[]; unread_count: number }>('/api/notifications'),
  markNotificationRead: (id: number) =>
    apiRequest<{ notification: NotificationItem }>(`/api/notifications/${id}/read`, { method: 'PATCH' }),
  markAllNotificationsRead: () =>
    apiRequest<{ ok: boolean; marked_read: number }>('/api/notifications/read-all', { method: 'POST' }),

  // Admin Governance
  getPendingResources: () => apiRequest<{ resources: AcademicResource[] }>('/api/admin/resources/pending'),
  getPendingResourceVersions: () =>
    apiRequest<{ versions: ResourceVersionItem[] }>('/api/admin/resource-versions/pending'),
  approveResourceVersion: (versionId: number, comment?: string) =>
    apiRequest<{ resource: AcademicResource; version: ResourceVersionItem }>(
      `/api/admin/resource-versions/${versionId}/approve`,
      {
        method: 'POST',
        body: JSON.stringify({ comment }),
      }
    ),
  rejectResourceVersion: (versionId: number, comment: string) =>
    apiRequest<{ version: ResourceVersionItem; resource: AcademicResource | null }>(
      `/api/admin/resource-versions/${versionId}/reject`,
      {
        method: 'POST',
        body: JSON.stringify({ comment }),
      }
    ),
  approveResource: (id: number, comment?: string) =>
    apiRequest<{ resource: AcademicResource }>(`/api/admin/resources/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify({ comment }),
    }),
  rejectResource: (id: number, comment: string) =>
    apiRequest<{ resource: AcademicResource }>(`/api/admin/resources/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ comment }),
    }),
  archiveResource: (id: number, comment?: string) =>
    apiRequest<{ resource: AcademicResource }>(`/api/admin/resources/${id}/archive`, {
      method: 'POST',
      body: JSON.stringify({ comment }),
    }),
  getApprovalHistory: () => apiRequest<{ history: ApprovalHistoryItem[] }>('/api/admin/approval-history'),
  getAdminUsers: (role?: string) =>
    apiRequest<{ users: UserProfile[] }>(role ? `/api/admin/users?role=${role}` : '/api/admin/users'),
  createAdminUser: (body: {
    full_name: string;
    email: string;
    password: string;
    role: UserRole;
    department_id?: number | null;
    authorised_department_ids?: number[];
    semester_id?: number | null;
    enrollment_no?: string;
  }) =>
    apiRequest<{ user: UserProfile }>('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  toggleUserStatus: (id: number, is_active: boolean) =>
    apiRequest<{ user: UserProfile }>(`/api/admin/users/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ is_active }),
    }),
  adminVerifyUserEmail: (id: number) =>
    apiRequest<{ user: UserProfile }>(`/api/admin/users/${id}/verify-email`, {
      method: 'POST',
    }),
  updateAdminUserDepartments: (
    id: number,
    body: {
      department_id?: number | null;
      semester_id?: number | null;
      authorised_department_ids?: number[];
    }
  ) =>
    apiRequest<{ user: UserProfile }>(`/api/admin/users/${id}/departments`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  getAdminFacultyAssignments: (filters?: { status?: FacultyDepartmentApprovalStatus; faculty_id?: number }) => {
    const params = new URLSearchParams();
    if (filters?.status) params.set('status', filters.status);
    if (filters?.faculty_id) params.set('faculty_id', String(filters.faculty_id));
    const qs = params.toString();
    return apiRequest<{ assignments: FacultyDepartmentAssignment[] }>(
      qs ? `/api/admin/faculty-department-assignments?${qs}` : '/api/admin/faculty-department-assignments'
    );
  },
  addAdminFacultyAssignment: (body: { faculty_id: number; department_id: number }) =>
    apiRequest<{ assignment: FacultyDepartmentAssignment; user: UserProfile }>(
      '/api/admin/faculty-department-assignments',
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),
  reviewAdminFacultyAssignment: (
    assignmentId: number,
    approval_status: 'APPROVED' | 'REJECTED'
  ) =>
    apiRequest<{ assignment: FacultyDepartmentAssignment; user: UserProfile | null }>(
      `/api/admin/faculty-department-assignments/${assignmentId}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ approval_status }),
      }
    ),
  deleteAdminFacultyAssignment: (assignmentId: number) =>
    apiRequest<{ ok: boolean; user: UserProfile | null }>(
      `/api/admin/faculty-department-assignments/${assignmentId}`,
      { method: 'DELETE' }
    ),
  requestFacultyDepartment: (department_id: number) =>
    apiRequest<{ assignment: FacultyDepartmentAssignment; user: UserProfile }>(
      '/api/faculty/department-assignments',
      {
        method: 'POST',
        body: JSON.stringify({ department_id }),
      }
    ),
  getAdminStats: () => apiRequest<{ stats: AdminStats }>('/api/admin/stats'),
  getAdminAnalytics: (filters?: { department_id?: number; date_from?: string; date_to?: string }) => {
    const params = new URLSearchParams();
    if (filters?.department_id) params.set('department_id', String(filters.department_id));
    if (filters?.date_from) params.set('date_from', filters.date_from);
    if (filters?.date_to) params.set('date_to', filters.date_to);
    const qs = params.toString();
    return apiRequest<{ analytics: AdminAnalyticsData }>(
      qs ? `/api/admin/analytics?${qs}` : '/api/admin/analytics'
    );
  },
  getAdminAuditLogs: (limit?: number) =>
    apiRequest<{ logs: AuditLogItem[] }>(limit ? `/api/admin/audit-logs?limit=${limit}` : '/api/admin/audit-logs'),
  sendAdminAnnouncement: (body: {
    title: string;
    message: string;
    audience: 'ALL' | 'STUDENT' | 'FACULTY' | 'DEPARTMENT';
    department_id?: number | null;
  }) =>
    apiRequest<{ ok: boolean; recipient_count: number; smtp_configured: boolean }>('/api/admin/announcements', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  verifyAdminSmtp: () =>
    apiRequest<{
      configured: boolean;
      ok: boolean;
      host: string | null;
      port: number | null;
      secure: boolean;
      from_configured: boolean;
      error?: string;
    }>('/api/admin/smtp/verify', { method: 'POST' }),
  sendAdminTestEmail: (to: string) =>
    apiRequest<{
      configured: boolean;
      sent: boolean;
      to: string;
      message_id: string | null;
      message: string;
    }>('/api/admin/smtp/test-email', {
      method: 'POST',
      body: JSON.stringify({ to }),
    }),

  // Admin Backups
  getAdminBackups: () =>
    apiRequest<{
      backups: BackupRecord[];
      storage: {
        database_size_bytes: number;
        uploads_file_count: number;
        uploads_size_bytes: number;
        backups_count: number;
        backups_total_bytes: number;
      };
      automated_schedule_configured: boolean;
    }>('/api/admin/backups'),
  createAdminBackup: (body?: { label?: string; include_uploads?: boolean }) =>
    apiRequest<{
      backup: BackupRecord;
      storage: {
        database_size_bytes: number;
        uploads_file_count: number;
        uploads_size_bytes: number;
        backups_count: number;
        backups_total_bytes: number;
      };
    }>('/api/admin/backups', {
      method: 'POST',
      body: JSON.stringify(body ?? {}),
    }),
  restoreAdminBackup: (backupId: number, confirm: string) =>
    apiRequest<{
      ok: boolean;
      restored_backup: BackupRecord;
      safety_backup: BackupRecord;
      message: string;
    }>(`/api/admin/backups/${backupId}/restore`, {
      method: 'POST',
      body: JSON.stringify({ confirm }),
    }),

  // Resource Requests
  getResourceRequests: (mine?: boolean) =>
    apiRequest<{ requests: ResourceRequest[] }>(
      mine ? '/api/resource-requests?mine=true' : '/api/resource-requests'
    ),
  createResourceRequest: (body: {
    department_id: number;
    semester_id: number;
    subject_id: number;
    category_id: number;
    title: string;
    description: string;
  }) =>
    apiRequest<{ request: ResourceRequest }>('/api/resource-requests', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateResourceRequest: (id: number, body: { status: RequestStatus; staff_note?: string }) =>
    apiRequest<{ request: ResourceRequest }>(`/api/resource-requests/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
};

export async function fetchResourcePreviewBlobUrl(resourceId: number): Promise<string> {
  const headers: Record<string, string> = {};
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  const res = await fetch(`/api/resources/${resourceId}/preview`, {
    credentials: 'same-origin',
    headers,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Unable to preview document.' }));
    throw new Error(err.error || 'Unable to preview document.');
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function fetchResourceVersionPreviewBlobUrl(
  resourceId: number,
  versionId: number
): Promise<string> {
  const headers: Record<string, string> = {};
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  const res = await fetch(`/api/resources/${resourceId}/versions/${versionId}/preview`, {
    credentials: 'same-origin',
    headers,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Unable to preview document version.' }));
    throw new Error(err.error || 'Unable to preview document version.');
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function downloadResourceFile(resource: AcademicResource): Promise<void> {
  const headers: Record<string, string> = {};
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  const res = await fetch(`/api/resources/${resource.id}/download`, {
    credentials: 'same-origin',
    headers,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Unable to download document.' }));
    throw new Error(err.error || 'Unable to download document.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = resource.original_filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadAdminBackupSnapshot(backup: BackupRecord): Promise<void> {
  const headers: Record<string, string> = {};
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  const res = await fetch(`/api/admin/backups/${backup.id}/download`, {
    credentials: 'same-origin',
    headers,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Unable to download backup snapshot.' }));
    throw new Error(err.error || 'Unable to download backup snapshot.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `sgc-backup-${backup.id}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read file from disk.'));
    reader.readAsDataURL(file);
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

export function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}
