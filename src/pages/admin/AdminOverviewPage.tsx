import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { api } from '../../lib/api';
import { formatDateTime, formatInrAmount, formatUsdtAmount } from '../../lib/format';
import { useToast } from '../../context/ToastContext';

interface OverviewData {
  rateUsdInr: number;
  users: { total: number; active: number };
  deposits: {
    approvedCount: number;
    approvedUsdt: number;
    approvedInr: number;
    pendingCount: number;
    pendingUsdt: number;
    overdueCount: number;
    overdueUsdt: number;
    rejectedCount: number;
  };
  withdrawals: {
    completedCount: number;
    completedUsdt: number;
    pendingCount: number;
    pendingUsdt: number;
    rejectedCount: number;
  };
  giftCards: {
    completedCount: number;
    pendingCount: number;
  };
  rejectedTotal: number;
  notifications: Array<{
    id: number;
    type: string;
    title: string;
    message: string;
    is_read: number;
    created_at: string;
  }>;
  unreadNotificationCount: number;
}

export const AdminOverviewPage: React.FC = () => {
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const { success } = useToast();

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.get<OverviewData>('/api/admin/overview');
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const markAllRead = async () => {
    await api.post('/api/admin/notifications/mark-read');
    success('Marked all alerts as read.');
    await load();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#CBD5E1]">
        <div>
          <h1 className="text-lg font-bold text-[#1B2A3B]">Dashboard Overview</h1>
          <p className="text-xs text-[#64748B]">Current Rate: 1 USD = ₹{(data?.rateUsdInr ?? 140).toFixed(2)}</p>
        </div>
        <button
          onClick={load}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-white border border-[#CBD5E1] hover:bg-[#F8FAFC] text-xs font-semibold text-[#1B2A3B]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {(data?.deposits.overdueCount ?? 0) > 0 && (
        <Link
          to="/admin/deposits?status=overdue"
          className="flex items-center justify-between gap-3 rounded bg-[#FEF2F2] border border-[#FCA5A5] px-4 py-3 text-[#7F1D1D] hover:bg-[#FEE2E2] transition"
        >
          <div className="flex items-center gap-2.5 text-xs">
            <AlertTriangle className="w-4 h-4 shrink-0 text-[#DC2626]" />
            <span>
              <strong>{data?.deposits.overdueCount} Overdue Deposit(s)</strong> exceeded the 2-hour review window ({formatUsdtAmount(data?.deposits.overdueUsdt ?? 0)} USDT).
            </span>
          </div>
          <span className="text-xs font-bold underline whitespace-nowrap">Open Queue</span>
        </Link>
      )}

      {/* Classic AdminLTE border-left KPI boxes */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatBox border="#0F3D6E" label="Registered Users" value={String(data?.users.total ?? 0)} sub={`${data?.users.active ?? 0} active`} to="/admin/users" />
        <StatBox border="#15803D" label="Approved Deposits" value={`${formatUsdtAmount(data?.deposits.approvedUsdt ?? 0)} USDT`} sub={`₹${formatInrAmount(data?.deposits.approvedInr ?? 0)} (${data?.deposits.approvedCount ?? 0})`} to="/admin/deposits?status=approved" />
        <StatBox border="#D97706" label="Pending Deposits" value={String(data?.deposits.pendingCount ?? 0)} sub={`${formatUsdtAmount(data?.deposits.pendingUsdt ?? 0)} USDT`} to="/admin/deposits?status=pending" />
        <StatBox border="#DC2626" label="Overdue Deposits" value={String(data?.deposits.overdueCount ?? 0)} sub={`${formatUsdtAmount(data?.deposits.overdueUsdt ?? 0)} USDT`} to="/admin/deposits?status=overdue" />

        <StatBox border="#1967D2" label="Completed Withdrawals" value={`${formatUsdtAmount(data?.withdrawals.completedUsdt ?? 0)} USDT`} sub={`${data?.withdrawals.completedCount ?? 0} orders`} to="/admin/withdrawals" />
        <StatBox border="#0284C7" label="Pending Withdrawals" value={String(data?.withdrawals.pendingCount ?? 0)} sub={`${formatUsdtAmount(data?.withdrawals.pendingUsdt ?? 0)} USDT`} to="/admin/withdrawals?status=pending" />
        <StatBox border="#0D9488" label="Completed Gift Cards" value={String(data?.giftCards.completedCount ?? 0)} sub={`${data?.giftCards.pendingCount ?? 0} pending`} to="/admin/withdrawals?category=gift_card" />
        <StatBox border="#64748B" label="Rejected Transactions" value={String(data?.rejectedTotal ?? 0)} sub={`${data?.deposits.rejectedCount ?? 0} dep / ${data?.withdrawals.rejectedCount ?? 0} wd`} to="/admin/deposits?status=rejected" />
      </div>

      {/* Classic table panel for Alerts */}
      <div className="bg-white border border-[#CBD5E1] rounded-md overflow-hidden">
        <div className="px-4 py-2.5 bg-[#F1F5F9] border-b border-[#CBD5E1] flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wide text-[#334155]">
            System Alerts {(data?.unreadNotificationCount ?? 0) > 0 ? `(${data?.unreadNotificationCount} unread)` : ''}
          </h2>
          {(data?.unreadNotificationCount ?? 0) > 0 && (
            <button onClick={markAllRead} className="text-xs font-semibold text-[#1967D2] hover:underline">
              Mark all read
            </button>
          )}
        </div>
        {!data?.notifications.length ? (
          <div className="p-6 text-center text-xs text-[#64748B]">No alerts recorded.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="classic-table">
              <thead>
                <tr>
                  <th>Status</th>
                  <th>Alert</th>
                  <th>Details</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {data.notifications.map((n) => (
                  <tr key={n.id}>
                    <td className="whitespace-nowrap">
                      <span className={`text-[11px] font-semibold px-1.5 py-0.5 rounded border ${!n.is_read ? 'bg-[#FEF3C7] text-[#92400E] border-[#FCD34D]' : 'bg-[#F1F5F9] text-[#64748B] border-[#CBD5E1]'}`}>
                        {!n.is_read ? 'New' : 'Read'}
                      </span>
                    </td>
                    <td className="font-semibold text-[#1F2937] whitespace-nowrap">{n.title}</td>
                    <td className="text-[#475569]">{n.message}</td>
                    <td className="text-[#64748B] whitespace-nowrap text-xs">{formatDateTime(n.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

const StatBox: React.FC<{ border: string; label: string; value: string; sub: string; to: string }> = ({
  border,
  label,
  value,
  sub,
  to,
}) => (
  <Link
    to={to}
    className="block bg-white border border-[#CBD5E1] rounded-md p-3.5 hover:bg-[#F8FAFC] transition"
    style={{ borderLeft: `4px solid ${border}` }}
  >
    <div className="text-[11px] font-bold uppercase tracking-wide text-[#64748B]">{label}</div>
    <div className="text-xl font-bold text-[#0F172A] tabular-nums mt-1">{value}</div>
    <div className="text-[11px] text-[#64748B] tabular-nums mt-0.5">{sub}</div>
  </Link>
);
