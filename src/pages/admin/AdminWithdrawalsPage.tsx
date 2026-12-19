import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, Gift, RefreshCw, XCircle } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import type { WithdrawalRecord } from '../../lib/types';
import { formatDateTime, formatInrAmount, formatUsdtAmount } from '../../lib/format';
import { StatusBadge } from '../../components/StatusBadge';
import { Modal } from '../../components/ui/Modal';
import { EmptyState } from '../../components/ui/EmptyState';

export const AdminWithdrawalsPage: React.FC = () => {
  const [params] = useSearchParams();
  const [category, setCategory] = useState<'all' | 'bank_upi' | 'gift_card'>(
    (params.get('category') as 'all' | 'bank_upi' | 'gift_card') || 'all',
  );
  const [statusFilter, setStatusFilter] = useState(params.get('status') || 'all');
  const [rows, setRows] = useState<WithdrawalRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const { success, error, info } = useToast();

  // Bank/UPI completion modal
  const [completeTarget, setCompleteTarget] = useState<WithdrawalRecord | null>(null);
  const [payRef, setPayRef] = useState('');
  const [adminNotes, setAdminNotes] = useState('');

  // Reject modal
  const [rejectTarget, setRejectTarget] = useState<WithdrawalRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Gift card fulfillment modal
  const [fulfillTarget, setFulfillTarget] = useState<WithdrawalRecord | null>(null);
  const [directCode, setDirectCode] = useState('');
  const [directPin, setDirectPin] = useState('');
  const [expiresOn, setExpiresOn] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.get<{ withdrawals: WithdrawalRecord[] }>(
        `/api/admin/withdrawals?category=${category}&status=${statusFilter}`,
      );
      setRows(res.withdrawals);
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Failed to load withdrawals.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [category, statusFilter]);

  const updateStatus = async (id: number, status: 'processing' | 'approved' | 'completed' | 'rejected', extra: Record<string, string> = {}) => {
    setBusy(true);
    try {
      await api.post(`/api/admin/withdrawals/${id}/status`, { status, ...extra });
      success(`Withdrawal updated to ${status}.`);
      setCompleteTarget(null);
      setRejectTarget(null);
      setPayRef('');
      setRejectReason('');
      setAdminNotes('');
      await load();
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Update failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleFulfillGiftCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fulfillTarget?.giftCardOrder) return;
    setBusy(true);
    try {
      const res = await api.post<{ emailNotice: string; emailStatus: string }>(
        `/api/admin/gift-card-orders/${fulfillTarget.giftCardOrder.id}/fulfill`,
        {
          directCode: directCode.trim() || undefined,
          directPin: directPin.trim() || undefined,
          expiresOn: expiresOn.trim() || undefined,
          adminNotes: adminNotes.trim() || undefined,
        },
      );
      if (res.emailStatus === 'sent') success(res.emailNotice);
      else info(res.emailNotice);
      setFulfillTarget(null);
      setDirectCode('');
      setDirectPin('');
      setExpiresOn('');
      setAdminNotes('');
      await load();
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Fulfillment failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#111827]">Withdrawal Management</h1>
          <p className="text-xs text-[#6B7280] mt-0.5">
            Process Bank/UPI payouts and fulfill Gift Card orders strictly with genuine voucher codes.
          </p>
        </div>
        <button onClick={load} className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-white border border-[#D9DFE6] text-xs font-bold text-[#003366]">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="ref-card p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          {([
            ['all', 'All Requests'],
            ['bank_upi', 'Bank / UPI'],
            ['gift_card', 'Gift Cards'],
          ] as const).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setCategory(k)}
              className={`px-3.5 py-1.5 rounded text-xs font-bold transition ${category === k ? 'bg-[#003366] text-white' : 'bg-[#F2F4F7] text-[#4B5563]'}`}
            >
              {label}
            </button>
          ))}
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 px-3 rounded bg-[#F2F4F7] border border-[#E5E7EB] text-xs font-semibold"
        >
          <option value="all">All Statuses</option>
          <option value="pending">Pending</option>
          <option value="processing">Processing</option>
          <option value="approved">Approved</option>
          <option value="completed">Completed</option>
          <option value="rejected">Rejected</option>
        </select>
      </div>

      <div className="ref-card overflow-hidden">
        {rows.length === 0 ? (
          <EmptyState title="No withdrawal requests match your filters" />
        ) : (
          <div className="overflow-x-auto">
            <table className="classic-table">
              <thead className="bg-[#F9FAFB] border-b border-[#D9DFE6] text-[11px] font-bold uppercase text-[#6B7280]">
                <tr>
                  <th className="px-4 py-3">User / Ref</th>
                  <th className="px-4 py-3">Category &amp; Destination</th>
                  <th className="px-4 py-3">Amount / Payable INR</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {rows.map((w) => {
                  const finalized = w.status === 'completed' || w.status === 'rejected';
                  return (
                    <tr key={w.id} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-3.5 align-top">
                        <div className="font-bold text-[#111827]">{w.userEmail}</div>
                        <div className="text-[11px] font-mono text-[#6B7280]">{w.referenceCode}</div>
                        <div className="text-[10px] text-[#9CA3AF] mt-0.5">{formatDateTime(w.createdAt)}</div>
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        {w.category === 'gift_card' && w.giftCardOrder ? (
                          <div>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#EEF3F9] text-[#003366] font-bold text-[11px]">
                              <Gift className="w-3 h-3" /> {w.giftCardOrder.brandName} ₹{w.giftCardOrder.denominationInr}
                            </span>
                            <div className="text-[11px] text-[#4B5563] mt-1">Email: {w.giftCardOrder.recipientEmail}</div>
                            {w.giftCardOrder.emailVerifiedViaOtp && (
                              <span className="text-[10px] font-bold text-emerald-700">OTP Verified</span>
                            )}
                            {w.giftCardOrder.codeMasked && (
                              <div className="text-[10px] font-mono text-[#6B7280] mt-0.5">Code: {w.giftCardOrder.codeMasked}</div>
                            )}
                          </div>
                        ) : (
                          <div>
                            <div className="font-bold text-[#111827]">{w.accountHolderName}</div>
                            {w.bankAccountNumber && (
                              <div className="text-[11px] font-mono text-[#4B5563]">A/C: {w.bankAccountNumber} · {w.ifscCode}</div>
                            )}
                            {w.upiId && <div className="text-[11px] font-mono text-emerald-700">UPI: {w.upiId}</div>}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-top whitespace-nowrap tabular-nums">
                        <div className="font-extrabold text-[#111827]">{formatUsdtAmount(w.amountUsdt)} USDT</div>
                        <div className="text-xs font-bold text-emerald-700">₹{formatInrAmount(w.inrPayable)}</div>
                        {w.feeUsdt > 0 && <div className="text-[10px] text-[#6B7280]">Fee: {formatUsdtAmount(w.feeUsdt, 4)} USDT</div>}
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <StatusBadge status={w.status} />
                        {w.paymentReference && <div className="text-[10px] font-mono text-emerald-700 mt-1">Ref: {w.paymentReference}</div>}
                        {w.rejectionReason && <div className="text-[10px] text-red-700 mt-1 max-w-[160px]">{w.rejectionReason}</div>}
                      </td>
                      <td className="px-4 py-3.5 align-top text-right whitespace-nowrap">
                        {!finalized ? (
                          <div className="inline-flex flex-col gap-1.5 items-end">
                            <div className="flex gap-1.5">
                              {w.category === 'gift_card' ? (
                                <button
                                  onClick={() => {
                                    setFulfillTarget(w);
                                    setDirectCode('');
                                    setDirectPin('');
                                    setExpiresOn('');
                                  }}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[#003366] hover:bg-[#002244] text-white text-[11px] font-bold"
                                >
                                  <Gift className="w-3.5 h-3.5" /> Fulfill &amp; Deliver
                                </button>
                              ) : (
                                <button
                                  onClick={() => {
                                    setCompleteTarget(w);
                                    setPayRef('');
                                  }}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" /> Mark Paid
                                </button>
                              )}
                              <button
                                onClick={() => {
                                  setRejectTarget(w);
                                  setRejectReason('');
                                }}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold"
                              >
                                <XCircle className="w-3.5 h-3.5" /> Reject
                              </button>
                            </div>
                            {w.status === 'pending' && (
                              <button
                                onClick={() => updateStatus(w.id, 'processing')}
                                className="text-[10px] font-semibold text-[#0044AA] hover:underline"
                              >
                                Set Processing
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#9CA3AF]">Finalized</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Bank/UPI Complete Modal */}
      <Modal open={Boolean(completeTarget)} onClose={() => setCompleteTarget(null)} title="Complete Bank/UPI Payout">
        <div className="space-y-4">
          <div className="text-xs text-[#6B7280]">
            Confirm you transferred <strong className="text-emerald-700">₹{formatInrAmount(completeTarget?.inrPayable ?? 0)}</strong> to <strong>{completeTarget?.accountHolderName}</strong>.
          </div>
          <input
            type="text"
            value={payRef}
            onChange={(e) => setPayRef(e.target.value)}
            placeholder="UTR / IMPS / UPI Reference Number"
            className="w-full h-11 px-3.5 rounded-xl bg-[#F2F4F7] border border-[#E5E7EB] text-xs font-mono"
          />
          <textarea
            rows={2}
            value={adminNotes}
            onChange={(e) => setAdminNotes(e.target.value)}
            placeholder="Optional internal note"
            className="w-full p-3 rounded-xl bg-[#F2F4F7] border border-[#E5E7EB] text-xs"
          />
          <button
            disabled={busy}
            onClick={() => completeTarget && updateStatus(completeTarget.id, 'completed', { paymentReference: payRef, adminNotes })}
            className="w-full h-11 rounded bg-emerald-600 text-white text-sm font-bold disabled:opacity-50"
          >
            {busy ? 'Completing...' : 'Mark Withdrawal Completed'}
          </button>
        </div>
      </Modal>

      {/* Gift Card Genuine Fulfillment Modal */}
      <Modal
        open={Boolean(fulfillTarget)}
        onClose={() => setFulfillTarget(null)}
        title="Fulfill Genuine Gift Card Order"
        subtitle="Leave code blank to pull the next available genuine code from inventory, or enter a freshly procured genuine code."
      >
        {fulfillTarget?.giftCardOrder && (
          <form onSubmit={handleFulfillGiftCard} className="space-y-3.5">
            <div className="rounded-xl bg-[#F2F4F7] p-3.5 text-xs space-y-1">
              <div><strong>Brand:</strong> {fulfillTarget.giftCardOrder.brandName} — ₹{fulfillTarget.giftCardOrder.denominationInr}</div>
              <div><strong>Verified Recipient:</strong> {fulfillTarget.giftCardOrder.recipientEmail}</div>
            </div>
            <input
              type="text"
              value={directCode}
              onChange={(e) => setDirectCode(e.target.value)}
              placeholder="Optional: Genuine voucher code (leave empty to use stocked inventory)"
              className="w-full h-11 px-3.5 rounded-xl bg-[#F2F4F7] border border-[#E5E7EB] text-xs font-mono"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                value={directPin}
                onChange={(e) => setDirectPin(e.target.value)}
                placeholder="Optional PIN"
                className="w-full h-10 px-3 rounded-xl bg-[#F2F4F7] border border-[#E5E7EB] text-xs font-mono"
              />
              <input
                type="text"
                value={expiresOn}
                onChange={(e) => setExpiresOn(e.target.value)}
                placeholder="Expiry (YYYY-MM-DD)"
                className="w-full h-10 px-3 rounded-xl bg-[#F2F4F7] border border-[#E5E7EB] text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full h-11 rounded bg-[#003366] text-white text-sm font-bold disabled:opacity-50"
            >
              {busy ? 'Encrypting & Delivering...' : 'Assign Genuine Code & Email User'}
            </button>
          </form>
        )}
      </Modal>

      {/* Reject Modal (Refunds Wallet Atomically) */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Reject Withdrawal & Refund Balance"
        subtitle="The held USDT balance will be refunded immediately to the user's available wallet."
      >
        <div className="space-y-4">
          <textarea
            required
            minLength={5}
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Reason for rejecting this withdrawal request..."
            className="w-full p-3 rounded-xl bg-[#F2F4F7] border border-[#E5E7EB] text-xs"
          />
          <button
            disabled={busy || rejectReason.trim().length < 5}
            onClick={() => rejectTarget && updateStatus(rejectTarget.id, 'rejected', { rejectionReason: rejectReason.trim() })}
            className="w-full h-11 rounded bg-red-600 text-white text-sm font-bold disabled:opacity-50"
          >
            {busy ? 'Refunding...' : 'Confirm Reject & Refund Wallet'}
          </button>
        </div>
      </Modal>
    </div>
  );
};
