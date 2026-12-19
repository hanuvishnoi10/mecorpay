import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { AdminUser, User, WalletSummary } from '../lib/types';

interface AuthContextValue {
  user: User | null;
  admin: AdminUser | null;
  wallet: WalletSummary | null;
  userLoading: boolean;
  adminLoading: boolean;
  refreshUser: () => Promise<void>;
  refreshWallet: () => Promise<void>;
  refreshAdmin: () => Promise<void>;
  logoutUser: () => Promise<void>;
  logoutAdmin: () => Promise<void>;
  setUser: (u: User | null) => void;
  setAdmin: (a: AdminUser | null) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [wallet, setWallet] = useState<WalletSummary | null>(null);
  const [userLoading, setUserLoading] = useState(true);
  const [adminLoading, setAdminLoading] = useState(true);

  const refreshWallet = useCallback(async () => {
    try {
      const data = await api.get<WalletSummary>('/api/wallet/summary');
      setWallet(data);
    } catch {
      setWallet(null);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const data = await api.get<{ user: User }>('/api/auth/me');
      setUser(data.user);
      await refreshWallet();
    } catch {
      setUser(null);
      setWallet(null);
    } finally {
      setUserLoading(false);
    }
  }, [refreshWallet]);

  const refreshAdmin = useCallback(async () => {
    try {
      const data = await api.get<{ admin: AdminUser }>('/api/admin/auth/me');
      setAdmin(data.admin);
    } catch {
      setAdmin(null);
    } finally {
      setAdminLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
    void refreshAdmin();
  }, [refreshUser, refreshAdmin]);

  const logoutUser = useCallback(async () => {
    await api.post('/api/auth/logout');
    setUser(null);
    setWallet(null);
  }, []);

  const logoutAdmin = useCallback(async () => {
    await api.post('/api/admin/auth/logout');
    setAdmin(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        admin,
        wallet,
        userLoading,
        adminLoading,
        refreshUser,
        refreshWallet,
        refreshAdmin,
        logoutUser,
        logoutAdmin,
        setUser,
        setAdmin,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
