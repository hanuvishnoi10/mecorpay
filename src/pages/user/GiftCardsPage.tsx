import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Copy, Mail, RefreshCw, Search, Wallet } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import type { GiftCardCatalogItem, WithdrawalRecord } from '../../lib/types';
import { copyToClipboard, formatDateTime, formatInrAmount, formatUsdtAmount } from '../../lib/format';
import { GiftCardEmblem } from '../../components/ui/GiftCardEmblem';
import { Modal } from '../../components/ui/Modal';
import { EmptyState } from '../../components/ui/EmptyState';
import { StatusBadge } from '../../components/StatusBadge';

interface CatalogResponse {
  usdToInrRate: number;
  fulfillmentMode: 'manual_inventory' | 'provider_api';
  fulfillmentNotice: string;
  giftCards: GiftCardCatalogItem[];
}

export const GiftCardsPage: React.FC = () => {
  const { user, wallet, refreshWallet } = useAuth();
  const { success, error } = useToast();
  const [view, setView] = useState<'store' | 'orders'>('store');
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [orders, setOrders] = useState<WithdrawalRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeCategory, setActiveCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'popular' | 'low' | 'high'>('popular');

  // Checkout modal (NO email OTP required)
  const [selectedCard, setSelectedCard] = useState<GiftCardCatalogItem | null>(null);
  const [denominationInr, setDenominationInr] = useState<number>(500);
  const [customInput, setCustomInput] = useState('');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const [catRes, wdRes] = await Promise.all([
        api.get<CatalogResponse>('/api/withdrawals/gift-cards/catalog'),
        api.get<{ withdrawals: WithdrawalRecord[] }>('/api/withdrawals'),
      ]);
      setCatalog(catRes);
      setOrders(wdRes.withdrawals.filter((w) => w.category === 'gift_card'));
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Unable to load gift cards.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    void refreshWallet();
  }, [refreshWallet]);

  const categories = useMemo(() => {
    const unique = new Set((catalog?.giftCards || []).map((c) => c.category));
    return ['All', ...Array.from(unique)];
  }, [catalog]);

  const visibleCards = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (catalog?.giftCards || []).filter((c) => {
      const catOk = activeCategory === 'All' || c.category === activeCategory;
      const qOk = !q || `${c.name} ${c.category} ${c.description}`.toLowerCase().includes(q);
      return catOk && qOk;
    });
    if (sortBy === 'low') {
      return [...list].sort(
        (a, b) =>
          (a.denominations[0]?.denominationInr ?? 0) - (b.denominations[0]?.denominationInr ?? 0),
      );
    }
    if (sortBy === 'high') {
      return [...list].sort(
        (a, b) =>
          (b.denominations[b.denominations.length - 1]?.denominationInr ?? 0) -
          (a.denominations[a.denominations.length - 1]?.denominationInr ?? 0),
      );
    }
    return list;
  }, [catalog, activeCategory, search, sortBy]);

  const rate = catalog?.usdToInrRate ?? wallet?.rate.usdToInr ?? 140;
  const effectiveDenom = customInput ? Math.round(Number(customInput)) : denominationInr;
  const validDenom =
    Number.isFinite(effectiveDenom) &&
    effectiveDenom > 0 &&
    (!customInput ||
      (selectedCard
        ? effectiveDenom >= selectedCard.minCustomInr && effectiveDenom <= selectedCard.maxCustomInr
        : true));
  const baseUsdt = validDenom ? effectiveDenom / rate : 0;
  const feeBps = selectedCard?.feeBps ?? 0;
  const feeUsdt = baseUsdt * (feeBps / 10000);
  const totalUsdt = baseUsdt + feeUsdt;
  const hasBalance = (wallet?.availableUsdt ?? 0) >= totalUsdt && totalUsdt > 0;

  const openCardModal = (card: GiftCardCatalogItem, initialDenom?: number) => {
    setSelectedCard(card);
    setDenominationInr(initialDenom ?? card.denominations[0]?.denominationInr ?? 500);
    setCustomInput('');
    setRecipientEmail(user?.email || '');
    setFormError('');
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCard) return;
    setFormError('');
    setSubmitting(true);
    try {
      const res = await api.post<{ message: string }>('/api/withdrawals/gift-cards/order', {
        giftCardId: selectedCard.id,
        denominationInr: effectiveDenom,
        recipientEmail: recipientEmail.trim(),
      });
      success(res.message);
      setSelectedCard(null);
      await refreshWallet();
      await loadData();
      setView('orders');
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Order failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="pb-10 animate-fade-up">
      {/* Clean Deep Plum Header */}
      <div className="bg-[#003366] text-white px-4 sm:px-6 lg:px-8 pt-5 pb-4">
        <div className="max-w-5xl mx-auto">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Gift Cards</h1>
              <p className="text-xs text-[#B8CCE4] mt-0.5 tabular-nums">
                $1 = ₹{rate.toFixed(2)} · Available: {wallet ? `${formatUsdtAmount(wallet.availableUsdt)} USDT` : '—'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-full bg-white/12 p-0.5">
                <button
                  onClick={() => setView('store')}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition ${
                    view === 'store' ? 'bg-white text-[#003366]' : 'text-[#DCE4EE] hover:text-white'
                  }`}
                >
                  Store
                </button>
                <button
                  onClick={() => setView('orders')}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition ${
                    view === 'orders' ? 'bg-white text-[#003366]' : 'text-[#DCE4EE] hover:text-white'
                  }`}
                >
                  Orders ({orders.length})
                </button>
              </div>
              <button
                onClick={loadData}
                aria-label="Refresh"
                className="w-8 h-8 rounded-full bg-white/12 hover:bg-white/20 flex items-center justify-center transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {view === 'store' && (
            <>
              <div className="flex items-center gap-2 mt-4 overflow-x-auto no-scrollbar pb-1">
                {categories.map((cat) => {
                  const active = activeCategory === cat;
                  return (
                    <button
                      key={cat}
                      onClick={() => setActiveCategory(cat)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition ${
                        active
                          ? 'bg-white text-[#003366]'
                          : 'bg-white/12 text-[#DCE4EE] hover:bg-white/20'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2.5 mt-3 pt-3 border-t border-white/10">
                <div className="relative flex-1 max-w-sm">
                  <Search className="w-3.5 h-3.5 text-[#B8CCE4] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search brands…"
                    className="w-full h-9 pl-8 pr-3 rounded-full bg-white/12 border border-white/15 text-xs text-white placeholder:text-[#B8CCE4]/75 focus:outline-none focus:bg-white/18"
                  />
                </div>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'popular' | 'low' | 'high')}
                  className="h-9 px-3 rounded-full bg-white/12 border border-white/15 text-white text-xs font-medium focus:outline-none [&>option]:text-[#111827]"
                >
                  <option value="popular">Popular</option>
                  <option value="low">Lowest price</option>
                  <option value="high">Highest price</option>
                </select>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-3.5 sm:px-6 lg:px-8 mt-4">
        {view === 'orders' ? (
          <div className="ref-card overflow-hidden">
            {orders.length === 0 ? (
              <EmptyState
                title="No gift card orders yet"
                description="Pick a brand from the store to place your first order."
                action={
                  <button
                    onClick={() => setView('store')}
                    className="px-5 py-2 rounded-full bg-[#003366] text-white text-xs font-semibold"
                  >
                    Browse Gift Cards
                  </button>
                }
              />
            ) : (
              <div className="divide-y divide-[#E2E8F0]">
                {orders.map((w) => {
                  const gc = w.giftCardOrder;
                  return (
                    <div key={w.id} className="p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <GiftCardEmblem
                            name={gc?.brandName || 'Gift Card'}
                            brandColor={gc?.brandColor || '#0F3D6E'}
                            brandAccent="#1967D2"
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-bold text-[#111827]">
                                {gc?.brandName} ₹{gc?.denominationInr}
                              </span>
                              <StatusBadge status={w.status} />
                            </div>
                            <div className="text-[11px] text-[#6B7280] mt-0.5 truncate">
                              To: {gc?.recipientEmail} · {formatDateTime(w.createdAt)}
                            </div>
                            {w.rejectionReason && (
                              <div className="text-[11px] text-red-600 mt-0.5">Reason: {w.rejectionReason}</div>
                            )}
                          </div>
                        </div>
                        <div className="text-right tabular-nums">
                          <div className="text-sm font-bold text-[#111827]">{formatUsdtAmount(w.amountUsdt)} USDT</div>
                          <div className="text-[11px] font-mono text-[#6B7280]">{gc?.referenceCode}</div>
                        </div>
                      </div>

                      {w.status === 'completed' && gc?.voucherCode && (
                        <div className="rounded-md bg-[#F0FDF4] border border-[#BBF7D0] p-3.5 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#166534] uppercase tracking-wide">
                              Gift Card Details Ready
                            </span>
                            {gc.fulfilledAt && (
                              <span className="text-[11px] text-[#15803D]">
                                Delivered: {formatDateTime(gc.fulfilledAt)}
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div className="bg-white rounded border border-[#BBF7D0] px-3 py-2 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-[10px] font-bold uppercase text-[#64748B]">Voucher / Card Code</div>
                                <code className="text-sm font-mono font-bold text-[#0F172A] break-all">
                                  {gc.voucherCode}
                                </code>
                              </div>
                              <button
                                type="button"
                                onClick={async () => {
                                  if (await copyToClipboard(gc.voucherCode!)) success('Gift card code copied!');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#0F3D6E] hover:bg-[#164E87] text-white text-[11px] font-semibold shrink-0"
                              >
                                <Copy className="w-3 h-3" /> Copy
                              </button>
                            </div>

                            {gc.voucherPin && (
                              <div className="bg-white rounded border border-[#BBF7D0] px-3 py-2 flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="text-[10px] font-bold uppercase text-[#64748B]">Card PIN</div>
                                  <code className="text-sm font-mono font-bold text-[#0F172A]">
                                    {gc.voucherPin}
                                  </code>
                                </div>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (await copyToClipboard(gc.voucherPin!)) success('PIN copied!');
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#CBD5E1] bg-[#F8FAFC] hover:bg-gray-100 text-[#0F172A] text-[11px] font-semibold shrink-0"
                                >
                                  <Copy className="w-3 h-3" /> Copy
                                </button>
                              </div>
                            )}
                          </div>
                          {gc.expiresOn && (
                            <div className="text-[11px] text-[#166534] font-medium">
                              Valid until: <strong>{gc.expiresOn}</strong>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="ref-card p-4 h-44 skeleton" />
            ))}
          </div>
        ) : visibleCards.length === 0 ? (
          <div className="ref-card">
            <EmptyState title="No matching gift cards" />
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {visibleCards.map((card) => {
              const totalStock = card.denominations.reduce((s, d) => s + d.availableStock, 0);
              const minDenom = card.denominations[0]?.denominationInr ?? 100;
              return (
                <div
                  key={card.id}
                  className="ref-card overflow-hidden flex flex-col hover:shadow-none transition"
                >
                  {/* Branded visual header */}
                  <div
                    className="px-4 py-3.5 flex items-center justify-between gap-3"
                    style={{
                      background: `linear-gradient(125deg, ${card.brandColor}14 0%, #FFFFFF 70%)`,
                      borderBottom: '1px solid #F1F2F6',
                    }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <GiftCardEmblem
                        name={card.name}
                        brandColor={card.brandColor}
                        brandAccent={card.brandAccent}
                        logoUrl={card.logoUrl}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="text-[15px] font-bold text-[#111827] truncate">{card.name}</div>
                        <div className="text-[11px] text-[#6B7280]">{card.category}</div>
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${
                        totalStock > 0
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-[#F3F4F6] text-[#6B7280]'
                      }`}
                    >
                      {totalStock > 0 ? `${totalStock} ready` : 'On request'}
                    </span>
                  </div>

                  {/* Quick-tap denomination chips */}
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3.5">
                    <div>
                      <p className="text-xs text-[#6B7280] line-clamp-1 mb-2.5">{card.description}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {card.denominations.slice(0, 4).map((d) => (
                          <button
                            key={d.denominationInr}
                            type="button"
                            onClick={() => openCardModal(card, d.denominationInr)}
                            className="px-2.5 py-1 rounded-lg bg-[#F2F4F7] hover:bg-[#003366] hover:text-white text-[11px] font-bold text-[#374151] tabular-nums transition"
                          >
                            ₹{d.denominationInr}
                          </button>
                        ))}
                        {card.denominations.length > 4 && (
                          <span className="px-2 py-1 text-[11px] text-[#9CA3AF] font-medium">
                            +{card.denominations.length - 4}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-3 border-t border-[#F1F2F6]">
                      <div>
                        <div className="text-[10px] text-[#9CA3AF]">Starting at</div>
                        <div className="text-sm font-bold text-[#111827] tabular-nums">
                          {formatUsdtAmount(minDenom / rate)} USDT
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openCardModal(card)}
                        className="px-4 py-2 rounded-xl bg-[#003366] hover:bg-[#002244] text-white text-xs font-semibold transition"
                      >
                        Order now
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Streamlined Gift Card Checkout Modal (No Email OTP) */}
      <Modal
        open={Boolean(selectedCard)}
        onClose={() => setSelectedCard(null)}
        title={selectedCard ? selectedCard.name : 'Gift Card'}
        subtitle="Select value and delivery email."
      >
        {selectedCard && (
          <form onSubmit={handleSubmitOrder} className="space-y-4">
            {/* Voucher preview strip */}
            <div
              className="rounded-md p-4 flex items-center justify-between text-white"
              style={{
                background: `linear-gradient(135deg, ${selectedCard.brandColor} 0%, #1B2B3C 140%)`,
              }}
            >
              <div>
                <div className="text-[11px] uppercase tracking-wider text-white/75">
                  {selectedCard.category}
                </div>
                <div className="text-lg font-extrabold mt-0.5">{selectedCard.name}</div>
              </div>
              <div className="text-right tabular-nums">
                <div className="text-[11px] text-white/75">Voucher value</div>
                <div className="text-2xl font-extrabold">
                  ₹{validDenom ? effectiveDenom.toLocaleString('en-IN') : '0'}
                </div>
              </div>
            </div>

            {formError && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
                {formError}
              </div>
            )}

            {/* Denomination pills */}
            <div>
              <label className="block text-xs font-semibold text-[#374151] mb-2">Choose amount</label>
              <div className="grid grid-cols-3 gap-2">
                {selectedCard.denominations.map((d) => {
                  const active = !customInput && denominationInr === d.denominationInr;
                  return (
                    <button
                      key={d.denominationInr}
                      type="button"
                      onClick={() => {
                        setDenominationInr(d.denominationInr);
                        setCustomInput('');
                      }}
                      className={`py-2 px-2 rounded-xl border text-center transition ${
                        active
                          ? 'bg-[#003366] text-white border-[#003366]'
                          : 'bg-white text-[#111827] border-[#E5E7EB] hover:border-[#003366]'
                      }`}
                    >
                      <div className="text-sm font-bold tabular-nums">₹{d.denominationInr}</div>
                      <div className={`text-[10px] tabular-nums ${active ? 'text-[#B8CCE4]' : 'text-[#6B7280]'}`}>
                        {formatUsdtAmount(d.denominationInr / rate)} USDT
                      </div>
                    </button>
                  );
                })}
              </div>
              {selectedCard.allowCustomAmount && (
                <input
                  type="number"
                  min={selectedCard.minCustomInr}
                  max={selectedCard.maxCustomInr}
                  value={customInput}
                  onChange={(e) => setCustomInput(e.target.value)}
                  placeholder={`Custom INR (₹${selectedCard.minCustomInr}–₹${selectedCard.maxCustomInr})`}
                  className="w-full h-10 mt-2.5 px-3.5 rounded-xl bg-white border border-[#D1D5DB] text-xs font-medium tabular-nums focus:outline-none focus:border-[#003366]"
                />
              )}
            </div>

            {/* Delivery email */}
            <div>
              <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                Delivery email <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full h-11 pl-9 pr-3.5 rounded-xl bg-white border border-[#D1D5DB] text-sm focus:outline-none focus:border-[#003366]"
                />
              </div>
            </div>

            {/* Clean totals box */}
            <div className="rounded-xl bg-[#F6F7FA] p-3.5 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Gift card value</span>
                <span className="font-semibold tabular-nums">₹{validDenom ? formatInrAmount(effectiveDenom) : '0.00'}</span>
              </div>
              {feeBps > 0 && (
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Fee ({(feeBps / 100).toFixed(2)}%)</span>
                  <span className="font-semibold tabular-nums">{formatUsdtAmount(feeUsdt, 4)} USDT</span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-[#E5E7EB] text-sm font-bold text-[#111827]">
                <span>Total debit</span>
                <span className="text-[#003366] tabular-nums">{formatUsdtAmount(totalUsdt, 4)} USDT</span>
              </div>
              <div className="flex items-center justify-between pt-0.5 text-[11px]">
                <span className="inline-flex items-center gap-1 text-[#6B7280]">
                  <Wallet className="w-3 h-3" /> Available: {wallet ? formatUsdtAmount(wallet.availableUsdt) : '0.00'} USDT
                </span>
                {hasBalance ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                    <CheckCircle2 className="w-3 h-3" /> Sufficient
                  </span>
                ) : (
                  <Link to="/deposit" className="inline-flex items-center gap-0.5 text-[#003366] font-semibold hover:underline">
                    Deposit USDT <ArrowRight className="w-3 h-3" />
                  </Link>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || !validDenom || !recipientEmail.trim() || !hasBalance}
              className="w-full h-11 rounded-xl bg-[#003366] hover:bg-[#002244] disabled:opacity-50 text-white text-sm font-semibold transition"
            >
              {submitting ? 'Placing order…' : `Place order · ${formatUsdtAmount(totalUsdt)} USDT`}
            </button>
          </form>
        )}
      </Modal>
    </div>
  );
};
