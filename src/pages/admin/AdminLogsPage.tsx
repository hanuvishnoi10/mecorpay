import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { StatusBadge } from '../../components/StatusBadge';

interface ActivityLog {
  id: number;
  admin_email: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  details_json: string | null;
  ip_address: string | null;
  created_at: string;
}

interface EmailLog {
  id: number;
  recipient_email: string;
  template_name: string;
  subject: string;
  status: string;
  error_message: string | null;
  created_at: string;
}

export const AdminLogsPage: React.FC = () => {
  const [tab, setTab] = useState<'activity' | 'email'>('activity');
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [emailLogs, setEmailLogs] = useState<EmailLog[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const [a, e] = await Promise.all([
        api.get<{ logs: ActivityLog[] }>('/api/admin/activity-logs'),
        api.get<{ logs: EmailLog[] }>('/api/admin/email-logs'),
      ]);
      setActivityLogs(a.logs);
      setEmailLogs(e.logs);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="space-y-4 animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#111827]">Audit &amp; Email Logs</h1>
          <p className="text-xs text-[#6B7280] mt-0.5">OTPs and gift card voucher codes are never written to logs.</p>
        </div>
        <button onClick={load} className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-white border border-[#D9DFE6] text-xs font-bold text-[#003366]">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      <div className="flex gap-2">
        <button onClick={() => setTab('activity')} className={`px-4 py-2 rounded text-xs font-bold ${tab === 'activity' ? 'bg-[#003366] text-white' : 'bg-white border border-[#D9DFE6] text-[#4B5563]'}`}>
          Admin Activity ({activityLogs.length})
        </button>
        <button onClick={() => setTab('email')} className={`px-4 py-2 rounded text-xs font-bold ${tab === 'email' ? 'bg-[#003366] text-white' : 'bg-white border border-[#D9DFE6] text-[#4B5563]'}`}>
          Email Delivery ({emailLogs.length})
        </button>
      </div>

      <div className="ref-card overflow-hidden">
        <div className="overflow-x-auto">
          {tab === 'activity' ? (
            <table className="classic-table">
              <thead className="bg-[#F9FAFB] border-b border-[#D9DFE6] text-[11px] font-bold uppercase text-[#6B7280]">
                <tr>
                  <th className="px-4 py-3">Time</th>
                  <th className="px-4 py-3">Admin</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Target / Details</th>
                  <th className="px-4 py-3">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {activityLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-2.5 text-[#6B7280] whitespace-nowrap">{formatDateTime(l.created_at)}</td>
                    <td className="px-4 py-2.5 font-semibold">{l.admin_email || '—'}</td>
                    <td className="px-4 py-2.5 font-mono font-bold text-[#003366]">{l.action}</td>
                    <td className="px-4 py-2.5 max-w-xs truncate font-mono text-[11px] text-[#4B5563]">
                      {l.entity_type ? `${l.entity_type}#${l.entity_id || ''} ` : ''}
                      {l.details_json || ''}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-[#9CA3AF]">{l.ip_address || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="classic-table">
              <thead className="bg-[#F9FAFB] border-b border-[#D9DFE6] text-[11px] font-bold uppercase text-[#6B7280]">
                <tr>
                  <th className="px-4 py-3">Time</th>
                  <th className="px-4 py-3">Recipient</th>
                  <th className="px-4 py-3">Template / Subject</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {emailLogs.map((e) => (
                  <tr key={e.id}>
                    <td className="px-4 py-2.5 text-[#6B7280] whitespace-nowrap">{formatDateTime(e.created_at)}</td>
                    <td className="px-4 py-2.5 font-semibold">{e.recipient_email}</td>
                    <td className="px-4 py-2.5"><div className="font-bold">{e.subject}</div><div className="text-[10px] font-mono text-[#9CA3AF]">{e.template_name}</div></td>
                    <td className="px-4 py-2.5"><StatusBadge status={e.status} /></td>
                    <td className="px-4 py-2.5 text-[11px] text-[#6B7280] max-w-xs truncate">{e.error_message || 'Delivered'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
