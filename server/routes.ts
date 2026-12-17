import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response, Router } from 'express';
import express from 'express';
import type {
  AcademicResource,
  AdminAnalyticsData,
  AdminStats,
  ApprovalHistoryItem,
  BackupRecord,
  FacultyDepartmentApprovalStatus,
  FacultyDepartmentAssignment,
  ProgrammeLevel,
  RecentDownloadItem,
  RequestStatus,
  ResourceRequest,
  ResourceStatus,
  ResourceVersionItem,
  UserProfile,
  UserRole,
} from '../src/types.ts';
import {
  checkRateLimit,
  clearRateLimit,
  clearSessionCookie,
  deleteUploadFileSafe,
  extractSessionCookie,
  generateOpaqueToken,
  getClientIp,
  hashOpaqueToken,
  hashPassword,
  issueSessionToken,
  isValidEmail,
  recordRateLimitHit,
  registerRevocationChecker,
  resolveConfinedUploadPath,
  revokeSessionToken,
  setSessionCookie,
  timingSafeStringCompare,
  validateBase64Upload,
  validateRoleEmailDomain,
  verifyPassword,
  verifySessionToken,
  writeUploadFile,
} from './security.ts';
import {
  allocateId,
  deriveAcademicYear,
  getDb,
  saveDb,
  type StoredBackupRecord,
  type StoredFacultyDepartmentAssignment,
  type StoredResource,
  type StoredResourceVersion,
  type StoredUser,
} from './store.ts';
import { escapeHtml, getAppBaseUrl, isSmtpConfigured, sendAppEmail, verifySmtpConnection } from './mailer.ts';
import {
  createNotification,
  deliverNotificationEmail,
  notifyAdmins,
  notifyDepartmentFaculty,
  notifyDepartmentStudents,
  recordAuditLog,
} from './notifications.ts';
import {
  createFullBackup,
  getBackupDatabaseFilePath,
  getStorageSummary,
  restoreFromBackup,
} from './backups.ts';

interface AuthRequest extends Request {
  authUser?: StoredUser;
  authToken?: string;
}

const VERIFICATION_TOKEN_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours
const RESET_TOKEN_TTL_MS = 1000 * 60 * 60; // 1 hour
const LOGIN_RATE_WINDOW_MS = 1000 * 60 * 15; // 15 minutes
const LOGIN_MAX_ATTEMPTS = 8;

// Connect persisted session revocations to token verification
registerRevocationChecker((jti: string) => {
  const db = getDb();
  return db.revoked_sessions.some((s) => s.jti === jti);
});

function getEnvAdminPasscode(): string {
  return (process.env.ADMIN_PASSCODE ?? '').trim();
}

function getFacultyAuthorisedDepartmentIds(user: StoredUser): number[] {
  if (user.role !== 'FACULTY') return [];
  const db = getDb();
  const validDeptIds = new Set(
    db.departments.filter((d) => d.college_id === user.college_id).map((d) => d.id)
  );
  const ids = new Set<number>();
  for (const assignment of db.faculty_department_assignments) {
    if (
      assignment.college_id === user.college_id &&
      assignment.faculty_id === user.id &&
      assignment.approval_status === 'APPROVED' &&
      validDeptIds.has(assignment.department_id)
    ) {
      ids.add(assignment.department_id);
    }
  }
  return Array.from(ids);
}

function syncFacultyLegacyDepartmentFields(user: StoredUser, preferredPrimaryId?: number | null): void {
  if (user.role !== 'FACULTY') return;
  const approvedIds = getFacultyAuthorisedDepartmentIds(user);
  user.authorised_department_ids = approvedIds;
  if (preferredPrimaryId && approvedIds.includes(preferredPrimaryId)) {
    user.department_id = preferredPrimaryId;
  } else if (user.department_id !== null && approvedIds.includes(user.department_id)) {
    // Keep existing primary department when still approved
  } else {
    user.department_id = approvedIds[0] ?? null;
  }
}

function hydrateFacultyAssignment(a: StoredFacultyDepartmentAssignment): FacultyDepartmentAssignment {
  const db = getDb();
  const faculty = db.users.find((u) => u.id === a.faculty_id && u.college_id === a.college_id);
  const dept = db.departments.find((d) => d.id === a.department_id && d.college_id === a.college_id);
  const approver = a.approved_by
    ? db.users.find((u) => u.id === a.approved_by && u.college_id === a.college_id)
    : undefined;
  return {
    assignment_id: a.assignment_id,
    college_id: a.college_id,
    faculty_id: a.faculty_id,
    faculty_name: faculty?.full_name ?? 'Faculty Member',
    faculty_email: faculty?.email ?? '',
    faculty_enrollment_no: faculty?.enrollment_no ?? null,
    department_id: a.department_id,
    department_name: dept?.name ?? 'Unknown Department',
    department_code: dept?.code ?? 'N/A',
    department_level: dept?.level ?? 'UG',
    approval_status: a.approval_status,
    approved_by: a.approved_by,
    approved_by_name: approver?.full_name ?? null,
    approved_at: a.approved_at,
    created_at: a.created_at,
  };
}

function toUserProfile(user: StoredUser): UserProfile {
  const db = getDb();
  const college = db.colleges.find((c) => c.id === user.college_id);
  const dept = user.department_id
    ? db.departments.find((d) => d.id === user.department_id && d.college_id === user.college_id)
    : undefined;
  const sem = user.semester_id
    ? db.semesters.find((s) => s.id === user.semester_id && s.college_id === user.college_id)
    : undefined;

  const authorisedDeptIds = user.role === 'FACULTY' ? getFacultyAuthorisedDepartmentIds(user) : undefined;
  const authorisedDeptNames =
    authorisedDeptIds !== undefined
      ? authorisedDeptIds
          .map((id) => db.departments.find((d) => d.id === id && d.college_id === user.college_id)?.name)
          .filter((name): name is string => Boolean(name))
      : undefined;

  const statusOrder: Record<FacultyDepartmentApprovalStatus, number> = {
    PENDING: 0,
    APPROVED: 1,
    REJECTED: 2,
  };
  const facultyAssignments =
    user.role === 'FACULTY'
      ? db.faculty_department_assignments
          .filter((a) => a.college_id === user.college_id && a.faculty_id === user.id)
          .map(hydrateFacultyAssignment)
          .sort(
            (a, b) =>
              statusOrder[a.approval_status] - statusOrder[b.approval_status] ||
              (a.department_name ?? '').localeCompare(b.department_name ?? '')
          )
      : undefined;

  return {
    id: user.id,
    college_id: user.college_id,
    college_name: college?.name ?? 'Campus Resource Hub',
    full_name: user.full_name,
    email: user.email,
    role: user.role,
    department_id: user.department_id,
    department_name: dept?.name ?? null,
    authorised_department_ids: authorisedDeptIds,
    authorised_department_names: authorisedDeptNames,
    faculty_department_assignments: facultyAssignments,
    semester_id: user.semester_id,
    semester_label: sem?.label ?? null,
    enrollment_no: user.enrollment_no,
    email_verified: Boolean(user.email_verified),
    email_verified_at: user.email_verified_at ?? null,
    is_active: user.is_active,
    created_at: user.created_at,
  };
}

function hydrateResourceVersion(v: StoredResourceVersion): ResourceVersionItem {
  const db = getDb();
  const cat = db.resource_categories.find((c) => c.id === v.category_id);
  const uploader = db.users.find((u) => u.id === v.uploaded_by);
  const reviewer = v.reviewed_by ? db.users.find((u) => u.id === v.reviewed_by) : undefined;
  const resource = db.resources.find((r) => r.id === v.resource_id);
  const dept = resource ? db.departments.find((d) => d.id === resource.department_id) : undefined;
  const sem = resource ? db.semesters.find((s) => s.id === resource.semester_id) : undefined;
  const subj = resource ? db.subjects.find((s) => s.id === resource.subject_id) : undefined;

  return {
    id: v.id,
    college_id: v.college_id,
    resource_id: v.resource_id,
    version_number: v.version_number,
    title: v.title,
    description: v.description,
    category_id: v.category_id,
    category_name: cat?.name ?? 'Uncategorised',
    academic_year: v.academic_year,
    keywords: v.keywords,
    original_filename: v.original_filename,
    mime_type: v.mime_type,
    file_size: v.file_size,
    uploaded_by: v.uploaded_by,
    uploader_name: uploader?.full_name ?? 'Faculty Member',
    uploader_email: uploader?.email ?? '',
    status: v.status,
    reviewed_by: v.reviewed_by,
    reviewer_name: reviewer?.full_name ?? null,
    reviewed_at: v.reviewed_at,
    rejection_reason: v.rejection_reason,
    change_notes: v.change_notes,
    created_at: v.created_at,
    resource_title: resource?.title,
    department_id: resource?.department_id,
    department_name: dept?.name,
    department_code: dept?.code,
    semester_label: sem?.label,
    subject_code: subj?.code,
    subject_name: subj?.name,
  };
}

function hydrateBackupRecord(b: StoredBackupRecord): BackupRecord {
  return {
    id: b.id,
    college_id: b.college_id,
    backup_name: b.backup_name,
    created_by: b.created_by,
    created_by_name: b.created_by_name,
    status: b.status,
    includes_database: b.includes_database,
    includes_uploads: b.includes_uploads,
    file_count: b.file_count,
    total_size_bytes: b.total_size_bytes,
    error_message: b.error_message,
    created_at: b.created_at,
    restored_at: b.restored_at,
    restored_by_name: b.restored_by_name,
  };
}

function hydrateResource(res: StoredResource, viewerUserId?: number): AcademicResource {
  const db = getDb();
  const dept = db.departments.find((d) => d.id === res.department_id);
  const sem = db.semesters.find((s) => s.id === res.semester_id);
  const subj = db.subjects.find((s) => s.id === res.subject_id);
  const cat = db.resource_categories.find((c) => c.id === res.category_id);
  const uploader = db.users.find((u) => u.id === res.uploaded_by);
  const isFav =
    viewerUserId !== undefined
      ? db.favourites.some(
          (f) => f.college_id === res.college_id && f.user_id === viewerUserId && f.resource_id === res.id
        )
      : false;
  const versions = db.resource_versions.filter((v) => v.resource_id === res.id && v.college_id === res.college_id);
  const pendingVer = versions
    .filter((v) => v.status === 'PENDING' && res.status === 'APPROVED')
    .sort((a, b) => b.version_number - a.version_number)[0];

  return {
    id: res.id,
    college_id: res.college_id,
    title: res.title,
    description: res.description,
    department_id: res.department_id,
    department_name: dept?.name ?? 'Unknown Department',
    department_code: dept?.code ?? 'N/A',
    semester_id: res.semester_id,
    semester_label: sem?.label ?? 'Unknown Semester',
    semester_number: sem?.number ?? 0,
    subject_id: res.subject_id,
    subject_code: subj?.code ?? 'N/A',
    subject_name: subj?.name ?? 'Unknown Subject',
    category_id: res.category_id,
    category_name: cat?.name ?? 'Uncategorised',
    academic_year: res.academic_year || deriveAcademicYear(res.created_at),
    keywords: res.keywords ?? '',
    original_filename: res.original_filename,
    mime_type: res.mime_type,
    file_size: res.file_size,
    uploaded_by: res.uploaded_by,
    uploader_name: uploader?.full_name ?? 'Faculty Member',
    uploader_email: uploader?.email ?? '',
    status: res.status,
    rejection_comment: res.rejection_comment,
    download_count: res.download_count,
    version: res.version,
    has_pending_version: Boolean(pendingVer),
    pending_version_number: pendingVer ? pendingVer.version_number : null,
    version_count: Math.max(1, versions.length),
    is_favourite: isFav,
    created_at: res.created_at,
    updated_at: res.updated_at,
  };
}

function hydrateApprovalHistory(collegeId: number, resourceIdFilter?: number): ApprovalHistoryItem[] {
  const db = getDb();
  return db.approval_history
    .filter((h) => h.college_id === collegeId && (resourceIdFilter === undefined || h.resource_id === resourceIdFilter))
    .slice()
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((h) => {
      const resource = db.resources.find((r) => r.id === h.resource_id);
      const subj = resource ? db.subjects.find((s) => s.id === resource.subject_id) : undefined;
      const dept = resource ? db.departments.find((d) => d.id === resource.department_id) : undefined;
      const reviewer = db.users.find((u) => u.id === h.reviewer_id);
      return {
        id: h.id,
        college_id: h.college_id,
        resource_id: h.resource_id,
        resource_title: resource?.title ?? `Resource #${h.resource_id}`,
        subject_code: subj?.code ?? 'N/A',
        department_code: dept?.code ?? 'N/A',
        reviewer_id: h.reviewer_id,
        reviewer_name: reviewer?.full_name ?? 'System',
        reviewer_role: reviewer?.role ?? 'ADMIN',
        action: h.action,
        comment: h.comment,
        created_at: h.created_at,
      };
    });
}

function hydrateRequest(r: ReturnType<typeof getDb>['resource_requests'][number]): ResourceRequest {
  const db = getDb();
  const student = db.users.find((u) => u.id === r.student_id);
  const dept = db.departments.find((d) => d.id === r.department_id);
  const sem = db.semesters.find((s) => s.id === r.semester_id);
  const subj = db.subjects.find((s) => s.id === r.subject_id);
  const cat = db.resource_categories.find((c) => c.id === r.category_id);

  return {
    id: r.id,
    college_id: r.college_id,
    student_id: r.student_id,
    student_name: student?.full_name ?? 'Student',
    student_email: student?.email ?? '',
    department_id: r.department_id,
    department_name: dept?.name ?? 'Unknown Department',
    department_code: dept?.code ?? 'N/A',
    semester_id: r.semester_id,
    semester_label: sem?.label ?? 'Unknown Semester',
    subject_id: r.subject_id,
    subject_code: subj?.code ?? 'N/A',
    subject_name: subj?.name ?? 'Unknown Subject',
    category_id: r.category_id,
    category_name: cat?.name ?? 'Study Materials',
    title: r.title,
    description: r.description,
    status: r.status,
    staff_note: r.staff_note,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function verifyCookieCsrf(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  const customHeader = String(req.headers['x-requested-with'] ?? '').trim();
  if (customHeader === 'CampusResourceHub' || customHeader === 'XMLHttpRequest') {
    return true;
  }
  const origin = String(req.headers.origin ?? '').trim();
  const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '').trim();
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  let token = '';
  let authenticatedViaCookie = false;

  if (header && header.startsWith('Bearer ')) {
    token = header.slice('Bearer '.length).trim();
  } else {
    const cookieToken = extractSessionCookie(req);
    if (cookieToken) {
      token = cookieToken;
      authenticatedViaCookie = true;
    }
  }

  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  if (authenticatedViaCookie && !verifyCookieCsrf(req)) {
    res.status(403).json({ error: 'Cross-site request validation failed.' });
    return;
  }

  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Your session has expired or been signed out. Please sign in again.' });
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.id === payload.uid && u.college_id === payload.cid);
  if (!user || !user.is_active) {
    res.status(403).json({ error: 'This account is inactive or no longer authorised.' });
    return;
  }
  if (user.role !== 'ADMIN' && !user.email_verified) {
    res.status(403).json({ error: 'Please verify your email address before accessing the portal.' });
    return;
  }
  req.authUser = user;
  req.authToken = token;
  next();
}

function requireRoles(...roles: UserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!roles.includes(req.authUser.role)) {
      res.status(403).json({ error: 'You do not have permission to perform this action.' });
      return;
    }
    next();
  };
}

function parsePositiveInt(value: unknown): number | null {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}

function canViewerAccessResource(user: StoredUser, resource: StoredResource): boolean {
  if (resource.college_id !== user.college_id) return false;
  if (user.role === 'ADMIN') return true;
  if (user.role === 'STUDENT') {
    return (
      resource.status === 'APPROVED' &&
      user.department_id !== null &&
      resource.department_id === user.department_id
    );
  }
  if (user.role === 'FACULTY') {
    if (resource.uploaded_by === user.id) return true;
    const authorisedDeptIds = getFacultyAuthorisedDepartmentIds(user);
    return resource.status === 'APPROVED' && authorisedDeptIds.includes(resource.department_id);
  }
  return false;
}

export function createApiRouter(): Router {
  const router = express.Router();

  // =========================================================================
  // 1. PUBLIC BOOTSTRAP & AUTHENTICATION
  // =========================================================================

  router.get('/auth/status', (_req, res) => {
    const db = getDb();
    const college = db.colleges[0];
    const envOverride = getEnvAdminPasscode().length > 0;
    const hasClaimedAdmin = db.users.some(
      (u) => u.college_id === college.id && u.role === 'ADMIN' && u.password_hash.length > 0
    );

    const departments = db.departments.filter((d) => d.college_id === college.id && d.is_active !== false);
    const activeDeptIds = new Set(departments.map((d) => d.id));
    const semesters = db.semesters
      .filter((s) => s.college_id === college.id && activeDeptIds.has(s.department_id))
      .sort((a, b) => a.department_id - b.department_id || a.number - b.number);

    res.json({
      admin_configured: envOverride || hasClaimedAdmin,
      admin_env_override: envOverride,
      smtp_configured: isSmtpConfigured(),
      college,
      departments,
      semesters,
    });
  });

  // One-time first-run administrator claim (locks automatically once claimed or when ADMIN_PASSCODE env is set)
  router.post('/auth/claim-admin', (req, res) => {
    const db = getDb();
    const college = db.colleges[0];
    const envPasscode = getEnvAdminPasscode();

    if (envPasscode.length > 0) {
      res.status(409).json({
        error: 'Administrator passcode is managed via server environment configuration. Use Administrator Sign In.',
      });
      return;
    }

    const existingAdmin = db.users.find(
      (u) => u.college_id === college.id && u.role === 'ADMIN' && u.password_hash.length > 0
    );
    if (existingAdmin) {
      res.status(409).json({
        error: 'An administrator account is already configured. Please sign in with your administrator credentials.',
      });
      return;
    }

    const fullName = String(req.body?.full_name ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');

    if (fullName.length < 2 || fullName.length > 100) {
      res.status(400).json({ error: 'Please enter a valid administrator full name (2-100 characters).' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid administrator email address.' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Administrator password must be between 8 and 128 characters.' });
      return;
    }

    const emailConflict = db.users.find((u) => u.college_id === college.id && u.email === email);
    if (emailConflict) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const now = new Date().toISOString();
    const adminUser: StoredUser = {
      id: allocateId('users'),
      college_id: college.id,
      full_name: fullName,
      email,
      password_hash: hashPassword(password),
      role: 'ADMIN',
      department_id: null,
      semester_id: null,
      enrollment_no: 'ADMIN-001',
      email_verified: true,
      email_verified_at: now,
      is_active: true,
      created_at: now,
    };
    db.users.push(adminUser);
    recordAuditLog({
      collegeId: college.id,
      actorId: adminUser.id,
      actorName: adminUser.full_name,
      actorRole: 'ADMIN',
      action: 'ADMIN_CLAIMED',
      targetType: 'USER',
      targetId: adminUser.id,
      details: `Initial administrator account configured (${adminUser.email}).`,
    });
    saveDb();

    const token = issueSessionToken(adminUser.id, adminUser.college_id, adminUser.role);
    setSessionCookie(res, token);
    res.status(201).json({ token, user: toUserProfile(adminUser) });
  });

  // Helper to issue an expiring email verification token and dispatch via SMTP if configured
  async function issueAndSendVerificationEmail(
    user: StoredUser,
    collegeName: string,
    requestOrigin?: string
  ): Promise<{ smtp_configured: boolean; email_sent: boolean; email_error?: string }> {
    const db = getDb();
    const now = new Date().toISOString();
    // Invalidate any previous unused verification tokens for this user
    for (const t of db.email_verification_tokens) {
      if (t.user_id === user.id && t.used_at === null) {
        t.used_at = now;
      }
    }
    const rawToken = generateOpaqueToken();
    const tokenHash = hashOpaqueToken(rawToken);
    const expiresAt = new Date(Date.now() + VERIFICATION_TOKEN_TTL_MS).toISOString();

    db.email_verification_tokens.push({
      id: allocateId('email_verification_tokens'),
      college_id: user.college_id,
      user_id: user.id,
      email: user.email,
      token_hash: tokenHash,
      expires_at: expiresAt,
      used_at: null,
      created_at: now,
    });
    saveDb();

    const baseUrl = getAppBaseUrl(requestOrigin);
    const verifyUrl = `${baseUrl}/?verify_token=${encodeURIComponent(rawToken)}`;
    const sendResult = await sendAppEmail({
      to: user.email,
      subject: `Verify your ${collegeName} — Campus Resource Hub account`,
      text: `Hello ${user.full_name},\n\nPlease verify your email address for ${collegeName} Campus Resource Hub by opening this link (valid for 24 hours):\n\n${verifyUrl}\n\nIf you did not create this account, you can safely ignore this email.`,
      html: `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
        <p style="font-size:12px;font-weight:700;color:#9A6800;margin:0;">${escapeHtml(collegeName)}</p>
        <h2 style="font-size:20px;color:#0B2A63;margin:8px 0 12px;">Verify Your Email Address</h2>
        <p style="font-size:14px;color:#334155;line-height:1.6;">Hello ${escapeHtml(user.full_name)},</p>
        <p style="font-size:14px;color:#334155;line-height:1.6;">Click the button below to verify your email address and activate your Campus Resource Hub account. This link expires in 24 hours.</p>
        <p style="margin:24px 0;"><a href="${escapeHtml(verifyUrl)}" style="background:#0B2A63;color:#ffffff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:600;display:inline-block;">Verify Email Address</a></p>
        <p style="font-size:12px;color:#64748b;">Or copy and paste this URL into your browser:<br/>${escapeHtml(verifyUrl)}</p>
      </div>`,
    });

    return {
      smtp_configured: sendResult.configured,
      email_sent: sendResult.sent,
      email_error: sendResult.error,
    };
  }

  // Student & Faculty registration (Gmail for Student, @sgcpdy.com for Faculty; NO Register Number required; email verification required)
  router.post('/auth/register', async (req, res) => {
    const ip = getClientIp(req);
    const rateCheck = checkRateLimit(`register:${ip}`, 15, LOGIN_RATE_WINDOW_MS);
    if (!rateCheck.allowed) {
      res.status(429).json({
        error: `Too many registration attempts. Please try again in ${rateCheck.retryAfterSec} seconds.`,
      });
      return;
    }
    recordRateLimitHit(`register:${ip}`, LOGIN_RATE_WINDOW_MS);

    const db = getDb();
    const college = db.colleges[0];

    const fullName = String(req.body?.full_name ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const requestedRole = String(req.body?.role ?? 'STUDENT').toUpperCase();
    const staffIdInput = String(req.body?.enrollment_no ?? '').trim();
    const departmentId = req.body?.department_id ? parsePositiveInt(req.body.department_id) : null;
    const semesterId = req.body?.semester_id ? parsePositiveInt(req.body.semester_id) : null;

    if (requestedRole !== 'STUDENT' && requestedRole !== 'FACULTY') {
      res.status(400).json({ error: 'Self-registration is permitted for Student and Faculty accounts only.' });
      return;
    }
    if (fullName.length < 2 || fullName.length > 100) {
      res.status(400).json({ error: 'Full name must be between 2 and 100 characters.' });
      return;
    }
    const domainError = validateRoleEmailDomain(requestedRole, email);
    if (domainError) {
      res.status(400).json({ error: domainError });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }

    if (db.users.some((u) => u.college_id === college.id && u.email === email)) {
      res.status(409).json({ error: 'An account with this email is already registered.' });
      return;
    }

    let validSemesterId: number | null = null;
    let studentDeptName = '';

    if (requestedRole === 'STUDENT') {
      if (departmentId === null) {
        res.status(400).json({ error: 'Please select your department.' });
        return;
      }
      const dept = db.departments.find(
        (d) => d.id === departmentId && d.college_id === college.id && d.is_active !== false
      );
      if (!dept) {
        res.status(400).json({ error: 'Selected department is not active or not valid.' });
        return;
      }
      studentDeptName = dept.name;

      if (semesterId === null) {
        res.status(400).json({ error: 'Please select your current semester.' });
        return;
      }
      const sem = db.semesters.find(
        (s) => s.id === semesterId && s.college_id === college.id && s.department_id === departmentId
      );
      if (!sem) {
        res.status(400).json({ error: 'Selected semester does not belong to the chosen department.' });
        return;
      }
      validSemesterId = sem.id;
    }

    // Faculty multi-department registration: selected departments enter PENDING administrator approval
    let facultyRequestedDeptIds: number[] = [];
    if (requestedRole === 'FACULTY') {
      const rawDeptIds: unknown[] = Array.isArray(req.body?.department_ids)
        ? (req.body.department_ids as unknown[])
        : departmentId !== null
        ? [departmentId]
        : [];
      const uniqueIds = new Set<number>();
      for (const entry of rawDeptIds) {
        const parsed = parsePositiveInt(entry);
        if (!parsed) {
          res.status(400).json({ error: 'One or more selected departments are invalid.' });
          return;
        }
        const activeDept = db.departments.some(
          (d) => d.id === parsed && d.college_id === college.id && d.is_active !== false
        );
        if (!activeDept) {
          res.status(400).json({ error: 'One or more selected departments are not active or not valid.' });
          return;
        }
        uniqueIds.add(parsed);
      }
      if (uniqueIds.size === 0) {
        res.status(400).json({ error: 'Please select at least one department you teach in.' });
        return;
      }
      facultyRequestedDeptIds = Array.from(uniqueIds);
    }

    const now = new Date().toISOString();
    const user: StoredUser = {
      id: allocateId('users'),
      college_id: college.id,
      full_name: fullName,
      email,
      password_hash: hashPassword(password),
      role: requestedRole,
      department_id: requestedRole === 'STUDENT' ? departmentId : null,
      ...(requestedRole === 'FACULTY' ? { authorised_department_ids: [] } : {}),
      semester_id: validSemesterId,
      enrollment_no: requestedRole === 'FACULTY' && staffIdInput ? staffIdInput.slice(0, 40) : null,
      email_verified: false,
      email_verified_at: null,
      is_active: true,
      created_at: now,
    };

    db.users.push(user);

    if (requestedRole === 'FACULTY') {
      const deptNames: string[] = [];
      for (const reqDeptId of facultyRequestedDeptIds) {
        db.faculty_department_assignments.push({
          assignment_id: allocateId('faculty_department_assignments'),
          college_id: college.id,
          faculty_id: user.id,
          department_id: reqDeptId,
          approval_status: 'PENDING',
          approved_by: null,
          approved_at: null,
          created_at: now,
        });
        const dName = db.departments.find((d) => d.id === reqDeptId)?.name;
        if (dName) deptNames.push(dName);
      }

      notifyAdmins({
        collegeId: college.id,
        type: 'FACULTY_REGISTERED',
        title: 'New Faculty Registration & Department Request',
        message: `${user.full_name} (${user.email}) registered and requested access to ${deptNames.join(', ')}. Email verification and department approval are pending.`,
        linkSection: 'faculty-departments',
        relatedId: user.id,
        sendEmailIfConfigured: true,
      });
    } else {
      notifyAdmins({
        collegeId: college.id,
        type: 'STUDENT_REGISTERED',
        title: 'New Student Registration Requiring Verification',
        message: `${user.full_name} (${user.email}) registered in ${studentDeptName} and requires email verification.`,
        linkSection: 'users',
        relatedId: user.id,
      });
    }

    const originHeader =
      typeof req.headers.origin === 'string'
        ? req.headers.origin
        : req.headers.host
        ? `${req.protocol}://${req.headers.host}`
        : undefined;
    const delivery = await issueAndSendVerificationEmail(user, college.name, originHeader);

    res.status(201).json({
      user: toUserProfile(user),
      verification_required: true,
      requires_verification: true,
      smtp_configured: delivery.smtp_configured,
      email_sent: delivery.email_sent,
      email: user.email,
      role: user.role,
      message: delivery.email_sent
        ? `Account created. A verification link has been sent to ${user.email}. Please verify your email before signing in.`
        : delivery.smtp_configured
        ? `Account created, but the verification email could not be delivered (${delivery.email_error || 'SMTP error'}). Please retry or ask an administrator to verify your account.`
        : `Account created, but email verification is required before signing in. SMTP email delivery is not yet configured on this server — please configure SMTP environment variables or ask your college administrator to verify your account.`,
    });
  });

  // Verify email address using expiring single-use token (never exposes tokens publicly)
  router.post('/auth/verify-email', (req, res) => {
    const db = getDb();
    const rawToken = String(req.body?.token ?? '').trim();
    if (!rawToken || rawToken.length < 16) {
      res.status(400).json({ error: 'A valid verification token is required.' });
      return;
    }
    const tokenHash = hashOpaqueToken(rawToken);
    const record = db.email_verification_tokens.find((t) => t.token_hash === tokenHash);
    if (!record) {
      res.status(400).json({ error: 'Invalid or unrecognized verification link.' });
      return;
    }
    if (record.used_at !== null) {
      res.status(400).json({ error: 'This verification link has already been used.' });
      return;
    }
    if (Date.now() > new Date(record.expires_at).getTime()) {
      res.status(400).json({ error: 'This verification link has expired. Please request a new verification email.' });
      return;
    }

    const user = db.users.find((u) => u.id === record.user_id && u.college_id === record.college_id);
    if (!user) {
      res.status(404).json({ error: 'Associated account was not found.' });
      return;
    }

    const now = new Date().toISOString();
    record.used_at = now;
    // Invalidate any other unused verification tokens for this user
    for (const t of db.email_verification_tokens) {
      if (t.user_id === user.id && t.used_at === null) {
        t.used_at = now;
      }
    }
    user.email_verified = true;
    user.email_verified_at = now;

    createNotification({
      collegeId: user.college_id,
      userId: user.id,
      type: 'ACCOUNT_VERIFIED',
      title: 'Email Verified Successfully',
      message:
        user.role === 'FACULTY'
          ? 'Your @sgcpdy.com email is verified. You can now sign in and track administrator approval for your department assignments.'
          : 'Your Gmail address is verified. Welcome to SARADHA GANGADHARAN COLLEGE Campus Resource Hub!',
      linkSection: 'dashboard',
    });
    recordAuditLog({
      collegeId: user.college_id,
      actorId: user.id,
      actorName: user.full_name,
      actorRole: user.role,
      action: 'EMAIL_VERIFIED',
      targetType: 'USER',
      targetId: user.id,
      details: `${user.email} verified via expiring email token.`,
    });
    saveDb();

    res.json({
      ok: true,
      user: toUserProfile(user),
      message: 'Your email address has been verified. You can now sign in to your account.',
    });
  });

  // Resend verification email (rate-limited, invalidates old tokens, never leaks tokens or non-existent emails)
  router.post('/auth/resend-verification', async (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const ip = getClientIp(req);
    const key = `resend:${ip}:${email}`;
    const rate = checkRateLimit(key, 5, LOGIN_RATE_WINDOW_MS);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Too many verification requests. Please wait ${rate.retryAfterSec} seconds before retrying.`,
      });
      return;
    }
    recordRateLimitHit(key, LOGIN_RATE_WINDOW_MS);

    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    const db = getDb();
    const college = db.colleges[0];
    const user = db.users.find((u) => u.college_id === college.id && u.email === email);

    if (!isSmtpConfigured()) {
      res.status(503).json({
        smtp_configured: false,
        email_sent: false,
        error:
          'SMTP email delivery is not configured on this server. Configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM, or ask your college administrator to verify your account.',
      });
      return;
    }

    if (user && !user.email_verified && user.is_active) {
      const originHeader =
        typeof req.headers.origin === 'string'
          ? req.headers.origin
          : req.headers.host
          ? `${req.protocol}://${req.headers.host}`
          : undefined;
      const delivery = await issueAndSendVerificationEmail(user, college.name, originHeader);
      if (!delivery.email_sent) {
        res.status(502).json({
          smtp_configured: true,
          email_sent: false,
          error: `Unable to send verification email (${delivery.email_error || 'SMTP error'}).`,
        });
        return;
      }
    }

    res.json({
      ok: true,
      smtp_configured: true,
      email_sent: true,
      message: 'If an unverified account exists for this email address, a fresh verification link has been sent.',
    });
  });

  // Forgot Password (issues 1-hour expiring single-use reset token via SMTP)
  router.post('/auth/forgot-password', async (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const ip = getClientIp(req);
    const key = `forgot:${ip}:${email}`;
    const rate = checkRateLimit(key, 5, LOGIN_RATE_WINDOW_MS);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Too many password reset requests. Please try again in ${rate.retryAfterSec} seconds.`,
      });
      return;
    }
    recordRateLimitHit(key, LOGIN_RATE_WINDOW_MS);

    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    if (!isSmtpConfigured()) {
      res.status(503).json({
        smtp_configured: false,
        email_sent: false,
        error:
          'Password reset emails require SMTP configuration (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM). Contact your college administrator if SMTP is not yet configured.',
      });
      return;
    }

    const db = getDb();
    const college = db.colleges[0];
    const user = db.users.find(
      (u) => u.college_id === college.id && u.email === email && u.is_active && u.password_hash.length > 0
    );

    if (user) {
      const now = new Date().toISOString();
      for (const existing of db.password_reset_tokens) {
        if (existing.user_id === user.id && existing.used_at === null) {
          existing.used_at = now;
        }
      }
      const rawToken = generateOpaqueToken();
      const tokenHash = hashOpaqueToken(rawToken);
      const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS).toISOString();
      db.password_reset_tokens.push({
        id: allocateId('password_reset_tokens'),
        college_id: college.id,
        user_id: user.id,
        email: user.email,
        token_hash: tokenHash,
        expires_at: expiresAt,
        used_at: null,
        created_at: now,
      });
      saveDb();

      const originHeader =
        typeof req.headers.origin === 'string'
          ? req.headers.origin
          : req.headers.host
          ? `${req.protocol}://${req.headers.host}`
          : undefined;
      const resetUrl = `${getAppBaseUrl(originHeader)}/?reset_token=${encodeURIComponent(rawToken)}`;
      const sendRes = await sendAppEmail({
        to: user.email,
        subject: `Reset your ${college.name} — Campus Resource Hub password`,
        text: `Hello ${user.full_name},\n\nA password reset was requested for your account. Open this link within 1 hour to choose a new password:\n\n${resetUrl}\n\nIf you did not request this, you can safely ignore this email.`,
        html: `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
          <p style="font-size:12px;font-weight:700;color:#9A6800;margin:0;">${escapeHtml(college.name)}</p>
          <h2 style="font-size:20px;color:#0B2A63;margin:8px 0 12px;">Password Reset Request</h2>
          <p style="font-size:14px;color:#334155;line-height:1.6;">Hello ${escapeHtml(user.full_name)},</p>
          <p style="font-size:14px;color:#334155;line-height:1.6;">Click below within 1 hour to set a new password for your Campus Resource Hub account.</p>
          <p style="margin:24px 0;"><a href="${escapeHtml(resetUrl)}" style="background:#0B2A63;color:#ffffff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:600;display:inline-block;">Reset Password</a></p>
        </div>`,
      });
      if (!sendRes.sent) {
        res.status(502).json({
          smtp_configured: true,
          email_sent: false,
          error: `Unable to send password reset email (${sendRes.error || 'SMTP error'}).`,
        });
        return;
      }
    }

    res.json({
      ok: true,
      smtp_configured: true,
      email_sent: true,
      message: 'If an active account exists for this email address, a password reset link has been sent (valid for 1 hour).',
    });
  });

  // Complete Password Reset using expiring single-use token
  router.post('/auth/reset-password', (req, res) => {
    const db = getDb();
    const rawToken = String(req.body?.token ?? '').trim();
    const newPassword = String(req.body?.new_password ?? '');

    if (!rawToken || rawToken.length < 16) {
      res.status(400).json({ error: 'A valid password reset token is required.' });
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      res.status(400).json({ error: 'New password must be between 8 and 128 characters.' });
      return;
    }

    const tokenHash = hashOpaqueToken(rawToken);
    const record = db.password_reset_tokens.find((t) => t.token_hash === tokenHash);
    if (!record) {
      res.status(400).json({ error: 'Invalid or unrecognized password reset link.' });
      return;
    }
    if (record.used_at !== null) {
      res.status(400).json({ error: 'This password reset link has already been used.' });
      return;
    }
    if (Date.now() > new Date(record.expires_at).getTime()) {
      res.status(400).json({ error: 'This password reset link has expired. Please request a new one.' });
      return;
    }

    const user = db.users.find((u) => u.id === record.user_id && u.college_id === record.college_id);
    if (!user || !user.is_active) {
      res.status(403).json({ error: 'This account is not active or could not be found.' });
      return;
    }

    const now = new Date().toISOString();
    record.used_at = now;
    for (const t of db.password_reset_tokens) {
      if (t.user_id === user.id && t.used_at === null) {
        t.used_at = now;
      }
    }
    user.password_hash = hashPassword(newPassword);
    recordAuditLog({
      collegeId: user.college_id,
      actorId: user.id,
      actorName: user.full_name,
      actorRole: user.role,
      action: 'PASSWORD_RESET',
      targetType: 'USER',
      targetId: user.id,
      details: `Password updated via expiring reset token for ${user.email}.`,
    });
    saveDb();

    res.json({
      ok: true,
      message: 'Your password has been updated. You can now sign in with your new password.',
    });
  });

  // Login for Student (@gmail.com + Password), Faculty (@sgcpdy.com + Password), and Administrator (rate-limited)
  router.post('/auth/login', (req, res) => {
    const db = getDb();
    const college = db.colleges[0];
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const roleHint = req.body?.role ? String(req.body.role).toUpperCase() : null;
    const ip = getClientIp(req);
    const rateKey = `login:${ip}:${email || 'anon'}`;

    const rateCheck = checkRateLimit(rateKey, LOGIN_MAX_ATTEMPTS, LOGIN_RATE_WINDOW_MS);
    if (!rateCheck.allowed) {
      res.status(429).json({
        error: `Too many failed sign-in attempts. Please try again in ${rateCheck.retryAfterSec} seconds.`,
      });
      return;
    }

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    if (roleHint === 'STUDENT' || roleHint === 'FACULTY') {
      const hintDomainError = validateRoleEmailDomain(roleHint, email);
      if (hintDomainError) {
        res.status(400).json({ error: hintDomainError });
        return;
      }
    }

    const envAdminPasscode = getEnvAdminPasscode();

    // If ADMIN_PASSCODE is configured in server environment, it overrides claimed admin credentials
    if (roleHint === 'ADMIN' && envAdminPasscode.length > 0) {
      if (!timingSafeStringCompare(password, envAdminPasscode)) {
        recordRateLimitHit(rateKey, LOGIN_RATE_WINDOW_MS);
        res.status(401).json({ error: 'Invalid administrator credentials.' });
        return;
      }
      let adminUser = db.users.find((u) => u.college_id === college.id && u.role === 'ADMIN' && u.email === email);
      if (!adminUser) {
        adminUser = db.users.find((u) => u.college_id === college.id && u.role === 'ADMIN');
      }
      if (!adminUser) {
        const now = new Date().toISOString();
        adminUser = {
          id: allocateId('users'),
          college_id: college.id,
          full_name: 'Academic Administrator',
          email: isValidEmail(email) ? email : 'admin@sgcpdy.com',
          password_hash: '',
          role: 'ADMIN',
          department_id: null,
          semester_id: null,
          enrollment_no: 'ADMIN-001',
          email_verified: true,
          email_verified_at: now,
          is_active: true,
          created_at: now,
        };
        db.users.push(adminUser);
        saveDb();
      }
      if (!adminUser.is_active) {
        res.status(403).json({ error: 'This administrator account has been deactivated.' });
        return;
      }
      clearRateLimit(rateKey);
      const token = issueSessionToken(adminUser.id, adminUser.college_id, adminUser.role);
      setSessionCookie(res, token);
      res.json({ token, user: toUserProfile(adminUser) });
      return;
    }

    const user = db.users.find((u) => u.college_id === college.id && u.email === email);
    if (!user) {
      recordRateLimitHit(rateKey, LOGIN_RATE_WINDOW_MS);
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (roleHint && user.role !== roleHint) {
      res.status(403).json({
        error: `This email is registered as ${user.role.toLowerCase()}. Please switch to the ${user.role.toLowerCase()} sign-in tab.`,
      });
      return;
    }

    // Enforce institutional email domain restrictions even when roleHint is omitted
    if (user.role === 'STUDENT' || user.role === 'FACULTY') {
      const roleDomainError = validateRoleEmailDomain(user.role, user.email);
      if (roleDomainError) {
        res.status(403).json({ error: roleDomainError });
        return;
      }
    }

    if (!user.is_active) {
      res.status(403).json({ error: 'Your account has been deactivated. Contact your college administrator.' });
      return;
    }

    // If ADMIN_PASSCODE env is set and user is ADMIN logging in without roleHint
    if (user.role === 'ADMIN' && envAdminPasscode.length > 0) {
      if (!timingSafeStringCompare(password, envAdminPasscode)) {
        recordRateLimitHit(rateKey, LOGIN_RATE_WINDOW_MS);
        res.status(401).json({ error: 'Invalid administrator credentials.' });
        return;
      }
    } else if (!verifyPassword(password, user.password_hash)) {
      recordRateLimitHit(rateKey, LOGIN_RATE_WINDOW_MS);
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (user.role !== 'ADMIN' && !user.email_verified) {
      res.status(403).json({
        error:
          'Your email address has not been verified yet. Please verify your email (or request a new verification link) before signing in.',
        email_verification_required: true,
        requires_verification: true,
        smtp_configured: isSmtpConfigured(),
        email: user.email,
      });
      return;
    }

    clearRateLimit(rateKey);
    const token = issueSessionToken(user.id, user.college_id, user.role);
    setSessionCookie(res, token);
    res.json({ token, user: toUserProfile(user) });
  });

  router.post('/auth/logout', requireAuth, (req: AuthRequest, res) => {
    if (req.authToken) {
      const payload = revokeSessionToken(req.authToken);
      if (payload) {
        const db = getDb();
        if (!db.revoked_sessions.some((s) => s.jti === payload.jti)) {
          db.revoked_sessions.push({ jti: payload.jti, exp: payload.exp });
          saveDb();
        }
      }
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  router.get('/auth/me', requireAuth, (req: AuthRequest, res) => {
    res.json({ user: toUserProfile(req.authUser!) });
  });

  router.patch('/auth/profile', requireAuth, (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const fullName = String(req.body?.full_name ?? user.full_name).trim();
    const enrollmentNo =
      user.role === 'STUDENT'
        ? user.enrollment_no
        : req.body?.enrollment_no !== undefined
        ? String(req.body.enrollment_no).trim().slice(0, 40) || null
        : user.enrollment_no;
    const incomingDeptId =
      req.body?.department_id !== undefined
        ? req.body.department_id === null || req.body.department_id === ''
          ? null
          : parsePositiveInt(req.body.department_id)
        : user.department_id;
    const semesterId =
      req.body?.semester_id !== undefined
        ? req.body.semester_id === null || req.body.semester_id === ''
          ? null
          : parsePositiveInt(req.body.semester_id)
        : user.semester_id;

    if (fullName.length < 2 || fullName.length > 100) {
      res.status(400).json({ error: 'Full name must be between 2 and 100 characters.' });
      return;
    }

    // Strict security rule: Students and Faculty cannot change their assigned department themselves
    if (user.role === 'STUDENT' && req.body?.department_id !== undefined && incomingDeptId !== user.department_id) {
      res.status(403).json({
        error: 'Students cannot change their registered department. Please contact your college administrator.',
      });
      return;
    }
    if (
      user.role === 'FACULTY' &&
      ((req.body?.department_id !== undefined && incomingDeptId !== user.department_id) ||
        req.body?.authorised_department_ids !== undefined)
    ) {
      res.status(403).json({
        error: 'Department assignments can only be updated by a college administrator.',
      });
      return;
    }

    const departmentId = user.role === 'ADMIN' ? incomingDeptId : user.department_id;

    if (departmentId !== null && !db.departments.some((d) => d.id === departmentId && d.college_id === user.college_id)) {
      res.status(400).json({ error: 'Selected department is invalid.' });
      return;
    }
    if (semesterId !== null) {
      const sem = db.semesters.find((s) => s.id === semesterId && s.college_id === user.college_id);
      if (!sem || (departmentId !== null && sem.department_id !== departmentId)) {
        res.status(400).json({ error: 'Selected semester does not match your registered department.' });
        return;
      }
    }

    user.full_name = fullName;
    user.enrollment_no = enrollmentNo;
    if (user.role === 'ADMIN') {
      user.department_id = departmentId;
    }
    user.semester_id = user.role === 'STUDENT' ? semesterId : null;

    if (req.body?.new_password) {
      const currentPw = String(req.body?.current_password ?? '');
      const newPw = String(req.body.new_password);
      if (!verifyPassword(currentPw, user.password_hash)) {
        res.status(400).json({ error: 'Current password is incorrect.' });
        return;
      }
      if (newPw.length < 8 || newPw.length > 128) {
        res.status(400).json({ error: 'New password must be at least 8 characters.' });
        return;
      }
      user.password_hash = hashPassword(newPw);
    }

    saveDb();
    res.json({ user: toUserProfile(user) });
  });

  // =========================================================================
  // 2. ACADEMIC STRUCTURE (Departments, Semesters, Subjects, Categories)
  // =========================================================================

  router.get('/departments', requireAuth, (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const cid = user.college_id;
    const isAdmin = user.role === 'ADMIN';
    const facultyDeptIds = user.role === 'FACULTY' ? new Set(getFacultyAuthorisedDepartmentIds(user)) : null;

    const rows = db.departments
      .filter((d) => {
        if (d.college_id !== cid) return false;
        if (isAdmin) return true;
        if (user.role === 'STUDENT') {
          return user.department_id !== null && d.id === user.department_id;
        }
        // FACULTY: only their authorised active departments
        return d.is_active !== false && facultyDeptIds !== null && facultyDeptIds.has(d.id);
      })
      .map((d) => ({
        ...d,
        level: d.level ?? 'UG',
        duration_years: d.duration_years ?? 4,
        total_semesters:
          d.total_semesters ??
          db.semesters.filter((s) => s.college_id === cid && s.department_id === d.id).length,
        is_active: d.is_active ?? true,
        semester_count: db.semesters.filter((s) => s.college_id === cid && s.department_id === d.id).length,
        subject_count: db.subjects.filter((s) => s.college_id === cid && s.department_id === d.id).length,
        student_count: db.users.filter(
          (u) => u.college_id === cid && u.role === 'STUDENT' && u.department_id === d.id
        ).length,
        resource_count: db.resources.filter(
          (r) =>
            r.college_id === cid &&
            r.department_id === d.id &&
            canViewerAccessResource(user, r)
        ).length,
      }));
    res.json({ departments: rows });
  });

  router.post('/departments', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const cid = req.authUser!.college_id;
    const name = String(req.body?.name ?? '').trim();
    const code = String(req.body?.code ?? '').trim().toUpperCase();
    const description = String(req.body?.description ?? '').trim().slice(0, 400);
    const rawLevel = String(req.body?.level ?? 'UG').toUpperCase();
    const level: ProgrammeLevel =
      rawLevel === 'PG' || rawLevel === 'DIPLOMA' ? rawLevel : 'UG';
    const defaultSemesters = level === 'PG' ? 4 : level === 'DIPLOMA' ? 2 : 8;
    const totalSemesters = parsePositiveInt(req.body?.total_semesters) ?? defaultSemesters;
    const durationYears =
      parsePositiveInt(req.body?.duration_years) ?? Math.max(1, Math.ceil(totalSemesters / 2));

    if (name.length < 2 || name.length > 120) {
      res.status(400).json({ error: 'Department name must be between 2 and 120 characters.' });
      return;
    }
    if (code.length < 2 || code.length > 20 || !/^[A-Z0-9_-]+$/.test(code)) {
      res.status(400).json({ error: 'Department code must be 2-20 uppercase letters, digits, hyphens, or underscores.' });
      return;
    }
    if (totalSemesters < 1 || totalSemesters > 12) {
      res.status(400).json({ error: 'Total semesters must be between 1 and 12.' });
      return;
    }
    if (durationYears < 1 || durationYears > 6) {
      res.status(400).json({ error: 'Department duration must be between 1 and 6 years.' });
      return;
    }
    if (db.departments.some((d) => d.college_id === cid && (d.code === code || d.name.toLowerCase() === name.toLowerCase()))) {
      res.status(409).json({ error: 'A department with this code or name already exists.' });
      return;
    }

    const dept = {
      id: allocateId('departments'),
      college_id: cid,
      name,
      code,
      level,
      duration_years: durationYears,
      total_semesters: totalSemesters,
      is_active: true,
      description,
      created_at: new Date().toISOString(),
    };
    db.departments.push(dept);

    if (req.body?.auto_create_semesters !== false) {
      for (let num = 1; num <= totalSemesters; num++) {
        db.semesters.push({
          id: allocateId('semesters'),
          college_id: cid,
          department_id: dept.id,
          number: num,
          label: `Semester ${num}`,
          created_at: new Date().toISOString(),
        });
      }
    }
    saveDb();
    res.status(201).json({ department: dept });
  });

  router.patch('/departments/:id', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const cid = req.authUser!.college_id;
    const id = parsePositiveInt(req.params.id);
    const dept = id ? db.departments.find((d) => d.id === id && d.college_id === cid) : undefined;
    if (!dept) {
      res.status(404).json({ error: 'Department not found.' });
      return;
    }
    const name = String(req.body?.name ?? dept.name).trim();
    const code = String(req.body?.code ?? dept.code).trim().toUpperCase();
    const description = String(req.body?.description ?? dept.description).trim().slice(0, 400);
    const rawLevel = req.body?.level !== undefined ? String(req.body.level).toUpperCase() : dept.level;
    const level: ProgrammeLevel =
      rawLevel === 'UG' || rawLevel === 'PG' || rawLevel === 'DIPLOMA' ? rawLevel : dept.level ?? 'UG';
    const totalSemesters =
      req.body?.total_semesters !== undefined
        ? parsePositiveInt(req.body.total_semesters) ?? dept.total_semesters
        : dept.total_semesters;
    const durationYears =
      req.body?.duration_years !== undefined
        ? parsePositiveInt(req.body.duration_years) ?? dept.duration_years
        : dept.duration_years;
    const isActive = req.body?.is_active !== undefined ? Boolean(req.body.is_active) : dept.is_active !== false;

    if (name.length < 2 || name.length > 120) {
      res.status(400).json({ error: 'Department name must be between 2 and 120 characters.' });
      return;
    }
    if (code.length < 2 || code.length > 20 || !/^[A-Z0-9_-]+$/.test(code)) {
      res.status(400).json({ error: 'Department code must be 2-20 uppercase letters, digits, hyphens, or underscores.' });
      return;
    }
    if (totalSemesters < 1 || totalSemesters > 12) {
      res.status(400).json({ error: 'Total semesters must be between 1 and 12.' });
      return;
    }
    if (durationYears < 1 || durationYears > 6) {
      res.status(400).json({ error: 'Department duration must be between 1 and 6 years.' });
      return;
    }
    if (
      db.departments.some(
        (d) =>
          d.college_id === cid &&
          d.id !== dept.id &&
          (d.code === code || d.name.toLowerCase() === name.toLowerCase())
      )
    ) {
      res.status(409).json({ error: 'Another department already uses this code or name.' });
      return;
    }

    dept.name = name;
    dept.code = code;
    dept.level = level;
    dept.duration_years = durationYears;
    dept.total_semesters = totalSemesters;
    dept.is_active = isActive;
    dept.description = description;

    // Ensure semesters 1..totalSemesters exist without creating duplicates
    for (let num = 1; num <= totalSemesters; num++) {
      const exists = db.semesters.some(
        (s) => s.college_id === cid && s.department_id === dept.id && s.number === num
      );
      if (!exists) {
        db.semesters.push({
          id: allocateId('semesters'),
          college_id: cid,
          department_id: dept.id,
          number: num,
          label: `Semester ${num}`,
          created_at: new Date().toISOString(),
        });
      }
    }

    saveDb();
    res.json({ department: dept });
  });

  router.delete('/departments/:id', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const cid = req.authUser!.college_id;
    const id = parsePositiveInt(req.params.id);
    const idx = id ? db.departments.findIndex((d) => d.id === id && d.college_id === cid) : -1;
    if (idx === -1) {
      res.status(404).json({ error: 'Department not found.' });
      return;
    }
    const hasSubjects = db.subjects.some((s) => s.college_id === cid && s.department_id === id);
    const hasResources = db.resources.some((r) => r.college_id === cid && r.department_id === id);
    const hasUsers = db.users.some((u) => u.college_id === cid && u.department_id === id);
    const hasAssignments = db.faculty_department_assignments.some(
      (a) => a.college_id === cid && a.department_id === id
    );
    if (hasSubjects || hasResources || hasUsers || hasAssignments) {
      res.status(409).json({
        error: 'Cannot delete a department with linked users, faculty assignments, subjects, or resources. Deactivate it instead.',
      });
      return;
    }
    db.semesters = db.semesters.filter((s) => !(s.college_id === cid && s.department_id === id));
    db.departments.splice(idx, 1);
    saveDb();
    res.json({ ok: true });
  });

  router.get('/semesters', requireAuth, (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const cid = user.college_id;
    const rawDeptQuery = req.query.department_id !== undefined ? String(req.query.department_id).trim() : '';
    let deptFilter = rawDeptQuery ? parsePositiveInt(rawDeptQuery) : null;

    let allowedDeptIds: Set<number> | null = null;
    if (user.role === 'STUDENT') {
      if (user.department_id === null) {
        res.json({ semesters: [] });
        return;
      }
      if (rawDeptQuery && deptFilter !== user.department_id) {
        res.status(403).json({
          error: 'Access denied. You can only view semesters for your registered department.',
        });
        return;
      }
      deptFilter = user.department_id;
    } else if (user.role === 'FACULTY') {
      const authIds = getFacultyAuthorisedDepartmentIds(user);
      allowedDeptIds = new Set(authIds);
      if (rawDeptQuery && (!deptFilter || !allowedDeptIds.has(deptFilter))) {
        res.status(403).json({
          error: 'Access denied. You are not authorised to view semesters for this department.',
        });
        return;
      }
    }

    const rows = db.semesters
      .filter(
        (s) =>
          s.college_id === cid &&
          (deptFilter === null || s.department_id === deptFilter) &&
          (allowedDeptIds === null || allowedDeptIds.has(s.department_id))
      )
      .sort((a, b) => a.department_id - b.department_id || a.number - b.number)
      .map((s) => {
        const dept = db.departments.find((d) => d.id === s.department_id);
        return {
          ...s,
          department_name: dept?.name,
          department_code: dept?.code,
          subject_count: db.subjects.filter((sub) => sub.college_id === cid && sub.semester_id === s.id).length,
        };
      });
    res.json({ semesters: rows });
  });

  router.post('/semesters', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const cid = req.authUser!.college_id;
    const departmentId = parsePositiveInt(req.body?.department_id);
    const number = parsePositiveInt(req.body?.number);
    const label = String(req.body?.label ?? (number ? `Semester ${number}` : '')).trim();

    if (!departmentId || !db.departments.some((d) => d.id === departmentId && d.college_id === cid)) {
      res.status(400).json({ error: 'Valid department is required.' });
      return;
    }
    if (!number || number > 12) {
      res.status(400).json({ error: 'Semester number must be between 1 and 12.' });
      return;
    }
    if (db.semesters.some((s) => s.college_id === cid && s.department_id === departmentId && s.number === number)) {
      res.status(409).json({ error: 'This semester already exists for the selected department.' });
      return;
    }

    const semester = {
      id: allocateId('semesters'),
      college_id: cid,
      department_id: departmentId,
      number,
      label: label || `Semester ${number}`,
      created_at: new Date().toISOString(),
    };
    db.semesters.push(semester);
    saveDb();
    res.status(201).json({ semester });
  });

  router.delete('/semesters/:id', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const cid = req.authUser!.college_id;
    const id = parsePositiveInt(req.params.id);
    const idx = id ? db.semesters.findIndex((s) => s.id === id && s.college_id === cid) : -1;
    if (idx === -1) {
      res.status(404).json({ error: 'Semester not found.' });
      return;
    }
    if (db.subjects.some((sub) => sub.college_id === cid && sub.semester_id === id)) {
      res.status(409).json({ error: 'Cannot delete a semester that contains subjects.' });
      return;
    }
    db.semesters.splice(idx, 1);
    saveDb();
    res.json({ ok: true });
  });

  router.get('/subjects', requireAuth, (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const cid = user.college_id;
    const rawDeptQuery = req.query.department_id !== undefined ? String(req.query.department_id).trim() : '';
    let deptFilter = rawDeptQuery ? parsePositiveInt(rawDeptQuery) : null;
    const semFilter = req.query.semester_id ? parsePositiveInt(req.query.semester_id) : null;

    let allowedDeptIds: Set<number> | null = null;
    if (user.role === 'STUDENT') {
      if (user.department_id === null) {
        res.json({ subjects: [] });
        return;
      }
      if (rawDeptQuery && deptFilter !== user.department_id) {
        res.status(403).json({
          error: 'Access denied. You can only view subjects for your registered department.',
        });
        return;
      }
      if (semFilter !== null) {
        const semOk = db.semesters.some(
          (sm) => sm.id === semFilter && sm.college_id === cid && sm.department_id === user.department_id
        );
        if (!semOk) {
          res.status(403).json({
            error: 'Access denied. Requested semester does not belong to your registered department.',
          });
          return;
        }
      }
      deptFilter = user.department_id;
    } else if (user.role === 'FACULTY') {
      const authIds = getFacultyAuthorisedDepartmentIds(user);
      allowedDeptIds = new Set(authIds);
      if (rawDeptQuery && (!deptFilter || !allowedDeptIds.has(deptFilter))) {
        res.status(403).json({
          error: 'Access denied. You are not authorised to view subjects for this department.',
        });
        return;
      }
    }

    const rows = db.subjects
      .filter(
        (s) =>
          s.college_id === cid &&
          (deptFilter === null || s.department_id === deptFilter) &&
          (allowedDeptIds === null || allowedDeptIds.has(s.department_id)) &&
          (semFilter === null || s.semester_id === semFilter)
      )
      .map((s) => {
        const dept = db.departments.find((d) => d.id === s.department_id);
        const sem = db.semesters.find((sm) => sm.id === s.semester_id);
        return {
          ...s,
          department_name: dept?.name,
          department_code: dept?.code,
          semester_label: sem?.label,
          semester_number: sem?.number,
          resource_count: db.resources.filter(
            (r) =>
              r.college_id === cid &&
              r.subject_id === s.id &&
              canViewerAccessResource(user, r)
          ).length,
        };
      });
    res.json({ subjects: rows });
  });

  router.post('/subjects', requireAuth, requireRoles('ADMIN', 'FACULTY'), (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const cid = user.college_id;
    const departmentId = parsePositiveInt(req.body?.department_id);
    const semesterId = parsePositiveInt(req.body?.semester_id);
    const code = String(req.body?.code ?? '').trim().toUpperCase();
    const name = String(req.body?.name ?? '').trim();
    const credits = parsePositiveInt(req.body?.credits) ?? 3;

    if (!departmentId || !semesterId) {
      res.status(400).json({ error: 'Department and semester are required.' });
      return;
    }

    // Strict backend authorization: faculty can ONLY create subjects in their administrator-approved departments
    if (user.role === 'FACULTY') {
      const authorisedDepts = getFacultyAuthorisedDepartmentIds(user);
      if (!authorisedDepts.includes(departmentId)) {
        res.status(403).json({
          error: 'You can only create subjects in your administrator-approved departments.',
        });
        return;
      }
    }

    const dept = db.departments.find(
      (d) => d.id === departmentId && d.college_id === cid && d.is_active !== false
    );
    if (!dept) {
      res.status(400).json({ error: 'Selected department is not active or not valid.' });
      return;
    }

    const sem = db.semesters.find(
      (s) => s.id === semesterId && s.department_id === departmentId && s.college_id === cid
    );
    if (!sem) {
      res.status(400).json({ error: 'Semester does not belong to the chosen department.' });
      return;
    }
    if (code.length < 2 || code.length > 20 || !/^[A-Z0-9_-]+$/.test(code)) {
      res.status(400).json({ error: 'Subject code must be 2-20 uppercase alphanumeric characters.' });
      return;
    }
    if (name.length < 2 || name.length > 120) {
      res.status(400).json({ error: 'Subject name must be between 2 and 120 characters.' });
      return;
    }
    if (db.subjects.some((s) => s.college_id === cid && s.department_id === departmentId && s.code === code)) {
      res.status(409).json({ error: 'A subject with this code already exists in this department.' });
      return;
    }

    const subject = {
      id: allocateId('subjects'),
      college_id: cid,
      department_id: departmentId,
      semester_id: semesterId,
      code,
      name,
      credits: Math.min(credits, 10),
      created_at: new Date().toISOString(),
    };
    db.subjects.push(subject);
    saveDb();
    res.status(201).json({
      subject: {
        ...subject,
        department_name: dept.name,
        semester_label: sem.label,
        resource_count: 0,
      },
    });
  });

  router.delete('/subjects/:id', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const cid = req.authUser!.college_id;
    const id = parsePositiveInt(req.params.id);
    const idx = id ? db.subjects.findIndex((s) => s.id === id && s.college_id === cid) : -1;
    if (idx === -1) {
      res.status(404).json({ error: 'Subject not found.' });
      return;
    }
    if (db.resources.some((r) => r.college_id === cid && r.subject_id === id)) {
      res.status(409).json({ error: 'Cannot delete a subject that has uploaded resources.' });
      return;
    }
    db.subjects.splice(idx, 1);
    saveDb();
    res.json({ ok: true });
  });

  router.get('/categories', requireAuth, (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const cid = user.college_id;
    const rows = db.resource_categories
      .filter((c) => c.college_id === cid)
      .map((c) => ({
        ...c,
        resource_count: db.resources.filter(
          (r) =>
            r.college_id === cid &&
            r.category_id === c.id &&
            canViewerAccessResource(user, r)
        ).length,
      }));
    res.json({ categories: rows });
  });

  router.post('/categories', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const cid = req.authUser!.college_id;
    const name = String(req.body?.name ?? '').trim();
    const description = String(req.body?.description ?? '').trim().slice(0, 300);
    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: 'Category name must be between 2 and 80 characters.' });
      return;
    }
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    if (db.resource_categories.some((c) => c.college_id === cid && c.slug === slug)) {
      res.status(409).json({ error: 'This resource category already exists.' });
      return;
    }
    const category = {
      id: allocateId('resource_categories'),
      college_id: cid,
      name,
      slug,
      description,
      created_at: new Date().toISOString(),
    };
    db.resource_categories.push(category);
    saveDb();
    res.status(201).json({ category });
  });

  router.delete('/categories/:id', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const cid = req.authUser!.college_id;
    const id = parsePositiveInt(req.params.id);
    const idx = id ? db.resource_categories.findIndex((c) => c.id === id && c.college_id === cid) : -1;
    if (idx === -1) {
      res.status(404).json({ error: 'Category not found.' });
      return;
    }
    if (db.resources.some((r) => r.college_id === cid && r.category_id === id)) {
      res.status(409).json({ error: 'Cannot delete a category currently assigned to resources.' });
      return;
    }
    db.resource_categories.splice(idx, 1);
    saveDb();
    res.json({ ok: true });
  });

  // =========================================================================
  // 3. RESOURCES (Upload, List, Details, Edit, Preview, Download)
  // =========================================================================

  router.get('/resources', requireAuth, (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const cid = user.college_id;

    const rawDeptQuery = req.query.department_id !== undefined ? String(req.query.department_id).trim() : '';
    const deptId = rawDeptQuery ? parsePositiveInt(rawDeptQuery) : null;
    const semId = req.query.semester_id ? parsePositiveInt(req.query.semester_id) : null;
    const subjId = req.query.subject_id ? parsePositiveInt(req.query.subject_id) : null;
    const catId = req.query.category_id ? parsePositiveInt(req.query.category_id) : null;
    const academicYear = String(req.query.academic_year ?? '').trim();
    const fileType = String(req.query.file_type ?? '').trim().toUpperCase();
    const statusParam = req.query.status ? String(req.query.status).toUpperCase() : null;
    const mineOnly = req.query.mine === 'true';
    const search = String(req.query.q ?? '').trim().toLowerCase();
    const sort = String(req.query.sort ?? 'recent');

    let effectiveDeptFilter = deptId;

    // Strict server-side department isolation (never trust client-supplied department_id for students)
    if (user.role === 'STUDENT') {
      if (user.department_id === null) {
        res.json({ resources: [] });
        return;
      }
      if (rawDeptQuery && deptId !== user.department_id) {
        res.status(403).json({
          error: 'Access denied. You can only access resources belonging to your registered department.',
        });
        return;
      }
      if (semId !== null) {
        const semValid = db.semesters.some(
          (s) => s.id === semId && s.college_id === cid && s.department_id === user.department_id
        );
        if (!semValid) {
          res.status(403).json({
            error: 'Access denied. Requested semester does not belong to your registered department.',
          });
          return;
        }
      }
      if (subjId !== null) {
        const subjValid = db.subjects.some(
          (s) => s.id === subjId && s.college_id === cid && s.department_id === user.department_id
        );
        if (!subjValid) {
          res.status(403).json({
            error: 'Access denied. Requested subject does not belong to your registered department.',
          });
          return;
        }
      }
      effectiveDeptFilter = user.department_id;
    } else if (user.role === 'FACULTY' && !mineOnly) {
      const authDeptIds = getFacultyAuthorisedDepartmentIds(user);
      if (rawDeptQuery && (!deptId || !authDeptIds.includes(deptId))) {
        res.status(403).json({
          error: 'Access denied. You are not authorised to view resources for this department.',
        });
        return;
      }
    }

    let list = db.resources.filter((r) => r.college_id === cid && canViewerAccessResource(user, r));

    if (mineOnly && (user.role === 'FACULTY' || user.role === 'ADMIN')) {
      list = list.filter((r) => r.uploaded_by === user.id);
    }

    if (statusParam && ['PENDING', 'APPROVED', 'REJECTED', 'ARCHIVED'].includes(statusParam)) {
      if (user.role === 'STUDENT' && statusParam !== 'APPROVED') {
        list = [];
      } else {
        list = list.filter((r) => r.status === statusParam);
      }
    }

    if (effectiveDeptFilter !== null) list = list.filter((r) => r.department_id === effectiveDeptFilter);
    if (semId !== null) list = list.filter((r) => r.semester_id === semId);
    if (subjId !== null) list = list.filter((r) => r.subject_id === subjId);
    if (catId !== null) list = list.filter((r) => r.category_id === catId);

    let hydrated = list.map((r) => hydrateResource(r, user.id));

    if (academicYear) {
      hydrated = hydrated.filter((r) => r.academic_year.toLowerCase() === academicYear.toLowerCase());
    }

    if (fileType) {
      hydrated = hydrated.filter((r) => {
        const ext = path.extname(r.original_filename).toLowerCase();
        if (fileType === 'PDF') {
          return r.mime_type === 'application/pdf' || ext === '.pdf';
        }
        if (fileType === 'PPT') {
          return ext === '.ppt' || r.mime_type === 'application/vnd.ms-powerpoint';
        }
        if (fileType === 'PPTX') {
          return (
            ext === '.pptx' ||
            r.mime_type === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
          );
        }
        if (fileType === 'POWERPOINT') {
          return (
            ext === '.ppt' ||
            ext === '.pptx' ||
            r.mime_type === 'application/vnd.ms-powerpoint' ||
            r.mime_type === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
          );
        }
        return true;
      });
    }

    if (search.length > 0) {
      const tokens = search.split(/\s+/).filter(Boolean);
      hydrated = hydrated.filter((r) => {
        const haystack = [
          r.title,
          r.description,
          r.keywords,
          r.subject_code,
          r.subject_name,
          r.semester_label,
          r.academic_year,
          r.department_code,
          r.department_name,
          r.category_name,
          r.uploader_name,
          r.original_filename,
        ]
          .join(' ')
          .toLowerCase();
        return tokens.every((tok) => haystack.includes(tok));
      });
    }

    if (sort === 'popular') {
      hydrated.sort((a, b) => b.download_count - a.download_count || b.created_at.localeCompare(a.created_at));
    } else if (sort === 'title') {
      hydrated.sort((a, b) => a.title.localeCompare(b.title));
    } else {
      hydrated.sort((a, b) => b.created_at.localeCompare(a.created_at));
    }

    res.json({ resources: hydrated });
  });

  router.get('/resources/:id', requireAuth, (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const id = parsePositiveInt(req.params.id);
    const resource = id ? db.resources.find((r) => r.id === id && r.college_id === user.college_id) : undefined;
    if (!resource) {
      res.status(404).json({ error: 'Resource not found.' });
      return;
    }
    if (!canViewerAccessResource(user, resource)) {
      res.status(403).json({
        error:
          user.role === 'STUDENT'
            ? 'Access denied. You can only access approved resources belonging to your registered department.'
            : 'Access denied. You are not authorised to access this department resource.',
      });
      return;
    }
    const history =
      user.role === 'ADMIN' || (user.role === 'FACULTY' && resource.uploaded_by === user.id)
        ? hydrateApprovalHistory(user.college_id, resource.id)
        : [];
    res.json({ resource: hydrateResource(resource, user.id), history });
  });

  // Faculty & Admin upload (All new submissions ALWAYS enter PENDING approval + record Version 1)
  router.post('/resources', requireAuth, requireRoles('FACULTY', 'ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const cid = user.college_id;

    const title = String(req.body?.title ?? '').trim();
    const description = String(req.body?.description ?? '').trim();
    const departmentId = parsePositiveInt(req.body?.department_id);
    const semesterId = parsePositiveInt(req.body?.semester_id);
    const subjectId = parsePositiveInt(req.body?.subject_id);
    const categoryId = parsePositiveInt(req.body?.category_id);
    const academicYearRaw = String(req.body?.academic_year ?? '').trim().slice(0, 20);
    const keywords = String(req.body?.keywords ?? '').trim().slice(0, 300);
    const filename = String(req.body?.filename ?? '');
    const fileData = String(req.body?.file_data ?? '');

    if (title.length < 3 || title.length > 180) {
      res.status(400).json({ error: 'Document title must be between 3 and 180 characters.' });
      return;
    }
    if (description.length < 10 || description.length > 1200) {
      res.status(400).json({ error: 'Please enter a helpful description (10-1200 characters).' });
      return;
    }
    if (!departmentId || !semesterId || !subjectId || !categoryId) {
      res.status(400).json({ error: 'Department, semester, subject, and category are all required.' });
      return;
    }

    if (user.role === 'FACULTY') {
      const authorisedDeptIds = getFacultyAuthorisedDepartmentIds(user);
      if (!authorisedDeptIds.includes(departmentId)) {
        res.status(403).json({
          error: 'Access denied. You are only authorised to upload resources for your assigned department(s).',
        });
        return;
      }
    }

    const subj = db.subjects.find(
      (s) =>
        s.id === subjectId &&
        s.department_id === departmentId &&
        s.semester_id === semesterId &&
        s.college_id === cid
    );
    if (!subj) {
      res.status(400).json({ error: 'Selected subject does not match the department and semester.' });
      return;
    }
    if (!db.resource_categories.some((c) => c.id === categoryId && c.college_id === cid)) {
      res.status(400).json({ error: 'Invalid resource category.' });
      return;
    }

    let validated;
    try {
      validated = validateBase64Upload(filename, fileData);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'File validation failed.' });
      return;
    }

    writeUploadFile(validated.storedFilename, validated.buffer);

    const now = new Date().toISOString();
    const academicYear = academicYearRaw || deriveAcademicYear(now);
    const newResource: StoredResource = {
      id: allocateId('resources'),
      college_id: cid,
      title,
      description,
      department_id: departmentId,
      semester_id: semesterId,
      subject_id: subjectId,
      category_id: categoryId,
      academic_year: academicYear,
      keywords,
      original_filename: validated.originalFilename,
      stored_filename: validated.storedFilename,
      mime_type: validated.mimeType,
      file_size: validated.fileSize,
      uploaded_by: user.id,
      // Strict approval workflow: all new uploads start in PENDING status
      status: 'PENDING',
      rejection_comment: null,
      download_count: 0,
      version: 1,
      created_at: now,
      updated_at: now,
    };

    db.resources.push(newResource);
    db.resource_versions.push({
      id: allocateId('resource_versions'),
      college_id: cid,
      resource_id: newResource.id,
      version_number: 1,
      title,
      description,
      category_id: categoryId,
      academic_year: academicYear,
      keywords,
      original_filename: validated.originalFilename,
      stored_filename: validated.storedFilename,
      mime_type: validated.mimeType,
      file_size: validated.fileSize,
      uploaded_by: user.id,
      status: 'PENDING',
      reviewed_by: null,
      reviewed_at: null,
      rejection_reason: null,
      change_notes: 'Initial resource submission (v1)',
      created_at: now,
    });
    db.approval_history.push({
      id: allocateId('approval_history'),
      college_id: cid,
      resource_id: newResource.id,
      reviewer_id: user.id,
      action: 'SUBMITTED',
      comment: 'Submitted for administrator review.',
      created_at: now,
    });

    const deptName = db.departments.find((d) => d.id === departmentId)?.name ?? 'Department';
    notifyAdmins({
      collegeId: cid,
      type: 'RESOURCE_SUBMITTED',
      title: 'New Resource Awaiting Approval',
      message: `${user.full_name} uploaded "${title}" for ${deptName} (${subj.code}). Please review and approve before student publication.`,
      linkSection: 'approvals',
      relatedId: newResource.id,
      excludeUserId: user.id,
      sendEmailIfConfigured: true,
    });
    recordAuditLog({
      collegeId: cid,
      actorId: user.id,
      actorName: user.full_name,
      actorRole: user.role,
      action: 'RESOURCE_UPLOADED',
      targetType: 'resource',
      targetId: newResource.id,
      details: `Uploaded "${title}" (v1) for ${deptName} / ${subj.code}.`,
    });

    saveDb();

    res.status(201).json({ resource: hydrateResource(newResource, user.id) });
  });

  // Resource Version Management & Editing:
  // - Updating an APPROVED resource keeps the live approved version published for students and stores the new version as PENDING for admin review!
  // - Updating a PENDING or REJECTED resource updates the draft submission and queues it for admin review.
  router.patch('/resources/:id', requireAuth, requireRoles('FACULTY', 'ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const cid = user.college_id;
    const id = parsePositiveInt(req.params.id);
    const resource = id ? db.resources.find((r) => r.id === id && r.college_id === cid) : undefined;
    if (!resource) {
      res.status(404).json({ error: 'Resource not found.' });
      return;
    }
    if (user.role === 'FACULTY' && resource.uploaded_by !== user.id) {
      res.status(403).json({ error: 'Faculty members can only edit or upload new versions of their own submissions.' });
      return;
    }

    const title = String(req.body?.title ?? resource.title).trim();
    const description = String(req.body?.description ?? resource.description).trim();
    const departmentId = req.body?.department_id ? parsePositiveInt(req.body.department_id) : resource.department_id;
    const semesterId = req.body?.semester_id ? parsePositiveInt(req.body.semester_id) : resource.semester_id;
    const subjectId = req.body?.subject_id ? parsePositiveInt(req.body.subject_id) : resource.subject_id;
    const categoryId = req.body?.category_id ? parsePositiveInt(req.body.category_id) : resource.category_id;
    const academicYear = String(req.body?.academic_year ?? resource.academic_year ?? deriveAcademicYear(resource.created_at))
      .trim()
      .slice(0, 20);
    const keywords = String(req.body?.keywords ?? resource.keywords ?? '').trim().slice(0, 300);
    const changeNotes = String(req.body?.change_notes ?? '').trim().slice(0, 400) || null;

    if (title.length < 3 || title.length > 180) {
      res.status(400).json({ error: 'Title must be between 3 and 180 characters.' });
      return;
    }
    if (description.length < 10 || description.length > 1200) {
      res.status(400).json({ error: 'Description must be between 10 and 1200 characters.' });
      return;
    }
    if (!departmentId || !semesterId || !subjectId || !categoryId) {
      res.status(400).json({ error: 'Invalid academic classification.' });
      return;
    }

    if (user.role === 'FACULTY') {
      const authorisedDeptIds = getFacultyAuthorisedDepartmentIds(user);
      if (!authorisedDeptIds.includes(departmentId)) {
        res.status(403).json({
          error: 'Access denied. You can only assign resources to your authorised department(s).',
        });
        return;
      }
    }

    const subj = db.subjects.find(
      (s) =>
        s.id === subjectId &&
        s.department_id === departmentId &&
        s.semester_id === semesterId &&
        s.college_id === cid
    );
    if (!subj) {
      res.status(400).json({ error: 'Subject does not match the selected department and semester.' });
      return;
    }
    if (!db.resource_categories.some((c) => c.id === categoryId && c.college_id === cid)) {
      res.status(400).json({ error: 'Invalid resource category.' });
      return;
    }

    let validated: ReturnType<typeof validateBase64Upload> | null = null;
    if (req.body?.file_data && req.body?.filename) {
      try {
        validated = validateBase64Upload(String(req.body.filename), String(req.body.file_data));
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'File validation failed.' });
        return;
      }
    }

    const now = new Date().toISOString();

    // VERSIONED UPDATE PATH for already-APPROVED resources:
    // Keep the live published version intact for students and create a new PENDING version for Admin review.
    if (resource.status === 'APPROVED') {
      if (validated) {
        writeUploadFile(validated.storedFilename, validated.buffer);
      }

      const existingVersions = db.resource_versions.filter(
        (v) => v.college_id === cid && v.resource_id === resource.id
      );
      const maxVersionNum = existingVersions.reduce((max, v) => Math.max(max, v.version_number), resource.version);
      const nextVersionNum = maxVersionNum + 1;

      const newVersion: StoredResourceVersion = {
        id: allocateId('resource_versions'),
        college_id: cid,
        resource_id: resource.id,
        version_number: nextVersionNum,
        title,
        description,
        category_id: categoryId,
        academic_year: academicYear || deriveAcademicYear(now),
        keywords,
        original_filename: validated ? validated.originalFilename : resource.original_filename,
        stored_filename: validated ? validated.storedFilename : resource.stored_filename,
        mime_type: validated ? validated.mimeType : resource.mime_type,
        file_size: validated ? validated.fileSize : resource.file_size,
        uploaded_by: user.id,
        status: 'PENDING',
        reviewed_by: null,
        reviewed_at: null,
        rejection_reason: null,
        change_notes: changeNotes || `Updated revision v${nextVersionNum} submitted for review.`,
        created_at: now,
      };
      db.resource_versions.push(newVersion);
      db.approval_history.push({
        id: allocateId('approval_history'),
        college_id: cid,
        resource_id: resource.id,
        reviewer_id: user.id,
        action: 'RESUBMITTED',
        comment: `Version v${nextVersionNum} submitted for administrator approval while v${resource.version} remains published.${changeNotes ? ` Notes: ${changeNotes}` : ''}`,
        created_at: now,
      });

      const deptName = db.departments.find((d) => d.id === resource.department_id)?.name ?? 'Department';
      notifyAdmins({
        collegeId: cid,
        type: 'RESOURCE_VERSION_SUBMITTED',
        title: `Updated Version (v${nextVersionNum}) Awaiting Approval`,
        message: `${user.full_name} submitted v${nextVersionNum} for "${resource.title}" (${deptName}). The current v${resource.version} remains live until approved.`,
        linkSection: 'approvals',
        relatedId: newVersion.id,
        excludeUserId: user.id,
        sendEmailIfConfigured: true,
      });
      recordAuditLog({
        collegeId: cid,
        actorId: user.id,
        actorName: user.full_name,
        actorRole: user.role,
        action: 'RESOURCE_VERSION_SUBMITTED',
        targetType: 'resource_version',
        targetId: newVersion.id,
        details: `Submitted v${nextVersionNum} for approved resource #${resource.id} ("${resource.title}").`,
      });

      saveDb();
      res.status(201).json({
        resource: hydrateResource(resource, user.id),
        pending_version: hydrateResourceVersion(newVersion),
        message: `Version v${nextVersionNum} has been submitted for administrator approval. Version v${resource.version} remains live for students until approved.`,
      });
      return;
    }

    // DRAFT / REJECTED RESOURCE UPDATE PATH
    if (validated) {
      const oldFile = resource.stored_filename;
      writeUploadFile(validated.storedFilename, validated.buffer);
      // Only remove old file if no other historical version references it
      const referencedElsewhere = db.resource_versions.some(
        (v) => v.resource_id === resource.id && v.stored_filename === oldFile && v.version_number !== resource.version
      );
      if (!referencedElsewhere) {
        deleteUploadFileSafe(oldFile);
      }
      resource.original_filename = validated.originalFilename;
      resource.stored_filename = validated.storedFilename;
      resource.mime_type = validated.mimeType;
      resource.file_size = validated.fileSize;
    }

    const wasRejected = resource.status === 'REJECTED';
    resource.title = title;
    resource.description = description;
    resource.department_id = departmentId;
    resource.semester_id = semesterId;
    resource.subject_id = subjectId;
    resource.category_id = categoryId;
    resource.academic_year = academicYear || deriveAcademicYear(now);
    resource.keywords = keywords;
    resource.updated_at = now;

    if (wasRejected) {
      resource.status = 'PENDING';
      resource.rejection_comment = null;
      const existingVersions = db.resource_versions.filter(
        (v) => v.college_id === cid && v.resource_id === resource.id
      );
      const nextVer = existingVersions.reduce((max, v) => Math.max(max, v.version_number), resource.version) + 1;
      resource.version = nextVer;

      db.resource_versions.push({
        id: allocateId('resource_versions'),
        college_id: cid,
        resource_id: resource.id,
        version_number: nextVer,
        title,
        description,
        category_id: categoryId,
        academic_year: resource.academic_year,
        keywords,
        original_filename: resource.original_filename,
        stored_filename: resource.stored_filename,
        mime_type: resource.mime_type,
        file_size: resource.file_size,
        uploaded_by: user.id,
        status: 'PENDING',
        reviewed_by: null,
        reviewed_at: null,
        rejection_reason: null,
        change_notes: changeNotes || `Resubmitted revised draft (v${nextVer}).`,
        created_at: now,
      });

      db.approval_history.push({
        id: allocateId('approval_history'),
        college_id: cid,
        resource_id: resource.id,
        reviewer_id: user.id,
        action: 'RESUBMITTED',
        comment: `Revised submission (v${resource.version}) queued for administrator review.`,
        created_at: now,
      });

      notifyAdmins({
        collegeId: cid,
        type: 'RESOURCE_SUBMITTED',
        title: 'Revised Resource Resubmitted',
        message: `${user.full_name} resubmitted "${resource.title}" (v${resource.version}) for administrator review.`,
        linkSection: 'approvals',
        relatedId: resource.id,
        excludeUserId: user.id,
        sendEmailIfConfigured: true,
      });
    } else {
      // Update current PENDING version metadata in place
      const currentPendingVer = db.resource_versions.find(
        (v) =>
          v.college_id === cid &&
          v.resource_id === resource.id &&
          v.version_number === resource.version &&
          v.status === 'PENDING'
      );
      if (currentPendingVer) {
        currentPendingVer.title = title;
        currentPendingVer.description = description;
        currentPendingVer.category_id = categoryId;
        currentPendingVer.academic_year = resource.academic_year;
        currentPendingVer.keywords = keywords;
        currentPendingVer.original_filename = resource.original_filename;
        currentPendingVer.stored_filename = resource.stored_filename;
        currentPendingVer.mime_type = resource.mime_type;
        currentPendingVer.file_size = resource.file_size;
        if (changeNotes) currentPendingVer.change_notes = changeNotes;
      }
    }

    saveDb();
    res.json({ resource: hydrateResource(resource, user.id) });
  });

  // Resource Version History (Admin or original Faculty uploader only; Students cannot view unapproved versions)
  router.get('/resources/:id/versions', requireAuth, (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const id = parsePositiveInt(req.params.id);
    const resource = id ? db.resources.find((r) => r.id === id && r.college_id === user.college_id) : undefined;
    if (!resource) {
      res.status(404).json({ error: 'Resource not found.' });
      return;
    }
    if (user.role === 'STUDENT') {
      res.status(403).json({ error: 'Access denied. Version history and unapproved drafts are restricted to faculty and administrators.' });
      return;
    }
    if (user.role === 'FACULTY' && resource.uploaded_by !== user.id) {
      res.status(403).json({ error: 'Access denied. You can only view version history for your own uploaded resources.' });
      return;
    }
    const versions = db.resource_versions
      .filter((v) => v.college_id === user.college_id && v.resource_id === resource.id)
      .sort((a, b) => b.version_number - a.version_number)
      .map(hydrateResourceVersion);
    res.json({ versions });
  });

  // Protected preview for a specific resource version (Admin or uploader only; Students strictly blocked from unapproved versions)
  router.get('/resources/:id/versions/:versionId/preview', requireAuth, (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const resourceId = parsePositiveInt(req.params.id);
    const versionId = parsePositiveInt(req.params.versionId);
    const resource = resourceId
      ? db.resources.find((r) => r.id === resourceId && r.college_id === user.college_id)
      : undefined;
    const version =
      resource && versionId
        ? db.resource_versions.find(
            (v) => v.id === versionId && v.resource_id === resource.id && v.college_id === user.college_id
          )
        : undefined;
    if (!resource || !version) {
      res.status(404).json({ error: 'Resource version not found.' });
      return;
    }
    if (user.role === 'STUDENT') {
      res.status(403).json({
        error: 'Access denied. Students cannot access unapproved or historical resource versions.',
      });
      return;
    }
    if (user.role === 'FACULTY' && resource.uploaded_by !== user.id && version.uploaded_by !== user.id) {
      res.status(403).json({
        error: 'Access denied. You can only preview versions of your own uploaded resources.',
      });
      return;
    }
    try {
      const filePath = resolveConfinedUploadPath(version.stored_filename);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Version file is missing from secure storage.' });
        return;
      }
      res.setHeader('Content-Type', version.mime_type);
      res.setHeader('Content-Disposition', `inline; filename="${version.original_filename.replace(/"/g, '')}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.sendFile(filePath);
    } catch {
      res.status(400).json({ error: 'Invalid file reference.' });
    }
  });

  // Protected PDF/Presentation Preview (inline, authenticated, role-enforced)
  router.get('/resources/:id/preview', requireAuth, (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const id = parsePositiveInt(req.params.id);
    const resource = id ? db.resources.find((r) => r.id === id && r.college_id === user.college_id) : undefined;
    if (!resource) {
      res.status(404).json({ error: 'Resource not found.' });
      return;
    }
    if (!canViewerAccessResource(user, resource)) {
      res.status(403).json({
        error:
          user.role === 'STUDENT'
            ? 'Access denied. You can only preview approved resources belonging to your registered department.'
            : 'Access denied. You are not authorised to preview this department resource.',
      });
      return;
    }
    try {
      const filePath = resolveConfinedUploadPath(resource.stored_filename);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Document file is missing from secure storage.' });
        return;
      }
      res.setHeader('Content-Type', resource.mime_type);
      res.setHeader('Content-Disposition', `inline; filename="${resource.original_filename.replace(/"/g, '')}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.sendFile(filePath);
    } catch {
      res.status(400).json({ error: 'Invalid file reference.' });
    }
  });

  // Protected Download (records download history & increments count)
  router.get('/resources/:id/download', requireAuth, (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const id = parsePositiveInt(req.params.id);
    const resource = id ? db.resources.find((r) => r.id === id && r.college_id === user.college_id) : undefined;
    if (!resource) {
      res.status(404).json({ error: 'Resource not found.' });
      return;
    }
    if (!canViewerAccessResource(user, resource)) {
      res.status(403).json({
        error:
          user.role === 'STUDENT'
            ? 'Access denied. You can only download approved resources belonging to your registered department.'
            : 'Access denied. You are not authorised to download this department resource.',
      });
      return;
    }

    try {
      const filePath = resolveConfinedUploadPath(resource.stored_filename);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Document file is missing from secure storage.' });
        return;
      }

      resource.download_count += 1;
      db.downloads.push({
        id: allocateId('downloads'),
        college_id: user.college_id,
        user_id: user.id,
        resource_id: resource.id,
        downloaded_at: new Date().toISOString(),
      });
      saveDb();

      res.setHeader('Content-Type', resource.mime_type);
      res.setHeader('Content-Disposition', `attachment; filename="${resource.original_filename.replace(/"/g, '')}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.sendFile(filePath);
    } catch {
      res.status(400).json({ error: 'Invalid file reference.' });
    }
  });

  // =========================================================================
  // 4. FAVOURITES & RECENTLY ACCESSED
  // =========================================================================

  router.get('/favourites', requireAuth, (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const favResourceIds = db.favourites
      .filter((f) => f.college_id === user.college_id && f.user_id === user.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((f) => f.resource_id);

    const resources = favResourceIds
      .map((rid) => db.resources.find((r) => r.id === rid && r.college_id === user.college_id))
      .filter((r): r is StoredResource => Boolean(r) && canViewerAccessResource(user, r!))
      .map((r) => hydrateResource(r, user.id));

    res.json({ resources });
  });

  router.post('/favourites/:resourceId', requireAuth, (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const resourceId = parsePositiveInt(req.params.resourceId);
    const resource = resourceId
      ? db.resources.find((r) => r.id === resourceId && r.college_id === user.college_id)
      : undefined;
    if (!resource) {
      res.status(404).json({ error: 'Resource not found.' });
      return;
    }
    if (!canViewerAccessResource(user, resource)) {
      res.status(403).json({
        error: 'Access denied. You can only bookmark approved resources belonging to your registered department.',
      });
      return;
    }

    const exists = db.favourites.some(
      (f) => f.college_id === user.college_id && f.user_id === user.id && f.resource_id === resource.id
    );
    if (!exists) {
      db.favourites.push({
        id: allocateId('favourites'),
        college_id: user.college_id,
        user_id: user.id,
        resource_id: resource.id,
        created_at: new Date().toISOString(),
      });
      saveDb();
    }
    res.status(201).json({ ok: true, is_favourite: true });
  });

  router.delete('/favourites/:resourceId', requireAuth, (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const resourceId = parsePositiveInt(req.params.resourceId);
    if (!resourceId) {
      res.status(400).json({ error: 'Invalid resource ID.' });
      return;
    }
    db.favourites = db.favourites.filter(
      (f) => !(f.college_id === user.college_id && f.user_id === user.id && f.resource_id === resourceId)
    );
    saveDb();
    res.json({ ok: true, is_favourite: false });
  });

  router.get('/recent-downloads', requireAuth, (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const seen = new Set<number>();
    const recent: RecentDownloadItem[] = [];

    const userDownloads = db.downloads
      .filter((d) => d.college_id === user.college_id && d.user_id === user.id)
      .slice()
      .sort((a, b) => b.downloaded_at.localeCompare(a.downloaded_at));

    for (const d of userDownloads) {
      if (seen.has(d.resource_id)) continue;
      const resource = db.resources.find((r) => r.id === d.resource_id && r.college_id === user.college_id);
      if (resource && canViewerAccessResource(user, resource)) {
        seen.add(d.resource_id);
        recent.push({
          id: d.id,
          resource_id: d.resource_id,
          downloaded_at: d.downloaded_at,
          resource: hydrateResource(resource, user.id),
        });
      }
      if (recent.length >= 8) break;
    }

    res.json({ recent });
  });

  // =========================================================================
  // 5. ADMIN APPROVAL WORKFLOW, USERS & ANALYTICS
  // =========================================================================

  router.get('/admin/resources/pending', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const pending = db.resources
      .filter((r) => r.college_id === user.college_id && r.status === 'PENDING')
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map((r) => hydrateResource(r, user.id));
    res.json({ resources: pending });
  });

  // Admin: list pending replacement versions for already-APPROVED resources
  router.get('/admin/resource-versions/pending', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const cid = req.authUser!.college_id;
    const pendingVersions = db.resource_versions
      .filter((v) => {
        if (v.college_id !== cid || v.status !== 'PENDING') return false;
        const parent = db.resources.find((r) => r.id === v.resource_id && r.college_id === cid);
        return Boolean(parent && parent.status === 'APPROVED');
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map(hydrateResourceVersion);
    res.json({ versions: pendingVersions });
  });

  // Admin: approve a pending replacement version (marks previous live version SUPERSEDED, swaps live resource atomically)
  router.post('/admin/resource-versions/:versionId/approve', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const admin = req.authUser!;
    const cid = admin.college_id;
    const versionId = parsePositiveInt(req.params.versionId);
    const version = versionId
      ? db.resource_versions.find((v) => v.id === versionId && v.college_id === cid)
      : undefined;
    if (!version) {
      res.status(404).json({ error: 'Resource version not found.' });
      return;
    }
    if (version.status !== 'PENDING') {
      res.status(400).json({ error: 'Only pending resource versions can be approved.' });
      return;
    }
    if (version.uploaded_by === admin.id) {
      res.status(403).json({
        error: 'Self-approval is not permitted. Another administrator must review and approve your uploaded version.',
      });
      return;
    }
    const resource = db.resources.find((r) => r.id === version.resource_id && r.college_id === cid);
    if (!resource) {
      res.status(404).json({ error: 'Parent resource not found.' });
      return;
    }

    const comment = String(req.body?.comment ?? `Approved updated version v${version.version_number} for publication.`)
      .trim()
      .slice(0, 500);
    const now = new Date().toISOString();

    // Mark prior APPROVED version(s) as SUPERSEDED while keeping files intact in history
    for (const v of db.resource_versions) {
      if (v.college_id === cid && v.resource_id === resource.id && v.id !== version.id && v.status === 'APPROVED') {
        v.status = 'SUPERSEDED';
      }
    }

    version.status = 'APPROVED';
    version.reviewed_by = admin.id;
    version.reviewed_at = now;
    version.rejection_reason = null;

    // Publish approved version onto the live resource record
    resource.title = version.title;
    resource.description = version.description;
    resource.category_id = version.category_id;
    resource.academic_year = version.academic_year;
    resource.keywords = version.keywords;
    resource.original_filename = version.original_filename;
    resource.stored_filename = version.stored_filename;
    resource.mime_type = version.mime_type;
    resource.file_size = version.file_size;
    resource.version = version.version_number;
    resource.status = 'APPROVED';
    resource.rejection_comment = null;
    resource.updated_at = now;

    db.approval_history.push({
      id: allocateId('approval_history'),
      college_id: cid,
      resource_id: resource.id,
      reviewer_id: admin.id,
      action: 'APPROVED',
      comment: `[v${version.version_number}] ${comment}`,
      created_at: now,
    });

    createNotification({
      collegeId: cid,
      userId: version.uploaded_by,
      type: 'RESOURCE_APPROVED',
      title: `Resource Version v${version.version_number} Approved`,
      message: `Your updated version v${version.version_number} of "${resource.title}" was approved and is now live for students.`,
      linkSection: 'uploads',
      relatedId: resource.id,
      sendEmailIfConfigured: true,
    });

    const deptName = db.departments.find((d) => d.id === resource.department_id)?.name ?? 'your department';
    notifyDepartmentStudents({
      collegeId: cid,
      departmentId: resource.department_id,
      type: 'RESOURCE_APPROVED',
      title: 'Updated Study Material Available',
      message: `An updated version (v${version.version_number}) of "${resource.title}" is now available in ${deptName}.`,
      linkSection: 'library',
      relatedId: resource.id,
    });

    recordAuditLog({
      collegeId: cid,
      actorId: admin.id,
      actorName: admin.full_name,
      actorRole: admin.role,
      action: 'RESOURCE_VERSION_APPROVED',
      targetType: 'resource_version',
      targetId: version.id,
      details: `Approved v${version.version_number} for resource #${resource.id} ("${resource.title}").`,
    });

    saveDb();
    res.json({
      resource: hydrateResource(resource, admin.id),
      version: hydrateResourceVersion(version),
    });
  });

  // Admin: reject a pending replacement version (live published version remains unaffected)
  router.post('/admin/resource-versions/:versionId/reject', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const admin = req.authUser!;
    const cid = admin.college_id;
    const versionId = parsePositiveInt(req.params.versionId);
    const version = versionId
      ? db.resource_versions.find((v) => v.id === versionId && v.college_id === cid)
      : undefined;
    if (!version) {
      res.status(404).json({ error: 'Resource version not found.' });
      return;
    }
    if (version.status !== 'PENDING') {
      res.status(400).json({ error: 'Only pending resource versions can be rejected.' });
      return;
    }
    const comment = String(req.body?.comment ?? '').trim();
    if (comment.length < 5 || comment.length > 500) {
      res.status(400).json({ error: 'Please provide a clear rejection reason (5-500 characters) for the uploader.' });
      return;
    }

    const resource = db.resources.find((r) => r.id === version.resource_id && r.college_id === cid);
    const now = new Date().toISOString();
    version.status = 'REJECTED';
    version.reviewed_by = admin.id;
    version.reviewed_at = now;
    version.rejection_reason = comment;

    if (resource) {
      db.approval_history.push({
        id: allocateId('approval_history'),
        college_id: cid,
        resource_id: resource.id,
        reviewer_id: admin.id,
        action: 'REJECTED',
        comment: `[v${version.version_number} Rejected] ${comment}`,
        created_at: now,
      });
    }

    createNotification({
      collegeId: cid,
      userId: version.uploaded_by,
      type: 'RESOURCE_REJECTED',
      title: `Resource Version v${version.version_number} Rejected`,
      message: `Your updated version v${version.version_number} of "${version.title}" was rejected. Reason: ${comment}`,
      linkSection: 'uploads',
      relatedId: version.resource_id,
      sendEmailIfConfigured: true,
    });

    recordAuditLog({
      collegeId: cid,
      actorId: admin.id,
      actorName: admin.full_name,
      actorRole: admin.role,
      action: 'RESOURCE_VERSION_REJECTED',
      targetType: 'resource_version',
      targetId: version.id,
      details: `Rejected v${version.version_number} for resource #${version.resource_id}: ${comment}`,
    });

    saveDb();
    res.json({
      version: hydrateResourceVersion(version),
      resource: resource ? hydrateResource(resource, admin.id) : null,
    });
  });

  router.post('/admin/resources/:id/approve', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const cid = user.college_id;
    const id = parsePositiveInt(req.params.id);
    const resource = id ? db.resources.find((r) => r.id === id && r.college_id === cid) : undefined;
    if (!resource) {
      res.status(404).json({ error: 'Resource not found.' });
      return;
    }
    if (resource.uploaded_by === user.id) {
      res.status(403).json({
        error: 'Self-approval is not permitted. Another administrator must review and approve your uploaded resource.',
      });
      return;
    }
    const comment = String(req.body?.comment ?? 'Approved for student library publication.').trim().slice(0, 500);
    const now = new Date().toISOString();
    resource.status = 'APPROVED';
    resource.rejection_comment = null;
    resource.updated_at = now;

    // Sync matching version record
    const currentVer = db.resource_versions.find(
      (v) => v.college_id === cid && v.resource_id === resource.id && v.version_number === resource.version
    );
    if (currentVer) {
      for (const v of db.resource_versions) {
        if (v.college_id === cid && v.resource_id === resource.id && v.id !== currentVer.id && v.status === 'APPROVED') {
          v.status = 'SUPERSEDED';
        }
      }
      currentVer.status = 'APPROVED';
      currentVer.reviewed_by = user.id;
      currentVer.reviewed_at = now;
      currentVer.rejection_reason = null;
    }

    db.approval_history.push({
      id: allocateId('approval_history'),
      college_id: cid,
      resource_id: resource.id,
      reviewer_id: user.id,
      action: 'APPROVED',
      comment,
      created_at: now,
    });

    createNotification({
      collegeId: cid,
      userId: resource.uploaded_by,
      type: 'RESOURCE_APPROVED',
      title: 'Resource Approved & Published',
      message: `Your study resource "${resource.title}" was approved by ${user.full_name} and is now visible to students.`,
      linkSection: 'uploads',
      relatedId: resource.id,
      sendEmailIfConfigured: true,
    });

    const deptName = db.departments.find((d) => d.id === resource.department_id)?.name ?? 'your department';
    const subjCode = db.subjects.find((s) => s.id === resource.subject_id)?.code ?? '';
    notifyDepartmentStudents({
      collegeId: cid,
      departmentId: resource.department_id,
      type: 'RESOURCE_APPROVED',
      title: 'New Study Resource Published',
      message: `"${resource.title}"${subjCode ? ` (${subjCode})` : ''} has been approved and added to the ${deptName} library.`,
      linkSection: 'library',
      relatedId: resource.id,
    });

    recordAuditLog({
      collegeId: cid,
      actorId: user.id,
      actorName: user.full_name,
      actorRole: user.role,
      action: 'RESOURCE_APPROVED',
      targetType: 'resource',
      targetId: resource.id,
      details: `Approved resource #${resource.id} ("${resource.title}").`,
    });

    saveDb();
    res.json({ resource: hydrateResource(resource, user.id) });
  });

  router.post('/admin/resources/:id/reject', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const cid = user.college_id;
    const id = parsePositiveInt(req.params.id);
    const resource = id ? db.resources.find((r) => r.id === id && r.college_id === cid) : undefined;
    if (!resource) {
      res.status(404).json({ error: 'Resource not found.' });
      return;
    }
    const comment = String(req.body?.comment ?? '').trim();
    if (comment.length < 5 || comment.length > 500) {
      res.status(400).json({ error: 'Please provide a clear rejection reason (5-500 characters) for the faculty uploader.' });
      return;
    }
    const now = new Date().toISOString();
    resource.status = 'REJECTED';
    resource.rejection_comment = comment;
    resource.updated_at = now;

    const currentVer = db.resource_versions.find(
      (v) => v.college_id === cid && v.resource_id === resource.id && v.version_number === resource.version
    );
    if (currentVer) {
      currentVer.status = 'REJECTED';
      currentVer.reviewed_by = user.id;
      currentVer.reviewed_at = now;
      currentVer.rejection_reason = comment;
    }

    db.approval_history.push({
      id: allocateId('approval_history'),
      college_id: cid,
      resource_id: resource.id,
      reviewer_id: user.id,
      action: 'REJECTED',
      comment,
      created_at: now,
    });

    createNotification({
      collegeId: cid,
      userId: resource.uploaded_by,
      type: 'RESOURCE_REJECTED',
      title: 'Resource Submission Rejected',
      message: `Your resource "${resource.title}" was rejected by ${user.full_name}. Comments: ${comment}`,
      linkSection: 'uploads',
      relatedId: resource.id,
      sendEmailIfConfigured: true,
    });

    recordAuditLog({
      collegeId: cid,
      actorId: user.id,
      actorName: user.full_name,
      actorRole: user.role,
      action: 'RESOURCE_REJECTED',
      targetType: 'resource',
      targetId: resource.id,
      details: `Rejected resource #${resource.id} ("${resource.title}"): ${comment}`,
    });

    saveDb();
    res.json({ resource: hydrateResource(resource, user.id) });
  });

  router.post('/admin/resources/:id/archive', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const id = parsePositiveInt(req.params.id);
    const resource = id ? db.resources.find((r) => r.id === id && r.college_id === user.college_id) : undefined;
    if (!resource) {
      res.status(404).json({ error: 'Resource not found.' });
      return;
    }
    const comment = String(req.body?.comment ?? 'Archived outdated academic material.').trim().slice(0, 500);
    const now = new Date().toISOString();
    resource.status = 'ARCHIVED';
    resource.updated_at = now;

    db.approval_history.push({
      id: allocateId('approval_history'),
      college_id: user.college_id,
      resource_id: resource.id,
      reviewer_id: user.id,
      action: 'ARCHIVED',
      comment,
      created_at: now,
    });

    recordAuditLog({
      collegeId: user.college_id,
      actorId: user.id,
      actorName: user.full_name,
      actorRole: user.role,
      action: 'RESOURCE_ARCHIVED',
      targetType: 'resource',
      targetId: resource.id,
      details: `Archived resource #${resource.id} ("${resource.title}").`,
    });

    saveDb();
    res.json({ resource: hydrateResource(resource, user.id) });
  });

  router.get('/admin/approval-history', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const history = hydrateApprovalHistory(req.authUser!.college_id);
    res.json({ history });
  });

  router.get('/admin/users', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const cid = req.authUser!.college_id;
    const roleFilter = req.query.role ? String(req.query.role).toUpperCase() : null;
    const users = db.users
      .filter((u) => u.college_id === cid && (!roleFilter || u.role === roleFilter))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map(toUserProfile);
    res.json({ users });
  });

  router.post('/admin/users', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const admin = req.authUser!;
    const cid = admin.college_id;
    const fullName = String(req.body?.full_name ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const role = String(req.body?.role ?? 'FACULTY').toUpperCase() as UserRole;
    const departmentId = req.body?.department_id ? parsePositiveInt(req.body.department_id) : null;
    const semesterId = req.body?.semester_id ? parsePositiveInt(req.body.semester_id) : null;
    // Register Number has been removed for students; optional staff ID allowed for faculty/admin only
    const rawStaffId = String(req.body?.enrollment_no ?? '').trim();
    const enrollmentNo: string | null = role === 'STUDENT' ? null : rawStaffId ? rawStaffId.slice(0, 40) : null;

    if (!['STUDENT', 'FACULTY', 'ADMIN'].includes(role)) {
      res.status(400).json({ error: 'Invalid user role.' });
      return;
    }
    if (fullName.length < 2 || password.length < 8) {
      res.status(400).json({ error: 'Valid name and password (min 8 chars) are required.' });
      return;
    }
    const adminCreateEmailErr = validateRoleEmailDomain(role, email);
    if (adminCreateEmailErr) {
      res.status(400).json({ error: adminCreateEmailErr });
      return;
    }
    if (db.users.some((u) => u.college_id === cid && u.email === email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    let validSemesterId: number | null = null;
    if (role === 'STUDENT') {
      if (!departmentId || !db.departments.some((d) => d.id === departmentId && d.college_id === cid)) {
        res.status(400).json({ error: 'Please select a valid department for the student.' });
        return;
      }
      if (
        !semesterId ||
        !db.semesters.some((s) => s.id === semesterId && s.college_id === cid && s.department_id === departmentId)
      ) {
        res.status(400).json({ error: 'Please select a valid semester belonging to the chosen department.' });
        return;
      }
      validSemesterId = semesterId;
    }

    let facultyAuthorisedIds: number[] = [];
    let resolvedDeptId = departmentId;
    if (role === 'FACULTY') {
      const validDeptIds = new Set(db.departments.filter((d) => d.college_id === cid).map((d) => d.id));
      const rawAuthIds = Array.isArray(req.body?.authorised_department_ids)
        ? (req.body.authorised_department_ids as unknown[])
            .map((v) => parsePositiveInt(v))
            .filter((v): v is number => v !== null && validDeptIds.has(v))
        : [];
      const uniqueAuth = new Set<number>(rawAuthIds);
      if (resolvedDeptId !== null) {
        if (!validDeptIds.has(resolvedDeptId)) {
          res.status(400).json({ error: 'Selected department is invalid.' });
          return;
        }
        uniqueAuth.add(resolvedDeptId);
      } else if (uniqueAuth.size > 0) {
        resolvedDeptId = Array.from(uniqueAuth)[0];
      }
      facultyAuthorisedIds = Array.from(uniqueAuth);
    }

    const now = new Date().toISOString();
    const newUser: StoredUser = {
      id: allocateId('users'),
      college_id: cid,
      full_name: fullName,
      email,
      password_hash: hashPassword(password),
      role,
      department_id: role === 'ADMIN' ? null : resolvedDeptId,
      ...(role === 'FACULTY' ? { authorised_department_ids: facultyAuthorisedIds } : {}),
      semester_id: validSemesterId,
      enrollment_no: enrollmentNo,
      email_verified: true,
      email_verified_at: now,
      is_active: true,
      created_at: now,
    };
    db.users.push(newUser);

    if (role === 'FACULTY') {
      for (const deptId of facultyAuthorisedIds) {
        db.faculty_department_assignments.push({
          assignment_id: allocateId('faculty_department_assignments'),
          college_id: cid,
          faculty_id: newUser.id,
          department_id: deptId,
          approval_status: 'APPROVED',
          approved_by: admin.id,
          approved_at: now,
          created_at: now,
        });
      }
    }

    recordAuditLog({
      collegeId: cid,
      actorId: admin.id,
      actorName: admin.full_name,
      actorRole: admin.role,
      action: 'USER_CREATED_BY_ADMIN',
      targetType: 'user',
      targetId: newUser.id,
      details: `Created ${role} account for ${fullName} (${email}).`,
    });

    saveDb();
    res.status(201).json({ user: toUserProfile(newUser) });
  });

  router.patch('/admin/users/:id/status', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const admin = req.authUser!;
    const id = parsePositiveInt(req.params.id);
    const target = id ? db.users.find((u) => u.id === id && u.college_id === admin.college_id) : undefined;
    if (!target) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }
    if (target.id === admin.id) {
      res.status(400).json({ error: 'You cannot deactivate your own administrator account.' });
      return;
    }
    target.is_active = Boolean(req.body?.is_active);
    recordAuditLog({
      collegeId: admin.college_id,
      actorId: admin.id,
      actorName: admin.full_name,
      actorRole: admin.role,
      action: target.is_active ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
      targetType: 'user',
      targetId: target.id,
      details: `${target.is_active ? 'Activated' : 'Deactivated'} ${target.role} account ${target.email}.`,
    });
    saveDb();
    res.json({ user: toUserProfile(target) });
  });

  // Admin: manually verify a user's email address (helpful when SMTP is unconfigured or user had email delivery trouble)
  router.post('/admin/users/:id/verify-email', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const admin = req.authUser!;
    const id = parsePositiveInt(req.params.id);
    const target = id ? db.users.find((u) => u.id === id && u.college_id === admin.college_id) : undefined;
    if (!target) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }
    const now = new Date().toISOString();
    target.email_verified = true;
    target.email_verified_at = target.email_verified_at ?? now;
    for (const t of db.email_verification_tokens) {
      if (t.user_id === target.id && !t.used_at) {
        t.used_at = now;
      }
    }

    createNotification({
      collegeId: admin.college_id,
      userId: target.id,
      type: 'ACCOUNT_VERIFIED',
      title: 'Email Verified & Account Activated',
      message: `Your email address (${target.email}) has been verified by the college administrator. Your account is now active.`,
      linkSection: target.role === 'STUDENT' ? 'library' : 'uploads',
      sendEmailIfConfigured: true,
    });
    recordAuditLog({
      collegeId: admin.college_id,
      actorId: admin.id,
      actorName: admin.full_name,
      actorRole: admin.role,
      action: 'USER_EMAIL_VERIFIED_BY_ADMIN',
      targetType: 'user',
      targetId: target.id,
      details: `Manually verified email for ${target.full_name} (${target.email}).`,
    });

    saveDb();
    res.json({ user: toUserProfile(target) });
  });

  // Administrator-only endpoint to reassign a student's department/semester or bulk-manage faculty department assignments
  router.patch('/admin/users/:id/departments', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const admin = req.authUser!;
    const cid = admin.college_id;
    const id = parsePositiveInt(req.params.id);
    const target = id ? db.users.find((u) => u.id === id && u.college_id === cid) : undefined;
    if (!target) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }
    if (target.role === 'ADMIN') {
      res.status(400).json({ error: 'Administrator accounts already have access to all departments.' });
      return;
    }

    const validDeptIds = new Set(db.departments.filter((d) => d.college_id === cid).map((d) => d.id));

    if (target.role === 'STUDENT') {
      const nextDeptId = parsePositiveInt(req.body?.department_id);
      if (!nextDeptId || !validDeptIds.has(nextDeptId)) {
        res.status(400).json({ error: 'Please select a valid department for this student.' });
        return;
      }
      const deptSemesters = db.semesters
        .filter((s) => s.college_id === cid && s.department_id === nextDeptId)
        .sort((a, b) => a.number - b.number);

      let nextSemId: number | null = null;
      if (req.body?.semester_id !== undefined && req.body.semester_id !== null && req.body.semester_id !== '') {
        const parsedSemId = parsePositiveInt(req.body.semester_id);
        if (!parsedSemId || !deptSemesters.some((s) => s.id === parsedSemId)) {
          res.status(400).json({ error: 'Selected semester does not belong to the chosen department.' });
          return;
        }
        nextSemId = parsedSemId;
      } else if (deptSemesters.length > 0) {
        const currentSem = target.semester_id
          ? db.semesters.find((s) => s.id === target.semester_id && s.college_id === cid)
          : undefined;
        const matched =
          (currentSem && deptSemesters.find((s) => s.number === currentSem.number)) || deptSemesters[0];
        nextSemId = matched.id;
      }

      target.department_id = nextDeptId;
      target.semester_id = nextSemId;
      saveDb();
      res.json({ user: toUserProfile(target) });
      return;
    }

    // FACULTY: sync approved departments in faculty_department_assignments (enforcing unique faculty_id + department_id)
    const incomingPrimary =
      req.body?.department_id !== undefined && req.body.department_id !== null && req.body.department_id !== ''
        ? parsePositiveInt(req.body.department_id)
        : null;
    if (
      req.body?.department_id !== undefined &&
      req.body.department_id !== null &&
      req.body.department_id !== '' &&
      (!incomingPrimary || !validDeptIds.has(incomingPrimary))
    ) {
      res.status(400).json({ error: 'Selected primary department is invalid.' });
      return;
    }

    const rawList = Array.isArray(req.body?.authorised_department_ids)
      ? (req.body.authorised_department_ids as unknown[])
      : [];
    const desiredApprovedSet = new Set<number>();
    for (const entry of rawList) {
      const parsed = parsePositiveInt(entry);
      if (!parsed || !validDeptIds.has(parsed)) {
        res.status(400).json({ error: 'One or more selected departments are invalid.' });
        return;
      }
      desiredApprovedSet.add(parsed);
    }
    if (incomingPrimary !== null) {
      desiredApprovedSet.add(incomingPrimary);
    }

    const now = new Date().toISOString();
    // Remove previously APPROVED assignments that were unchecked (preserve PENDING/REJECTED rows unless newly checked)
    db.faculty_department_assignments = db.faculty_department_assignments.filter((a) => {
      if (a.college_id !== cid || a.faculty_id !== target.id) return true;
      if (a.approval_status === 'APPROVED' && !desiredApprovedSet.has(a.department_id)) {
        return false;
      }
      return true;
    });

    // Upsert desired approved departments (unique faculty_id + department_id)
    for (const deptId of desiredApprovedSet) {
      const existing = db.faculty_department_assignments.find(
        (a) => a.college_id === cid && a.faculty_id === target.id && a.department_id === deptId
      );
      if (existing) {
        if (existing.approval_status !== 'APPROVED') {
          existing.approval_status = 'APPROVED';
          existing.approved_by = admin.id;
          existing.approved_at = now;
        }
      } else {
        db.faculty_department_assignments.push({
          assignment_id: allocateId('faculty_department_assignments'),
          college_id: cid,
          faculty_id: target.id,
          department_id: deptId,
          approval_status: 'APPROVED',
          approved_by: admin.id,
          approved_at: now,
          created_at: now,
        });
      }
    }

    syncFacultyLegacyDepartmentFields(target, incomingPrimary);
    saveDb();
    res.json({ user: toUserProfile(target) });
  });

  // =========================================================================
  // 5B. FACULTY DEPARTMENT ASSIGNMENTS (Many-to-Many with Admin Approval)
  // =========================================================================

  // Faculty can view their own assignments and request access to an additional active department (enters PENDING)
  router.get('/faculty/department-assignments', requireAuth, requireRoles('FACULTY'), (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const rows = db.faculty_department_assignments
      .filter((a) => a.college_id === user.college_id && a.faculty_id === user.id)
      .map(hydrateFacultyAssignment);
    res.json({ assignments: rows });
  });

  router.post('/faculty/department-assignments', requireAuth, requireRoles('FACULTY'), (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const cid = user.college_id;
    const deptId = parsePositiveInt(req.body?.department_id);

    if (!deptId || !db.departments.some((d) => d.id === deptId && d.college_id === cid && d.is_active !== false)) {
      res.status(400).json({ error: 'Please select a valid active department.' });
      return;
    }

    const existing = db.faculty_department_assignments.find(
      (a) => a.college_id === cid && a.faculty_id === user.id && a.department_id === deptId
    );
    const now = new Date().toISOString();
    if (existing) {
      if (existing.approval_status === 'APPROVED') {
        res.status(409).json({ error: 'You are already approved for this department.' });
        return;
      }
      if (existing.approval_status === 'PENDING') {
        res.status(409).json({ error: 'Your request for this department is already pending administrator approval.' });
        return;
      }
      // Re-request a previously rejected department (returns strictly to PENDING)
      existing.approval_status = 'PENDING';
      existing.approved_by = null;
      existing.approved_at = null;
      const deptName = db.departments.find((d) => d.id === deptId)?.name ?? 'Department';
      notifyAdmins({
        collegeId: cid,
        type: 'FACULTY_DEPT_REQUESTED',
        title: 'Faculty Department Access Request',
        message: `${user.full_name} (${user.email}) requested teaching access for ${deptName}.`,
        linkSection: 'users',
        relatedId: existing.assignment_id,
        sendEmailIfConfigured: true,
      });
      saveDb();
      res.status(200).json({ assignment: hydrateFacultyAssignment(existing), user: toUserProfile(user) });
      return;
    }

    const created: StoredFacultyDepartmentAssignment = {
      assignment_id: allocateId('faculty_department_assignments'),
      college_id: cid,
      faculty_id: user.id,
      department_id: deptId,
      approval_status: 'PENDING',
      approved_by: null,
      approved_at: null,
      created_at: now,
    };
    db.faculty_department_assignments.push(created);
    const deptName = db.departments.find((d) => d.id === deptId)?.name ?? 'Department';
    notifyAdmins({
      collegeId: cid,
      type: 'FACULTY_DEPT_REQUESTED',
      title: 'Faculty Department Access Request',
      message: `${user.full_name} (${user.email}) requested teaching access for ${deptName}.`,
      linkSection: 'users',
      relatedId: created.assignment_id,
      sendEmailIfConfigured: true,
    });
    saveDb();
    res.status(201).json({ assignment: hydrateFacultyAssignment(created), user: toUserProfile(user) });
  });

  // Admin: list all faculty department assignments (optional status / faculty_id filters)
  router.get('/admin/faculty-department-assignments', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const cid = req.authUser!.college_id;
    const statusFilter = req.query.status ? String(req.query.status).toUpperCase() : null;
    const facultyIdFilter = req.query.faculty_id ? parsePositiveInt(req.query.faculty_id) : null;
    const order: Record<FacultyDepartmentApprovalStatus, number> = {
      PENDING: 0,
      APPROVED: 1,
      REJECTED: 2,
    };

    const rows = db.faculty_department_assignments
      .filter((a) => {
        if (a.college_id !== cid) return false;
        if (statusFilter && ['PENDING', 'APPROVED', 'REJECTED'].includes(statusFilter) && a.approval_status !== statusFilter) {
          return false;
        }
        if (facultyIdFilter !== null && a.faculty_id !== facultyIdFilter) return false;
        return true;
      })
      .map(hydrateFacultyAssignment)
      .sort(
        (a, b) =>
          order[a.approval_status] - order[b.approval_status] ||
          b.created_at.localeCompare(a.created_at)
      );

    res.json({ assignments: rows });
  });

  // Admin: add a department assignment for a faculty member (enforces unique faculty_id + department_id)
  router.post('/admin/faculty-department-assignments', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const admin = req.authUser!;
    const cid = admin.college_id;
    const facultyId = parsePositiveInt(req.body?.faculty_id);
    const departmentId = parsePositiveInt(req.body?.department_id);

    const faculty = facultyId
      ? db.users.find((u) => u.id === facultyId && u.college_id === cid && u.role === 'FACULTY')
      : undefined;
    if (!faculty) {
      res.status(404).json({ error: 'Faculty account not found.' });
      return;
    }
    const dept = departmentId
      ? db.departments.find((d) => d.id === departmentId && d.college_id === cid)
      : undefined;
    if (!dept) {
      res.status(400).json({ error: 'Selected department is invalid.' });
      return;
    }

    const existing = db.faculty_department_assignments.find(
      (a) => a.college_id === cid && a.faculty_id === faculty.id && a.department_id === dept.id
    );
    const now = new Date().toISOString();
    if (existing) {
      if (existing.approval_status === 'APPROVED') {
        res.status(409).json({ error: 'This faculty member is already assigned and approved for the selected department.' });
        return;
      }
      existing.approval_status = 'APPROVED';
      existing.approved_by = admin.id;
      existing.approved_at = now;
      syncFacultyLegacyDepartmentFields(faculty);
      saveDb();
      res.status(200).json({ assignment: hydrateFacultyAssignment(existing), user: toUserProfile(faculty) });
      return;
    }

    const created: StoredFacultyDepartmentAssignment = {
      assignment_id: allocateId('faculty_department_assignments'),
      college_id: cid,
      faculty_id: faculty.id,
      department_id: dept.id,
      approval_status: 'APPROVED',
      approved_by: admin.id,
      approved_at: now,
      created_at: now,
    };
    db.faculty_department_assignments.push(created);
    syncFacultyLegacyDepartmentFields(faculty);
    saveDb();
    res.status(201).json({ assignment: hydrateFacultyAssignment(created), user: toUserProfile(faculty) });
  });

  // Admin: approve or reject an individual faculty department assignment
  router.patch(
    '/admin/faculty-department-assignments/:assignmentId',
    requireAuth,
    requireRoles('ADMIN'),
    (req: AuthRequest, res) => {
      const db = getDb();
      const admin = req.authUser!;
      const cid = admin.college_id;
      const assignmentId = parsePositiveInt(req.params.assignmentId);
      const assignment = assignmentId
        ? db.faculty_department_assignments.find(
            (a) => a.assignment_id === assignmentId && a.college_id === cid
          )
        : undefined;
      if (!assignment) {
        res.status(404).json({ error: 'Faculty department assignment not found.' });
        return;
      }

      const nextStatus = String(req.body?.approval_status ?? '').toUpperCase();
      if (nextStatus !== 'APPROVED' && nextStatus !== 'REJECTED') {
        res.status(400).json({ error: 'Approval status must be APPROVED or REJECTED.' });
        return;
      }

      const now = new Date().toISOString();
      assignment.approval_status = nextStatus;
      assignment.approved_by = admin.id;
      assignment.approved_at = now;

      const faculty = db.users.find((u) => u.id === assignment.faculty_id && u.college_id === cid);
      if (faculty) {
        syncFacultyLegacyDepartmentFields(faculty);
        const deptName = db.departments.find((d) => d.id === assignment.department_id)?.name ?? 'Department';
        createNotification({
          collegeId: cid,
          userId: faculty.id,
          type: 'FACULTY_DEPT_DECISION',
          title:
            nextStatus === 'APPROVED'
              ? `Department Access Approved: ${deptName}`
              : `Department Access Declined: ${deptName}`,
          message:
            nextStatus === 'APPROVED'
              ? `Administrator ${admin.full_name} approved your faculty access to ${deptName}. You can now manage subjects and upload resources for this department.`
              : `Administrator ${admin.full_name} declined your department access request for ${deptName}.`,
          linkSection: 'departments',
          relatedId: assignment.assignment_id,
          sendEmailIfConfigured: true,
        });
      }

      recordAuditLog({
        collegeId: cid,
        actorId: admin.id,
        actorName: admin.full_name,
        actorRole: admin.role,
        action: `FACULTY_DEPT_${nextStatus}`,
        targetType: 'faculty_department_assignment',
        targetId: assignment.assignment_id,
        details: `${nextStatus} department assignment #${assignment.assignment_id} for faculty #${assignment.faculty_id}.`,
      });

      saveDb();
      res.json({
        assignment: hydrateFacultyAssignment(assignment),
        user: faculty ? toUserProfile(faculty) : null,
      });
    }
  );

  // Admin: remove a faculty department assignment
  router.delete(
    '/admin/faculty-department-assignments/:assignmentId',
    requireAuth,
    requireRoles('ADMIN'),
    (req: AuthRequest, res) => {
      const db = getDb();
      const admin = req.authUser!;
      const cid = admin.college_id;
      const assignmentId = parsePositiveInt(req.params.assignmentId);
      const idx = assignmentId
        ? db.faculty_department_assignments.findIndex(
            (a) => a.assignment_id === assignmentId && a.college_id === cid
          )
        : -1;
      if (idx === -1) {
        res.status(404).json({ error: 'Faculty department assignment not found.' });
        return;
      }

      const [removed] = db.faculty_department_assignments.splice(idx, 1);
      const faculty = db.users.find((u) => u.id === removed.faculty_id && u.college_id === cid);
      if (faculty) {
        syncFacultyLegacyDepartmentFields(faculty);
      }

      saveDb();
      res.json({ ok: true, user: faculty ? toUserProfile(faculty) : null });
    }
  );

  router.get('/admin/stats', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const cid = req.authUser!.college_id;

    const tenantUsers = db.users.filter((u) => u.college_id === cid);
    const tenantDepts = db.departments.filter((d) => d.college_id === cid);
    const tenantSems = db.semesters.filter((s) => s.college_id === cid);
    const tenantSubjs = db.subjects.filter((s) => s.college_id === cid);
    const tenantResources = db.resources.filter((r) => r.college_id === cid);
    const tenantRequests = db.resource_requests.filter((r) => r.college_id === cid);
    const tenantCategories = db.resource_categories.filter((c) => c.college_id === cid);
    const pendingFacultyAssignments = db.faculty_department_assignments.filter(
      (a) => a.college_id === cid && a.approval_status === 'PENDING'
    ).length;

    const pendingVersionApprovals = db.resource_versions.filter((v) => {
      if (v.college_id !== cid || v.status !== 'PENDING') return false;
      const parent = tenantResources.find((r) => r.id === v.resource_id);
      return Boolean(parent && parent.status === 'APPROVED');
    }).length;

    const countByStatus = (status: ResourceStatus) =>
      tenantResources.filter((r) => r.status === status).length;

    const stats: AdminStats = {
      total_students: tenantUsers.filter((u) => u.role === 'STUDENT').length,
      total_faculty: tenantUsers.filter((u) => u.role === 'FACULTY').length,
      active_users: tenantUsers.filter((u) => u.is_active).length,
      unverified_users: tenantUsers.filter((u) => !u.email_verified).length,
      total_departments: tenantDepts.length,
      total_semesters: tenantSems.length,
      total_subjects: tenantSubjs.length,
      total_resources: tenantResources.length,
      pending_approvals: countByStatus('PENDING'),
      pending_version_approvals: pendingVersionApprovals,
      approved_resources: countByStatus('APPROVED'),
      rejected_resources: countByStatus('REJECTED'),
      archived_resources: countByStatus('ARCHIVED'),
      total_downloads: tenantResources.reduce((acc, r) => acc + r.download_count, 0),
      open_requests: tenantRequests.filter((r) => r.status === 'PENDING' || r.status === 'IN_PROGRESS').length,
      pending_faculty_assignments: pendingFacultyAssignments,
      by_department: tenantDepts.map((d) => {
        const deptRes = tenantResources.filter((r) => r.department_id === d.id);
        return {
          department_id: d.id,
          code: d.code,
          name: d.name,
          approved_count: deptRes.filter((r) => r.status === 'APPROVED').length,
          pending_count: deptRes.filter((r) => r.status === 'PENDING').length,
          download_count: deptRes.reduce((acc, r) => acc + r.download_count, 0),
        };
      }),
      by_category: tenantCategories.map((c) => ({
        category_id: c.id,
        name: c.name,
        resource_count: tenantResources.filter((r) => r.category_id === c.id && r.status === 'APPROVED').length,
      })),
      recent_activity: hydrateApprovalHistory(cid).slice(0, 12),
    };

    res.json({ stats });
  });

  // =========================================================================
  // 5C. ADMIN ANALYTICS, AUDIT LOGS, ANNOUNCEMENTS & PRIVATE BACKUPS
  // =========================================================================

  router.get('/admin/analytics', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const cid = req.authUser!.college_id;

    const deptIdFilter = req.query.department_id ? parsePositiveInt(req.query.department_id) : null;
    const rawFrom = String(req.query.date_from ?? '').trim();
    const rawTo = String(req.query.date_to ?? '').trim();
    const fromMs = rawFrom && !Number.isNaN(Date.parse(rawFrom)) ? Date.parse(rawFrom) : null;
    const toMs =
      rawTo && !Number.isNaN(Date.parse(rawTo)) ? Date.parse(rawTo) + (rawTo.length <= 10 ? 86399999 : 0) : null;

    const inDateRange = (iso: string): boolean => {
      const ms = Date.parse(iso);
      if (Number.isNaN(ms)) return true;
      if (fromMs !== null && ms < fromMs) return false;
      if (toMs !== null && ms > toMs) return false;
      return true;
    };

    const tenantDepts = db.departments.filter(
      (d) => d.college_id === cid && (deptIdFilter === null || d.id === deptIdFilter)
    );
    const tenantUsers = db.users.filter((u) => {
      if (u.college_id !== cid) return false;
      if (deptIdFilter !== null) {
        if (u.role === 'STUDENT' && u.department_id !== deptIdFilter) return false;
        if (u.role === 'FACULTY') {
          const authIds = getFacultyAuthorisedDepartmentIds(u);
          if (!authIds.includes(deptIdFilter) && u.department_id !== deptIdFilter) return false;
        }
      }
      return true;
    });

    const filteredResources = db.resources.filter(
      (r) =>
        r.college_id === cid &&
        (deptIdFilter === null || r.department_id === deptIdFilter) &&
        inDateRange(r.created_at)
    );
    const filteredRequests = db.resource_requests.filter(
      (r) =>
        r.college_id === cid &&
        (deptIdFilter === null || r.department_id === deptIdFilter) &&
        inDateRange(r.created_at)
    );
    const filteredDownloads = db.downloads.filter((d) => {
      if (d.college_id !== cid || !inDateRange(d.downloaded_at)) return false;
      if (deptIdFilter !== null) {
        const resObj = db.resources.find((r) => r.id === d.resource_id && r.college_id === cid);
        if (!resObj || resObj.department_id !== deptIdFilter) return false;
      }
      return true;
    });

    const useDateFilteredDownloads = fromMs !== null || toMs !== null;
    const totalDownloadsCount = useDateFilteredDownloads
      ? filteredDownloads.length
      : filteredResources.reduce((acc, r) => acc + r.download_count, 0);

    const departmentCounts = tenantDepts.map((d) => {
      const dRes = filteredResources.filter((r) => r.department_id === d.id);
      const dReq = filteredRequests.filter((r) => r.department_id === d.id);
      const dDl = useDateFilteredDownloads
        ? filteredDownloads.filter((dl) => {
            const r = db.resources.find((x) => x.id === dl.resource_id);
            return r?.department_id === d.id;
          }).length
        : dRes.reduce((acc, r) => acc + r.download_count, 0);
      return {
        department_id: d.id,
        code: d.code,
        name: d.name,
        total_resources: dRes.length,
        approved_count: dRes.filter((r) => r.status === 'APPROVED').length,
        pending_count: dRes.filter((r) => r.status === 'PENDING').length,
        rejected_count: dRes.filter((r) => r.status === 'REJECTED').length,
        download_count: dDl,
        request_count: dReq.length,
      };
    });

    // Monthly upload activity across last 6 months (or months present in filtered range)
    const monthBuckets = new Map<
      string,
      { month: string; label: string; uploads: number; approved: number; pending: number; rejected: number }
    >();
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const nowDate = new Date();
    for (let i = 5; i >= 0; i--) {
      const dt = new Date(Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth() - i, 1));
      const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
      monthBuckets.set(key, {
        month: key,
        label: `${monthNames[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`,
        uploads: 0,
        approved: 0,
        pending: 0,
        rejected: 0,
      });
    }
    for (const r of filteredResources) {
      const dt = new Date(r.created_at);
      if (Number.isNaN(dt.getTime())) continue;
      const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
      let bucket = monthBuckets.get(key);
      if (!bucket) {
        bucket = {
          month: key,
          label: `${monthNames[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`,
          uploads: 0,
          approved: 0,
          pending: 0,
          rejected: 0,
        };
        monthBuckets.set(key, bucket);
      }
      bucket.uploads += 1;
      if (r.status === 'APPROVED') bucket.approved += 1;
      else if (r.status === 'PENDING') bucket.pending += 1;
      else if (r.status === 'REJECTED') bucket.rejected += 1;
    }

    const monthlyUploadActivity = Array.from(monthBuckets.values()).sort((a, b) => a.month.localeCompare(b.month));

    const mostDownloaded = filteredResources
      .slice()
      .sort((a, b) => b.download_count - a.download_count || b.created_at.localeCompare(a.created_at))
      .slice(0, 10)
      .map((r) => {
        const dept = db.departments.find((d) => d.id === r.department_id);
        const subj = db.subjects.find((s) => s.id === r.subject_id);
        const cat = db.resource_categories.find((c) => c.id === r.category_id);
        return {
          id: r.id,
          title: r.title,
          department_name: dept?.name ?? 'Department',
          subject_code: subj?.code ?? 'N/A',
          category_name: cat?.name ?? 'General',
          download_count: r.download_count,
          version: r.version,
          academic_year: r.academic_year || deriveAcademicYear(r.created_at),
        };
      });

    const mostActiveDepts = departmentCounts
      .map((d) => ({
        department_id: d.department_id,
        code: d.code,
        name: d.name,
        uploads: d.total_resources,
        downloads: d.download_count,
        requests: d.request_count,
        activity_score: d.total_resources * 3 + d.download_count + d.request_count * 2,
      }))
      .sort((a, b) => b.activity_score - a.activity_score)
      .slice(0, 8);

    const analytics: AdminAnalyticsData = {
      summary: {
        total_students: tenantUsers.filter((u) => u.role === 'STUDENT').length,
        total_faculty: tenantUsers.filter((u) => u.role === 'FACULTY').length,
        total_active_accounts: tenantUsers.filter((u) => u.is_active).length,
        unverified_accounts: tenantUsers.filter((u) => !u.email_verified).length,
        resources_uploaded: filteredResources.length,
        approved_resources: filteredResources.filter((r) => r.status === 'APPROVED').length,
        pending_resources: filteredResources.filter((r) => r.status === 'PENDING').length,
        rejected_resources: filteredResources.filter((r) => r.status === 'REJECTED').length,
        archived_resources: filteredResources.filter((r) => r.status === 'ARCHIVED').length,
        student_resource_requests: filteredRequests.length,
        total_downloads: totalDownloadsCount,
      },
      department_resource_counts: departmentCounts,
      most_downloaded_resources: mostDownloaded,
      monthly_upload_activity: monthlyUploadActivity,
      most_active_departments: mostActiveDepts,
    };

    res.json({ analytics });
  });

  router.get('/admin/audit-logs', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const cid = req.authUser!.college_id;
    const limit = Math.min(200, Math.max(10, parsePositiveInt(req.query.limit) ?? 80));
    const logs = db.audit_logs
      .filter((l) => l.college_id === cid)
      .slice()
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, limit);
    res.json({ logs });
  });

  router.post('/admin/announcements', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
    const db = getDb();
    const admin = req.authUser!;
    const cid = admin.college_id;
    const title = String(req.body?.title ?? '').trim();
    const message = String(req.body?.message ?? '').trim();
    const audience = String(req.body?.audience ?? 'ALL').toUpperCase();
    const departmentId = req.body?.department_id ? parsePositiveInt(req.body.department_id) : null;

    if (title.length < 4 || title.length > 140) {
      res.status(400).json({ error: 'Announcement title must be between 4 and 140 characters.' });
      return;
    }
    if (message.length < 10 || message.length > 750) {
      res.status(400).json({ error: 'Announcement message must be between 10 and 750 characters.' });
      return;
    }
    if (!['ALL', 'STUDENT', 'FACULTY', 'DEPARTMENT'].includes(audience)) {
      res.status(400).json({ error: 'Invalid announcement audience.' });
      return;
    }
    if (audience === 'DEPARTMENT' && (!departmentId || !db.departments.some((d) => d.id === departmentId && d.college_id === cid))) {
      res.status(400).json({ error: 'Please select a valid target department for the announcement.' });
      return;
    }

    const recipients = db.users.filter((u) => {
      if (u.college_id !== cid || !u.is_active || u.id === admin.id) return false;
      if (audience === 'ALL') return u.role === 'STUDENT' || u.role === 'FACULTY';
      if (audience === 'STUDENT') return u.role === 'STUDENT';
      if (audience === 'FACULTY') return u.role === 'FACULTY';
      if (audience === 'DEPARTMENT' && departmentId !== null) {
        if (u.role === 'STUDENT') return u.department_id === departmentId;
        if (u.role === 'FACULTY') return getFacultyAuthorisedDepartmentIds(u).includes(departmentId);
      }
      return false;
    });

    for (const recipient of recipients) {
      createNotification({
        collegeId: cid,
        userId: recipient.id,
        type: 'ANNOUNCEMENT',
        title,
        message,
        linkSection: recipient.role === 'STUDENT' ? 'library' : 'uploads',
        sendEmailIfConfigured: false,
      });
    }

    let emailsSent = 0;
    let emailsFailed = 0;
    let lastEmailError: string | null = null;
    const smtpConfigured = isSmtpConfigured();

    if (smtpConfigured) {
      const collegeName = db.colleges.find((c) => c.id === cid)?.name || 'SARADHA GANGADHARAN COLLEGE';
      const emailTargets = recipients.filter((r) => r.email_verified && r.email).slice(0, 50);
      const results = await Promise.all(
        emailTargets.map((r) =>
          deliverNotificationEmail({
            collegeName,
            to: r.email,
            title,
            message,
          })
        )
      );
      for (const r of results) {
        if (r.sent) {
          emailsSent += 1;
        } else {
          emailsFailed += 1;
          if (r.error) lastEmailError = r.error;
        }
      }
    }

    recordAuditLog({
      collegeId: cid,
      actorId: admin.id,
      actorName: admin.full_name,
      actorRole: admin.role,
      action: 'ANNOUNCEMENT_BROADCAST',
      targetType: 'announcement',
      details: `Sent "${title}" to ${recipients.length} recipient(s) (audience: ${audience}, emails_sent=${emailsSent}, emails_failed=${emailsFailed}).`,
    });
    saveDb();

    res.status(201).json({
      ok: true,
      recipient_count: recipients.length,
      smtp_configured: smtpConfigured,
      emails_sent: emailsSent,
      emails_failed: emailsFailed,
      ...(lastEmailError ? { email_error: lastEmailError } : {}),
    });
  });

  // Admin-only SMTP Diagnostics & Test Delivery (never exposes credentials or accepts client SMTP hosts)
  router.post('/admin/smtp/verify', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
    const admin = req.authUser!;
    const ip = getClientIp(req);
    const rateKey = `smtp-verify:${admin.id}:${ip}`;
    const rate = checkRateLimit(rateKey, 10, LOGIN_RATE_WINDOW_MS);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Too many SMTP verification requests. Try again in ${rate.retryAfterSec} seconds.`,
      });
      return;
    }
    recordRateLimitHit(rateKey, LOGIN_RATE_WINDOW_MS);

    const result = await verifySmtpConnection();
    recordAuditLog({
      collegeId: admin.college_id,
      actorId: admin.id,
      actorName: admin.full_name,
      actorRole: admin.role,
      action: 'SMTP_CONNECTION_VERIFY',
      targetType: 'system',
      details: result.ok
        ? `Verified SMTP connection (${result.host}:${result.port}, secure=${result.secure}).`
        : `SMTP connection check failed (${result.error || 'Unconfigured'}).`,
    });
    saveDb();

    res.status(result.ok ? 200 : result.configured ? 502 : 503).json(result);
  });

  router.post('/admin/smtp/test-email', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
    const admin = req.authUser!;
    const ip = getClientIp(req);
    const rateKey = `smtp-test:${admin.id}:${ip}`;
    const rate = checkRateLimit(rateKey, 5, LOGIN_RATE_WINDOW_MS);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Too many test emails sent. Please wait ${rate.retryAfterSec} seconds.`,
      });
      return;
    }
    recordRateLimitHit(rateKey, LOGIN_RATE_WINDOW_MS);

    const to = String(req.body?.to ?? '').trim().toLowerCase();
    if (!to || to.length > 160 || !isValidEmail(to)) {
      res.status(400).json({ error: 'Please provide a valid recipient email address.' });
      return;
    }

    const db = getDb();
    const collegeName = db.colleges.find((c) => c.id === admin.college_id)?.name || 'SARADHA GANGADHARAN COLLEGE';
    const timestamp = new Date().toISOString();
    const delivery = await sendAppEmail({
      to,
      subject: `[Test Email] ${collegeName} — Campus Resource Hub SMTP Verification`,
      text: `Hello,\n\nThis is a live SMTP delivery test sent from ${collegeName} — Campus Resource Hub.\n\nTimestamp (UTC): ${timestamp}\nTriggered by Administrator: ${admin.full_name}\n\nIf you received this message, outgoing SMTP email delivery is working properly.`,
      html: `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
        <p style="font-size:12px;font-weight:700;color:#9A6800;margin:0;">${escapeHtml(collegeName)}</p>
        <h2 style="font-size:20px;color:#0B2A63;margin:8px 0 12px;">SMTP Delivery Test Confirmed</h2>
        <p style="font-size:14px;color:#334155;line-height:1.6;">This test message was sent from the <strong>Campus Resource Hub</strong> administrator portal to confirm outgoing email delivery.</p>
        <p style="font-size:12px;color:#64748b;margin-top:16px;">Timestamp (UTC): ${escapeHtml(timestamp)}</p>
      </div>`,
    });

    recordAuditLog({
      collegeId: admin.college_id,
      actorId: admin.id,
      actorName: admin.full_name,
      actorRole: admin.role,
      action: 'SMTP_TEST_EMAIL',
      targetType: 'system',
      details: delivery.sent
        ? `Sent SMTP test email to ${to}.`
        : `SMTP test email to ${to} failed (${delivery.error || 'Unknown error'}).`,
    });
    saveDb();

    if (!delivery.configured) {
      res.status(503).json({
        configured: false,
        sent: false,
        error: delivery.error || 'SMTP is not configured on the server.',
      });
      return;
    }
    if (!delivery.sent) {
      res.status(502).json({
        configured: true,
        sent: false,
        error: delivery.error || 'Unable to deliver test email via SMTP.',
      });
      return;
    }
    res.json({
      configured: true,
      sent: true,
      to,
      message_id: delivery.messageId || null,
      message: `Test email successfully accepted by SMTP server for delivery to ${to}.`,
    });
  });

  // Private Server-Side Database & File Backups (Admin-only, never exposed publicly)
  router.get('/admin/backups', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const cid = req.authUser!.college_id;
    const backups = db.backup_records
      .filter((b) => b.college_id === cid)
      .slice()
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map(hydrateBackupRecord);
    res.json({
      backups,
      storage: getStorageSummary(),
      automated_schedule_configured: false,
    });
  });

  router.post('/admin/backups', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const admin = req.authUser!;
    const label = String(req.body?.label ?? '').trim().slice(0, 80);
    const includeUploads = req.body?.include_uploads !== false;

    const record = createFullBackup({
      collegeId: admin.college_id,
      actorId: admin.id,
      actorName: admin.full_name,
      label: label || undefined,
      includeUploads,
    });

    recordAuditLog({
      collegeId: admin.college_id,
      actorId: admin.id,
      actorName: admin.full_name,
      actorRole: admin.role,
      action: record.status === 'COMPLETED' ? 'BACKUP_CREATED' : 'BACKUP_FAILED',
      targetType: 'backup',
      targetId: record.id,
      details:
        record.status === 'COMPLETED'
          ? `Created backup "${record.backup_name}" (${record.file_count} files, ${record.total_size_bytes} bytes).`
          : `Backup failed: ${record.error_message ?? 'Unknown error'}`,
    });
    saveDb();

    if (record.status === 'FAILED') {
      res.status(500).json({
        error: record.error_message || 'Backup creation failed.',
        backup: hydrateBackupRecord(record),
      });
      return;
    }

    res.status(201).json({
      backup: hydrateBackupRecord(record),
      storage: getStorageSummary(),
    });
  });

  router.post('/admin/backups/:id/restore', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const admin = req.authUser!;
    const backupId = parsePositiveInt(req.params.id);
    if (!backupId) {
      res.status(400).json({ error: 'Invalid backup ID.' });
      return;
    }
    const confirmation = String(req.body?.confirm ?? '').trim();
    if (confirmation !== 'RESTORE') {
      res.status(400).json({
        error: 'To prevent accidental overwrite, type RESTORE in the confirmation field to proceed.',
      });
      return;
    }

    try {
      const { restoredRecord, safetyBackup } = restoreFromBackup({
        backupId,
        collegeId: admin.college_id,
        actorId: admin.id,
        actorName: admin.full_name,
      });

      recordAuditLog({
        collegeId: admin.college_id,
        actorId: admin.id,
        actorName: admin.full_name,
        actorRole: admin.role,
        action: 'BACKUP_RESTORED',
        targetType: 'backup',
        targetId: restoredRecord.id,
        details: `Restored backup #${restoredRecord.id} ("${restoredRecord.backup_name}"). Pre-restore safety backup #${safetyBackup.id} saved automatically.`,
      });
      saveDb();

      res.json({
        ok: true,
        restored_backup: hydrateBackupRecord(restoredRecord),
        safety_backup: hydrateBackupRecord(safetyBackup),
        message: `Backup "${restoredRecord.backup_name}" restored successfully. A pre-restore safety snapshot (#${safetyBackup.id}) was created first.`,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to restore backup.',
      });
    }
  });

  router.get('/admin/backups/:id/download', requireAuth, requireRoles('ADMIN'), (req: AuthRequest, res) => {
    const admin = req.authUser!;
    const backupId = parsePositiveInt(req.params.id);
    if (!backupId) {
      res.status(400).json({ error: 'Invalid backup ID.' });
      return;
    }
    try {
      const { filePath, downloadName } = getBackupDatabaseFilePath(backupId, admin.college_id);
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.sendFile(filePath);
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'Backup snapshot not found.',
      });
    }
  });

  // =========================================================================
  // 6. RESOURCE REQUESTS (Students submit; Faculty & Admins fulfill)
  // =========================================================================

  router.get('/resource-requests', requireAuth, (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const cid = user.college_id;
    const mineOnly = req.query.mine === 'true';

    let rows = db.resource_requests.filter((r) => r.college_id === cid);
    if (user.role === 'STUDENT') {
      if (user.department_id === null) {
        res.json({ requests: [] });
        return;
      }
      rows = rows.filter((r) => r.department_id === user.department_id);
      if (mineOnly) {
        rows = rows.filter((r) => r.student_id === user.id);
      }
    } else if (user.role === 'FACULTY') {
      const authDeptIds = new Set(getFacultyAuthorisedDepartmentIds(user));
      rows = rows.filter((r) => authDeptIds.has(r.department_id));
    }

    const hydrated = rows
      .slice()
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map(hydrateRequest);

    res.json({ requests: hydrated });
  });

  router.post('/resource-requests', requireAuth, requireRoles('STUDENT'), (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const cid = user.college_id;

    if (user.department_id === null) {
      res.status(403).json({
        error: 'Your account is not assigned to a department. Please contact your college administrator.',
      });
      return;
    }

    const suppliedDeptId =
      req.body?.department_id !== undefined && req.body.department_id !== null && req.body.department_id !== ''
        ? parsePositiveInt(req.body.department_id)
        : null;
    if (suppliedDeptId !== null && suppliedDeptId !== user.department_id) {
      res.status(403).json({
        error: 'Access denied. You can only submit resource requests for your registered department.',
      });
      return;
    }

    // Always bind student resource requests to the authenticated student's registered department
    const departmentId = user.department_id;
    const semesterId = parsePositiveInt(req.body?.semester_id);
    const subjectId = parsePositiveInt(req.body?.subject_id);
    const categoryId = parsePositiveInt(req.body?.category_id);
    const title = String(req.body?.title ?? '').trim();
    const description = String(req.body?.description ?? '').trim();

    if (!semesterId || !subjectId || !categoryId) {
      res.status(400).json({ error: 'Semester, subject, and resource category are required.' });
      return;
    }
    const subj = db.subjects.find(
      (s) =>
        s.id === subjectId &&
        s.department_id === departmentId &&
        s.semester_id === semesterId &&
        s.college_id === cid
    );
    if (!subj) {
      res.status(403).json({
        error: 'Access denied. Selected subject does not belong to your registered department and semester.',
      });
      return;
    }
    if (!db.resource_categories.some((c) => c.id === categoryId && c.college_id === cid)) {
      res.status(400).json({ error: 'Invalid resource category.' });
      return;
    }
    if (title.length < 4 || title.length > 160) {
      res.status(400).json({ error: 'Request title must be between 4 and 160 characters.' });
      return;
    }
    if (description.length < 10 || description.length > 1000) {
      res.status(400).json({ error: 'Please describe the requested material (10-1000 characters).' });
      return;
    }

    const now = new Date().toISOString();
    const created = {
      id: allocateId('resource_requests'),
      college_id: cid,
      student_id: user.id,
      department_id: departmentId,
      semester_id: semesterId,
      subject_id: subjectId,
      category_id: categoryId,
      title,
      description,
      status: 'PENDING' as RequestStatus,
      staff_note: null,
      created_at: now,
      updated_at: now,
    };
    db.resource_requests.push(created);

    const deptName = db.departments.find((d) => d.id === departmentId)?.name ?? 'Department';
    notifyDepartmentFaculty({
      collegeId: cid,
      departmentId,
      type: 'RESOURCE_REQUEST_CREATED',
      title: 'New Student Resource Request',
      message: `${user.full_name} requested "${title}" for ${subj.code} — ${subj.name} (${deptName}).`,
      linkSection: 'requests',
      relatedId: created.id,
      sendEmailIfConfigured: true,
    });
    notifyAdmins({
      collegeId: cid,
      type: 'RESOURCE_REQUEST_CREATED',
      title: 'New Student Resource Request',
      message: `${user.full_name} submitted a material request "${title}" for ${deptName} (${subj.code}).`,
      linkSection: 'requests',
      relatedId: created.id,
    });

    saveDb();

    res.status(201).json({ request: hydrateRequest(created) });
  });

  router.patch('/resource-requests/:id', requireAuth, requireRoles('FACULTY', 'ADMIN'), (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const id = parsePositiveInt(req.params.id);
    const item = id ? db.resource_requests.find((r) => r.id === id && r.college_id === user.college_id) : undefined;
    if (!item) {
      res.status(404).json({ error: 'Resource request not found.' });
      return;
    }
    if (user.role === 'FACULTY') {
      const authDeptIds = getFacultyAuthorisedDepartmentIds(user);
      if (!authDeptIds.includes(item.department_id)) {
        res.status(403).json({
          error: 'Access denied. You can only manage resource requests belonging to your authorised department(s).',
        });
        return;
      }
    }

    const status = String(req.body?.status ?? '').toUpperCase() as RequestStatus;
    if (!['PENDING', 'IN_PROGRESS', 'COMPLETED', 'REJECTED'].includes(status)) {
      res.status(400).json({ error: 'Invalid request status.' });
      return;
    }

    item.status = status;
    item.staff_note =
      req.body?.staff_note !== undefined ? String(req.body.staff_note).trim().slice(0, 500) || null : item.staff_note;
    item.updated_at = new Date().toISOString();

    const statusLabel =
      status === 'COMPLETED'
        ? 'Fulfilled & Available'
        : status === 'IN_PROGRESS'
          ? 'In Progress'
          : status === 'REJECTED'
            ? 'Declined'
            : 'Pending';
    createNotification({
      collegeId: user.college_id,
      userId: item.student_id,
      type: 'RESOURCE_REQUEST_UPDATED',
      title:
        status === 'COMPLETED'
          ? 'Requested Study Material Now Available'
          : `Resource Request Update: ${statusLabel}`,
      message: `${user.full_name} marked your request "${item.title}" as ${statusLabel}.${item.staff_note ? ` Response: ${item.staff_note}` : ''}`,
      linkSection: status === 'COMPLETED' ? 'library' : 'requests',
      relatedId: item.id,
      sendEmailIfConfigured: true,
    });

    saveDb();

    res.json({ request: hydrateRequest(item) });
  });

  // =========================================================================
  // 7. IN-APP NOTIFICATIONS (Student, Faculty, Administrator)
  // =========================================================================

  router.get('/notifications', requireAuth, (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const rows = db.notifications
      .filter((n) => n.college_id === user.college_id && n.user_id === user.id)
      .slice()
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 100);
    const unreadCount = rows.filter((n) => !n.is_read).length;
    res.json({ notifications: rows, unread_count: unreadCount });
  });

  router.patch('/notifications/:id/read', requireAuth, (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const id = parsePositiveInt(req.params.id);
    const notif = id
      ? db.notifications.find((n) => n.id === id && n.college_id === user.college_id && n.user_id === user.id)
      : undefined;
    if (!notif) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    if (!notif.is_read) {
      notif.is_read = true;
      notif.read_at = new Date().toISOString();
      saveDb();
    }
    res.json({ notification: notif });
  });

  router.post('/notifications/read-all', requireAuth, (req: AuthRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const now = new Date().toISOString();
    let updated = 0;
    for (const n of db.notifications) {
      if (n.college_id === user.college_id && n.user_id === user.id && !n.is_read) {
        n.is_read = true;
        n.read_at = now;
        updated += 1;
      }
    }
    if (updated > 0) saveDb();
    res.json({ ok: true, marked_read: updated });
  });

  return router;
}
