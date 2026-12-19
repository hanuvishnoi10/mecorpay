import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { api } from '../../lib/api';
import { formatInrAmount, formatUsdtAmount } from '../../lib/format';
import { LoadingOverlay } from '../../components/ui/LoadingOverlay';

interface DailyDetailsData {
  date: string;
  rate: number;
  todayApprovedDepositUsdt: number;
  todayApprovedDepositInr: number;
  todayApprovedDepositCount: number;
  pendingDepositsCount: number;
  pendingDepositsUsdt: number;
  byNetwork: Record<'BEP20' | 'TRC20' | 'ERC20', { count: number; usdt: number; inr: number }>;
  bankWithdrawals: { count: number; usdt: number; inr: number };
  giftCardWithdrawals: { count: number; usdt: number; inr: number };
}

/** Faithfully reproduces the reference video's Daily Details screen (00:07–00:10). */
export const DailyDetailsPage: React.FC = () => {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [data, setData] = useState<DailyDetailsData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .get<DailyDetailsData>(`/api/wallet/daily-details?date=${date}`)
      .then(setData)
      .finally(() => setLoading(false));
  }, [date]);

  return (
    <div className="max-w-2xl mx-auto space-y-4 pb-6 animate-fade-up">
      <LoadingOverlay visible={loading} />

      {/* Top back bar */}
      <div className="flex items-center justify-between py-1">
        <Link to="/" className="w-9 h-9 rounded-full bg-white border border-[#D9DFE6] flex items-center justify-center text-[#111827] hover:bg-gray-50">
          <ChevronLeft className="w-5 h-5" />
        </Link>
        <h1 className="text-base font-extrabold text-[#111827]">Daily details</h1>
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="text-xs font-semibold bg-white border border-[#D9DFE6] rounded-xl px-2.5 py-1.5 text-[#374151]"
        />
      </div>

      {/* Obsidian Dark Hero Card (matches frame 00:07) */}
      <div className="rounded-md bg-[#1B2B3C] text-white p-5 sm:p-6 shadow-none">
        <div className="flex items-center justify-between text-xs text-zinc-400">
          <span>Today&apos;s approved deposits:</span>
          <span className="font-mono">{data?.date || date}</span>
        </div>
        <div className="text-3xl font-extrabold tabular-nums mt-2 tracking-tight">
          {data ? `${formatUsdtAmount(data.todayApprovedDepositUsdt)} USDT` : '0.00 USDT'}
        </div>
        <div className="text-xs text-emerald-400 tabular-nums mt-1 font-semibold">
          ≈ ₹{data ? formatInrAmount(data.todayApprovedDepositInr) : '0.00'} · Rate: 1 USD = ₹{data?.rate.toFixed(2) || '140.00'}
        </div>
      </div>

      {/* Soft Grouped Panel: Pending Review Summary */}
      <section>
        <h2 className="text-sm font-bold text-[#111827] mb-2 px-1">Deposit data</h2>
        <div className="ref-soft-panel p-4 grid grid-cols-2 gap-4 text-center">
          <div>
            <div className="text-xs text-[#6B7280]">Approved count</div>
            <div className="text-lg font-extrabold tabular-nums text-[#111827] mt-1">{data?.todayApprovedDepositCount ?? 0}</div>
          </div>
          <div>
            <div className="text-xs text-[#6B7280]">Approved amount</div>
            <div className="text-lg font-extrabold tabular-nums text-[#111827] mt-1">
              {formatUsdtAmount(data?.todayApprovedDepositUsdt ?? 0)}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#6B7280]">Pending count</div>
            <div className="text-lg font-extrabold tabular-nums text-amber-600 mt-1">{data?.pendingDepositsCount ?? 0}</div>
          </div>
          <div>
            <div className="text-xs text-[#6B7280]">Pending amount</div>
            <div className="text-lg font-extrabold tabular-nums text-amber-600 mt-1">
              {formatUsdtAmount(data?.pendingDepositsUsdt ?? 0)}
            </div>
          </div>
        </div>
      </section>

      {/* Soft Grouped Panel: Recharge by Network (matches USDT/TRX pill rows in frame 00:08) */}
      <section>
        <h2 className="text-sm font-bold text-[#111827] mb-2 px-1">Recharge data</h2>
        <div className="ref-soft-panel p-4 space-y-2.5">
          {(['BEP20', 'TRC20', 'ERC20'] as const).map((net) => {
            const entry = data?.byNetwork[net] || { count: 0, usdt: 0, inr: 0 };
            return (
              <div key={net} className="bg-white rounded-full p-1.5 pr-4 flex items-center gap-3 shadow-none border border-[#D9DFE6]">
                <span className="px-3.5 py-1.5 rounded-full bg-[#1B2B3C] text-white text-xs font-extrabold tracking-wide shrink-0">
                  {net}
                </span>
                <span className="text-sm font-semibold tabular-nums text-[#111827] flex-1">
                  {formatUsdtAmount(entry.usdt, 4)} USDT = ₹{formatInrAmount(entry.inr)}
                </span>
                <span className="text-[11px] font-semibold text-[#6B7280]">{entry.count} tx</span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Bank/UPI Withdrawals */}
      <section>
        <h2 className="text-sm font-bold text-[#111827] mb-2 px-1">Bank &amp; UPI withdrawals</h2>
        <div className="ref-soft-panel p-4 grid grid-cols-3 gap-3 text-center">
          <div>
            <div className="text-xs text-[#6B7280]">Requests</div>
            <div className="text-base font-extrabold tabular-nums mt-1">{data?.bankWithdrawals.count ?? 0}</div>
          </div>
          <div>
            <div className="text-xs text-[#6B7280]">USDT</div>
            <div className="text-base font-extrabold tabular-nums mt-1">{formatUsdtAmount(data?.bankWithdrawals.usdt ?? 0)}</div>
          </div>
          <div>
            <div className="text-xs text-[#6B7280]">INR Value</div>
            <div className="text-base font-extrabold tabular-nums mt-1">₹{formatInrAmount(data?.bankWithdrawals.inr ?? 0)}</div>
          </div>
        </div>
      </section>

      {/* Gift Card Withdrawals */}
      <section>
        <h2 className="text-sm font-bold text-[#111827] mb-2 px-1">Gift card withdrawals</h2>
        <div className="ref-soft-panel p-4 grid grid-cols-3 gap-3 text-center">
          <div>
            <div className="text-xs text-[#6B7280]">Orders</div>
            <div className="text-base font-extrabold tabular-nums mt-1">{data?.giftCardWithdrawals.count ?? 0}</div>
          </div>
          <div>
            <div className="text-xs text-[#6B7280]">USDT</div>
            <div className="text-base font-extrabold tabular-nums mt-1">{formatUsdtAmount(data?.giftCardWithdrawals.usdt ?? 0)}</div>
          </div>
          <div>
            <div className="text-xs text-[#6B7280]">INR Value</div>
            <div className="text-base font-extrabold tabular-nums mt-1">₹{formatInrAmount(data?.giftCardWithdrawals.inr ?? 0)}</div>
          </div>
        </div>
      </section>
    </div>
  );
};
