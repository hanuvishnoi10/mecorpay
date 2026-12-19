import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import type { AdminUser } from '../../lib/types';

export const AdminLoginPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const { setAdmin } = useAuth();
  const { success } = useToast();
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setLoading(true);
    try {
      const data = await api.post<{ admin: AdminUser }>('/api/admin/auth/login', { email, password });
      setAdmin(data.admin);
      success(`Signed in as ${data.admin.full_name}`);
      navigate('/admin');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Invalid admin credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#ECEFF3] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm bg-white border border-[#CBD5E1] rounded-md shadow-xs overflow-hidden">
        <div className="bg-[#1B2A3B] px-6 py-4 text-white border-b border-[#0F172A]">
          <h1 className="text-base font-bold">MecorPay Admin Panel</h1>
          <p className="text-[11.5px] text-slate-300 mt-0.5">Backoffice Sign In</p>
        </div>

        <div className="p-6">
          {errorMsg && (
            <div className="mb-4 rounded bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 text-xs text-[#991B1B]">
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Admin ID / Email</label>
              <input
                type="text"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="hanu@mecorpay"
                className="w-full h-10 px-3 rounded border border-[#CBD5E1] text-sm focus:outline-none focus:border-[#1967D2] focus:ring-2 focus:ring-[#1967D2]/15"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Password</label>
              <input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="w-full h-10 px-3 rounded border border-[#CBD5E1] text-sm focus:outline-none focus:border-[#1967D2] focus:ring-2 focus:ring-[#1967D2]/15"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-10 rounded bg-[#1B2A3B] hover:bg-[#0F3D6E] disabled:opacity-60 text-white text-sm font-semibold transition"
            >
              {loading ? 'Signing in...' : 'Sign In'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
