import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { BrandMark } from '../../components/layout/UserLayout';
import type { User } from '../../lib/types';

export const LoginPage: React.FC = () => {
  const [email, setEmail] = useState('');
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
      const data = await api.post<{ user: User }>('/api/auth/login', { email, password });
      setUser(data.user);
      await refreshWallet();
      success(`Welcome back, ${data.user.full_name.split(' ')[0]}`);
      navigate('/');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Invalid email or password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F2F4F7] flex flex-col">
      {/* Classic solid top bar */}
      <header className="bg-[#0F3D6E] text-white h-14 px-4 sm:px-6 flex items-center justify-between border-b border-[#0A2C50]">
        <div className="max-w-5xl w-full mx-auto flex items-center justify-between">
          <BrandMark dark />
          <Link to="/register" className="text-xs font-medium text-blue-100 hover:text-white underline underline-offset-4">
            Create an Account
          </Link>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-4xl bg-white border border-[#D9DFE6] rounded-md shadow-xs overflow-hidden grid grid-cols-1 md:grid-cols-12">
          {/* Left classic info panel */}
          <div className="md:col-span-5 bg-[#F8FAFC] border-b md:border-b-0 md:border-r border-[#D9DFE6] p-6 sm:p-8 flex flex-col justify-between">
            <div>
              <h2 className="text-lg font-bold text-[#0F3D6E]">USDT &amp; Gift Card Portal</h2>
              <p className="text-[13px] text-[#475569] mt-2 leading-relaxed">
                Deposit USDT via TRC20, BEP20, or ERC20 and withdraw in INR to your bank account or popular gift cards.
              </p>
              <ul className="mt-5 space-y-2 text-[12.5px] text-[#334155]">
                <li className="flex items-start gap-2"><span className="text-[#15803D] font-bold">✓</span> Manual deposit verification (~2 hours)</li>
                <li className="flex items-start gap-2"><span className="text-[#15803D] font-bold">✓</span> Direct Bank Transfer &amp; UPI payouts</li>
                <li className="flex items-start gap-2"><span className="text-[#15803D] font-bold">✓</span> Zepto, Blinkit, Google Play &amp; more</li>
              </ul>
            </div>
            <div className="mt-6 pt-4 border-t border-[#E2E8F0] text-[11.5px] text-[#64748B]">
              Keep your password confidential. Do not share login details with anyone.
            </div>
          </div>

          {/* Right classic login form */}
          <div className="md:col-span-7 p-6 sm:p-9">
            <h1 className="text-xl font-bold text-[#0F3D6E]">Member Sign In</h1>
            <p className="text-xs text-[#64748B] mt-1">Sign in using your registered email and password.</p>

            {errorMsg && (
              <div className="mt-4 rounded bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 text-xs text-[#991B1B]">
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label htmlFor="login-email" className="block text-xs font-semibold text-[#334155] mb-1">
                  Email Address
                </label>
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your email"
                  className="w-full h-10 px-3 rounded border border-[#CBD5E1] bg-white text-sm text-[#1F2937] focus:outline-none focus:border-[#1967D2] focus:ring-2 focus:ring-[#1967D2]/15"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="login-password" className="text-xs font-semibold text-[#334155]">
                    Password
                  </label>
                  <Link to="/forgot-password" className="text-xs text-[#1967D2] hover:underline">
                    Forgot Password?
                  </Link>
                </div>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPw ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full h-10 pl-3 pr-9 rounded border border-[#CBD5E1] bg-white text-sm text-[#1F2937] focus:outline-none focus:border-[#1967D2] focus:ring-2 focus:ring-[#1967D2]/15"
                  />
                  <button
                    type="button"
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPw((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#1F2937]"
                  >
                    {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-10 rounded bg-[#0F3D6E] hover:bg-[#164E87] disabled:opacity-60 text-white text-sm font-semibold transition"
              >
                {loading ? 'Signing in...' : 'Sign In'}
              </button>
            </form>

            <div className="mt-5 pt-4 border-t border-[#E2E8F0] text-center text-xs text-[#475569]">
              Don&apos;t have an account?{' '}
              <Link to="/register" className="font-semibold text-[#1967D2] hover:underline">
                Register here
              </Link>
            </div>
          </div>
        </div>
      </main>

      <footer className="bg-white border-t border-[#D9DFE6] py-3 text-center text-xs text-[#64748B]">
        © {new Date().getFullYear()} MecorPay. All rights reserved.
      </footer>
    </div>
  );
};
