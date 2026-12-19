import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ChevronRight,
  Clock,
  Gift,
  History,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../lib/api';
import type { DepositRecord } from '../../lib/types';
import { formatCountdown, formatInrAmount, formatUsdtAmount } from '../../lib/format';
import { StatusBadge } from '../../components/StatusBadge';
import { BrandMark } from '../../components/layout/UserLayout';

const SLIDES = [
  {
    title: 'USDT Deposits',
    subtitle: 'TRC20, BEP20 & ERC20 reviewed in ~2 hours',
    image: '/images/hero-deposit.jpg',
    cta: '/deposit',
    ctaLabel: 'Deposit now',
  },
  {
    title: 'Bank & UPI Payouts',
    subtitle: 'Direct INR transfers at live platform rate',
    image: '/images/hero-payouts.jpg',
    cta: '/withdraw',
    ctaLabel: 'Withdraw INR',
  },
  {
    title: 'Gift Card Store',
    subtitle: 'Zepto, Blinkit, Instamart, Zomato & more',
    image: '/images/hero-gifts.jpg',
    cta: '/gift-cards',
    ctaLabel: 'Browse cards',
  },
];

export const HomePage: React.FC = () => {
  const { wallet, refreshWallet } = useAuth();
  const [slideIdx, setSlideIdx] = useState(0);
  const [pendingDeposits, setPendingDeposits] = useState<DepositRecord[]>([]);
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setSlideIdx((i) => (i + 1) % SLIDES.length), 5000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  useEffect(() => {
    void refreshWallet();
    api
      .get<{ deposits: DepositRecord[] }>('/api/deposits')
      .then((res) => {
        setPendingDeposits(
          res.deposits.filter((d) =>
            ['pending_review', 'under_verification', 'requires_attention'].includes(d.status),
          ),
        );
      })
      .catch(() => setPendingDeposits([]));
  }, [refreshWallet]);

  const slide = SLIDES[slideIdx];
  const rate = wallet?.rate.usdToInr ?? 140;

  return (
    <div className="space-y-3.5 sm:space-y-4 pb-4 animate-fade-up">
      {/* Mobile compact header */}
      <div className="flex lg:hidden items-center justify-between px-0.5 pt-0.5">
        <BrandMark />
        <Link
          to="/history"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#EAECEF] text-xs font-semibold text-[#374151]"
        >
          <History className="w-3.5 h-3.5" />
          History
        </Link>
      </div>

      {/* 1. Hero Carousel with real studio artwork */}
      <div className="relative rounded-md overflow-hidden h-[156px] sm:h-[188px] shadow-none bg-[#161026]">
        {SLIDES.map((s, idx) => (
          <img
            key={s.image}
            src={s.image}
            alt={s.title}
            className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-700 ${
              idx === slideIdx ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          />
        ))}
        <div className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/35 to-transparent" />

        <div className="relative z-10 h-full px-5 sm:px-7 py-5 sm:py-7 flex flex-col justify-between">
          <div className="max-w-[65%] sm:max-w-sm">
            <h2 className="text-[22px] sm:text-[28px] font-extrabold text-white tracking-[-0.02em] leading-tight">
              {slide.title}
            </h2>
            <p className="text-xs sm:text-sm text-white/85 mt-1.5 leading-snug">{slide.subtitle}</p>
          </div>

          <div className="flex items-center justify-between">
            <Link
              to={slide.cta}
              className="inline-flex items-center gap-1 px-4 py-1.5 rounded-full bg-white text-[#111827] text-xs font-bold hover:bg-gray-100 transition shadow-none"
            >
              {slide.ctaLabel}
              <ChevronRight className="w-3.5 h-3.5" />
            </Link>

            <div className="flex items-center gap-1.5">
              {SLIDES.map((_, i) => (
                <button
                  key={i}
                  aria-label={`Slide ${i + 1}`}
                  onClick={() => setSlideIdx(i)}
                  className={`h-1.5 rounded-full transition-all ${
                    i === slideIdx ? 'w-5 bg-white' : 'w-1.5 bg-white/50'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 2. USDT Top-up Banner with studio product image */}
      <Link
        to="/deposit"
        className="relative block rounded-md overflow-hidden h-[112px] sm:h-[126px] border border-emerald-100 shadow-none hover:shadow-none transition"
      >
        <img
          src="/images/usdt-topup.jpg"
          alt="USDT Top-up"
          className="absolute inset-0 w-full h-full object-cover object-right"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#EEFCF5] via-[#EEFCF5]/92 to-transparent" />
        <div className="relative z-10 h-full px-5 sm:px-6 flex flex-col justify-center">
          <div className="text-[20px] sm:text-[23px] font-extrabold text-[#00A876] tracking-tight leading-none">
            USDT Top-up
          </div>
          <div className="text-xs font-semibold text-[#111827]/75 mt-1">
            Safe · Fast · Convenient
          </div>
          <div className="mt-2.5">
            <span className="inline-flex items-center gap-1 px-3.5 py-1 rounded-full bg-[#00B884] text-white text-xs font-bold shadow-none">
              Top up <ChevronRight className="w-3.5 h-3.5" />
            </span>
          </div>
        </div>
      </Link>

      {/* 3. Live Conversion Rate Strip (clean, matches reference promo strip) */}
      <div className="rounded-md px-4 sm:px-5 py-3 flex items-center justify-between gap-3 border border-[#C5DAF2] bg-gradient-to-r from-[#F8FAFC] to-[#E8F0FA]">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src="/images/rate-coins.jpg"
            alt="Exchange rate"
            className="w-11 h-11 rounded-xl object-cover shrink-0 border border-white shadow-none"
          />
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-[#0044AA]">Current Rate</div>
            <div className="text-[15px] sm:text-base font-extrabold text-[#003366] tabular-nums truncate">
              1 USD = ₹{rate.toFixed(2)}{' '}
              <span className="hidden sm:inline text-xs font-medium text-[#4B5563]">
                · $30 = ₹{formatInrAmount(30 * rate)}
              </span>
            </div>
          </div>
        </div>
        <Link
          to="/withdraw"
          className="px-4 py-1.5 rounded-full bg-[#0044AA] hover:bg-[#003388] text-white text-xs font-bold transition whitespace-nowrap shrink-0"
        >
          Withdraw
        </Link>
      </div>

      {/* 4. Active 2-Hour Deposit Review Live Card */}
      {pendingDeposits.length > 0 && (
        <div className="ref-card p-4 border-l-4 border-l-amber-500">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-[#111827]">
              <Clock className="w-4 h-4 text-amber-600" />
              Pending review ({pendingDeposits.length})
            </div>
            <Link to="/deposit" className="text-xs font-semibold text-[#003366] hover:underline">
              View all &gt;
            </Link>
          </div>
          <div className="space-y-2">
            {pendingDeposits.slice(0, 2).map((dep) => {
              const cd = formatCountdown(dep.reviewDeadlineAt, nowMs);
              return (
                <div key={dep.id} className="rounded-xl bg-[#F6F7FA] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold tabular-nums text-[#111827]">
                        {formatUsdtAmount(dep.amountUsdt)} USDT
                      </span>
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-white border border-[#D9DFE6] text-[#003366]">
                        {dep.network}
                      </span>
                      <StatusBadge status={dep.status} />
                    </div>
                    <div className="text-[11px] text-[#6B7280] font-mono mt-0.5">
                      {dep.referenceCode} · {dep.txid.slice(0, 14)}…
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] font-medium text-[#6B7280]">Est. review timer</div>
                    <div className={`text-sm font-bold font-mono tabular-nums ${cd.expired ? 'text-rose-600' : 'text-[#003366]'}`}>
                      {cd.label}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 5. Wallet Summary Card (matches reference 2x2 white grid + "More >") */}
      <div className="ref-card p-4 sm:p-5">
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-y-5 gap-x-4 sm:gap-x-6">
          <MetricCell
            icon={<Wallet className="w-3.5 h-3.5 text-[#374151]" />}
            label="Total balance"
            value={wallet ? `${formatUsdtAmount(wallet.totalBalanceUsdt)} USDT` : '—'}
            sub={wallet ? `₹${formatInrAmount(wallet.totalBalanceInr)}` : ''}
          />
          <MetricCell
            icon={<ArrowDownToLine className="w-3.5 h-3.5 text-emerald-600" />}
            label="Available"
            value={wallet ? `${formatUsdtAmount(wallet.availableUsdt)} USDT` : '—'}
            sub={wallet ? `₹${formatInrAmount(wallet.availableInr)}` : ''}
            highlight="text-[#059669]"
          />
          <MetricCell
            icon={<Clock className="w-3.5 h-3.5 text-amber-600" />}
            label="Pending deposits"
            value={wallet ? `${formatUsdtAmount(wallet.pendingDepositUsdt)} USDT` : '—'}
            sub={wallet ? `${wallet.pendingDepositCount} under review` : ''}
          />
          <MetricCell
            icon={<ArrowUpFromLine className="w-3.5 h-3.5 text-[#0044AA]" />}
            label="Pending payouts"
            value={wallet ? `${formatUsdtAmount(wallet.pendingWithdrawalUsdt)} USDT` : '—'}
            sub={wallet ? `${wallet.pendingWithdrawalCount} in progress` : ''}
          />
          <MetricCell
            icon={<TrendingUp className="w-3.5 h-3.5 text-[#374151]" />}
            label="Total deposits"
            value={wallet ? `${formatUsdtAmount(wallet.totalDepositedUsdt)} USDT` : '—'}
            sub={wallet ? `₹${formatInrAmount(wallet.totalDepositedInr)}` : ''}
          />
          <MetricCell
            icon={<Gift className="w-3.5 h-3.5 text-[#003366]" />}
            label="Total withdrawals"
            value={wallet ? `${formatUsdtAmount(wallet.totalWithdrawnUsdt)} USDT` : '—'}
            sub={wallet ? `₹${formatInrAmount(wallet.totalWithdrawnInr)}` : ''}
          />
        </div>

        <div className="mt-5 pt-3 border-t border-[#E2E8F0] text-center">
          <Link
            to="/daily-details"
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#6B7280] hover:text-[#111827] transition"
          >
            More <ChevronRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* 6. Guide Cards with real 3D miniature thumbnails (matches reference "Tutorial" section) */}
      <div>
        <h3 className="text-[17px] font-bold text-[#111827] mb-2.5 px-0.5">Quick guide</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <GuideCard
            title="Deposit USDT"
            desc="Transfer via TRC20, BEP20 or ERC20 and submit your TXID."
            primaryTo="/deposit"
            primaryLabel="Deposit"
            secondaryTo="/daily-details"
            secondaryLabel="Daily report"
            image="/images/thumb-deposit.jpg"
          />
          <GuideCard
            title="Withdraw to Bank"
            desc="Send INR directly to your confirmed bank account or UPI."
            primaryTo="/withdraw"
            primaryLabel="Withdraw"
            secondaryTo="/history"
            secondaryLabel="Records"
            image="/images/thumb-withdraw.jpg"
          />
          <GuideCard
            title="Gift Card Store"
            desc="Redeem Zepto, Blinkit, Instamart, Google Play, Zomato & Swiggy."
            primaryTo="/gift-cards"
            primaryLabel="Open store"
            secondaryTo="/history"
            secondaryLabel="My orders"
            image="/images/thumb-giftcards.jpg"
          />
          <GuideCard
            title="Transaction History"
            desc="Check every deposit review, payout reference, and balance change."
            primaryTo="/history"
            primaryLabel="View history"
            secondaryTo="/profile"
            secondaryLabel="Account"
            image="/images/thumb-history.jpg"
          />
        </div>
      </div>
    </div>
  );
};

const MetricCell: React.FC<{
  icon: React.ReactNode;
  label: string;
  value: string;
  sub?: string;
  highlight?: string;
}> = ({ icon, label, value, sub, highlight = 'text-[#111827]' }) => (
  <div className="min-w-0">
    <div className="flex items-center gap-1.5 text-xs font-medium text-[#6B7280]">
      {icon}
      <span className="truncate">{label}</span>
    </div>
    <div className={`text-[17px] sm:text-[19px] font-bold tabular-nums mt-1 truncate ${highlight}`}>
      {value}
    </div>
    {sub && <div className="text-[11px] text-[#9CA3AF] tabular-nums mt-0.5 truncate">{sub}</div>}
  </div>
);

const GuideCard: React.FC<{
  title: string;
  desc: string;
  primaryTo: string;
  primaryLabel: string;
  secondaryTo: string;
  secondaryLabel: string;
  image: string;
}> = ({ title, desc, primaryTo, primaryLabel, secondaryTo, secondaryLabel, image }) => (
  <div className="ref-card p-4 flex items-center justify-between gap-3">
    <div className="min-w-0 flex-1">
      <div className="text-[15px] font-bold text-[#111827]">{title}</div>
      <p className="text-[12px] text-[#6B7280] mt-0.5 line-clamp-2 leading-snug">{desc}</p>
      <div className="flex flex-wrap items-center gap-2 mt-3">
        <Link
          to={primaryTo}
          className="inline-flex items-center gap-0.5 px-3 py-1 rounded-full bg-[#F1F3F7] hover:bg-[#003366] hover:text-white text-[#374151] text-[11px] font-semibold transition"
        >
          {primaryLabel} <ChevronRight className="w-3 h-3" />
        </Link>
        <Link
          to={secondaryTo}
          className="inline-flex items-center gap-0.5 px-3 py-1 rounded-full bg-[#F1F3F7] hover:bg-gray-200 text-[#6B7280] text-[11px] font-semibold transition"
        >
          {secondaryLabel} <ChevronRight className="w-3 h-3" />
        </Link>
      </div>
    </div>
    <img
      src={image}
      alt={title}
      className="w-[72px] h-[72px] rounded-md object-cover shrink-0 bg-[#F4F5F8] border border-[#D9DFE6]"
    />
  </div>
);
