import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { BrandMark } from '../../components/layout/UserLayout';
import type { User } from '../../lib/types';

export const RegisterPage: React.FC = () => {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const { setUser, refreshWallet } = useAuth();
  const { success } = useToast();
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setLoading(true);
    try {
      const data = await api.post<{ user: User }>('/api/auth/register', {
        fullName,
        email,
        phone,
        password,
      });
      setUser(data.user);
      await refreshWallet();
      success('Account created successfully.');
      navigate('/');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to create account.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F2F4F7] flex flex-col">
      <header className="bg-[#0F3D6E] text-white h-14 px-4 sm:px-6 flex items-center border-b border-[#0A2C50]">
        <div className="max-w-5xl w-full mx-auto flex items-center justify-between">
          <BrandMark dark />
          <Link to="/login" className="text-xs font-medium text-blue-100 hover:text-white underline underline-offset-4">
            Sign In
          </Link>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md bg-white border border-[#D9DFE6] rounded-md shadow-xs p-6 sm:p-8">
          <h1 className="text-xl font-bold text-[#0F3D6E]">Create Account</h1>
          <p className="text-xs text-[#64748B] mt-1">Register to deposit USDT and withdraw via bank or gift cards.</p>

          {errorMsg && (
            <div className="mt-4 rounded bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 text-xs text-[#991B1B]">
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Full Name <span className="text-red-600">*</span></label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Enter full name"
                className="w-full h-10 px-3 rounded border border-[#CBD5E1] text-sm focus:outline-none focus:border-[#1967D2] focus:ring-2 focus:ring-[#1967D2]/15"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Email Address <span className="text-red-600">*</span></label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter email address"
                className="w-full h-10 px-3 rounded border border-[#CBD5E1] text-sm focus:outline-none focus:border-[#1967D2] focus:ring-2 focus:ring-[#1967D2]/15"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Phone Number <span className="text-[#94A3B8] font-normal">(optional)</span></label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. 9876543210"
                className="w-full h-10 px-3 rounded border border-[#CBD5E1] text-sm focus:outline-none focus:border-[#1967D2] focus:ring-2 focus:ring-[#1967D2]/15"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Password <span className="text-red-600">*</span></label>
              <div className="relative">
                <input
                  type={showPw ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min. 8 chars with letter & number"
                  className="w-full h-10 pl-3 pr-9 rounded border border-[#CBD5E1] text-sm focus:outline-none focus:border-[#1967D2] focus:ring-2 focus:ring-[#1967D2]/15"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B]"
                >
                  {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-10 mt-1 rounded bg-[#0F3D6E] hover:bg-[#164E87] disabled:opacity-60 text-white text-sm font-semibold transition"
            >
              {loading ? 'Registering...' : 'Create Account'}
            </button>
          </form>

          <div className="mt-5 pt-4 border-t border-[#E2E8F0] text-center text-xs text-[#475569]">
            Already registered?{' '}
            <Link to="/login" className="font-semibold text-[#1967D2] hover:underline">
              Sign in here
            </Link>
          </div>
        </div>
      </main>

      <footer className="bg-white border-t border-[#D9DFE6] py-3 text-center text-xs text-[#64748B]">
        © {new Date().getFullYear()} MecorPay. All rights reserved.
      </footer>
    </div>
  );
};
