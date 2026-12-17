/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Library,
  Bookmark,
  MessageSquarePlus,
  User,
  Upload,
  FolderCheck,
  ShieldCheck,
  Users,
  Building2,
  ClipboardList,
  LogOut,
  Menu,
  X,
  FileStack,
  CheckCircle2,
  AlertCircle,
  UserCheck,
  BookOpen,
  Bell,
  BarChart3,
  Database,
} from 'lucide-react';
import type {
  AcademicResource,
  AdminStats,
  ApprovalHistoryItem,
  AuditLogItem,
  AuthBootstrapStatus,
  Department,
  FacultyDepartmentAssignment,
  NotificationItem,
  RecentDownloadItem,
  ResourceCategory,
  ResourceRequest,
  ResourceVersionItem,
  Semester,
  Subject,
  UserProfile,
} from './types.ts';
import { api, setAuthToken } from './lib/api.ts';
import { AuthPortal } from './components/AuthPortal.tsx';
import { StudentViews, type StudentSection } from './components/StudentViews.tsx';
import { FacultyViews, type FacultySection } from './components/FacultyViews.tsx';
import { AdminViews, type AdminSection } from './components/AdminViews.tsx';
import { ProfileView } from './components/ProfileView.tsx';
import { ResourcePreviewModal } from './components/ResourcePreviewModal.tsx';
import { NotificationBell, NotificationsView } from './components/NotificationCenter.tsx';

const OFFICIAL_LOGO = '/assets/aistudio/Campus_Resource_Hub_Emblem_d15e74f5.png';
const APP_NAME = 'CAMPUS RESOURCE HUB';
const DEFAULT_COLLEGE_NAME = 'SARADHA GANGADHARAN COLLEGE';

type NavItem = {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  count?: number;
};

export default function App() {
  const [bootstrap, setBootstrap] = useState<AuthBootstrapStatus | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);

  const [studentSection, setStudentSection] = useState<StudentSection>('dashboard');
  const [facultySection, setFacultySection] = useState<FacultySection>('dashboard');
  const [adminSection, setAdminSection] = useState<AdminSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Shared domain data
  const [departments, setDepartments] = useState<Department[]>([]);
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [categories, setCategories] = useState<ResourceCategory[]>([]);
  const [resources, setResources] = useState<AcademicResource[]>([]);
  const [myResources, setMyResources] = useState<AcademicResource[]>([]);
  const [pendingResources, setPendingResources] = useState<AcademicResource[]>([]);
  const [pendingVersions, setPendingVersions] = useState<ResourceVersionItem[]>([]);
  const [favourites, setFavourites] = useState<AcademicResource[]>([]);
  const [recentDownloads, setRecentDownloads] = useState<RecentDownloadItem[]>([]);
  const [requests, setRequests] = useState<ResourceRequest[]>([]);
  const [adminUsers, setAdminUsers] = useState<UserProfile[]>([]);
  const [facultyAssignments, setFacultyAssignments] = useState<FacultyDepartmentAssignment[]>([]);
  const [approvalHistory, setApprovalHistory] = useState<ApprovalHistoryItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [adminStats, setAdminStats] = useState<AdminStats | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);

  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [previewResource, setPreviewResource] = useState<AcademicResource | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const loadBootstrap = useCallback(async () => {
    try {
      setBootError(null);
      const data = await api.getAuthStatus();
      setBootstrap(data);
    } catch (err) {
      setBootError(err instanceof Error ? err.message : 'Unable to connect to Campus Resource Hub server.');
    }
  }, []);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  const loadWorkspaceData = useCallback(async (activeUser: UserProfile) => {
    setLoadingWorkspace(true);
    setWorkspaceError(null);
    try {
      const [deptsRes, semsRes, subjsRes, catsRes, reqsRes, notifRes] = await Promise.all([
        api.getDepartments(),
        api.getSemesters(),
        api.getSubjects(),
        api.getCategories(),
        api.getResourceRequests(),
        api.getNotifications(),
      ]);

      setDepartments(deptsRes.departments);
      setSemesters(semsRes.semesters);
      setSubjects(subjsRes.subjects);
      setCategories(catsRes.categories);
      setRequests(reqsRes.requests);
      setNotifications(notifRes.notifications);
      setUnreadCount(notifRes.unread_count);

      if (activeUser.role === 'STUDENT') {
        const [resList, favList, recList] = await Promise.all([
          api.getResources(),
          api.getFavourites(),
          api.getRecentDownloads(),
        ]);
        setResources(resList.resources);
        setFavourites(favList.resources);
        setRecentDownloads(recList.recent);
      } else if (activeUser.role === 'FACULTY') {
        const [meRes, mineList, allVisible] = await Promise.all([
          api.getMe(),
          api.getResources({ mine: true }),
          api.getResources(),
        ]);
        setUser(meRes.user);
        setMyResources(mineList.resources);
        setResources(allVisible.resources);
      } else if (activeUser.role === 'ADMIN') {
        const [allRes, pendRes, pendVerRes, usersRes, assignRes, histRes, auditRes, statsRes] = await Promise.all([
          api.getResources(),
          api.getPendingResources(),
          api.getPendingResourceVersions(),
          api.getAdminUsers(),
          api.getAdminFacultyAssignments(),
          api.getApprovalHistory(),
          api.getAdminAuditLogs(100),
          api.getAdminStats(),
        ]);
        setResources(allRes.resources);
        setPendingResources(pendRes.resources);
        setPendingVersions(pendVerRes.versions);
        setAdminUsers(usersRes.users);
        setFacultyAssignments(assignRes.assignments);
        setApprovalHistory(histRes.history);
        setAuditLogs(auditRes.logs);
        setAdminStats(statsRes.stats);
      }
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Failed to load workspace data.');
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  const handleMarkNotificationRead = async (id: number) => {
    try {
      const wasUnread = notifications.some((n) => n.id === id && !n.is_read);
      await api.markNotificationRead(id);
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
      if (wasUnread) {
        setUnreadCount((c) => Math.max(0, c - 1));
      }
    } catch {
      // Ignore transient errors
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    try {
      await api.markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
      notify('All notifications marked as read.');
    } catch {
      // Ignore transient errors
    }
  };

  const handleAuthenticated = useCallback(
    (token: string, authedUser: UserProfile) => {
      setAuthToken(token);
      setUser(authedUser);
      setStudentSection('dashboard');
      setFacultySection('dashboard');
      setAdminSection('dashboard');
      loadWorkspaceData(authedUser);
    },
    [loadWorkspaceData]
  );

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // Ignore network errors during sign-out
    } finally {
      setAuthToken(null);
      setUser(null);
      setPreviewResource(null);
      setMobileMenuOpen(false);
      loadBootstrap();
    }
  };

  if (bootError) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 text-center space-y-4">
          <AlertCircle className="w-8 h-8 text-red-600 mx-auto" />
          <h1 className="text-lg font-bold text-[#0F2442]">Connection Issue</h1>
          <p className="text-sm text-slate-600">{bootError}</p>
          <button
            type="button"
            onClick={loadBootstrap}
            className="h-10 px-5 rounded-lg bg-[#0F2442] text-white text-sm font-medium cursor-pointer"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (!bootstrap) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="text-sm text-slate-600">Loading Campus Resource Hub...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthPortal
        bootstrap={bootstrap}
        onAuthenticated={handleAuthenticated}
        onBootstrapRefresh={loadBootstrap}
      />
    );
  }

  // Build role-specific sidebar navigation
  const totalAdminPending = pendingResources.length + pendingVersions.length;
  const navItems: NavItem[] =
    user.role === 'STUDENT'
      ? [
          { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
          { id: 'library', label: 'Resource Library', icon: Library, count: resources.length },
          { id: 'favourites', label: 'Favourites', icon: Bookmark, count: favourites.length },
          { id: 'requests', label: 'Resource Requests', icon: MessageSquarePlus },
          { id: 'notifications', label: 'Notifications', icon: Bell, count: unreadCount },
          { id: 'profile', label: 'Profile', icon: User },
        ]
      : user.role === 'FACULTY'
      ? [
          { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
          { id: 'subjects', label: 'My Subjects', icon: BookOpen, count: subjects.length },
          { id: 'upload', label: 'Upload Resource', icon: Upload },
          { id: 'uploads', label: 'My Uploads', icon: FolderCheck, count: myResources.length },
          {
            id: 'requests',
            label: 'Student Requests',
            icon: MessageSquarePlus,
            count: requests.filter((r) => r.status === 'PENDING' || r.status === 'IN_PROGRESS').length,
          },
          { id: 'notifications', label: 'Notifications', icon: Bell, count: unreadCount },
          { id: 'profile', label: 'Profile', icon: User },
        ]
      : [
          { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
          { id: 'approvals', label: 'Pending Approvals', icon: ShieldCheck, count: totalAdminPending },
          {
            id: 'faculty-departments',
            label: 'Faculty Dept Access',
            icon: UserCheck,
            count: facultyAssignments.filter((a) => a.approval_status === 'PENDING').length,
          },
          { id: 'resources', label: 'All Resources', icon: FileStack, count: resources.length },
          { id: 'analytics', label: 'Analytics', icon: BarChart3 },
          { id: 'structure', label: 'Manage Departments', icon: Building2 },
          { id: 'users', label: 'Users & Students', icon: Users, count: adminUsers.length },
          { id: 'backups', label: 'Backups & Recovery', icon: Database },
          { id: 'history', label: 'Audit & Announcements', icon: ClipboardList },
          {
            id: 'requests',
            label: 'Resource Requests',
            icon: MessageSquarePlus,
            count: requests.filter((r) => r.status === 'PENDING' || r.status === 'IN_PROGRESS').length,
          },
          { id: 'notifications', label: 'Notifications', icon: Bell, count: unreadCount },
          { id: 'profile', label: 'Profile', icon: User },
        ];

  const activeNavId =
    user.role === 'STUDENT' ? studentSection : user.role === 'FACULTY' ? facultySection : adminSection;

  const activeNavLabel = navItems.find((n) => n.id === activeNavId)?.label ?? 'Dashboard';

  const handleSelectNav = (id: string) => {
    if (user.role === 'STUDENT') setStudentSection(id as StudentSection);
    else if (user.role === 'FACULTY') setFacultySection(id as FacultySection);
    else setAdminSection(id as AdminSection);
    setMobileMenuOpen(false);
  };

  const handleNotificationNavigate = (target: string) => {
    const validIds = new Set(navItems.map((n) => n.id));
    if (validIds.has(target)) {
      handleSelectNav(target);
      return;
    }
    if (user.role === 'FACULTY' && target === 'departments') {
      handleSelectNav('dashboard');
    } else if (user.role === 'ADMIN' && target === 'departments') {
      handleSelectNav('faculty-departments');
    } else {
      handleSelectNav('dashboard');
    }
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0B2A63] text-white">
      <div className="h-16 px-4 border-b border-[#E5A812]/30 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-10 w-10 rounded-lg bg-white p-1 flex items-center justify-center shrink-0 border border-[#E5A812]">
            <img
              src={OFFICIAL_LOGO}
              alt="CAMPUS RESOURCE HUB Logo"
              className="w-full h-full object-contain"
            />
          </div>
          <span className="text-xs font-bold tracking-tight text-white leading-tight font-[var(--font-display)]">
            {APP_NAME}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-md text-slate-300 hover:bg-white/10 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-5 py-4 border-b border-white/10 space-y-1">
        <p className="text-xs font-bold tracking-wide text-[#F4C44E] leading-snug">
          {user.college_name || DEFAULT_COLLEGE_NAME}
        </p>
        <p className="text-sm font-semibold text-white truncate pt-1">{user.full_name}</p>
        <p className="text-xs text-blue-100/80">
          {user.role === 'ADMIN' ? 'Administrator' : user.role === 'FACULTY' ? 'Faculty' : 'Student'}
          {user.role === 'FACULTY'
            ? user.authorised_department_names && user.authorised_department_names.length > 1
              ? ` · ${user.authorised_department_names.length} Approved Depts`
              : user.authorised_department_names && user.authorised_department_names.length === 1
              ? ` · ${user.authorised_department_names[0]}`
              : ' · Pending Dept Approval'
            : user.department_name
            ? ` · ${user.department_name}`
            : ''}
        </p>
      </div>

      <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-1">
        {navItems.map(({ id, label, icon: Icon, count }) => {
          const isActive = activeNavId === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleSelectNav(id)}
              className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#1565C0] text-white ring-1 ring-[#E5A812]/60'
                  : 'text-slate-100/90 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#F4C44E]' : ''}`} />
                <span className="truncate">{label}</span>
              </span>
              {typeof count === 'number' && count > 0 && (
                <span className="text-xs font-mono tabular-nums text-[#F4C44E]">{count}</span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-white/10 shrink-0">
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium text-slate-100/90 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F7F9FC] flex">
      {/* Desktop Left Sidebar (256px) */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 w-64 max-w-[80vw] h-full">{sidebarContent}</aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Contextual Breadcrumb Header */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-20 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden h-10 w-10 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-center justify-center text-[#0B2A63] cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>

            <img
              src={OFFICIAL_LOGO}
              alt="CAMPUS RESOURCE HUB Emblem"
              className="h-9 w-auto object-contain shrink-0"
            />

            <div className="flex flex-col sm:flex-row sm:items-center sm:gap-2 min-w-0">
              <span className="text-xs sm:text-sm font-bold text-[#0B2A63] tracking-tight truncate">
                {user.college_name || DEFAULT_COLLEGE_NAME}
              </span>
              <span className="hidden sm:inline text-[#E5A812] font-bold shrink-0">·</span>
              <span className="text-xs sm:text-sm font-medium text-slate-600 truncate">
                {APP_NAME} / {activeNavLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <NotificationBell
              notifications={notifications}
              unreadCount={unreadCount}
              onMarkRead={handleMarkNotificationRead}
              onMarkAllRead={handleMarkAllNotificationsRead}
              onNavigateSection={handleNotificationNavigate}
              onOpenAllNotifications={() => handleSelectNav('notifications')}
            />
            {user.role === 'FACULTY' && facultySection !== 'upload' && (
              <button
                type="button"
                onClick={() => setFacultySection('upload')}
                className="hidden sm:inline-flex h-9 px-3.5 rounded-lg bg-[#0B2A63] hover:bg-[#103A84] text-white text-xs font-medium items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-[#F4C44E]" />
                <span>Upload Material</span>
              </button>
            )}
            {user.role === 'ADMIN' && adminSection !== 'approvals' && totalAdminPending > 0 && (
              <button
                type="button"
                onClick={() => setAdminSection('approvals')}
                className="hidden sm:inline-flex h-9 px-3.5 rounded-lg bg-[#1565C0] hover:bg-[#0B2A63] text-white text-xs font-medium items-center whitespace-nowrap cursor-pointer"
              >
                Review Pending ({totalAdminPending})
              </button>
            )}
            {user.role === 'STUDENT' && studentSection !== 'library' && (
              <button
                type="button"
                onClick={() => setStudentSection('library')}
                className="hidden sm:inline-flex h-9 px-3.5 rounded-lg bg-[#0B2A63] hover:bg-[#103A84] text-white text-xs font-medium items-center whitespace-nowrap cursor-pointer"
              >
                Browse Library
              </button>
            )}
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          {workspaceError && (
            <div className="mb-6 flex items-center justify-between gap-4 p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
              <span>{workspaceError}</span>
              <button
                type="button"
                onClick={() => loadWorkspaceData(user)}
                className="font-semibold underline whitespace-nowrap cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {loadingWorkspace && resources.length === 0 && departments.length === 0 ? (
            <div className="space-y-4">
              <div className="h-32 bg-white border border-slate-200 rounded-xl animate-pulse" />
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
                ))}
              </div>
            </div>
          ) : activeNavId === 'notifications' ? (
            <NotificationsView
              notifications={notifications}
              unreadCount={unreadCount}
              onMarkRead={handleMarkNotificationRead}
              onMarkAllRead={handleMarkAllNotificationsRead}
              onNavigateSection={handleNotificationNavigate}
            />
          ) : activeNavId === 'profile' ? (
            <ProfileView
              user={user}
              departments={departments}
              semesters={semesters}
              onProfileUpdated={(updated) => setUser(updated)}
              onNotify={notify}
            />
          ) : user.role === 'STUDENT' ? (
            <StudentViews
              section={studentSection}
              user={user}
              departments={departments}
              semesters={semesters}
              subjects={subjects}
              categories={categories}
              resources={resources}
              favourites={favourites}
              recentDownloads={recentDownloads}
              requests={requests}
              onNavigate={setStudentSection}
              onPreviewResource={setPreviewResource}
              onRefresh={() => loadWorkspaceData(user)}
              onNotify={notify}
            />
          ) : user.role === 'FACULTY' ? (
            <FacultyViews
              section={facultySection}
              user={user}
              departments={departments}
              allCollegeDepartments={bootstrap.departments}
              semesters={semesters}
              subjects={subjects}
              categories={categories}
              myResources={myResources}
              requests={requests}
              onNavigate={setFacultySection}
              onPreviewResource={setPreviewResource}
              onRefresh={() => loadWorkspaceData(user)}
              onNotify={notify}
            />
          ) : (
            <AdminViews
              section={adminSection}
              currentUser={user}
              stats={adminStats}
              departments={departments}
              semesters={semesters}
              subjects={subjects}
              categories={categories}
              allResources={resources}
              pendingResources={pendingResources}
              pendingVersions={pendingVersions}
              users={adminUsers}
              facultyAssignments={facultyAssignments}
              approvalHistory={approvalHistory}
              auditLogs={auditLogs}
              requests={requests}
              onNavigate={setAdminSection}
              onPreviewResource={setPreviewResource}
              onRefresh={() => loadWorkspaceData(user)}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Document Detail & Authenticated PDF Preview Modal */}
      <ResourcePreviewModal
        resource={previewResource}
        userRole={user.role}
        onClose={() => setPreviewResource(null)}
        onUpdated={() => loadWorkspaceData(user)}
        onNotify={notify}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 max-w-sm bg-[#0F2442] text-white px-4 py-3 rounded-xl shadow-lg flex items-center gap-2.5 text-sm border border-white/10"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
