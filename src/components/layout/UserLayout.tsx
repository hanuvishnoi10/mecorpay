import React from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Gift,
  History,
  Home,
  LogOut,
  User as UserIcon,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatInrAmount, formatUsdtAmount } from '../../lib/format';
import { useToast } from '../../context/ToastContext';

const NAV_ITEMS = [
  { to: '/', label: 'Home', icon: Home, exact: true },
  { to: '/deposit', label: 'Deposit USDT', icon: ArrowDownToLine },
  { to: '/withdraw', label: 'Withdraw', icon: ArrowUpFromLine },
  { to: '/gift-cards', label: 'Gift Cards', icon: Gift },
  { to: '/history', label: 'Transactions', icon: History },
  { to: '/profile', label: 'Account', icon: UserIcon },
];

const MOBILE_TABS = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/deposit', label: 'Deposit', icon: ArrowDownToLine },
  { to: '/withdraw', label: 'Withdraw', icon: ArrowUpFromLine },
  { to: '/gift-cards', label: 'Gift Cards', icon: Gift },
  { to: '/profile', label: 'Account', icon: UserIcon },
];

export const BrandMark: React.FC<{ dark?: boolean }> = ({ dark = false }) => (
  <span
    className={`inline-flex items-center select-none ${
      dark ? 'bg-white px-2 py-1 rounded border border-white/20' : ''
    }`}
  >
    <img
      src="/images/mecorpay-logo.png"
      alt="MecorPay"
      className="h-7 w-auto object-contain block"
    />
  </span>
);

export const UserLayout: React.FC<{ children: React.ReactNode; fullBleed?: boolean }> = ({
  children,
  fullBleed = false,
}) => {
  const { user, wallet, logoutUser } = useAuth();
  const { success } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const handleLogout = async () => {
    await logoutUser();
    success('Signed out.');
    navigate('/login');
  };

  return (
    <div className="min-h-screen bg-[#F2F4F7] flex flex-col">
      {/* Classic Corporate Top Bar (Crafin-inspired solid navy header) */}
      <header className="sticky top-0 z-40 bg-[#0F3D6E] text-white border-b border-[#0A2C50]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6 min-w-0">
            <Link to="/" className="shrink-0">
              <BrandMark dark />
            </Link>

            <nav className="hidden md:flex items-center gap-1">
              {NAV_ITEMS.map((item) => {
                const active = item.exact
                  ? location.pathname === '/'
                  : location.pathname.startsWith(item.to);
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={`px-3 py-1.5 rounded text-[13px] font-medium whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-[#1967D2] text-white'
                        : 'text-blue-100 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {item.label}
                  </NavLink>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {wallet && (
              <Link
                to="/history"
                className="hidden sm:flex items-center gap-2 px-3 py-1 rounded bg-[#0A2C50] border border-white/15 text-xs tabular-nums"
              >
                <span className="text-blue-200">Balance:</span>
                <span className="font-bold text-white">{formatUsdtAmount(wallet.availableUsdt)} USDT</span>
                <span className="text-emerald-300 font-semibold">(₹{formatInrAmount(wallet.availableInr)})</span>
              </Link>
            )}
            <button
              onClick={handleLogout}
              title="Logout"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-white/25 hover:bg-white/10 text-xs font-medium text-white transition"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>

        {/* Classic white rate ticker bar */}
        {wallet && (
          <div className="bg-white border-b border-[#D9DFE6] text-[#334155]">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 h-8 flex items-center justify-between text-[12px]">
              <span className="truncate">
                Logged in as <strong className="text-[#0F3D6E]">{user?.full_name}</strong>
                <span className="hidden sm:inline text-[#64748B]"> ({user?.public_id})</span>
              </span>
              <span className="font-semibold tabular-nums whitespace-nowrap">
                Exchange Rate: <span className="text-[#15803D]">1 USD = ₹{wallet.rate.usdToInrFormatted}</span>
              </span>
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1 pb-20 md:pb-10 min-w-0">
        {fullBleed ? (
          children
        ) : (
          <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 pt-5">
            {children}
          </div>
        )}
      </main>

      {/* Classic Footer */}
      <footer className="hidden md:block bg-white border-t border-[#D9DFE6] py-4 text-center text-xs text-[#64748B]">
        <div className="max-w-6xl mx-auto px-6 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2.5">
            <span>© {new Date().getFullYear()} MecorPay. All rights reserved.</span>
            <Link to="/terms" className="text-[11px] text-[#64748B] hover:text-[#0F3D6E] underline underline-offset-2">
              Terms &amp; Conditions
            </Link>
            <Link to="/privacy" className="text-[11px] text-[#64748B] hover:text-[#0F3D6E] underline underline-offset-2">
              Privacy Policy
            </Link>
          </span>
          <div className="flex items-center gap-4">
            <Link to="/deposit" className="hover:text-[#0F3D6E]">Deposit USDT</Link>
            <Link to="/withdraw" className="hover:text-[#0F3D6E]">Withdraw</Link>
            <Link to="/gift-cards" className="hover:text-[#0F3D6E]">Gift Cards</Link>
            <Link to="/history" className="hover:text-[#0F3D6E]">History</Link>
          </div>
        </div>
      </footer>

      {/* Mobile Bottom Tab Bar */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 bg-white border-t border-[#CBD5E1] z-40 pb-[env(safe-area-inset-bottom)]">
        <div className="grid grid-cols-5 h-14">
          {MOBILE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active =
              tab.to === '/' ? location.pathname === '/' : location.pathname.startsWith(tab.to);
            return (
              <Link
                key={tab.to}
                to={tab.to}
                className={`flex flex-col items-center justify-center gap-0.5 border-t-2 ${
                  active
                    ? 'border-[#0F3D6E] text-[#0F3D6E] bg-[#F8FAFC]'
                    : 'border-transparent text-[#64748B]'
                }`}
              >
                <Icon className="w-[18px] h-[18px]" />
                <span className={`text-[10.5px] leading-tight ${active ? 'font-bold' : 'font-medium'}`}>
                  {tab.label}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
