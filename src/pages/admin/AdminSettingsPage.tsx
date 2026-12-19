import React, { useEffect, useState } from 'react';
import { DatabaseBackup, Mail, Save } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useToast } from '../../context/ToastContext';

export const AdminSettingsPage: React.FC = () => {
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [smtpPass, setSmtpPass] = useState('');
  const [hasSmtpPass, setHasSmtpPass] = useState(false);
  const [testEmailTo, setTestEmailTo] = useState('');
  const [saving, setSaving] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const { success, error } = useToast();

  useEffect(() => {
    api
      .get<{ settings: Record<string, string>; hasSmtpPass: boolean }>('/api/admin/settings')
      .then((res) => {
        setSettings(res.settings);
        setHasSmtpPass(res.hasSmtpPass);
      })
      .catch(() => error('Failed to load settings.'));
  }, []);

  const updateField = (key: string, val: string) => {
    setSettings((prev) => ({ ...prev, [key]: val }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = { ...settings, ...(smtpPass ? { smtp_pass: smtpPass } : {}) };
      const res = await api.patch<{ message: string }>('/api/admin/settings', payload);
      success(res.message);
      setSmtpPass('');
      if (smtpPass) setHasSmtpPass(true);
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleTestEmail = async () => {
    setTestingEmail(true);
    try {
      const res = await api.post<{ message: string }>('/api/admin/settings/test-email', { to: testEmailTo });
      success(res.message);
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'SMTP test failed.');
    } finally {
      setTestingEmail(false);
    }
  };

  const handleBackup = async () => {
    setBackingUp(true);
    try {
      const res = await api.post<{ message: string; filename: string }>('/api/admin/backup');
      success(`${res.message} (${res.filename})`);
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Backup failed.');
    } finally {
      setBackingUp(false);
    }
  };

  return (
    <div className="space-y-5 animate-fade-up max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#111827]">Platform Settings</h1>
          <p className="text-xs text-[#6B7280] mt-0.5">Configure USDT wallet addresses, USD→INR rate, withdrawal fees, limits &amp; SMTP email.</p>
        </div>
        <button
          onClick={handleBackup}
          disabled={backingUp}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-white border border-[#D9DFE6] text-xs font-bold text-[#003366] hover:bg-gray-50"
        >
          <DatabaseBackup className="w-4 h-4" />
          {backingUp ? 'Creating Snapshot...' : 'Backup Database'}
        </button>
      </div>

      <form onSubmit={handleSave} className="space-y-4">
        {/* Wallet Addresses */}
        <section className="ref-card p-5 space-y-3.5">
          <h2 className="text-sm font-extrabold text-[#111827]">USDT Deposit Wallet Addresses</h2>
          <Field label="TRC20 (TRON) Deposit Address" value={settings.usdt_trc20_address || ''} onChange={(v) => updateField('usdt_trc20_address', v)} mono />
          <Field label="BEP20 (BNB Smart Chain) Deposit Address" value={settings.usdt_bep20_address || ''} onChange={(v) => updateField('usdt_bep20_address', v)} mono />
          <Field label="ERC20 (Ethereum) Deposit Address" value={settings.usdt_erc20_address || ''} onChange={(v) => updateField('usdt_erc20_address', v)} mono />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Min Deposit TRC20 (USDT)" value={settings.min_deposit_trc20_usdt || ''} onChange={(v) => updateField('min_deposit_trc20_usdt', v)} />
            <Field label="Min Deposit BEP20 (USDT)" value={settings.min_deposit_bep20_usdt || ''} onChange={(v) => updateField('min_deposit_bep20_usdt', v)} />
            <Field label="Min Deposit ERC20 (USDT)" value={settings.min_deposit_erc20_usdt || ''} onChange={(v) => updateField('min_deposit_erc20_usdt', v)} />
          </div>
        </section>

        {/* INR Deposit Settings */}
        <section className="ref-card p-5 space-y-3.5">
          <h2 className="text-sm font-extrabold text-[#111827]">INR Deposit Details (UPI &amp; Bank)</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="UPI ID for INR Deposits" value={settings.inr_upi_id || ''} onChange={(v) => updateField('inr_upi_id', v)} mono />
            <Field label="UPI Payee Name" value={settings.inr_upi_name || ''} onChange={(v) => updateField('inr_upi_name', v)} />
            <Field label="Min INR Deposit (₹)" value={settings.min_deposit_inr || ''} onChange={(v) => updateField('min_deposit_inr', v)} />
            <Field label="Bank Account Holder" value={settings.inr_bank_holder || ''} onChange={(v) => updateField('inr_bank_holder', v)} />
            <Field label="Bank Name" value={settings.inr_bank_name || ''} onChange={(v) => updateField('inr_bank_name', v)} />
            <Field label="Bank Account Number" value={settings.inr_bank_account || ''} onChange={(v) => updateField('inr_bank_account', v)} mono />
            <Field label="Bank IFSC Code" value={settings.inr_bank_ifsc || ''} onChange={(v) => updateField('inr_bank_ifsc', v.toUpperCase())} mono />
          </div>
        </section>

        {/* Conversion Rate & Limits */}
        <section className="ref-card p-5 space-y-3.5">
          <h2 className="text-sm font-extrabold text-[#111827]">Conversion Rate, Fees &amp; Limits</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="USD / USDT → INR Rate (₹)" value={settings.usd_inr_rate || ''} onChange={(v) => updateField('usd_inr_rate', v)} />
            <Field label="Bank/UPI Fee (bps, 100 = 1%)" value={settings.bank_withdrawal_fee_bps || ''} onChange={(v) => updateField('bank_withdrawal_fee_bps', v)} />
            <Field label="Default Gift Card Fee (bps)" value={settings.gift_card_fee_bps || ''} onChange={(v) => updateField('gift_card_fee_bps', v)} />
            <Field label="Min Withdrawal (USDT)" value={settings.min_withdrawal_usdt || ''} onChange={(v) => updateField('min_withdrawal_usdt', v)} />
            <Field label="Max Withdrawal (USDT)" value={settings.max_withdrawal_usdt || ''} onChange={(v) => updateField('max_withdrawal_usdt', v)} />
            <Field label="Review Window (minutes)" value={settings.review_window_minutes || ''} onChange={(v) => updateField('review_window_minutes', v)} />
          </div>
        </section>

        {/* SMTP Email Settings */}
        <section className="ref-card p-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-[#111827]">SMTP Email Integration</h2>
            <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded ${hasSmtpPass ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
              {hasSmtpPass ? 'SMTP password stored' : 'No SMTP password set'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="SMTP Host" value={settings.smtp_host || ''} onChange={(v) => updateField('smtp_host', v)} />
            <Field label="SMTP Port" value={settings.smtp_port || ''} onChange={(v) => updateField('smtp_port', v)} />
            <div>
              <label className="block text-[11px] font-bold text-[#374151] mb-1">TLS/SSL (Secure)</label>
              <select
                value={settings.smtp_secure || 'false'}
                onChange={(e) => updateField('smtp_secure', e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#F2F4F7] border border-[#E5E7EB] text-xs"
              >
                <option value="false">false (STARTTLS / 587)</option>
                <option value="true">true (SSL / 465)</option>
              </select>
            </div>
            <Field label="SMTP Username" value={settings.smtp_user || ''} onChange={(v) => updateField('smtp_user', v)} />
            <div>
              <label className="block text-[11px] font-bold text-[#374151] mb-1">SMTP Password (encrypted)</label>
              <input
                type="password"
                value={smtpPass}
                onChange={(e) => setSmtpPass(e.target.value)}
                placeholder={hasSmtpPass ? 'Leave blank to keep existing' : 'Enter SMTP password / App Password'}
                className="w-full h-10 px-3 rounded-xl bg-[#F2F4F7] border border-[#E5E7EB] text-xs"
              />
            </div>
            <Field label="From Header" value={settings.smtp_from || ''} onChange={(v) => updateField('smtp_from', v)} />
          </div>

          <div className="pt-2 border-t border-[#E2E8F0] flex flex-wrap items-center gap-2">
            <input
              type="email"
              value={testEmailTo}
              onChange={(e) => setTestEmailTo(e.target.value)}
              placeholder="Recipient for test email..."
              className="h-9 px-3 rounded bg-[#F2F4F7] border border-[#E5E7EB] text-xs flex-1 min-w-[200px]"
            />
            <button
              type="button"
              disabled={testingEmail || !testEmailTo}
              onClick={handleTestEmail}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded bg-[#0044AA] disabled:opacity-50 text-white text-xs font-bold"
            >
              <Mail className="w-3.5 h-3.5" />
              {testingEmail ? 'Sending...' : 'Send Test Email'}
            </button>
          </div>
        </section>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-6 h-11 rounded bg-[#003366] hover:bg-[#002244] disabled:opacity-50 text-white text-sm font-bold shadow-none"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Saving Settings...' : 'Save All Settings'}
        </button>
      </form>
    </div>
  );
};

const Field: React.FC<{ label: string; value: string; onChange: (v: string) => void; mono?: boolean }> = ({
  label,
  value,
  onChange,
  mono,
}) => (
  <div>
    <label className="block text-[11px] font-bold text-[#374151] mb-1">{label}</label>
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`w-full h-10 px-3 rounded-xl bg-[#F2F4F7] border border-[#E5E7EB] text-xs focus:outline-none focus:border-[#003366] ${mono ? 'font-mono' : ''}`}
    />
  </div>
);
