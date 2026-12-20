import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { LoadingOverlay } from './components/ui/LoadingOverlay';
import { UserLayout } from './components/layout/UserLayout';
import { AdminLayout } from './components/layout/AdminLayout';

// Auth pages
import { LoginPage } from './pages/auth/LoginPage';
import { RegisterPage } from './pages/auth/RegisterPage';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/auth/ResetPasswordPage';
import { TermsPage } from './pages/legal/TermsPage';
import { PrivacyPolicyPage } from './pages/legal/PrivacyPolicyPage';

// User pages
import { HomePage } from './pages/user/HomePage';
import { DailyDetailsPage } from './pages/user/DailyDetailsPage';
import { DepositPage } from './pages/user/DepositPage';
import { WithdrawPage } from './pages/user/WithdrawPage';
import { GiftCardsPage } from './pages/user/GiftCardsPage';
import { HistoryPage } from './pages/user/HistoryPage';
import { ProfilePage } from './pages/user/ProfilePage';
import { SupportPage } from './pages/user/SupportPage';

// Admin pages (direct link access only: /admin/login)
import { AdminLoginPage } from './pages/admin/AdminLoginPage';
import { AdminOverviewPage } from './pages/admin/AdminOverviewPage';
import { AdminDepositsPage } from './pages/admin/AdminDepositsPage';
import { AdminWithdrawalsPage } from './pages/admin/AdminWithdrawalsPage';
import { AdminGiftCardsPage } from './pages/admin/AdminGiftCardsPage';
import { AdminUsersPage } from './pages/admin/AdminUsersPage';
import { AdminSupportPage } from './pages/admin/AdminSupportPage';
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage';
import { AdminLogsPage } from './pages/admin/AdminLogsPage';

const RequireUser: React.FC<{ children: React.ReactNode; fullBleed?: boolean }> = ({
  children,
  fullBleed = false,
}) => {
  const { user, userLoading } = useAuth();
  if (userLoading) return <LoadingOverlay visible label="Loading..." />;
  if (!user) return <Navigate to="/login" replace />;
  return <UserLayout fullBleed={fullBleed}>{children}</UserLayout>;
};

const RequireAdmin: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { admin, adminLoading } = useAuth();
  if (adminLoading) return <LoadingOverlay visible label="Loading..." />;
  if (!admin) return <Navigate to="/admin/login" replace />;
  return <AdminLayout>{children}</AdminLayout>;
};

export const App: React.FC = () => (
  <BrowserRouter>
    <ToastProvider>
      <AuthProvider>
        <Routes>
          {/* Public User Auth & Legal Routes */}
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/privacy" element={<PrivacyPolicyPage />} />

          {/* Protected User Routes */}
          <Route path="/" element={<RequireUser><HomePage /></RequireUser>} />
          <Route path="/daily-details" element={<RequireUser><DailyDetailsPage /></RequireUser>} />
          <Route path="/deposit" element={<RequireUser fullBleed><DepositPage /></RequireUser>} />
          <Route path="/withdraw" element={<RequireUser><WithdrawPage /></RequireUser>} />
          <Route path="/gift-cards" element={<RequireUser fullBleed><GiftCardsPage /></RequireUser>} />
          <Route path="/history" element={<RequireUser><HistoryPage /></RequireUser>} />
          <Route path="/profile" element={<RequireUser><ProfilePage /></RequireUser>} />
          <Route path="/support" element={<RequireUser><SupportPage /></RequireUser>} />

          {/* Admin Console (accessible via direct URL only) */}
          <Route path="/admin/login" element={<AdminLoginPage />} />
          <Route path="/admin" element={<RequireAdmin><AdminOverviewPage /></RequireAdmin>} />
          <Route path="/admin/deposits" element={<RequireAdmin><AdminDepositsPage /></RequireAdmin>} />
          <Route path="/admin/withdrawals" element={<RequireAdmin><AdminWithdrawalsPage /></RequireAdmin>} />
          <Route path="/admin/gift-cards" element={<RequireAdmin><AdminGiftCardsPage /></RequireAdmin>} />
          <Route path="/admin/users" element={<RequireAdmin><AdminUsersPage /></RequireAdmin>} />
          <Route path="/admin/support" element={<RequireAdmin><AdminSupportPage /></RequireAdmin>} />
          <Route path="/admin/settings" element={<RequireAdmin><AdminSettingsPage /></RequireAdmin>} />
          <Route path="/admin/logs" element={<RequireAdmin><AdminLogsPage /></RequireAdmin>} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </ToastProvider>
  </BrowserRouter>
);

export default App;
