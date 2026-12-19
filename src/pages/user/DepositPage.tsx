import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import type {
  DepositNetworkConfig,
  DepositRecord,
  InrDepositConfig,
  InrDepositRecord,
} from '../../lib/types';
import {
  copyToClipboard,
  formatCountdown,
  formatDateTime,
  formatInrAmount,
  formatUsdtAmount,
} from '../../lib/format';
import { QrCode } from '../../components/ui/QrCode';
import { StatusBadge } from '../../components/StatusBadge';
import { EmptyState } from '../../components/ui/EmptyState';

interface DepositConfigResponse {
  currency: string;
  usdToInrRate: number;
  reviewWindowMinutes: number;
  networks: DepositNetworkConfig[];
}

const BRANDED_QR_MAP: Record<string, { address: string; src: string }> = {
  BEP20: {
    address: '0x2622E8AE4A7c7053F5624E48771213013066c8e6',
    src: '/images/qr-bep20.jpg',
  },
  ERC20: {
    address: '0x2622E8AE4A7c7053F5624E48771213013066c8e6',
    src: '/images/qr-erc20.jpg',
  },
  TRC20: {
    address: 'TQcRgRYxBX17EReyqMi4Qeh5detqVhNPt2',
    src: '/images/qr-trc20.jpg',
  },
};

export const DepositPage: React.FC = () => {
  const { refreshWallet } = useAuth();
  const { success, error } = useToast();
  const [mode, setMode] = useState<'USDT' | 'INR'>('USDT');
  const [config, setConfig] = useState<DepositConfigResponse | null>(null);
  const [inrConfig, setInrConfig] = useState<InrDepositConfig | null>(null);
  const [selectedCode, setSelectedCode] = useState<'BEP20' | 'TRC20' | 'ERC20'>('TRC20');
  const [inrMethod, setInrMethod] = useState<'UPI' | 'BANK'>('UPI');
  const [deposits, setDeposits] = useState<DepositRecord[]>([]);
  const [inrDeposits, setInrDeposits] = useState<InrDepositRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(Date.now());

  // USDT form state
  const [amountUsdt, setAmountUsdt] = useState('');
  const [txid, setTxid] = useState('');
  const [screenshot, setScreenshot] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // INR form state
  const [amountInr, setAmountInr] = useState('');
  const [utrNumber, setUtrNumber] = useState('');
  const [inrScreenshot, setInrScreenshot] = useState<File | null>(null);
  const [submittingInr, setSubmittingInr] = useState(false);

  const [lastSubmittedMsg, setLastSubmittedMsg] = useState<string | null>(null);
  const [formError, setFormError] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const [cfg, inrCfg, depRes, inrDepRes] = await Promise.all([
        api.get<DepositConfigResponse>('/api/deposits/config'),
        api.get<InrDepositConfig>('/api/deposits/inr/config'),
        api.get<{ deposits: DepositRecord[] }>('/api/deposits'),
        api.get<{ deposits: InrDepositRecord[] }>('/api/deposits/inr'),
      ]);
      setConfig(cfg);
      setInrConfig(inrCfg);
      setDeposits(depRes.deposits);
      setInrDeposits(inrDepRes.deposits);
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Failed to load deposit configuration.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  const rate = config?.usdToInrRate ?? inrConfig?.usdToInrRate ?? 140;
  const activeNetwork = config?.networks.find((n) => n.code === selectedCode) || null;
  const parsedAmount = Number(amountUsdt);
  const estimatedInr = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount * rate : 0;

  const parsedInr = Number(amountInr);
  const estimatedUsdtFromInr = Number.isFinite(parsedInr) && parsedInr > 0 ? parsedInr / rate : 0;

  const upiQrValue = inrConfig?.upi.upiId
    ? `upi://pay?pa=${encodeURIComponent(inrConfig.upi.upiId)}&pn=${encodeURIComponent(inrConfig.upi.payeeName || 'MecorPay')}${parsedInr > 0 ? `&am=${parsedInr.toFixed(2)}` : ''}&cu=INR`
    : '';

  const handleCopyText = async (value: string, label: string) => {
    if (!value) return;
    if (await copyToClipboard(value)) {
      success(`${label} copied.`);
    }
  };

  const handleSubmitUsdt = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setLastSubmittedMsg(null);
    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('network', selectedCode);
      formData.append('amountUsdt', amountUsdt.trim());
      formData.append('txid', txid.trim());
      if (screenshot) {
        formData.append('screenshot', screenshot);
      }

      const res = await api.post<{ message: string; deposit: DepositRecord }>('/api/deposits/submit', formData);
      setLastSubmittedMsg(res.message);
      setDeposits((prev) => [res.deposit, ...prev]);
      setAmountUsdt('');
      setTxid('');
      setScreenshot(null);
      await refreshWallet();
      success('USDT deposit submitted for review.');
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Failed to submit deposit.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitInr = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setLastSubmittedMsg(null);
    setSubmittingInr(true);
    try {
      const formData = new FormData();
      formData.append('method', inrMethod);
      formData.append('amountInr', amountInr.trim());
      formData.append('utrNumber', utrNumber.trim());
      if (inrScreenshot) {
        formData.append('screenshot', inrScreenshot);
      }

      const res = await api.post<{ message: string; deposit: InrDepositRecord }>('/api/deposits/inr/submit', formData);
      setLastSubmittedMsg(res.message);
      setInrDeposits((prev) => [res.deposit, ...prev]);
      setAmountInr('');
      setUtrNumber('');
      setInrScreenshot(null);
      await refreshWallet();
      success('INR deposit submitted for review.');
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Failed to submit INR deposit.');
    } finally {
      setSubmittingInr(false);
    }
  };

  return (
    <div className="pb-10 animate-fade-up">
      {/* Classic Navy Header Bar */}
      <div className="bg-[#0F3D6E] border-b border-[#0A2C50] text-white px-4 sm:px-6 pt-5 pb-4">
        <div className="max-w-6xl mx-auto">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold tracking-tight">Deposit Funds</h1>
              <p className="text-xs text-blue-100 mt-0.5 tabular-nums">
                Deposit via USDT or INR · Rate: 1 USD = ₹{rate.toFixed(2)} · ~2-Hour Manual Verification
              </p>
            </div>
            <button
              onClick={loadData}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-white/15 hover:bg-white/25 text-xs font-semibold transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          {/* Primary Currency Tabs */}
          <div className="flex items-center gap-2 mt-4">
            <button
              type="button"
              onClick={() => { setMode('USDT'); setFormError(''); setLastSubmittedMsg(null); }}
              className={`px-4 py-2 rounded text-xs font-bold transition ${
                mode === 'USDT' ? 'bg-white text-[#0F3D6E]' : 'bg-white/12 text-white hover:bg-white/20'
              }`}
            >
              Deposit USDT
            </button>
            <button
              type="button"
              onClick={() => { setMode('INR'); setFormError(''); setLastSubmittedMsg(null); }}
              className={`px-4 py-2 rounded text-xs font-bold transition ${
                mode === 'INR' ? 'bg-white text-[#0F3D6E]' : 'bg-white/12 text-white hover:bg-white/20'
              }`}
            >
              Deposit INR (UPI / Bank)
            </button>
          </div>

          {/* Sub-selector */}
          <div className="flex items-center gap-2 mt-3 pt-3 border-t border-white/15 overflow-x-auto no-scrollbar">
            {mode === 'USDT' ? (
              (['TRC20', 'BEP20', 'ERC20'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setSelectedCode(code)}
                  className={`px-3.5 py-1.5 rounded text-xs font-semibold whitespace-nowrap transition ${
                    selectedCode === code
                      ? 'bg-[#1967D2] text-white'
                      : 'bg-white/10 text-blue-100 hover:bg-white/20'
                  }`}
                >
                  USDT ({code})
                </button>
              ))
            ) : (
              (['UPI', 'BANK'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setInrMethod(m)}
                  className={`px-3.5 py-1.5 rounded text-xs font-semibold whitespace-nowrap transition ${
                    inrMethod === m
                      ? 'bg-[#1967D2] text-white'
                      : 'bg-white/10 text-blue-100 hover:bg-white/20'
                  }`}
                >
                  {m === 'UPI' ? 'UPI / QR Code' : 'Bank Transfer (IMPS/NEFT)'}
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 mt-5 space-y-5">
        {lastSubmittedMsg && (
          <div className="rounded-md bg-[#F0FDF4] border border-[#BBF7D0] p-4 flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
            <div className="text-sm text-[#14532D] leading-relaxed">
              <div className="font-bold">Status: Pending Review</div>
              <p className="mt-0.5 text-xs sm:text-sm">{lastSubmittedMsg}</p>
            </div>
          </div>
        )}

        {mode === 'USDT' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left: USDT Address & QR */}
            <div className="lg:col-span-6">
              <div className="ref-card p-5">
                <div className="flex items-center justify-between gap-2 mb-4 pb-3 border-b border-[#E2E8F0]">
                  <div>
                    <div className="text-[11px] font-bold uppercase text-[#64748B]">Selected Network</div>
                    <h2 className="text-base font-bold text-[#0F3D6E] mt-0.5">
                      {activeNetwork?.name || `USDT (${selectedCode})`}
                    </h2>
                  </div>
                  <span className="px-2.5 py-1 rounded bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0] text-xs font-bold">
                    Min: {activeNetwork?.minDepositUsdt ?? 10} USDT
                  </span>
                </div>

                <div className="flex justify-center py-2">
                  {activeNetwork?.walletAddress &&
                  BRANDED_QR_MAP[selectedCode]?.address.toLowerCase() ===
                    activeNetwork.walletAddress.toLowerCase() ? (
                    <div className="p-2 bg-white rounded border border-[#CBD5E1] inline-flex">
                      <img
                        src={BRANDED_QR_MAP[selectedCode].src}
                        alt={`${selectedCode} USDT Deposit QR Code`}
                        width={186}
                        height={186}
                        className="block object-contain"
                      />
                    </div>
                  ) : (
                    <QrCode value={activeNetwork?.walletAddress || ''} size={172} />
                  )}
                </div>

                <div className="mt-4">
                  <label className="block text-[11px] font-bold uppercase text-[#64748B] mb-1">
                    Deposit Wallet Address ({selectedCode})
                  </label>
                  {activeNetwork?.walletAddress ? (
                    <div className="flex items-center gap-2 p-2.5 rounded bg-[#F8FAFC] border border-[#CBD5E1]">
                      <code className="text-xs font-mono font-semibold text-[#0F172A] break-all flex-1">
                        {activeNetwork.walletAddress}
                      </code>
                      <button
                        type="button"
                        onClick={() => handleCopyText(activeNetwork.walletAddress, `${selectedCode} address`)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[#0F3D6E] hover:bg-[#164E87] text-white text-xs font-semibold shrink-0"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Copy
                      </button>
                    </div>
                  ) : (
                    <div className="rounded bg-[#FFFBEB] border border-[#FDE68A] p-3 text-xs text-[#92400E]">
                      No wallet address configured for {selectedCode}.
                    </div>
                  )}
                </div>

                <div className="mt-4 rounded bg-[#FFFBEB] border border-[#FDE68A] p-3 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
                  <div className="text-xs text-[#78350F] leading-relaxed">
                    <strong>Warning:</strong> {activeNetwork?.warning}
                  </div>
                </div>

                {activeNetwork?.instructions && (
                  <div className="mt-4 pt-3 border-t border-[#E2E8F0]">
                    <div className="text-xs font-bold text-[#0F172A] mb-1.5">Instructions</div>
                    <ol className="space-y-1 text-xs text-[#475569] list-decimal list-inside">
                      {activeNetwork.instructions.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>
            </div>

            {/* Right: Submit USDT Deposit */}
            <div className="lg:col-span-6">
              <div className="ref-card p-5">
                <h2 className="text-base font-bold text-[#0F3D6E]">Submit USDT Payment</h2>
                <p className="text-xs text-[#64748B] mt-0.5 mb-4">
                  After sending USDT, paste your Transaction Hash (TXID). Funds are credited after manual verification.
                </p>

                {formError && (
                  <div className="mb-4 rounded bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 text-xs text-[#991B1B]">
                    {formError}
                  </div>
                )}

                <form onSubmit={handleSubmitUsdt} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#334155] mb-1">Network</label>
                    <input
                      type="text"
                      readOnly
                      value={`USDT — ${selectedCode}`}
                      className="w-full h-10 px-3 rounded bg-[#F1F5F9] border border-[#CBD5E1] text-sm font-bold text-[#0F3D6E]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#334155] mb-1">Amount (USDT)</label>
                    <input
                      type="number"
                      step="0.000001"
                      min={activeNetwork?.minDepositUsdt ?? 1}
                      required
                      value={amountUsdt}
                      onChange={(e) => setAmountUsdt(e.target.value)}
                      placeholder={`Minimum ${activeNetwork?.minDepositUsdt ?? 10} USDT`}
                      className="w-full h-10 px-3 rounded bg-white border border-[#CBD5E1] text-sm font-semibold tabular-nums focus:outline-none focus:border-[#1967D2]"
                    />
                    {estimatedInr > 0 && (
                      <div className="mt-1 text-xs font-semibold text-[#15803D] tabular-nums">
                        Estimated INR Value: ₹{formatInrAmount(estimatedInr)}
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#334155] mb-1">Transaction Hash (TXID)</label>
                    <input
                      type="text"
                      required
                      minLength={16}
                      value={txid}
                      onChange={(e) => setTxid(e.target.value)}
                      placeholder="Paste blockchain TXID"
                      className="w-full h-10 px-3 rounded bg-white border border-[#CBD5E1] text-xs font-mono focus:outline-none focus:border-[#1967D2]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#334155] mb-1">
                      Payment Screenshot <span className="text-[#94A3B8] font-normal">(Optional)</span>
                    </label>
                    <label className="flex items-center justify-center gap-2 h-16 rounded border border-dashed border-[#94A3B8] hover:border-[#0F3D6E] bg-[#F8FAFC] cursor-pointer px-4 text-xs text-[#475569]">
                      <Upload className="w-4 h-4" />
                      <span className="truncate">{screenshot ? screenshot.name : 'Upload PNG/JPG/WebP proof'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => setScreenshot(e.target.files?.[0] || null)}
                      />
                    </label>
                  </div>
                  <button
                    type="submit"
                    disabled={submitting || !activeNetwork?.walletAddress}
                    className="w-full h-10 rounded bg-[#0F3D6E] hover:bg-[#164E87] disabled:opacity-55 text-white text-sm font-semibold transition"
                  >
                    {submitting ? 'Submitting...' : 'Submit USDT Deposit'}
                  </button>
                </form>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div
              role="alert"
              className="rounded-md bg-[#FFFBEB] border border-[#F59E0B] border-l-4 border-l-[#D97706] p-4 flex items-start gap-3"
            >
              <AlertTriangle className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
              <div className="text-xs sm:text-[13px] text-[#78350F] space-y-1.5 leading-relaxed">
                <div className="font-bold text-[#92400E] text-sm">
                  Important Deposit Notice — UPI Temporarily Unavailable
                </div>
                <p>
                  Due to unusually high transaction volume and bank-side routing limits, UPI deposits on MicorPay are temporarily paused. Your funds remain safe, and pending items are being processed in order.
                </p>
                <p>
                  To continue funding your account without delay, please use supported cryptocurrency deposits on the deposit screen. Double-check the selected network, wallet address, and minimum deposit rules before sending, as blockchain transfers cannot be reversed.
                </p>
                <p>
                  We will restore UPI deposits as soon as gateway stability returns. For help with an existing deposit, contact support with your transaction ID.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left: INR Payment Details (UPI / Bank) */}
            <div className="lg:col-span-6">
              <div className="ref-card p-5">
                <div className="flex items-center justify-between gap-2 mb-4 pb-3 border-b border-[#E2E8F0]">
                  <div>
                    <div className="text-[11px] font-bold uppercase text-[#64748B]">INR Deposit Method</div>
                    <h2 className="text-base font-bold text-[#0F3D6E] mt-0.5">
                      {inrMethod === 'UPI' ? 'Pay via UPI / QR Code' : 'Pay via Bank Transfer'}
                    </h2>
                  </div>
                  <span className="px-2.5 py-1 rounded bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0] text-xs font-bold">
                    Min: ₹{inrConfig?.minDepositInr ?? 100}
                  </span>
                </div>

                {inrMethod === 'UPI' ? (
                  inrConfig?.upi.configured ? (
                    <div className="space-y-4">
                      <div className="flex justify-center py-2">
                        <QrCode value={upiQrValue} size={180} />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold uppercase text-[#64748B] mb-1">UPI ID</label>
                        <div className="flex items-center gap-2 p-2.5 rounded bg-[#F8FAFC] border border-[#CBD5E1]">
                          <code className="text-sm font-mono font-bold text-[#0F172A] flex-1 break-all">
                            {inrConfig.upi.upiId}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopyText(inrConfig.upi.upiId, 'UPI ID')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[#0F3D6E] hover:bg-[#164E87] text-white text-xs font-semibold"
                          >
                            <Copy className="w-3.5 h-3.5" /> Copy
                          </button>
                        </div>
                        <div className="text-xs text-[#64748B] mt-1.5">
                          Payee Name: <strong className="text-[#0F172A]">{inrConfig.upi.payeeName}</strong>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded bg-[#FFFBEB] border border-[#FDE68A] p-4 text-xs text-[#92400E]">
                      UPI deposit details have not been configured yet. Please contact support or configure them in Admin → Platform Settings.
                    </div>
                  )
                ) : inrConfig?.bank.configured ? (
                  <div className="space-y-2.5 text-xs">
                    <div className="flex items-center gap-2 font-bold text-[#0F3D6E] mb-2">
                      <Building2 className="w-4 h-4" /> Bank Account Details
                    </div>
                    <CopyRow label="Account Holder" value={inrConfig.bank.accountHolder} onCopy={() => handleCopyText(inrConfig.bank.accountHolder, 'Account Holder')} />
                    {inrConfig.bank.bankName && (
                      <CopyRow label="Bank Name" value={inrConfig.bank.bankName} onCopy={() => handleCopyText(inrConfig.bank.bankName, 'Bank Name')} />
                    )}
                    <CopyRow label="Account Number" value={inrConfig.bank.accountNumber} mono onCopy={() => handleCopyText(inrConfig.bank.accountNumber, 'Account Number')} />
                    <CopyRow label="IFSC Code" value={inrConfig.bank.ifscCode} mono onCopy={() => handleCopyText(inrConfig.bank.ifscCode, 'IFSC Code')} />
                  </div>
                ) : (
                  <div className="rounded bg-[#FFFBEB] border border-[#FDE68A] p-4 text-xs text-[#92400E]">
                    Bank account deposit details have not been configured yet. Please switch to UPI or configure them in Admin → Platform Settings.
                  </div>
                )}

                <div className="mt-4 pt-3 border-t border-[#E2E8F0] text-xs text-[#475569] space-y-1">
                  <div className="font-bold text-[#0F172A]">Instructions</div>
                  <ol className="list-decimal list-inside space-y-1">
                    <li>Transfer your desired INR amount using {inrMethod === 'UPI' ? 'any UPI app (GPay, PhonePe, Paytm)' : 'IMPS / NEFT / RTGS'}.</li>
                    <li>Copy the 12-digit UTR / Reference Number from your payment receipt.</li>
                    <li>Submit the form on the right. Your wallet is credited in USDT after manual verification (~2 hours).</li>
                  </ol>
                </div>
              </div>
            </div>

            {/* Right: Submit INR Deposit */}
            <div className="lg:col-span-6">
              <div className="ref-card p-5">
                <h2 className="text-base font-bold text-[#0F3D6E]">Submit INR Deposit</h2>
                <p className="text-xs text-[#64748B] mt-0.5 mb-4">
                  After paying INR, enter the exact amount and UTR / Reference Number below.
                </p>

                {formError && (
                  <div className="mb-4 rounded bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 text-xs text-[#991B1B]">
                    {formError}
                  </div>
                )}

                <form onSubmit={handleSubmitInr} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#334155] mb-1">Method</label>
                    <input
                      type="text"
                      readOnly
                      value={inrMethod === 'UPI' ? 'INR via UPI' : 'INR via Bank Transfer'}
                      className="w-full h-10 px-3 rounded bg-[#F1F5F9] border border-[#CBD5E1] text-sm font-bold text-[#0F3D6E]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#334155] mb-1">Deposit Amount (INR ₹)</label>
                    <input
                      type="number"
                      step="0.01"
                      min={inrConfig?.minDepositInr ?? 100}
                      required
                      value={amountInr}
                      onChange={(e) => setAmountInr(e.target.value)}
                      placeholder={`Minimum ₹${inrConfig?.minDepositInr ?? 100}`}
                      className="w-full h-10 px-3 rounded bg-white border border-[#CBD5E1] text-sm font-semibold tabular-nums focus:outline-none focus:border-[#1967D2]"
                    />
                    {estimatedUsdtFromInr > 0 && (
                      <div className="mt-1 text-xs font-semibold text-[#15803D] tabular-nums">
                        Wallet Credit Estimate: {formatUsdtAmount(estimatedUsdtFromInr, 4)} USDT (at 1 USD = ₹{rate.toFixed(2)})
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#334155] mb-1">UTR / Reference Number</label>
                    <input
                      type="text"
                      required
                      minLength={6}
                      value={utrNumber}
                      onChange={(e) => setUtrNumber(e.target.value)}
                      placeholder="Enter 12-digit UTR or bank ref number"
                      className="w-full h-10 px-3 rounded bg-white border border-[#CBD5E1] text-xs font-mono focus:outline-none focus:border-[#1967D2]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#334155] mb-1">
                      Payment Screenshot <span className="text-[#94A3B8] font-normal">(Optional)</span>
                    </label>
                    <label className="flex items-center justify-center gap-2 h-16 rounded border border-dashed border-[#94A3B8] hover:border-[#0F3D6E] bg-[#F8FAFC] cursor-pointer px-4 text-xs text-[#475569]">
                      <Upload className="w-4 h-4" />
                      <span className="truncate">{inrScreenshot ? inrScreenshot.name : 'Upload PNG/JPG/WebP screenshot'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => setInrScreenshot(e.target.files?.[0] || null)}
                      />
                    </label>
                  </div>
                  <button
                    type="submit"
                    disabled={
                      submittingInr ||
                      (inrMethod === 'UPI' ? !inrConfig?.upi.configured : !inrConfig?.bank.configured)
                    }
                    className="w-full h-10 rounded bg-[#0F3D6E] hover:bg-[#164E87] disabled:opacity-55 text-white text-sm font-semibold transition"
                  >
                    {submittingInr ? 'Submitting...' : 'Submit INR Deposit'}
                  </button>
                </form>
              </div>
            </div>
            </div>
          </div>
        )}

        {/* INR Deposits History */}
        {mode === 'INR' && (
          <div className="ref-card p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-bold text-[#0F3D6E]">Your INR Deposit Requests</h2>
              <span className="text-xs text-[#64748B]">{inrDeposits.length} total</span>
            </div>
            {inrDeposits.length === 0 ? (
              <EmptyState title="No INR deposits submitted yet" />
            ) : (
              <div className="space-y-3">
                {inrDeposits.map((d) => {
                  const isPending = ['pending_review', 'under_verification', 'requires_attention'].includes(d.status);
                  const cd = formatCountdown(d.reviewDeadlineAt, nowMs);
                  return (
                    <div key={d.id} className="rounded border border-[#D9DFE6] bg-[#F8FAFC] p-4 flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-bold tabular-nums text-[#0F172A]">₹{formatInrAmount(d.amountInr)}</span>
                          <span className="px-2 py-0.5 rounded bg-white border border-[#CBD5E1] text-[11px] font-bold text-[#0F3D6E]">{d.method}</span>
                          <StatusBadge status={d.status} />
                        </div>
                        <div className="text-xs text-[#475569] tabular-nums">
                          Ref: <span className="font-mono font-semibold">{d.referenceCode}</span> · Est. Credit: <strong>{formatUsdtAmount(d.amountUsdt, 4)} USDT</strong>
                        </div>
                        <div className="text-[11px] font-mono text-[#64748B]">UTR: {d.utrNumber}</div>
                        <div className="text-[11px] text-[#64748B]">Submitted: {formatDateTime(d.submittedAt)}</div>
                        {d.status === 'rejected' && d.rejectionReason && (
                          <div className="mt-1.5 text-xs text-[#991B1B] font-medium">Reason: {d.rejectionReason}</div>
                        )}
                      </div>
                      {isPending && (
                        <div className="bg-white rounded border border-[#CBD5E1] px-3 py-2 text-right min-w-[130px]">
                          <div className="text-[10px] font-bold uppercase text-[#64748B] flex items-center justify-end gap-1">
                            <Clock className="w-3 h-3" /> {cd.expired ? 'Past 2h Window' : 'Review Timer'}
                          </div>
                          <div className={`text-base font-bold font-mono tabular-nums ${cd.expired ? 'text-red-600' : 'text-[#0F3D6E]'}`}>
                            {cd.label}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* USDT Deposits History */}
        {mode === 'USDT' && (
          <div className="ref-card p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-bold text-[#0F3D6E]">Your USDT Deposit Requests</h2>
              <span className="text-xs text-[#64748B]">{deposits.length} total</span>
            </div>

            {deposits.length === 0 ? (
              <EmptyState title="No deposit submissions yet" description="Once you submit a USDT transfer, your 2-hour review countdown will appear here." />
            ) : (
              <div className="space-y-3">
                {deposits.map((dep) => {
                  const isPending = ['pending_review', 'under_verification', 'requires_attention'].includes(dep.status);
                  const cd = formatCountdown(dep.reviewDeadlineAt, nowMs);
                  return (
                    <div
                      key={dep.id}
                      className={`rounded border p-4 ${
                        dep.status === 'requires_attention'
                          ? 'border-red-300 bg-red-50/40'
                          : 'border-[#D9DFE6] bg-[#F8FAFC]'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-base font-bold tabular-nums text-[#0F172A]">
                              {formatUsdtAmount(dep.amountUsdt)} USDT
                            </span>
                            <span className="px-2 py-0.5 rounded bg-white border border-[#CBD5E1] text-[11px] font-bold text-[#0F3D6E]">
                              {dep.network}
                            </span>
                            <StatusBadge status={dep.status} />
                          </div>
                          <div className="text-xs text-[#475569] tabular-nums">
                            Ref: <span className="font-mono font-semibold">{dep.referenceCode}</span> · Est. ₹{formatInrAmount(dep.inrEstimate)}
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px] text-[#64748B] font-mono break-all">
                            <span>TXID: {dep.txid}</span>
                            {dep.explorerUrl && (
                              <a
                                href={dep.explorerUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[#1967D2] hover:underline shrink-0 inline-flex items-center"
                              >
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                          <div className="text-[11px] text-[#64748B]">
                            Submitted: {formatDateTime(dep.submittedAt)} · Review by: {formatDateTime(dep.reviewDeadlineAt)}
                          </div>
                        </div>

                        {isPending && (
                          <div className="bg-white rounded border border-[#CBD5E1] px-3 py-2 text-right min-w-[130px]">
                            <div className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-[#64748B]">
                              <Clock className="w-3 h-3" />
                              {cd.expired ? 'Past 2h Window' : 'Review Timer'}
                            </div>
                            <div className={`text-base font-bold font-mono tabular-nums ${cd.expired ? 'text-red-600' : 'text-[#0F3D6E]'}`}>
                              {cd.label}
                            </div>
                            <div className="w-full h-1.5 rounded bg-gray-200 mt-1 overflow-hidden">
                              <div
                                className={`h-full transition-all ${cd.expired ? 'bg-red-500' : 'bg-[#15803D]'}`}
                                style={{ width: `${cd.percentRemaining}%` }}
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {dep.status === 'rejected' && dep.rejectionReason && (
                        <div className="mt-2.5 rounded bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 text-xs text-[#991B1B]">
                          <strong>Rejection Reason:</strong> {dep.rejectionReason}
                        </div>
                      )}
                      {dep.status === 'approved' && (
                        <div className="mt-2 text-xs font-semibold text-[#15803D]">
                          Approved &amp; credited on {formatDateTime(dep.approvedAt)}.
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

const CopyRow: React.FC<{ label: string; value: string; mono?: boolean; onCopy: () => void }> = ({
  label,
  value,
  mono,
  onCopy,
}) => (
  <div className="flex items-center justify-between gap-2 p-2.5 rounded bg-[#F8FAFC] border border-[#CBD5E1]">
    <div className="min-w-0">
      <div className="text-[10px] font-bold uppercase text-[#64748B]">{label}</div>
      <div className={`text-xs font-bold text-[#0F172A] truncate ${mono ? 'font-mono' : ''}`}>{value}</div>
    </div>
    <button
      type="button"
      onClick={onCopy}
      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-[#CBD5E1] hover:bg-gray-100 text-[11px] font-semibold text-[#0F3D6E] shrink-0"
    >
      <Copy className="w-3 h-3" /> Copy
    </button>
  </div>
);
