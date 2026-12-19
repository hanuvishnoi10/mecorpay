import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import { BrandMark } from '../../components/layout/UserLayout';

export const ResetPasswordPage: React.FC = () => {
  const [params] = useSearchParams();
  const [email, setEmail] = useState(params.get('email') || '');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const { success } = useToast();
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setLoading(true);
    try {
      const data = await api.post<{ message: string }>('/api/auth/reset-password', {
        email,
        code,
        newPassword,
      });
      success(data.message);
      navigate('/login');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to reset password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F8FA] flex flex-col justify-center px-5 py-10">
      <div className="w-full max-w-[390px] mx-auto">
        <div className="mb-8">
          <BrandMark />
        </div>
        <Link to="/forgot-password" className="inline-flex items-center gap-1 text-xs font-medium text-[#6B7280] mb-4 hover:text-[#111827]">
          <ChevronLeft className="w-4 h-4" /> Back
        </Link>
        <div className="bg-white rounded-md border border-[#EAECEF] p-6 sm:p-7 shadow-none">
          <h1 className="text-[22px] font-bold text-[#111827] tracking-tight">Reset password</h1>
          <p className="text-[13px] text-[#6B7280] mt-1 mb-5">Enter the 6-digit code from your email and pick a new password.</p>
          {errorMsg && (
            <div className="mb-4 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
              {errorMsg}
            </div>
          )}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-[13px] font-medium text-[#374151] mb-1.5">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl bg-white border border-[#D1D5DB] text-sm focus:outline-none focus:border-[#003366]"
              />
            </div>
            <div>
              <label className="block text-[13px] font-medium text-[#374151] mb-1.5">6-digit code</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                placeholder="000000"
                className="w-full h-11 px-3.5 rounded-xl bg-white border border-[#D1D5DB] text-sm tracking-[0.22em] font-mono focus:outline-none focus:border-[#003366]"
              />
            </div>
            <div>
              <label className="block text-[13px] font-medium text-[#374151] mb-1.5">New password</label>
              <input
                type="password"
                minLength={8}
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="w-full h-11 px-3.5 rounded-xl bg-white border border-[#D1D5DB] text-sm focus:outline-none focus:border-[#003366]"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 rounded-xl bg-[#003366] hover:bg-[#002244] disabled:opacity-60 text-white text-sm font-semibold transition"
            >
              {loading ? 'Updating…' : 'Update password'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
