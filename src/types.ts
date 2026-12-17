export type UserRole = 'STUDENT' | 'FACULTY' | 'ADMIN';

export type ResourceStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'ARCHIVED';

export type ResourceVersionStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUPERSEDED';

export type RequestStatus = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'REJECTED';

export type ApprovalAction = 'SUBMITTED' | 'RESUBMITTED' | 'APPROVED' | 'REJECTED' | 'ARCHIVED';

export type FacultyDepartmentApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export type NotificationType =
  | 'RESOURCE_APPROVED'
  | 'RESOURCE_REJECTED'
  | 'RESOURCE_SUBMITTED'
  | 'RESOURCE_VERSION_SUBMITTED'
  | 'RESOURCE_REQUEST_CREATED'
  | 'RESOURCE_REQUEST_UPDATED'
  | 'FACULTY_REGISTERED'
  | 'STUDENT_REGISTERED'
  | 'FACULTY_DEPT_REQUESTED'
  | 'FACULTY_DEPT_DECISION'
  | 'ANNOUNCEMENT'
  | 'ACCOUNT_VERIFIED';

export type BackupStatus = 'COMPLETED' | 'FAILED' | 'RESTORED';

export interface FacultyDepartmentAssignment {
  assignment_id: number;
  college_id: number;
  faculty_id: number;
  faculty_name?: string;
  faculty_email?: string;
  faculty_enrollment_no?: string | null;
  department_id: number;
  department_name?: string;
  department_code?: string;
  department_level?: ProgrammeLevel;
  approval_status: FacultyDepartmentApprovalStatus;
  approved_by: number | null;
  approved_by_name?: string | null;
  approved_at: string | null;
  created_at: string;
}

export interface College {
  id: number;
  name: string;
  code: string;
  domain: string;
  plan: string;
  created_at: string;
}

export interface UserProfile {
  id: number;
  college_id: number;
  college_name: string;
  full_name: string;
  email: string;
  role: UserRole;
  department_id: number | null;
  department_name?: string | null;
  authorised_department_ids?: number[];
  authorised_department_names?: string[];
  faculty_department_assignments?: FacultyDepartmentAssignment[];
  semester_id: number | null;
  semester_label?: string | null;
  enrollment_no: string | null;
  email_verified: boolean;
  email_verified_at?: string | null;
  is_active: boolean;
  created_at: string;
}

export type ProgrammeLevel = 'UG' | 'PG' | 'DIPLOMA';

export interface Department {
  id: number;
  college_id: number;
  name: string;
  code: string;
  level: ProgrammeLevel;
  duration_years: number;
  total_semesters: number;
  is_active: boolean;
  description: string;
  created_at: string;
  semester_count?: number;
  subject_count?: number;
  resource_count?: number;
  student_count?: number;
}

export interface Semester {
  id: number;
  college_id: number;
  department_id: number;
  department_name?: string;
  department_code?: string;
  number: number;
  label: string;
  created_at: string;
  subject_count?: number;
}

export interface Subject {
  id: number;
  college_id: number;
  department_id: number;
  department_name?: string;
  department_code?: string;
  semester_id: number;
  semester_label?: string;
  semester_number?: number;
  code: string;
  name: string;
  credits: number;
  created_at: string;
  resource_count?: number;
}

export interface ResourceCategory {
  id: number;
  college_id: number;
  name: string;
  slug: string;
  description: string;
  created_at: string;
  resource_count?: number;
}

export interface ResourceVersionItem {
  id: number;
  college_id: number;
  resource_id: number;
  version_number: number;
  title: string;
  description: string;
  category_id: number;
  category_name: string;
  academic_year: string;
  keywords: string;
  original_filename: string;
  mime_type: string;
  file_size: number;
  uploaded_by: number;
  uploader_name: string;
  uploader_email: string;
  status: ResourceVersionStatus;
  reviewed_by: number | null;
  reviewer_name: string | null;
  reviewed_at: string | null;
  rejection_reason: string | null;
  change_notes: string | null;
  created_at: string;
  // Populated on pending version queues for admin review
  resource_title?: string;
  department_id?: number;
  department_name?: string;
  department_code?: string;
  semester_label?: string;
  subject_code?: string;
  subject_name?: string;
}

export interface AcademicResource {
  id: number;
  college_id: number;
  title: string;
  description: string;
  department_id: number;
  department_name: string;
  department_code: string;
  semester_id: number;
  semester_label: string;
  semester_number: number;
  subject_id: number;
  subject_code: string;
  subject_name: string;
  category_id: number;
  category_name: string;
  academic_year: string;
  keywords: string;
  original_filename: string;
  mime_type: string;
  file_size: number;
  uploaded_by: number;
  uploader_name: string;
  uploader_email: string;
  status: ResourceStatus;
  rejection_comment: string | null;
  download_count: number;
  version: number;
  has_pending_version?: boolean;
  pending_version_number?: number | null;
  version_count?: number;
  is_favourite?: boolean;
  created_at: string;
  updated_at: string;
}

export interface ResourceRequest {
  id: number;
  college_id: number;
  student_id: number;
  student_name: string;
  student_email: string;
  department_id: number;
  department_name: string;
  department_code: string;
  semester_id: number;
  semester_label: string;
  subject_id: number;
  subject_code: string;
  subject_name: string;
  category_id: number;
  category_name: string;
  title: string;
  description: string;
  status: RequestStatus;
  staff_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApprovalHistoryItem {
  id: number;
  college_id: number;
  resource_id: number;
  resource_title: string;
  subject_code: string;
  department_code: string;
  reviewer_id: number;
  reviewer_name: string;
  reviewer_role: UserRole;
  action: ApprovalAction;
  comment: string | null;
  created_at: string;
}

export interface AuditLogItem {
  id: number;
  college_id: number;
  actor_id: number | null;
  actor_name: string;
  actor_role: UserRole | 'SYSTEM';
  action: string;
  target_type: string;
  target_id: number | null;
  details: string;
  created_at: string;
}

export interface NotificationItem {
  id: number;
  college_id: number;
  user_id: number;
  type: NotificationType;
  title: string;
  message: string;
  link_section: string | null;
  related_id: number | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface BackupRecord {
  id: number;
  college_id: number;
  backup_name: string;
  created_by: number | null;
  created_by_name: string;
  status: BackupStatus;
  includes_database: boolean;
  includes_uploads: boolean;
  file_count: number;
  total_size_bytes: number;
  error_message: string | null;
  created_at: string;
  restored_at: string | null;
  restored_by_name: string | null;
}

export interface RecentDownloadItem {
  id: number;
  resource_id: number;
  downloaded_at: string;
  resource: AcademicResource;
}

export interface AdminStats {
  total_students: number;
  total_faculty: number;
  active_users: number;
  unverified_users: number;
  total_departments: number;
  total_semesters: number;
  total_subjects: number;
  total_resources: number;
  pending_approvals: number;
  pending_version_approvals: number;
  approved_resources: number;
  rejected_resources: number;
  archived_resources: number;
  total_downloads: number;
  open_requests: number;
  pending_faculty_assignments?: number;
  by_department: Array<{
    department_id: number;
    code: string;
    name: string;
    approved_count: number;
    pending_count: number;
    download_count: number;
  }>;
  by_category: Array<{
    category_id: number;
    name: string;
    resource_count: number;
  }>;
  recent_activity: ApprovalHistoryItem[];
}

export interface AdminAnalyticsData {
  summary: {
    total_students: number;
    total_faculty: number;
    total_active_accounts: number;
    unverified_accounts: number;
    resources_uploaded: number;
    approved_resources: number;
    pending_resources: number;
    rejected_resources: number;
    archived_resources: number;
    student_resource_requests: number;
    total_downloads: number;
  };
  department_resource_counts: Array<{
    department_id: number;
    code: string;
    name: string;
    total_resources: number;
    approved_count: number;
    pending_count: number;
    rejected_count: number;
    download_count: number;
    request_count: number;
  }>;
  most_downloaded_resources: Array<{
    id: number;
    title: string;
    department_name: string;
    subject_code: string;
    category_name: string;
    download_count: number;
    version: number;
    academic_year: string;
  }>;
  monthly_upload_activity: Array<{
    month: string;
    label: string;
    uploads: number;
    approved: number;
    pending: number;
    rejected: number;
  }>;
  most_active_departments: Array<{
    department_id: number;
    code: string;
    name: string;
    uploads: number;
    downloads: number;
    requests: number;
    activity_score: number;
  }>;
}

export interface AuthBootstrapStatus {
  admin_configured: boolean;
  admin_env_override: boolean;
  smtp_configured: boolean;
  college: College;
  departments: Department[];
  semesters: Semester[];
}
