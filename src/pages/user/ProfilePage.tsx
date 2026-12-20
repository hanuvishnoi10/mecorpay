import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowDownToLine,
  ChevronRight,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  Gift,
  Headphones,
  History,
  Lock,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api, ApiError } from '../../lib/api';
import { copyToClipboard, formatInrAmount, formatUsdtAmount } from '../../lib/format';
import { Modal } from '../../components/ui/Modal';

/** Matches the reference video's Mine / Profile screen (00:26–00:29). */
export const ProfilePage: React.FC = () => {
  const { user, wallet, logoutUser, refreshUser } = useAuth();
  const { success, error } = useToast();
  const navigate = useNavigate();
  const [revealIdentity, setRevealIdentity] = useState(false);
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPw, setSavingPw] = useState(false);

  const maskedEmail = user?.email
    ? revealIdentity
      ? user.email
      : `${user.email.slice(0, 2)}••••@${user.email.split('@')[1]}`
    : '';

  const handleCopyId = async () => {
    if (!user) return;
    if (await copyToClipboard(user.public_id)) {
      success('User ID copied.');
    }
  };

  const handleLogout = async () => {
    await logoutUser();
    success('Logged out.');
    navigate('/login');
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPw(true);
    try {
      const res = await api.post<{ message: string }>('/api/auth/change-password', {
        currentPassword,
        newPassword,
      });
      success(res.message);
      setCurrentPassword('');
      setNewPassword('');
      setPwModalOpen(false);
      await refreshUser();
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Unable to update password.');
    } finally {
      setSavingPw(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-3.5 pb-6 animate-fade-up">
      {/* Identity Header with real generated portrait avatar */}
      <div className="flex items-center gap-3.5 pt-1">
        <img
          src="/images/avatar-user.jpg"
          alt={user?.full_name || 'User'}
          className="w-16 h-16 rounded-full object-cover bg-[#D9DFE6] border-2 border-white shadow-none shrink-0"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-[15px] font-bold text-[#111827] truncate">{maskedEmail}</span>
            <button
              onClick={() => setRevealIdentity((v) => !v)}
              className="text-[#4B5563] hover:text-[#111827] p-1"
              title={revealIdentity ? 'Hide email' : 'Show email'}
            >
              {revealIdentity ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            </button>
          </div>
          <button
            onClick={handleCopyId}
            className="mt-1.5 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#D9DFE6] hover:bg-gray-200 text-xs font-medium text-[#374151] transition"
          >
            <span>ID: {user?.public_id}</span>
            <Copy className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Current Balance Card */}
      <Link
        to="/history"
        className="ref-card px-5 py-4 flex items-center justify-between hover:shadow-none transition"
      >
        <div>
          <div className="text-xs font-medium text-[#6B7280]">Current Balance</div>
          <div className="text-2xl font-bold tabular-nums text-[#111827] mt-0.5">
            {wallet ? `${formatUsdtAmount(wallet.availableUsdt)} USDT` : '0.00 USDT'}
          </div>
          <div className="text-xs text-emerald-700 font-semibold tabular-nums mt-0.5">
            ₹{wallet ? formatInrAmount(wallet.availableInr) : '0.00'}
          </div>
        </div>
        <ChevronRight className="w-5 h-5 text-[#9CA3AF]" />
      </Link>

      {/* Conversion Rate Card with studio art */}
      <div className="ref-blue-glow rounded-md p-5 flex items-center justify-between gap-4 overflow-hidden">
        <div>
          <div className="text-xs font-bold text-[#0044AA]">Live Rate</div>
          <div className="text-[18px] font-extrabold text-[#003366] mt-0.5 tabular-nums">
            1 USD = ₹{wallet?.rate.usdToInrFormatted ?? '140.00'}
          </div>
          <Link
            to="/withdraw"
            className="mt-3 inline-flex items-center gap-1 px-4 py-1.5 rounded-full bg-[#0044AA] hover:bg-[#003388] text-white text-xs font-bold transition"
          >
            Withdraw INR <ChevronRight className="w-3.5 h-3.5" />
          </Link>
        </div>
        <img
          src="/images/rate-coins.jpg"
          alt="Conversion rate"
          className="w-20 h-20 rounded-md object-cover shrink-0 border border-white shadow-none"
        />
      </div>

      {/* Settings Menu List — clean, zero verify email or admin panel links */}
      <div className="ref-card divide-y divide-[#E2E8F0] overflow-hidden">
        <MenuRow to="/deposit" icon={<ArrowDownToLine className="w-[18px] h-[18px]" />} label="Deposit USDT" />
        <MenuRow to="/withdraw" icon={<CreditCard className="w-[18px] h-[18px]" />} label="Bank Accounts & Withdraw" />
        <MenuRow to="/gift-cards" icon={<Gift className="w-[18px] h-[18px]" />} label="Gift Cards" />
        <MenuRow to="/history" icon={<History className="w-[18px] h-[18px]" />} label="Transaction History" />
        <button
          onClick={() => setPwModalOpen(true)}
          className="w-full px-5 py-3.5 flex items-center justify-between hover:bg-[#F9FAFB] transition text-left"
        >
          <span className="flex items-center gap-3 text-sm font-medium text-[#111827]">
            <span className="text-[#4B5563]"><Lock className="w-[18px] h-[18px]" /></span>
            Change Password
          </span>
          <ChevronRight className="w-4 h-4 text-[#9CA3AF]" />
        </button>
        <MenuRow to="/support" icon={<Headphones className="w-[18px] h-[18px]" />} label="Support" />
      </div>

      {/* Full-width Outlined Red Logout Button */}
      <button
        onClick={handleLogout}
        className="w-full h-12 rounded-md bg-white border border-red-300 hover:bg-red-50 text-red-600 text-sm font-semibold transition"
      >
        Logout
      </button>

      <Modal open={pwModalOpen} onClose={() => setPwModalOpen(false)} title="Change Password">
        <form onSubmit={handleChangePassword} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1.5">Current password</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl bg-white border border-[#D1D5DB] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1.5">New password</label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Min. 8 chars with letter & number"
              className="w-full h-11 px-3.5 rounded-xl bg-white border border-[#D1D5DB] text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={savingPw}
            className="w-full h-11 rounded-xl bg-[#003366] text-white text-sm font-semibold disabled:opacity-60"
          >
            {savingPw ? 'Updating…' : 'Update password'}
          </button>
        </form>
      </Modal>
    </div>
  );
};

const MenuRow: React.FC<{
  to: string;
  icon: React.ReactNode;
  label: string;
}> = ({ to, icon, label }) => (
  <Link
    to={to}
    className="px-5 py-3.5 flex items-center justify-between hover:bg-[#F9FAFB] transition"
  >
    <span className="flex items-center gap-3 text-sm font-medium text-[#111827]">
      <span className="text-[#4B5563]">{icon}</span>
      {label}
    </span>
    <ChevronRight className="w-4 h-4 text-[#9CA3AF]" />
  </Link>
);
