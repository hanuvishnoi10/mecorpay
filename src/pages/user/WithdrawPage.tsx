import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  PlusCircle,
  Trash2,
  Zap,
} from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import type { PaymentMethod } from '../../lib/types';
import { formatInrAmount, formatUsdtAmount } from '../../lib/format';
import { EmptyState } from '../../components/ui/EmptyState';
import { Modal } from '../../components/ui/Modal';

export const WithdrawPage: React.FC = () => {
  const { wallet, refreshWallet } = useAuth();
  const { success, error } = useToast();
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Add Bank Account modal fields (account number + confirmation REQUIRED)
  const [label, setLabel] = useState('');
  const [mHolder, setMHolder] = useState('');
  const [mAccount, setMAccount] = useState('');
  const [mAccountConfirm, setMAccountConfirm] = useState('');
  const [mIfsc, setMIfsc] = useState('');
  const [mUpi, setMUpi] = useState('');
  const [savingMethod, setSavingMethod] = useState(false);

  // Withdrawal form fields (account number + confirmation REQUIRED)
  const [amountUsdt, setAmountUsdt] = useState('');
  const [holderName, setHolderName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [confirmBankAccountNumber, setConfirmBankAccountNumber] = useState('');
  const [ifscCode, setIfscCode] = useState('');
  const [upiId, setUpiId] = useState('');

  const loadMethods = async () => {
    try {
      const res = await api.get<{ methods: PaymentMethod[] }>('/api/wallet/payment-methods');
      setMethods(res.methods);
    } catch {
      setMethods([]);
    }
  };

  useEffect(() => {
    void refreshWallet();
    void loadMethods();
  }, [refreshWallet]);

  const rate = wallet?.rate.usdToInr ?? 140;
  const feeBps = wallet?.bankWithdrawalFeeBps ?? 0;
  const parsedAmount = Number(amountUsdt);
  const validAmt = Number.isFinite(parsedAmount) && parsedAmount > 0;
  const feeUsdt = validAmt ? (parsedAmount * feeBps) / 10000 : 0;
  const inrGross = validAmt ? parsedAmount * rate : 0;
  const inrFee = validAmt ? feeUsdt * rate : 0;
  const inrPayable = Math.max(0, inrGross - inrFee);

  const wdCleanAcc = bankAccountNumber.replace(/\s+/g, '');
  const wdCleanConfirm = confirmBankAccountNumber.replace(/\s+/g, '');
  const wdAccountsMatch = wdCleanAcc.length > 0 && wdCleanAcc === wdCleanConfirm;
  const wdAccountsMismatch = wdCleanConfirm.length > 0 && wdCleanAcc !== wdCleanConfirm;

  const mCleanAcc = mAccount.replace(/\s+/g, '');
  const mCleanConfirm = mAccountConfirm.replace(/\s+/g, '');
  const mAccountsMatch = mCleanAcc.length > 0 && mCleanAcc === mCleanConfirm;
  const mAccountsMismatch = mCleanConfirm.length > 0 && mCleanAcc !== mCleanConfirm;

  const applySavedMethod = (m: PaymentMethod) => {
    setHolderName(m.accountHolderName);
    setBankAccountNumber(m.bankAccountNumber);
    setConfirmBankAccountNumber(m.bankAccountNumber);
    setIfscCode(m.ifscCode);
    setUpiId(m.upiId);
    success(`Filled "${m.label}" details.`);
  };

  const handleSaveMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{9,18}$/.test(mCleanAcc)) {
      error('Enter a valid bank account number (9–18 digits).');
      return;
    }
    if (!mAccountsMatch) {
      error('Account numbers do not match. Please re-enter to confirm.');
      return;
    }
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(mIfsc.trim())) {
      error('Enter a valid 11-character IFSC code.');
      return;
    }
    setSavingMethod(true);
    try {
      await api.post('/api/wallet/payment-methods', {
        label,
        accountHolderName: mHolder,
        bankAccountNumber: mCleanAcc,
        confirmBankAccountNumber: mCleanConfirm,
        ifscCode: mIfsc.trim().toUpperCase(),
        upiId: mUpi.trim(),
        isDefault: methods.length === 0,
      });
      success('Bank account saved.');
      setLabel('');
      setMHolder('');
      setMAccount('');
      setMAccountConfirm('');
      setMIfsc('');
      setMUpi('');
      setAddModalOpen(false);
      await loadMethods();
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Unable to save bank account.');
    } finally {
      setSavingMethod(false);
    }
  };

  const handleDeleteMethod = async (id: number) => {
    try {
      await api.delete(`/api/wallet/payment-methods/${id}`);
      success('Saved account removed.');
      await loadMethods();
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Could not delete.');
    }
  };

  const handleOpenConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validAmt) {
      error('Enter a valid withdrawal amount.');
      return;
    }
    if (!/^\d{9,18}$/.test(wdCleanAcc)) {
      error('Bank account number is required (9–18 digits).');
      return;
    }
    if (!wdAccountsMatch) {
      error('Please re-enter the exact bank account number in the confirmation field.');
      return;
    }
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(ifscCode.trim())) {
      error('Enter a valid 11-character IFSC code.');
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmWithdraw = async () => {
    setSubmitting(true);
    try {
      const res = await api.post<{ message: string }>('/api/withdrawals/bank-upi', {
        amountUsdt: amountUsdt.trim(),
        accountHolderName: holderName.trim(),
        bankAccountNumber: wdCleanAcc,
        confirmBankAccountNumber: wdCleanConfirm,
        ifscCode: ifscCode.trim().toUpperCase(),
        upiId: upiId.trim(),
      });
      success(res.message);
      setConfirmOpen(false);
      setAmountUsdt('');
      setConfirmBankAccountNumber('');
      await refreshWallet();
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Withdrawal failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-4 pb-8 animate-fade-up">
      {/* Today's Overview Header */}
      <div className="ref-soft-panel p-5 sm:p-6">
        <div className="text-center text-sm font-bold text-[#111827] mb-3">Today&apos;s Overview</div>
        <div className="flex items-end justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-[#6B7280]">Available Balance:</div>
            <div className="text-3xl font-extrabold tabular-nums text-[#111827] mt-1">
              {wallet ? formatUsdtAmount(wallet.availableUsdt) : '0.00'}{' '}
              <span className="text-base font-semibold text-[#6B7280]">USDT</span>
            </div>
            <div className="text-xs font-semibold text-emerald-700 tabular-nums mt-0.5">
              ₹{wallet ? formatInrAmount(wallet.availableInr) : '0.00'} · Rate: $1 = ₹{rate.toFixed(2)}
            </div>
          </div>
          <Link
            to="/history"
            className="px-6 py-2 rounded-full border border-[#374151] text-[#111827] hover:bg-[#111827] hover:text-white text-xs font-bold transition"
          >
            Record
          </Link>
        </div>
      </div>

      {/* Important Withdrawal Notice */}
      <div
        role="alert"
        className="rounded-md bg-[#FFFBEB] border border-[#F59E0B] border-l-4 border-l-[#D97706] p-4 flex items-start gap-3"
      >
        <AlertTriangle className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
        <div className="text-xs sm:text-[13px] text-[#78350F] space-y-1.5 leading-relaxed">
          <div className="font-bold text-[#92400E] text-sm">
            Important Withdrawal Notice — Elevated Queue &amp; Rail Advisory
          </div>
          <p>
            Because of heavy settlement traffic and temporary banking restrictions, standard UPI/bank withdrawals on MicorPay may experience delays or temporary caps.
          </p>
          <p>
            Where available, you may opt for supported cryptocurrency withdrawals to move funds faster. Before confirming, verify your receiving address, network compatibility, and any applicable fees or security checks, as confirmed crypto payouts are final.
          </p>
          <p>
            Normal withdrawal routing will resume once clearing queues normalize. If a payout is delayed past the expected window, reach out to support with your reference number.
          </p>
        </div>
      </div>

      {/* Slim promo strip to Gift Cards */}
      <Link
        to="/gift-cards"
        className="ref-card px-4 py-3 flex items-center justify-between gap-3 hover:shadow-none transition"
      >
        <div className="flex items-center gap-3">
          <img
            src="/images/thumb-giftcards.jpg"
            alt="Gift Cards"
            className="w-11 h-11 rounded-xl object-cover shrink-0 border border-[#D9DFE6]"
          />
          <div>
            <div className="text-sm font-bold text-[#111827]">Gift Card Withdrawals</div>
            <div className="text-xs font-medium text-[#059669] flex items-center gap-1">
              Zepto, Blinkit, Google Play &amp; more <ArrowRight className="w-3 h-3" />
            </div>
          </div>
        </div>
      </Link>

      {/* Saved Bank Accounts */}
      <section className="space-y-3">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-base font-bold text-[#111827]">Saved Bank Accounts</h2>
          <span className="text-[11px] font-medium text-[#6B7280]">
            Fee: {(feeBps / 100).toFixed(2)}%
          </span>
        </div>

        <div className="ref-card p-4">
          {methods.length === 0 ? (
            <EmptyState title="No saved accounts yet" description="Add your bank account to fill withdrawal details quickly." />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {methods.map((m) => (
                <div
                  key={m.id}
                  onClick={() => applySavedMethod(m)}
                  className="cursor-pointer rounded-xl border border-[#D9DFE6] hover:border-[#003366] bg-[#F9FAFB] p-3.5 flex items-start justify-between gap-2 transition"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-[#003366] shrink-0" />
                      <span className="text-xs font-bold text-[#111827] truncate">{m.label}</span>
                    </div>
                    <div className="text-[11px] text-[#4B5563] mt-1 truncate">{m.accountHolderName}</div>
                    {m.bankAccountMasked && (
                      <div className="text-[11px] font-mono text-[#6B7280]">{m.bankAccountMasked} · {m.ifscCode}</div>
                    )}
                    {m.upiId && <div className="text-[11px] font-mono text-emerald-700">{m.upiId}</div>}
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDeleteMethod(m.id);
                    }}
                    className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-red-600 hover:bg-red-50 transition"
                    title="Remove"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setAddModalOpen(true)}
            className="ref-card p-4 flex items-center justify-center gap-2 text-sm font-bold text-[#111827] hover:border-[#003366] transition"
          >
            <PlusCircle className="w-5 h-5 text-[#111827]" />
            <span>Add Wallet</span>
          </button>
          <Link
            to="/gift-cards"
            className="ref-card p-4 flex flex-col items-center justify-center text-center hover:border-[#003366] transition"
          >
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#111827]">
              <Zap className="w-4 h-4 text-[#003366]" />
              Gift Cards
            </span>
            <span className="text-[11px] text-[#9CA3AF] mt-0.5">Redeem INR vouchers</span>
          </Link>
        </div>
      </section>

      {/* Bank Transfer Withdrawal Form (Account Number + Confirm REQUIRED) */}
      <div className="ref-card p-5 sm:p-6">
        <h2 className="text-base font-bold text-[#111827]">Bank Transfer / UPI Withdrawal</h2>
        <p className="text-xs text-[#6B7280] mt-0.5 mb-4">
          Min {wallet?.minWithdrawalUsdt ?? 5} USDT · Max {wallet?.maxWithdrawalUsdt ?? 5000} USDT. Bank account number must be entered twice to avoid typos.
        </p>

        <form onSubmit={handleOpenConfirm} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                Withdrawal amount (USDT) <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                step="0.01"
                required
                value={amountUsdt}
                onChange={(e) => setAmountUsdt(e.target.value)}
                placeholder="e.g. 25.00"
                className="w-full h-11 px-3.5 rounded-xl bg-white border border-[#D1D5DB] text-sm font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#003366]/15 focus:border-[#003366]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                Account holder name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                value={holderName}
                onChange={(e) => setHolderName(e.target.value)}
                placeholder="As per bank records"
                className="w-full h-11 px-3.5 rounded-xl bg-white border border-[#D1D5DB] text-sm focus:outline-none focus:ring-2 focus:ring-[#003366]/15 focus:border-[#003366]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                Bank account number <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                inputMode="numeric"
                required
                value={bankAccountNumber}
                onChange={(e) => setBankAccountNumber(e.target.value.replace(/\D/g, ''))}
                placeholder="Enter 9–18 digit account number"
                className="w-full h-11 px-3.5 rounded-xl bg-white border border-[#D1D5DB] text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#003366]/15 focus:border-[#003366]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                Confirm bank account number <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                inputMode="numeric"
                required
                value={confirmBankAccountNumber}
                onPaste={(e) => e.preventDefault()}
                onChange={(e) => setConfirmBankAccountNumber(e.target.value.replace(/\D/g, ''))}
                placeholder="Re-enter account number"
                className={`w-full h-11 px-3.5 rounded-xl bg-white border text-sm font-mono focus:outline-none focus:ring-2 ${
                  wdAccountsMismatch
                    ? 'border-red-400 focus:ring-red-200'
                    : wdAccountsMatch
                      ? 'border-emerald-500 focus:ring-emerald-100'
                      : 'border-[#D1D5DB] focus:border-[#003366] focus:ring-[#003366]/15'
                }`}
              />
              {wdAccountsMismatch && (
                <p className="mt-1 text-[11px] font-medium text-red-600 flex items-center gap-1">
                  <AlertCircle className="w-3 h-3" /> Account numbers do not match
                </p>
              )}
              {wdAccountsMatch && (
                <p className="mt-1 text-[11px] font-medium text-emerald-700 flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" /> Account numbers match
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                IFSC code <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={11}
                value={ifscCode}
                onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                placeholder="e.g. HDFC0001234"
                className="w-full h-11 px-3.5 rounded-xl bg-white border border-[#D1D5DB] text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-[#003366]/15 focus:border-[#003366]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                UPI ID <span className="text-[#9CA3AF] font-normal">(optional)</span>
              </label>
              <input
                type="text"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                placeholder="e.g. name@okhdfcbank"
                className="w-full h-11 px-3.5 rounded-xl bg-white border border-[#D1D5DB] text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#003366]/15 focus:border-[#003366]"
              />
            </div>
          </div>

          {validAmt && (
            <div className="rounded-md bg-[#F6F7FA] border border-[#D9DFE6] p-4 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Gross INR ({parsedAmount.toFixed(2)} × ₹{rate.toFixed(2)})</span>
                <span className="font-semibold tabular-nums">₹{formatInrAmount(inrGross)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Fee ({(feeBps / 100).toFixed(2)}%)</span>
                <span className="font-semibold tabular-nums">-₹{formatInrAmount(inrFee)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-[#E5E7EB] text-sm font-bold text-[#111827]">
                <span>You receive</span>
                <span className="text-emerald-700 tabular-nums">₹{formatInrAmount(inrPayable)}</span>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={wdAccountsMismatch}
            className="w-full h-12 rounded-xl bg-[#003366] hover:bg-[#002244] disabled:opacity-50 text-white text-sm font-semibold transition"
          >
            Submit withdrawal request
          </button>
        </form>
      </div>

      {/* Add Wallet Modal (Account number + Confirm REQUIRED) */}
      <Modal open={addModalOpen} onClose={() => setAddModalOpen(false)} title="Add Bank Account">
        <form onSubmit={handleSaveMethod} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">Account label <span className="text-red-500">*</span></label>
            <input
              type="text"
              required
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. HDFC Savings"
              className="w-full h-11 px-3.5 rounded-xl bg-white border border-[#D1D5DB] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">Account holder name <span className="text-red-500">*</span></label>
            <input
              type="text"
              required
              value={mHolder}
              onChange={(e) => setMHolder(e.target.value)}
              placeholder="Full name as on bank passbook"
              className="w-full h-11 px-3.5 rounded-xl bg-white border border-[#D1D5DB] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">Bank account number <span className="text-red-500">*</span></label>
            <input
              type="text"
              inputMode="numeric"
              required
              value={mAccount}
              onChange={(e) => setMAccount(e.target.value.replace(/\D/g, ''))}
              placeholder="9–18 digits"
              className="w-full h-11 px-3.5 rounded-xl bg-white border border-[#D1D5DB] text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">Confirm bank account number <span className="text-red-500">*</span></label>
            <input
              type="text"
              inputMode="numeric"
              required
              value={mAccountConfirm}
              onPaste={(e) => e.preventDefault()}
              onChange={(e) => setMAccountConfirm(e.target.value.replace(/\D/g, ''))}
              placeholder="Re-enter account number"
              className={`w-full h-11 px-3.5 rounded-xl bg-white border text-sm font-mono ${
                mAccountsMismatch ? 'border-red-400' : mAccountsMatch ? 'border-emerald-500' : 'border-[#D1D5DB]'
              }`}
            />
            {mAccountsMismatch && <p className="mt-1 text-[11px] text-red-600">Account numbers do not match</p>}
            {mAccountsMatch && <p className="mt-1 text-[11px] text-emerald-700">Account numbers match</p>}
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">IFSC code <span className="text-red-500">*</span></label>
            <input
              type="text"
              required
              maxLength={11}
              value={mIfsc}
              onChange={(e) => setMIfsc(e.target.value.toUpperCase())}
              placeholder="e.g. HDFC0001234"
              className="w-full h-11 px-3.5 rounded-xl bg-white border border-[#D1D5DB] text-sm font-mono uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">UPI ID <span className="text-[#9CA3AF] font-normal">(optional)</span></label>
            <input
              type="text"
              value={mUpi}
              onChange={(e) => setMUpi(e.target.value)}
              placeholder="e.g. user@okaxis"
              className="w-full h-11 px-3.5 rounded-xl bg-white border border-[#D1D5DB] text-sm font-mono"
            />
          </div>
          <button
            type="submit"
            disabled={savingMethod || mAccountsMismatch}
            className="w-full h-11 rounded-xl bg-[#003366] text-white text-sm font-semibold disabled:opacity-50"
          >
            {savingMethod ? 'Saving…' : 'Save bank account'}
          </button>
        </form>
      </Modal>

      {/* Confirm Withdrawal Modal */}
      <Modal open={confirmOpen} onClose={() => setConfirmOpen(false)} title="Confirm Withdrawal">
        <div className="space-y-4">
          <div className="rounded-xl bg-[#F6F7FA] p-4 space-y-2 text-xs">
            <div className="flex justify-between"><span className="text-[#6B7280]">Amount</span><span className="font-bold tabular-nums">{parsedAmount.toFixed(2)} USDT</span></div>
            <div className="flex justify-between"><span className="text-[#6B7280]">Payable INR</span><span className="font-bold text-emerald-700 tabular-nums">₹{formatInrAmount(inrPayable)}</span></div>
            <div className="flex justify-between"><span className="text-[#6B7280]">Account Holder</span><span className="font-semibold">{holderName}</span></div>
            <div className="flex justify-between"><span className="text-[#6B7280]">Account Number</span><span className="font-mono font-semibold">{wdCleanAcc}</span></div>
            <div className="flex justify-between"><span className="text-[#6B7280]">IFSC Code</span><span className="font-mono font-semibold">{ifscCode.toUpperCase()}</span></div>
            {upiId && <div className="flex justify-between"><span className="text-[#6B7280]">UPI ID</span><span className="font-mono">{upiId}</span></div>}
          </div>
          <div className="flex items-start gap-2 text-xs text-[#6B7280]">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>Funds will be held until payout is processed, or refunded automatically if rejected.</span>
          </div>
          <div className="flex gap-2.5">
            <button onClick={() => setConfirmOpen(false)} className="flex-1 h-11 rounded-xl border border-[#D1D5DB] text-sm font-semibold text-[#374151]">
              Cancel
            </button>
            <button
              onClick={handleConfirmWithdraw}
              disabled={submitting}
              className="flex-1 h-11 rounded-xl bg-[#003366] text-white text-sm font-semibold disabled:opacity-60"
            >
              {submitting ? 'Submitting…' : 'Confirm'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
