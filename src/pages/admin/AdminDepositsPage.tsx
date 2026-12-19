import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Image as ImageIcon,
  RefreshCw,
  Search,
  XCircle,
} from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import type { DepositRecord, InrDepositRecord } from '../../lib/types';
import { formatCountdown, formatDateTime, formatInrAmount, formatUsdtAmount } from '../../lib/format';
import { StatusBadge } from '../../components/StatusBadge';
import { Modal } from '../../components/ui/Modal';
import { EmptyState } from '../../components/ui/EmptyState';

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'under_verification', label: 'Under Verification' },
  { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' },
];

export const AdminDepositsPage: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<'USDT' | 'INR'>(params.get('type') === 'inr' ? 'INR' : 'USDT');
  const [filter, setFilter] = useState(params.get('status') || 'all');
  const [search, setSearch] = useState('');
  const [deposits, setDeposits] = useState<DepositRecord[]>([]);
  const [inrDeposits, setInrDeposits] = useState<InrDepositRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(Date.now());
  const { success, error } = useToast();

  // Action modals
  const [approveTarget, setApproveTarget] = useState<DepositRecord | null>(null);
  const [approveInrTarget, setApproveInrTarget] = useState<InrDepositRecord | null>(null);
  const [explorerChecked, setExplorerChecked] = useState(false);
  const [approveNotes, setApproveNotes] = useState('');
  const [declineTarget, setDeclineTarget] = useState<{ kind: 'USDT' | 'INR'; id: number; ref: string; label: string } | null>(null);
  const [declineReason, setDeclineReason] = useState('');
  const [proofUrl, setProofUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async (activeFilter = filter, q = search) => {
    setLoading(true);
    try {
      const [usdtRes, inrRes] = await Promise.all([
        api.get<{ deposits: DepositRecord[] }>(
          `/api/admin/deposits?status=${encodeURIComponent(activeFilter)}&search=${encodeURIComponent(q.trim())}`,
        ),
        api.get<{ deposits: InrDepositRecord[] }>(
          `/api/admin/inr-deposits?status=${encodeURIComponent(activeFilter)}&search=${encodeURIComponent(q.trim())}`,
        ),
      ]);
      setDeposits(usdtRes.deposits);
      setInrDeposits(inrRes.deposits);
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Failed to load deposits.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(filter, search);
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [filter]);

  const handleMarkUnderVerification = async (id: number) => {
    try {
      await api.post(`/api/admin/deposits/${id}/under-verification`);
      success('Marked as Under Verification.');
      await load();
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Action failed.');
    }
  };

  const handleApproveUsdt = async () => {
    if (!approveTarget) return;
    setBusy(true);
    try {
      await api.post(`/api/admin/deposits/${approveTarget.id}/approve`, {
        explorerVerified: explorerChecked,
        adminNotes: approveNotes,
      });
      success(`Approved ${approveTarget.referenceCode} and credited ${approveTarget.amountUsdtFormatted} USDT.`);
      setApproveTarget(null);
      setExplorerChecked(false);
      setApproveNotes('');
      await load();
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Approval failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveInr = async () => {
    if (!approveInrTarget) return;
    setBusy(true);
    try {
      await api.post(`/api/admin/inr-deposits/${approveInrTarget.id}/approve`, {
        bankVerified: explorerChecked,
        adminNotes: approveNotes,
      });
      success(`Approved ${approveInrTarget.referenceCode} (₹${approveInrTarget.amountInrFormatted}) and credited ${approveInrTarget.amountUsdtFormatted} USDT.`);
      setApproveInrTarget(null);
      setExplorerChecked(false);
      setApproveNotes('');
      await load();
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Approval failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDecline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!declineTarget) return;
    setBusy(true);
    try {
      const endpoint =
        declineTarget.kind === 'INR'
          ? `/api/admin/inr-deposits/${declineTarget.id}/decline`
          : `/api/admin/deposits/${declineTarget.id}/decline`;
      await api.post(endpoint, { reason: declineReason.trim() });
      success(`Declined ${declineTarget.ref}.`);
      setDeclineTarget(null);
      setDeclineReason('');
      await load();
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Decline failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-[#CBD5E1]">
        <div>
          <h1 className="text-lg font-bold text-[#1B2A3B]">Deposit Management</h1>
          <p className="text-xs text-[#64748B]">Verify blockchain TXID or INR UTR before approving. Deposits are never auto-approved.</p>
        </div>
        <button
          onClick={() => load()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-white border border-[#CBD5E1] text-xs font-semibold text-[#1B2A3B]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* USDT / INR Tabs */}
      <div className="flex items-center gap-2">
        <button
          onClick={() => setTab('USDT')}
          className={`px-4 py-1.5 rounded text-xs font-bold border ${tab === 'USDT' ? 'bg-[#0F3D6E] text-white border-[#0F3D6E]' : 'bg-white text-[#334155] border-[#CBD5E1]'}`}
        >
          USDT Deposits ({deposits.length})
        </button>
        <button
          onClick={() => setTab('INR')}
          className={`px-4 py-1.5 rounded text-xs font-bold border ${tab === 'INR' ? 'bg-[#0F3D6E] text-white border-[#0F3D6E]' : 'bg-white text-[#334155] border-[#CBD5E1]'}`}
        >
          INR Deposits ({inrDeposits.length})
        </button>
      </div>

      {/* Filters + Search */}
      <div className="bg-white border border-[#CBD5E1] rounded-md p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => {
                setFilter(f.key);
                setParams(f.key === 'all' ? {} : { status: f.key });
              }}
              className={`px-3 py-1 rounded text-xs font-semibold whitespace-nowrap ${
                filter === f.key ? 'bg-[#1B2A3B] text-white' : 'bg-[#F1F5F9] text-[#334155] hover:bg-[#E2E8F0]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void load(filter, search);
          }}
          className="relative lg:w-64"
        >
          <Search className="w-4 h-4 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tab === 'INR' ? 'Search UTR, email, ref...' : 'Search TXID, email, ref...'}
            className="w-full h-8 pl-8 pr-3 rounded border border-[#CBD5E1] bg-white text-xs"
          />
        </form>
      </div>

      <div className="bg-white border border-[#CBD5E1] rounded-md overflow-hidden">
        {tab === 'USDT' ? (
          deposits.length === 0 ? (
            <EmptyState title="No USDT deposit requests match this filter" />
          ) : (
            <div className="overflow-x-auto">
              <table className="classic-table">
                <thead>
                  <tr>
                    <th>User / Ref</th>
                    <th>Amount &amp; Network</th>
                    <th>TXID &amp; Proof</th>
                    <th>Submitted / Deadline</th>
                    <th>Status</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {deposits.map((d) => {
                    const actionable = ['pending_review', 'under_verification', 'requires_attention'].includes(d.status);
                    const cd = formatCountdown(d.reviewDeadlineAt, nowMs);
                    return (
                      <tr key={d.id} className={d.status === 'requires_attention' ? 'bg-red-50/40' : ''}>
                        <td>
                          <div className="font-bold text-[#0F172A]">{d.userPublicId}</div>
                          <div className="text-[11px] text-[#475569]">{d.userEmail}</div>
                          <div className="text-[10px] font-mono text-[#64748B]">{d.referenceCode}</div>
                        </td>
                        <td className="whitespace-nowrap">
                          <div className="font-bold tabular-nums">{formatUsdtAmount(d.amountUsdt)} USDT</div>
                          <div className="text-[11px] text-[#15803D] font-semibold tabular-nums">≈ ₹{formatInrAmount(d.inrEstimate)}</div>
                          <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-[#EBF2FA] text-[#0F3D6E] text-[10px] font-bold">{d.network}</span>
                        </td>
                        <td className="max-w-[230px]">
                          <code className="text-[11px] font-mono break-all">{d.txid}</code>
                          <div className="flex flex-wrap items-center gap-2 mt-1">
                            <a href={d.explorerUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[11px] font-bold text-[#1967D2] hover:underline">
                              Explorer <ExternalLink className="w-3 h-3" />
                            </a>
                            {d.screenshotUrl && (
                              <button type="button" onClick={() => setProofUrl(d.screenshotUrl!)} className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F3D6E] hover:underline">
                                <ImageIcon className="w-3 h-3" /> Proof
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="whitespace-nowrap text-[11px]">
                          <div>Sub: {formatDateTime(d.submittedAt)}</div>
                          <div className="text-[#64748B]">Due: {formatDateTime(d.reviewDeadlineAt)}</div>
                          {actionable && (
                            <div className={`inline-flex items-center gap-1 font-mono font-bold mt-0.5 ${cd.expired ? 'text-red-600' : 'text-[#0F3D6E]'}`}>
                              <Clock className="w-3 h-3" /> {cd.label}
                            </div>
                          )}
                        </td>
                        <td>
                          <StatusBadge status={d.status} />
                          {d.rejectionReason && <div className="text-[11px] text-red-700 mt-1 max-w-[160px]">{d.rejectionReason}</div>}
                        </td>
                        <td className="text-right whitespace-nowrap">
                          {actionable ? (
                            <div className="inline-flex flex-col gap-1 items-end">
                              <div className="flex gap-1.5">
                                <button
                                  onClick={() => { setApproveTarget(d); setExplorerChecked(false); setApproveNotes(''); }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#15803D] hover:bg-[#166534] text-white text-[11px] font-semibold"
                                >
                                  <CheckCircle2 className="w-3 h-3" /> Approve
                                </button>
                                <button
                                  onClick={() => { setDeclineTarget({ kind: 'USDT', id: d.id, ref: d.referenceCode, label: `${d.amountUsdtFormatted} USDT` }); setDeclineReason(''); }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[11px] font-semibold"
                                >
                                  <XCircle className="w-3 h-3" /> Decline
                                </button>
                              </div>
                              {d.status !== 'under_verification' && (
                                <button onClick={() => handleMarkUnderVerification(d.id)} className="text-[10px] font-semibold text-[#1967D2] hover:underline">
                                  Mark Under Verification
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-[#94A3B8]">Finalized</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : inrDeposits.length === 0 ? (
          <EmptyState title="No INR deposit requests match this filter" />
        ) : (
          <div className="overflow-x-auto">
            <table className="classic-table">
              <thead>
                <tr>
                  <th>User / Ref</th>
                  <th>Amount &amp; Credit</th>
                  <th>UTR / Method &amp; Proof</th>
                  <th>Submitted / Deadline</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {inrDeposits.map((d) => {
                  const actionable = ['pending_review', 'under_verification', 'requires_attention'].includes(d.status);
                  const cd = formatCountdown(d.reviewDeadlineAt, nowMs);
                  return (
                    <tr key={d.id} className={d.status === 'requires_attention' ? 'bg-red-50/40' : ''}>
                      <td>
                        <div className="font-bold text-[#0F172A]">{d.userPublicId}</div>
                        <div className="text-[11px] text-[#475569]">{d.userEmail}</div>
                        <div className="text-[10px] font-mono text-[#64748B]">{d.referenceCode}</div>
                      </td>
                      <td className="whitespace-nowrap">
                        <div className="font-bold tabular-nums">₹{formatInrAmount(d.amountInr)}</div>
                        <div className="text-[11px] text-[#15803D] font-semibold tabular-nums">→ {formatUsdtAmount(d.amountUsdt, 4)} USDT</div>
                        <div className="text-[10px] text-[#64748B]">@ ₹{d.rateAtSubmit}</div>
                      </td>
                      <td>
                        <div className="font-mono text-xs font-bold">{d.utrNumber}</div>
                        <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-[#EBF2FA] text-[#0F3D6E] text-[10px] font-bold">{d.method}</span>
                        {d.screenshotUrl && (
                          <button type="button" onClick={() => setProofUrl(d.screenshotUrl!)} className="ml-2 inline-flex items-center gap-1 text-[11px] font-bold text-[#0F3D6E] hover:underline">
                            <ImageIcon className="w-3 h-3" /> Proof
                          </button>
                        )}
                      </td>
                      <td className="whitespace-nowrap text-[11px]">
                        <div>Sub: {formatDateTime(d.submittedAt)}</div>
                        <div className="text-[#64748B]">Due: {formatDateTime(d.reviewDeadlineAt)}</div>
                        {actionable && (
                          <div className={`inline-flex items-center gap-1 font-mono font-bold mt-0.5 ${cd.expired ? 'text-red-600' : 'text-[#0F3D6E]'}`}>
                            <Clock className="w-3 h-3" /> {cd.label}
                          </div>
                        )}
                      </td>
                      <td>
                        <StatusBadge status={d.status} />
                        {d.rejectionReason && <div className="text-[11px] text-red-700 mt-1 max-w-[160px]">{d.rejectionReason}</div>}
                      </td>
                      <td className="text-right whitespace-nowrap">
                        {actionable ? (
                          <div className="flex gap-1.5 justify-end">
                            <button
                              onClick={() => { setApproveInrTarget(d); setExplorerChecked(false); setApproveNotes(''); }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#15803D] hover:bg-[#166534] text-white text-[11px] font-semibold"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Approve
                            </button>
                            <button
                              onClick={() => { setDeclineTarget({ kind: 'INR', id: d.id, ref: d.referenceCode, label: `₹${d.amountInrFormatted}` }); setDeclineReason(''); }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[11px] font-semibold"
                            >
                              <XCircle className="w-3 h-3" /> Decline
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#94A3B8]">Finalized</span>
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

      {/* Approve USDT Modal */}
      <Modal open={Boolean(approveTarget)} onClose={() => setApproveTarget(null)} title="Approve & Credit USDT Deposit">
        {approveTarget && (
          <div className="space-y-4">
            <div className="rounded bg-[#F8FAFC] border border-[#CBD5E1] p-3 text-xs space-y-1.5">
              <div className="flex justify-between"><span>User</span><strong>{approveTarget.userEmail}</strong></div>
              <div className="flex justify-between"><span>Amount</span><strong className="text-[#15803D]">{approveTarget.amountUsdtFormatted} USDT ({approveTarget.network})</strong></div>
              <a href={approveTarget.explorerUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[#1967D2] font-bold hover:underline pt-1">
                Verify on Blockchain Explorer <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
            <label className="flex items-start gap-2 p-3 rounded bg-[#F0FDF4] border border-[#BBF7D0] text-xs cursor-pointer">
              <input type="checkbox" checked={explorerChecked} onChange={(e) => setExplorerChecked(e.target.checked)} className="mt-0.5" />
              <span>I verified this TXID on the blockchain explorer and confirm funds were received.</span>
            </label>
            <textarea rows={2} value={approveNotes} onChange={(e) => setApproveNotes(e.target.value)} placeholder="Optional admin notes" className="w-full p-2.5 rounded border border-[#CBD5E1] text-xs" />
            <button disabled={!explorerChecked || busy} onClick={handleApproveUsdt} className="w-full h-10 rounded bg-[#15803D] hover:bg-[#166534] disabled:opacity-50 text-white text-sm font-semibold">
              {busy ? 'Crediting...' : 'Confirm & Credit Wallet'}
            </button>
          </div>
        )}
      </Modal>

      {/* Approve INR Modal */}
      <Modal open={Boolean(approveInrTarget)} onClose={() => setApproveInrTarget(null)} title="Approve & Credit INR Deposit">
        {approveInrTarget && (
          <div className="space-y-4">
            <div className="rounded bg-[#F8FAFC] border border-[#CBD5E1] p-3 text-xs space-y-1.5">
              <div className="flex justify-between"><span>User</span><strong>{approveInrTarget.userEmail}</strong></div>
              <div className="flex justify-between"><span>Received INR</span><strong>₹{approveInrTarget.amountInrFormatted} ({approveInrTarget.method})</strong></div>
              <div className="flex justify-between"><span>UTR Number</span><code className="font-mono font-bold">{approveInrTarget.utrNumber}</code></div>
              <div className="flex justify-between"><span>Credit to Wallet</span><strong className="text-[#15803D]">{approveInrTarget.amountUsdtFormatted} USDT</strong></div>
            </div>
            <label className="flex items-start gap-2 p-3 rounded bg-[#F0FDF4] border border-[#BBF7D0] text-xs cursor-pointer">
              <input type="checkbox" checked={explorerChecked} onChange={(e) => setExplorerChecked(e.target.checked)} className="mt-0.5" />
              <span>I verified this UTR / reference in our bank or UPI statement and confirm receipt of ₹{approveInrTarget.amountInrFormatted}.</span>
            </label>
            <textarea rows={2} value={approveNotes} onChange={(e) => setApproveNotes(e.target.value)} placeholder="Optional admin notes" className="w-full p-2.5 rounded border border-[#CBD5E1] text-xs" />
            <button disabled={!explorerChecked || busy} onClick={handleApproveInr} className="w-full h-10 rounded bg-[#15803D] hover:bg-[#166534] disabled:opacity-50 text-white text-sm font-semibold">
              {busy ? 'Crediting...' : 'Confirm & Credit Wallet'}
            </button>
          </div>
        )}
      </Modal>

      {/* Decline Modal */}
      <Modal open={Boolean(declineTarget)} onClose={() => setDeclineTarget(null)} title="Decline Deposit Request">
        <form onSubmit={handleDecline} className="space-y-3">
          <div className="text-xs text-[#475569]">
            Declining <strong>{declineTarget?.ref}</strong> ({declineTarget?.label}). No balance will be credited.
          </div>
          <textarea
            required
            minLength={5}
            rows={3}
            value={declineReason}
            onChange={(e) => setDeclineReason(e.target.value)}
            placeholder="Reason for rejection (shown to user)..."
            className="w-full p-2.5 rounded border border-[#CBD5E1] text-xs"
          />
          <button type="submit" disabled={busy || declineReason.trim().length < 5} className="w-full h-10 rounded bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 text-white text-sm font-semibold">
            {busy ? 'Declining...' : 'Confirm Decline'}
          </button>
        </form>
      </Modal>

      {/* Proof Image Modal */}
      <Modal open={Boolean(proofUrl)} onClose={() => setProofUrl(null)} title="Payment Screenshot Proof" maxWidthClass="max-w-xl">
        {proofUrl && <img src={proofUrl} alt="Payment proof" className="w-full rounded border border-[#CBD5E1] object-contain max-h-[70vh]" />}
      </Modal>
    </div>
  );
};
