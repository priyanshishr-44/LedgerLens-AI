import React, { useMemo, useState } from 'react';
import { Download, History, Search } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { sanitizeCsvCell, todayIso } from '../lib/formatters';

export function AuditTrailView() {
  const { auditLogs, showToast } = useApp();
  const [search, setSearch] = useState('');
  const [entityFilter, setEntityFilter] = useState('All');
  const [roleFilter, setRoleFilter] = useState('All');

  const entityTypes = useMemo(() => {
    const set = new Set(auditLogs.map((l) => l.entityType));
    return ['All', ...Array.from(set).sort()];
  }, [auditLogs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return auditLogs.filter((l) => {
      if (entityFilter !== 'All' && l.entityType !== entityFilter) return false;
      if (roleFilter !== 'All' && l.actorRole !== roleFilter) return false;
      if (!q) return true;
      return (
        l.action.toLowerCase().includes(q) ||
        l.actorName.toLowerCase().includes(q) ||
        l.entityLabel.toLowerCase().includes(q) ||
        l.summary.toLowerCase().includes(q) ||
        l.previousValue.toLowerCase().includes(q) ||
        l.newValue.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, search, entityFilter, roleFilter]);

  function exportCsv() {
    const headers = ['Timestamp', 'User', 'Email', 'Role', 'Action', 'Entity Type', 'Entity', 'Previous Value', 'Updated Value', 'Summary'];
    const rows = filtered.map((l) => [
      l.timestampIso,
      l.actorName,
      l.actorEmail,
      l.actorRole,
      l.action,
      l.entityType,
      l.entityLabel,
      l.previousValue,
      l.newValue,
      l.summary,
    ]);
    const csv = [headers, ...rows].map((r) => r.map(sanitizeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ledgerlens_audit_trail_${todayIso()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${filtered.length} audit log records.`, 'success');
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search user, action, invoice, or value..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-600"
            />
          </div>
          <select
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value)}
            className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
          >
            {entityTypes.map((et) => (
              <option key={et} value={et}>{et === 'All' ? 'All Entities' : et}</option>
            ))}
          </select>
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
          >
            <option value="All">All Roles</option>
            <option value="Finance Executive">Finance Executive</option>
            <option value="Finance Manager">Finance Manager</option>
            <option value="Administrator">Administrator</option>
          </select>
        </div>

        <button
          type="button"
          onClick={exportCsv}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer shrink-0"
        >
          <Download className="w-4 h-4" /> Export CSV
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <History className="w-3.5 h-3.5 text-indigo-600" />
            Append-only audit trail ({filtered.length} entries)
          </span>
          <span className="text-[11px] text-slate-500">Entries cannot be modified or deleted in Firestore</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-white border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="py-3 px-4">Date & Time</th>
                <th className="py-3 px-4">User / Role</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Entity</th>
                <th className="py-3 px-4">Previous Value</th>
                <th className="py-3 px-4">Updated Value</th>
                <th className="py-3 px-4">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    No audit entries match your search criteria.
                  </td>
                </tr>
              ) : (
                filtered.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50 align-top">
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {new Date(l.timestampIso).toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-medium text-slate-900">{l.actorName}</div>
                      <div className="text-[11px] text-slate-500">{l.actorRole}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] font-semibold text-indigo-700 whitespace-nowrap">
                      {l.action}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="text-slate-900">{l.entityLabel}</div>
                      <div className="text-[11px] text-slate-400">{l.entityType}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-500 max-w-[160px] break-words">{l.previousValue || '—'}</td>
                    <td className="py-3 px-4 text-slate-900 font-medium max-w-[160px] break-words">{l.newValue || '—'}</td>
                    <td className="py-3 px-4 text-slate-600 max-w-[260px]">{l.summary}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
