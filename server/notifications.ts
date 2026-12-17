import type { NotificationType, UserRole } from '../src/types.ts';
import { escapeHtml, isSmtpConfigured, sendAppEmail } from './mailer.ts';
import { allocateId, getDb, type StoredAuditLog, type StoredNotification } from './store.ts';

export function recordAuditLog(params: {
  collegeId: number;
  actorId: number | null;
  actorName: string;
  actorRole: UserRole | 'SYSTEM';
  action: string;
  targetType: string;
  targetId?: number | null;
  details: string;
}): StoredAuditLog {
  const db = getDb();
  const entry: StoredAuditLog = {
    id: allocateId('audit_logs'),
    college_id: params.collegeId,
    actor_id: params.actorId,
    actor_name: params.actorName,
    actor_role: params.actorRole,
    action: params.action,
    target_type: params.targetType,
    target_id: params.targetId ?? null,
    details: params.details.slice(0, 600),
    created_at: new Date().toISOString(),
  };
  db.audit_logs.push(entry);
  return entry;
}

export async function deliverNotificationEmail(params: {
  collegeName: string;
  to: string;
  title: string;
  message: string;
}) {
  return sendAppEmail({
    to: params.to,
    subject: `[Campus Resource Hub] ${params.title}`,
    text: `${params.collegeName} — Campus Resource Hub\n\n${params.title}\n\n${params.message}\n`,
    html: `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:20px;border:1px solid #e2e8f0;border-radius:10px;">
      <p style="font-size:12px;font-weight:700;color:#9A6800;margin:0;">${escapeHtml(params.collegeName)}</p>
      <h2 style="font-size:18px;color:#0B2A63;margin:6px 0 12px;">${escapeHtml(params.title)}</h2>
      <p style="font-size:14px;color:#334155;line-height:1.6;">${escapeHtml(params.message)}</p>
    </div>`,
  });
}

export function createNotification(params: {
  collegeId: number;
  userId: number;
  type: NotificationType;
  title: string;
  message: string;
  linkSection?: string | null;
  relatedId?: number | null;
  sendEmailIfConfigured?: boolean;
}): StoredNotification {
  const db = getDb();
  const notif: StoredNotification = {
    id: allocateId('notifications'),
    college_id: params.collegeId,
    user_id: params.userId,
    type: params.type,
    title: params.title.slice(0, 160),
    message: params.message.slice(0, 800),
    link_section: params.linkSection ?? null,
    related_id: params.relatedId ?? null,
    is_read: false,
    read_at: null,
    created_at: new Date().toISOString(),
  };
  db.notifications.push(notif);

  if (params.sendEmailIfConfigured && isSmtpConfigured()) {
    const recipient = db.users.find((u) => u.id === params.userId && u.college_id === params.collegeId);
    if (recipient && recipient.is_active && recipient.email_verified && recipient.email) {
      const collegeName = db.colleges.find((c) => c.id === params.collegeId)?.name || 'SARADHA GANGADHARAN COLLEGE';
      void deliverNotificationEmail({
        collegeName,
        to: recipient.email,
        title: notif.title,
        message: notif.message,
      });
    }
  }

  return notif;
}

export function notifyAdmins(params: {
  collegeId: number;
  type: NotificationType;
  title: string;
  message: string;
  linkSection?: string | null;
  relatedId?: number | null;
  excludeUserId?: number;
  sendEmailIfConfigured?: boolean;
}): void {
  const db = getDb();
  const admins = db.users.filter(
    (u) =>
      u.college_id === params.collegeId &&
      u.role === 'ADMIN' &&
      u.is_active &&
      u.id !== params.excludeUserId
  );
  for (const admin of admins) {
    createNotification({
      collegeId: params.collegeId,
      userId: admin.id,
      type: params.type,
      title: params.title,
      message: params.message,
      linkSection: params.linkSection ?? null,
      relatedId: params.relatedId ?? null,
      sendEmailIfConfigured: params.sendEmailIfConfigured,
    });
  }
}

export function notifyDepartmentStudents(params: {
  collegeId: number;
  departmentId: number;
  type: NotificationType;
  title: string;
  message: string;
  linkSection?: string | null;
  relatedId?: number | null;
  sendEmailIfConfigured?: boolean;
}): void {
  const db = getDb();
  const students = db.users.filter(
    (u) =>
      u.college_id === params.collegeId &&
      u.role === 'STUDENT' &&
      u.is_active &&
      u.email_verified &&
      u.department_id === params.departmentId
  );
  for (const st of students) {
    createNotification({
      collegeId: params.collegeId,
      userId: st.id,
      type: params.type,
      title: params.title,
      message: params.message,
      linkSection: params.linkSection ?? 'library',
      relatedId: params.relatedId ?? null,
      sendEmailIfConfigured: params.sendEmailIfConfigured,
    });
  }
}

export function notifyDepartmentFaculty(params: {
  collegeId: number;
  departmentId: number;
  type: NotificationType;
  title: string;
  message: string;
  linkSection?: string | null;
  relatedId?: number | null;
  sendEmailIfConfigured?: boolean;
}): void {
  const db = getDb();
  const approvedFacultyIds = new Set(
    db.faculty_department_assignments
      .filter(
        (a) =>
          a.college_id === params.collegeId &&
          a.department_id === params.departmentId &&
          a.approval_status === 'APPROVED'
      )
      .map((a) => a.faculty_id)
  );
  const facultyUsers = db.users.filter(
    (u) =>
      u.college_id === params.collegeId &&
      u.role === 'FACULTY' &&
      u.is_active &&
      approvedFacultyIds.has(u.id)
  );
  for (const fac of facultyUsers) {
    createNotification({
      collegeId: params.collegeId,
      userId: fac.id,
      type: params.type,
      title: params.title,
      message: params.message,
      linkSection: params.linkSection ?? 'requests',
      relatedId: params.relatedId ?? null,
      sendEmailIfConfigured: params.sendEmailIfConfigured,
    });
  }
}
