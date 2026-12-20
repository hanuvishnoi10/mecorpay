import React, { useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  FileText,
  Gift,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';

const ADMIN_NAV = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, exact: true },
  { to: '/admin/deposits', label: 'Deposits (2h Review)', icon: ArrowDownToLine },
  { to: '/admin/withdrawals', label: 'Withdrawals', icon: ArrowUpFromLine },
  { to: '/admin/gift-cards', label: 'Gift Cards & Stock', icon: Gift },
  { to: '/admin/users', label: 'Users', icon: Users },
  { to: '/admin/support', label: 'Support Chat', icon: MessageSquare },
  { to: '/admin/settings', label: 'Platform Settings', icon: Settings },
  { to: '/admin/logs', label: 'Audit & Email Logs', icon: FileText },
];

export const AdminLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { admin, logoutAdmin } = useAuth();
  const { success } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = async () => {
    await logoutAdmin();
    success('Signed out of admin.');
    navigate('/admin/login');
  };

  const navContent = (
    <div className="flex flex-col h-full bg-[#1B2A3B] text-[#E2E8F0] border-r border-[#121D2A]">
      <div className="px-4 h-14 border-b border-white/10 flex items-center justify-between bg-[#14202E]">
        <Link to="/admin" className="flex items-center gap-2" onClick={() => setMobileOpen(false)}>
          <span className="bg-white px-1.5 py-0.5 rounded inline-flex items-center">
            <img src="/images/mecorpay-logo.png" alt="MecorPay" className="h-5 w-auto object-contain" />
          </span>
          <span className="text-[12px] font-semibold text-slate-300 tracking-tight">Admin</span>
        </Link>
        <button className="lg:hidden p-1 text-slate-300 hover:text-white" onClick={() => setMobileOpen(false)}>
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="px-4 py-3 border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
        Navigation
      </div>

      <nav className="flex-1 py-2 overflow-y-auto">
        {ADMIN_NAV.map((item) => {
          const Icon = item.icon;
          const active = item.exact
            ? location.pathname === item.to
            : location.pathname.startsWith(item.to);
          return (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-2.5 px-4 py-2.5 text-[13px] font-medium border-l-[3px] transition-colors ${
                active
                  ? 'bg-[#24374D] text-white border-[#3B82F6] font-semibold'
                  : 'border-transparent text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="p-3 border-t border-white/10 bg-[#14202E] space-y-2">
        <div className="text-xs px-1">
          <div className="font-semibold text-white truncate">{admin?.full_name}</div>
          <div className="text-[11px] text-slate-400 truncate">{admin?.email}</div>
        </div>
        <button
          onClick={handleLogout}
          className="w-full h-8 rounded border border-white/20 hover:bg-red-700 hover:border-red-700 text-xs font-medium text-white flex items-center justify-center gap-1.5 transition"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#ECEFF3] flex">
      <aside className="hidden lg:block lg:w-60 lg:fixed lg:inset-y-0 z-30">{navContent}</aside>

      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <div className="relative w-60 max-w-[82vw] h-full shadow-xl">{navContent}</div>
        </div>
      )}

      <div className="flex-1 lg:pl-60 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 h-14 bg-white border-b border-[#CBD5E1] px-4 sm:px-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={() => setMobileOpen(true)} className="lg:hidden p-1.5 rounded border border-[#CBD5E1] text-[#334155]">
              <Menu className="w-4 h-4" />
            </button>
            <span className="text-sm font-bold text-[#1B2A3B]">MecorPay Backoffice</span>
          </div>
          <div className="flex items-center gap-3 text-xs text-[#475569]">
            <span className="hidden sm:inline">{admin?.email}</span>
            <Link to="/" className="px-2.5 py-1 rounded border border-[#CBD5E1] hover:bg-[#F1F5F9] text-[#0F3D6E] font-medium">
              View Site
            </Link>
            <button onClick={handleLogout} className="px-2.5 py-1 rounded bg-[#DC2626] hover:bg-[#B91C1C] text-white font-medium">
              Logout
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-5">
          {children}
        </main>
      </div>
    </div>
  );
};
