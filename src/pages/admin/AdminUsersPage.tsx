import React, { useEffect, useState } from 'react';
import { Eye, RefreshCw, Search, ShieldBan, ShieldCheck } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import { formatDateTime, formatUsdtAmount, humanizeTxType } from '../../lib/format';
import { StatusBadge } from '../../components/StatusBadge';
import { Modal } from '../../components/ui/Modal';

interface AdminUserRow {
  id: number;
  publicId: string;
  email: string;
  fullName: string;
  phone: string;
  emailVerified: boolean;
  status: 'active' | 'suspended';
  lastLoginAt: string | null;
  createdAt: string;
  availableUsdt: number;
  pendingWithdrawalUsdt: number;
  totalDepositedUsdt: number;
  totalWithdrawnUsdt: number;
}

export const AdminUsersPage: React.FC = () => {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<{ user: AdminUserRow; transactions: Array<{ referenceCode: string; type: string; amountUsdt: number; direction: string; status: string; createdAt: string; description: string }> } | null>(null);
  const { success, error } = useToast();

  const load = async (q = search) => {
    setLoading(true);
    try {
      const res = await api.get<{ users: AdminUserRow[] }>(`/api/admin/users?search=${encodeURIComponent(q.trim())}`);
      setUsers(res.users);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const toggleStatus = async (u: AdminUserRow) => {
    const next = u.status === 'active' ? 'suspended' : 'active';
    try {
      await api.patch(`/api/admin/users/${u.id}/status`, { status: next });
      success(`User ${u.publicId} marked as ${next}.`);
      await load();
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Unable to update user status.');
    }
  };

  const openDetail = async (id: number) => {
    const data = await api.get<typeof detail>(`/api/admin/users/${id}`);
    setDetail(data);
  };

  return (
    <div className="space-y-4 animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#111827]">User Management</h1>
          <p className="text-xs text-[#6B7280] mt-0.5">Search users, review wallet balances and ledgers, or suspend/activate accounts.</p>
        </div>
        <button onClick={() => load()} className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-white border border-[#D9DFE6] text-xs font-bold text-[#003366]">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void load(search);
        }}
        className="ref-card p-3 flex items-center gap-2"
      >
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by email, name, user ID, phone..."
            className="w-full h-9 pl-9 pr-3 rounded bg-[#F2F4F7] border border-[#E5E7EB] text-xs"
          />
        </div>
        <button type="submit" className="px-4 h-9 rounded bg-[#003366] text-white text-xs font-bold">Search</button>
      </form>

      <div className="ref-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="classic-table">
            <thead className="bg-[#F9FAFB] border-b border-[#D9DFE6] text-[11px] font-bold uppercase text-[#6B7280]">
              <tr>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Available Balance</th>
                <th className="px-4 py-3">Total Dep / Wd</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Joined</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-[#F8FAFC]">
                  <td className="px-4 py-3">
                    <div className="font-bold text-[#111827]">{u.fullName}</div>
                    <div className="text-[11px] text-[#4B5563]">{u.email}</div>
                    <div className="text-[10px] font-mono text-[#9CA3AF]">{u.publicId}</div>
                  </td>
                  <td className="px-4 py-3 font-extrabold tabular-nums text-emerald-700">
                    {formatUsdtAmount(u.availableUsdt)} USDT
                    {u.pendingWithdrawalUsdt > 0 && (
                      <div className="text-[10px] text-amber-700 font-semibold">Held: {formatUsdtAmount(u.pendingWithdrawalUsdt)}</div>
                    )}
                  </td>
                  <td className="px-4 py-3 tabular-nums text-[#374151]">
                    <div>Dep: {formatUsdtAmount(u.totalDepositedUsdt)}</div>
                    <div>Wd: {formatUsdtAmount(u.totalWithdrawnUsdt)}</div>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={u.status} />
                  </td>
                  <td className="px-4 py-3 text-[#6B7280] whitespace-nowrap">{formatDateTime(u.createdAt)}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                    <button onClick={() => openDetail(u.id)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#F2F4F7] hover:bg-gray-200 text-[11px] font-bold text-[#003366]">
                      <Eye className="w-3.5 h-3.5" /> Details
                    </button>
                    <button
                      onClick={() => toggleStatus(u)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-bold ${
                        u.status === 'active'
                          ? 'bg-red-50 text-red-700 hover:bg-red-100'
                          : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      }`}
                    >
                      {u.status === 'active' ? <ShieldBan className="w-3.5 h-3.5" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                      {u.status === 'active' ? 'Suspend' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
              {users.length === 0 && (
                <tr><td colSpan={6} className="text-center py-8 text-[#9CA3AF]">No users found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={Boolean(detail)} onClose={() => setDetail(null)} title={detail ? `${detail.user.fullName} (${detail.user.publicId})` : 'User'} maxWidthClass="max-w-2xl">
        {detail && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
              <div className="bg-[#F2F4F7] rounded-xl p-2.5"><div className="text-[10px] text-[#6B7280]">Available</div><div className="text-sm font-extrabold text-emerald-700">{formatUsdtAmount(detail.user.availableUsdt)}</div></div>
              <div className="bg-[#F2F4F7] rounded-xl p-2.5"><div className="text-[10px] text-[#6B7280]">Held Wd</div><div className="text-sm font-extrabold">{formatUsdtAmount(detail.user.pendingWithdrawalUsdt)}</div></div>
              <div className="bg-[#F2F4F7] rounded-xl p-2.5"><div className="text-[10px] text-[#6B7280]">Deposited</div><div className="text-sm font-extrabold">{formatUsdtAmount(detail.user.totalDepositedUsdt)}</div></div>
              <div className="bg-[#F2F4F7] rounded-xl p-2.5"><div className="text-[10px] text-[#6B7280]">Withdrawn</div><div className="text-sm font-extrabold">{formatUsdtAmount(detail.user.totalWithdrawnUsdt)}</div></div>
            </div>
            <div>
              <h3 className="text-xs font-extrabold uppercase text-[#6B7280] mb-2">Recent Wallet Ledger</h3>
              <div className="divide-y divide-[#E2E8F0] border border-[#D9DFE6] rounded-xl max-h-64 overflow-y-auto">
                {detail.transactions.map((t) => (
                  <div key={t.referenceCode} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-bold">{humanizeTxType(t.type)}</div>
                      <div className="text-[10px] text-[#6B7280]">{t.referenceCode} · {formatDateTime(t.createdAt)}</div>
                    </div>
                    <div className={`font-extrabold tabular-nums ${t.direction === 'credit' ? 'text-emerald-700' : 'text-[#111827]'}`}>
                      {t.direction === 'credit' ? '+' : ''}{formatUsdtAmount(t.amountUsdt)} USDT
                    </div>
                  </div>
                ))}
                {detail.transactions.length === 0 && (
                  <div className="text-center py-6 text-xs text-[#9CA3AF]">No ledger entries yet.</div>
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
