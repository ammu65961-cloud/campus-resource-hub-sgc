import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Check,
  CheckCheck,
  FileCheck2,
  FileWarning,
  Megaphone,
  MessageSquare,
  ShieldCheck,
  UserPlus,
  Clock,
} from 'lucide-react';
import type { NotificationItem, NotificationType } from '../types.ts';
import { formatDateTime } from '../lib/api.ts';

function getNotificationIcon(type: NotificationType) {
  switch (type) {
    case 'RESOURCE_APPROVED':
      return <FileCheck2 className="w-4 h-4 text-emerald-700" />;
    case 'RESOURCE_REJECTED':
      return <FileWarning className="w-4 h-4 text-red-600" />;
    case 'ANNOUNCEMENT':
      return <Megaphone className="w-4 h-4 text-[#9A6800]" />;
    case 'RESOURCE_REQUEST_CREATED':
    case 'RESOURCE_REQUEST_UPDATED':
      return <MessageSquare className="w-4 h-4 text-[#1565C0]" />;
    case 'FACULTY_REGISTERED':
    case 'STUDENT_REGISTERED':
      return <UserPlus className="w-4 h-4 text-[#0B2A63]" />;
    case 'FACULTY_DEPT_REQUESTED':
    case 'FACULTY_DEPT_DECISION':
    case 'ACCOUNT_VERIFIED':
      return <ShieldCheck className="w-4 h-4 text-[#0B2A63]" />;
    default:
      return <Clock className="w-4 h-4 text-amber-700" />;
  }
}

interface NotificationBellProps {
  notifications: NotificationItem[];
  unreadCount: number;
  onMarkRead: (id: number) => void;
  onMarkAllRead: () => void;
  onNavigateSection: (section: string) => void;
  onOpenAllNotifications: () => void;
}

export function NotificationBell({
  notifications,
  unreadCount,
  onMarkRead,
  onMarkAllRead,
  onNavigateSection,
  onOpenAllNotifications,
}: NotificationBellProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener('mousedown', onDocClick);
    }
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Open notifications"
        className="relative h-9 w-9 rounded-lg border border-slate-200 bg-white hover:bg-[#EEF4FC] text-[#0B2A63] flex items-center justify-center transition-colors cursor-pointer"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 rounded-full bg-red-600 text-white text-[10px] font-bold font-mono tabular-nums flex items-center justify-center">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed sm:absolute right-3 sm:right-0 left-3 sm:left-auto top-16 sm:top-11 sm:w-96 max-h-[75vh] bg-white border border-slate-200 rounded-xl shadow-xl z-50 flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 bg-[#F7F9FC]">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-[#0B2A63]">Notifications</span>
              {unreadCount > 0 && (
                <span className="text-[11px] font-mono font-semibold text-white bg-[#0B2A63] px-1.5 py-0.5 rounded">
                  {unreadCount} unread
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="text-xs font-semibold text-[#1565C0] hover:text-[#0B2A63] inline-flex items-center gap-1 cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Mark all read</span>
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {notifications.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No notifications yet. Activity updates will appear here.
              </div>
            ) : (
              notifications.slice(0, 12).map((n) => (
                <div
                  key={n.id}
                  onClick={() => {
                    if (!n.is_read) onMarkRead(n.id);
                    if (n.link_section) onNavigateSection(n.link_section);
                    setOpen(false);
                  }}
                  className={`px-4 py-3 flex items-start gap-3 cursor-pointer transition-colors ${
                    n.is_read ? 'bg-white hover:bg-slate-50' : 'bg-[#EEF4FC]/70 hover:bg-[#EEF4FC]'
                  }`}
                >
                  <div className="mt-0.5 shrink-0">{getNotificationIcon(n.type)}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className={`text-xs leading-snug ${n.is_read ? 'font-medium text-slate-800' : 'font-bold text-[#0B2A63]'}`}>
                        {n.title}
                      </p>
                      {!n.is_read && <span className="w-2 h-2 rounded-full bg-[#1565C0] mt-1 shrink-0" />}
                    </div>
                    <p className="text-xs text-slate-600 mt-0.5 line-clamp-2 leading-relaxed">{n.message}</p>
                    <p className="text-[11px] font-mono text-slate-400 mt-1">{formatDateTime(n.created_at)}</p>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50 flex justify-center">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenAllNotifications();
              }}
              className="text-xs font-semibold text-[#0B2A63] hover:text-[#1565C0] cursor-pointer"
            >
              View Full Notification History
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

interface NotificationsViewProps {
  notifications: NotificationItem[];
  unreadCount: number;
  onMarkRead: (id: number) => void;
  onMarkAllRead: () => void;
  onNavigateSection: (section: string) => void;
}

export function NotificationsView({
  notifications,
  unreadCount,
  onMarkRead,
  onMarkAllRead,
  onNavigateSection,
}: NotificationsViewProps) {
  const [filter, setFilter] = useState<'ALL' | 'UNREAD'>('ALL');
  const visible = filter === 'UNREAD' ? notifications.filter((n) => !n.is_read) : notifications;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0B2A63]">Notifications</h1>
          <p className="text-sm text-slate-600 mt-1">
            Stay up to date on approvals, study material availability, requests, and official announcements.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setFilter('ALL')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                filter === 'ALL' ? 'bg-[#0B2A63] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All ({notifications.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('UNREAD')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                filter === 'UNREAD' ? 'bg-[#0B2A63] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Unread ({unreadCount})
            </button>
          </div>

          {unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="h-9 px-3.5 rounded-lg border border-[#0B2A63]/20 bg-white hover:bg-[#EEF4FC] text-xs font-semibold text-[#0B2A63] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Mark All Read</span>
            </button>
          )}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <Bell className="w-8 h-8 text-slate-300 mx-auto mb-3" />
          <p className="text-sm font-semibold text-slate-800">
            {filter === 'UNREAD' ? 'No unread notifications' : 'No notification history yet'}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {filter === 'UNREAD'
              ? 'You have read all of your latest notifications.'
              : 'Important academic resource updates and responses will be recorded here.'}
          </p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
          {visible.map((n) => (
            <div
              key={n.id}
              className={`p-4 sm:p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-3 ${
                n.is_read ? 'bg-white' : 'bg-[#EEF4FC]/50'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <div className="w-9 h-9 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0">
                  {getNotificationIcon(n.type)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className={`text-sm ${n.is_read ? 'font-semibold text-slate-800' : 'font-bold text-[#0B2A63]'}`}>
                      {n.title}
                    </h3>
                    {!n.is_read && (
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-[#1565C0] bg-white border border-[#1565C0]/30 px-1.5 py-0.5 rounded">
                        New
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-slate-600 mt-1 leading-relaxed">{n.message}</p>
                  <p className="text-xs font-mono text-slate-400 mt-1.5">{formatDateTime(n.created_at)}</p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 sm:pl-4">
                {n.link_section && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!n.is_read) onMarkRead(n.id);
                      onNavigateSection(n.link_section!);
                    }}
                    className="h-8 px-3 rounded-lg bg-[#0B2A63] hover:bg-[#103A84] text-white text-xs font-medium cursor-pointer"
                  >
                    Open
                  </button>
                )}
                {!n.is_read && (
                  <button
                    type="button"
                    onClick={() => onMarkRead(n.id)}
                    className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Mark Read</span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
