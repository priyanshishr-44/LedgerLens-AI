import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  CheckCircle2,
  FileText,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { AppNotification } from '../types/finance';

function NotificationIcon({ severity }: { severity: AppNotification['severity'] }) {
  if (severity === 'error') return <XCircle className="w-4 h-4 text-red-600 shrink-0" />;
  if (severity === 'warning') return <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />;
  if (severity === 'success') return <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />;
  return <FileText className="w-4 h-4 text-indigo-600 shrink-0" />;
}

export function NotificationsView() {
  const { notifications, unreadCount, markNotificationRead, markAllNotificationsRead, deleteNotification } = useApp();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  const visible = useMemo(
    () => (filter === 'unread' ? notifications.filter((n) => !n.read) : notifications),
    [notifications, filter]
  );

  return (
    <div className="max-w-4xl space-y-5 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              filter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            All ({notifications.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('unread')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              filter === 'unread' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Unread ({unreadCount})
          </button>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={markAllNotificationsRead}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg cursor-pointer"
          >
            <CheckCheck className="w-3.5 h-3.5" /> Mark all as read
          </button>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
        {visible.length === 0 ? (
          <div className="py-16 text-center px-6">
            <Bell className="w-8 h-8 text-slate-300 mx-auto mb-3" />
            <div className="text-sm font-medium text-slate-700">No notifications here</div>
            <p className="text-xs text-slate-500 mt-1">
              Alerts appear when invoices are uploaded, matched, overdue, or flagged as duplicates.
            </p>
          </div>
        ) : (
          visible.map((n) => (
            <div
              key={n.id}
              className={`px-5 py-4 flex items-start justify-between gap-4 transition-colors ${
                n.read ? 'bg-white' : 'bg-indigo-50/35'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <div className="mt-0.5">
                  <NotificationIcon severity={n.severity} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className={`text-sm font-semibold ${n.read ? 'text-slate-800' : 'text-slate-950'}`}>
                      {n.title}
                    </span>
                    {!n.read && <span className="text-[11px] font-medium text-indigo-700">New</span>}
                  </div>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">{n.message}</p>
                  <div className="text-[11px] font-mono text-slate-400 mt-1.5">
                    {new Date(n.createdAtIso).toLocaleString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {!n.read && (
                  <button
                    type="button"
                    onClick={() => markNotificationRead(n.id)}
                    className="px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50 rounded-md cursor-pointer"
                  >
                    Mark read
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => deleteNotification(n.id)}
                  title="Delete notification"
                  className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
