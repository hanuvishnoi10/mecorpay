import React, { useEffect, useState } from 'react';
import { Copy, RefreshCw, Search } from 'lucide-react';
import { api } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import type { DepositRecord, InrDepositRecord, WalletTransaction, WithdrawalRecord } from '../../lib/types';
import {
  copyToClipboard,
  formatDateTime,
  formatInrAmount,
  formatUsdtAmount,
  humanizeTxType,
} from '../../lib/format';
import { StatusBadge } from '../../components/StatusBadge';
import { EmptyState } from '../../components/ui/EmptyState';

type TabKey = 'ledger' | 'deposits' | 'withdrawals';

export const HistoryPage: React.FC = () => {
  const { success } = useToast();
  const [tab, setTab] = useState<TabKey>('ledger');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [deposits, setDeposits] = useState<DepositRecord[]>([]);
  const [inrDeposits, setInrDeposits] = useState<InrDepositRecord[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRecord[]>([]);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [txRes, depRes, inrRes, wdRes] = await Promise.all([
        api.get<{ transactions: WalletTransaction[] }>(
          `/api/wallet/transactions?search=${encodeURIComponent(search.trim())}`,
        ),
        api.get<{ deposits: DepositRecord[] }>('/api/deposits'),
        api.get<{ deposits: InrDepositRecord[] }>('/api/deposits/inr'),
        api.get<{ withdrawals: WithdrawalRecord[] }>('/api/withdrawals'),
      ]);
      setTransactions(txRes.transactions);
      setDeposits(depRes.deposits);
      setInrDeposits(inrRes.deposits);
      setWithdrawals(wdRes.withdrawals);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const filteredDeposits = deposits.filter((d) =>
    !search.trim()
      ? true
      : `${d.referenceCode} ${d.txid} ${d.network} ${d.status}`.toLowerCase().includes(search.toLowerCase()),
  );

  const filteredWithdrawals = withdrawals.filter((w) =>
    !search.trim()
      ? true
      : `${w.referenceCode} ${w.category} ${w.accountHolderName} ${w.upiId} ${w.giftCardOrder?.brandName || ''} ${w.status}`
          .toLowerCase()
          .includes(search.toLowerCase()),
  );

  return (
    <div className="space-y-4 pb-8 animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-[#111827]">Transaction History</h1>
          <p className="text-xs text-[#6B7280] mt-0.5">Immutable wallet ledger, deposit reviews, and payout requests</p>
        </div>
        <button
          onClick={loadAll}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white border border-[#D9DFE6] text-xs font-bold text-[#003366] hover:bg-gray-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Tabs + Search */}
      <div className="ref-card p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {(
            [
              ['ledger', 'Wallet Ledger'],
              ['deposits', `Deposits (${deposits.length})`],
              ['withdrawals', `Withdrawals (${withdrawals.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`px-4 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition ${
                tab === key ? 'bg-[#003366] text-white' : 'bg-[#F2F4F7] text-[#4B5563] hover:bg-gray-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadAll();
          }}
          className="relative sm:w-64"
        >
          <Search className="w-4 h-4 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ID, TXID, brand..."
            className="w-full h-9 pl-9 pr-3 rounded-full bg-[#F2F4F7] border border-[#E5E7EB] text-xs focus:outline-none focus:border-[#003366]"
          />
        </form>
      </div>

      <div className="ref-card overflow-hidden">
        {tab === 'ledger' && (
          transactions.length === 0 ? (
            <EmptyState title="No ledger transactions yet" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F9FAFB] border-b border-[#D9DFE6] text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">
                  <tr>
                    <th className="px-4 py-3">Transaction ID</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Amount</th>
                    <th className="px-4 py-3">Balance After</th>
                    <th className="px-4 py-3">Date &amp; Time</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {transactions.map((t) => (
                    <tr key={t.id} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-3 font-mono font-semibold text-[#111827] whitespace-nowrap">{t.referenceCode}</td>
                      <td className="px-4 py-3">
                        <div className="font-bold text-[#111827]">{humanizeTxType(t.type)}</div>
                        <div className="text-[11px] text-[#6B7280]">{t.description}</div>
                      </td>
                      <td className={`px-4 py-3 font-extrabold tabular-nums whitespace-nowrap ${t.direction === 'credit' ? 'text-emerald-700' : t.direction === 'debit' ? 'text-red-600' : 'text-[#374151]'}`}>
                        {t.direction === 'credit' ? '+' : t.direction === 'debit' ? '-' : ''}
                        {formatUsdtAmount(t.amountUsdt)} USDT
                        <div className="text-[10px] font-medium text-[#6B7280]">₹{formatInrAmount(t.inrSnapshot)}</div>
                      </td>
                      <td className="px-4 py-3 font-semibold tabular-nums whitespace-nowrap">
                        {formatUsdtAmount(t.balanceAfterUsdt)} USDT
                      </td>
                      <td className="px-4 py-3 text-[#6B7280] whitespace-nowrap">{formatDateTime(t.createdAt)}</td>
                      <td className="px-4 py-3"><StatusBadge status={t.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {tab === 'deposits' && (
          filteredDeposits.length === 0 && inrDeposits.length === 0 ? (
            <EmptyState title="No deposit records found" />
          ) : (
            <div className="divide-y divide-[#E2E8F0]">
              {inrDeposits
                .filter((d) =>
                  !search.trim()
                    ? true
                    : `${d.referenceCode} ${d.utrNumber} ${d.method} ${d.status}`.toLowerCase().includes(search.toLowerCase()),
                )
                .map((d) => (
                  <div key={`inr-${d.id}`} className="p-4 flex flex-wrap items-start justify-between gap-3 hover:bg-[#F8FAFC]">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#0F3D6E]">{d.referenceCode}</span>
                        <span className="text-sm font-extrabold tabular-nums">₹{formatInrAmount(d.amountInr)} (INR {d.method})</span>
                        <StatusBadge status={d.status} />
                      </div>
                      <div className="text-[11px] font-mono text-[#6B7280] mt-1 break-all">UTR: {d.utrNumber}</div>
                      <div className="text-[11px] text-[#6B7280] mt-0.5">{formatDateTime(d.submittedAt)}</div>
                      {d.rejectionReason && (
                        <div className="mt-1.5 text-xs text-red-700 font-medium">Reason: {d.rejectionReason}</div>
                      )}
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="text-xs font-bold text-[#111827]">≈ {formatUsdtAmount(d.amountUsdt)} USDT</div>
                      <div className="text-[10px] text-[#6B7280]">@ ₹{d.rateAtSubmit}</div>
                    </div>
                  </div>
                ))}
              {filteredDeposits.map((d) => (
                <div key={d.id} className="p-4 flex flex-wrap items-start justify-between gap-3 hover:bg-[#F8FAFC]">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#003366]">{d.referenceCode}</span>
                      <span className="text-sm font-extrabold tabular-nums">{formatUsdtAmount(d.amountUsdt)} USDT ({d.network})</span>
                      <StatusBadge status={d.status} />
                    </div>
                    <div className="text-[11px] font-mono text-[#6B7280] mt-1 break-all">TXID: {d.txid}</div>
                    <div className="text-[11px] text-[#6B7280] mt-0.5">{formatDateTime(d.submittedAt)}</div>
                    {d.rejectionReason && (
                      <div className="mt-1.5 text-xs text-red-700 font-medium">Reason: {d.rejectionReason}</div>
                    )}
                  </div>
                  <div className="text-right tabular-nums">
                    <div className="text-xs font-bold text-[#111827]">₹{formatInrAmount(d.inrEstimate)}</div>
                    <div className="text-[10px] text-[#6B7280]">Est. @ ₹{d.rateAtSubmit}</div>
                  </div>
                </div>
              ))}
            </div>
          )
        )}

        {tab === 'withdrawals' && (
          filteredWithdrawals.length === 0 ? (
            <EmptyState title="No withdrawal records found" />
          ) : (
            <div className="divide-y divide-[#E2E8F0]">
              {filteredWithdrawals.map((w) => (
                <div key={w.id} className="p-4 flex flex-wrap items-start justify-between gap-3 hover:bg-[#F8FAFC]">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#003366]">{w.referenceCode}</span>
                      <span className="text-sm font-extrabold">
                        {w.category === 'gift_card' && w.giftCardOrder
                          ? `${w.giftCardOrder.brandName} ₹${w.giftCardOrder.denominationInr}`
                          : 'Bank / UPI Payout'}
                      </span>
                      <StatusBadge status={w.status} />
                    </div>
                    <div className="text-[11px] text-[#6B7280] mt-1">
                      {w.category === 'gift_card'
                        ? `Delivery email: ${w.giftCardOrder?.recipientEmail}`
                        : `${w.accountHolderName}${w.upiId ? ` · UPI: ${w.upiId}` : ''}${w.bankAccountNumber ? ` · A/C: ${w.bankAccountNumber}` : ''}`}
                    </div>
                    <div className="text-[11px] text-[#6B7280] mt-0.5">{formatDateTime(w.createdAt)}</div>
                    {w.paymentReference && (
                      <div className="mt-1 text-xs font-semibold text-emerald-700">Ref: {w.paymentReference}</div>
                    )}
                    {w.category === 'gift_card' && w.status === 'completed' && w.giftCardOrder?.voucherCode && (
                      <div className="mt-2 rounded bg-[#F0FDF4] border border-[#BBF7D0] px-3 py-2 text-xs space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[#166534]">Code:</span>
                          <code className="font-mono font-bold text-[#0F172A]">{w.giftCardOrder.voucherCode}</code>
                          <button
                            type="button"
                            onClick={async () => {
                              if (await copyToClipboard(w.giftCardOrder!.voucherCode!)) success('Voucher code copied!');
                            }}
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#0F3D6E] text-white text-[10px] font-semibold"
                          >
                            <Copy className="w-2.5 h-2.5" /> Copy
                          </button>
                        </div>
                        {w.giftCardOrder.voucherPin && (
                          <div className="text-[11px]">
                            <span className="font-semibold text-[#166534]">PIN:</span>{' '}
                            <code className="font-mono font-bold">{w.giftCardOrder.voucherPin}</code>
                          </div>
                        )}
                        {w.giftCardOrder.expiresOn && (
                          <div className="text-[10px] text-[#15803D]">Expires: {w.giftCardOrder.expiresOn}</div>
                        )}
                      </div>
                    )}
                    {w.rejectionReason && (
                      <div className="mt-1 text-xs font-medium text-red-700">Reason: {w.rejectionReason}</div>
                    )}
                  </div>
                  <div className="text-right tabular-nums">
                    <div className="text-sm font-extrabold text-[#111827]">{formatUsdtAmount(w.amountUsdt)} USDT</div>
                    <div className="text-xs font-semibold text-emerald-700">₹{formatInrAmount(w.inrPayable)}</div>
                  </div>
                </div>
              ))}
            </div>
          )
        )}
      </div>
    </div>
  );
};
