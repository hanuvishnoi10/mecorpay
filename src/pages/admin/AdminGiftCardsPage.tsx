import React, { useEffect, useState } from 'react';
import { Plus, RefreshCw, Upload, KeyRound, Ban } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import { formatDateTime } from '../../lib/format';
import { StatusBadge } from '../../components/StatusBadge';
import { GiftCardEmblem } from '../../components/ui/GiftCardEmblem';
import { Modal } from '../../components/ui/Modal';

interface AdminGiftCard {
  id: number;
  slug: string;
  name: string;
  category: string;
  description: string;
  brandColor: string;
  brandAccent: string;
  logoUrl: string | null;
  denominationsInr: number[];
  allowCustomAmount: boolean;
  minCustomInr: number;
  maxCustomInr: number;
  feeBps: number;
  isActive: boolean;
  inventory: { available: number; delivered: number; disabled: number };
}

interface InventoryRow {
  id: number;
  gift_card_id: number;
  brand_name: string;
  denomination_inr: number;
  code_masked: string;
  expires_on: string | null;
  status: string;
  assigned_order_id: number | null;
  delivered_at: string | null;
  created_at: string;
}

export const AdminGiftCardsPage: React.FC = () => {
  const [cards, setCards] = useState<AdminGiftCard[]>([]);
  const [inventory, setInventory] = useState<InventoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const { success, error } = useToast();

  // Add brand modal
  const [createOpen, setCreateOpen] = useState(false);
  const [bName, setBName] = useState('');
  const [bCategory, setBCategory] = useState('Quick Commerce');
  const [bDesc, setBDesc] = useState('');
  const [bColor, setBColor] = useState('#003366');
  const [bAccent, setBAccent] = useState('#004488');
  const [bDenoms, setBDenoms] = useState('100,250,500,1000');

  // Add genuine stock code modal
  const [stockTarget, setStockTarget] = useState<AdminGiftCard | null>(null);
  const [stDenom, setStDenom] = useState('500');
  const [stCode, setStCode] = useState('');
  const [stPin, setStPin] = useState('');
  const [stExpiry, setStExpiry] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [cRes, iRes] = await Promise.all([
        api.get<{ giftCards: AdminGiftCard[] }>('/api/admin/gift-cards'),
        api.get<{ inventory: InventoryRow[] }>('/api/admin/gift-cards/inventory'),
      ]);
      setCards(cRes.giftCards);
      setInventory(iRes.inventory);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleCreateBrand = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const denoms = bDenoms
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n > 0);
      await api.post('/api/admin/gift-cards', {
        name: bName,
        category: bCategory,
        description: bDesc,
        brandColor: bColor,
        brandAccent: bAccent,
        denominationsInr: denoms.length ? denoms : [100, 250, 500],
        allowCustomAmount: true,
      });
      success(`Added gift card category "${bName}".`);
      setCreateOpen(false);
      setBName('');
      setBDesc('');
      await load();
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Unable to add gift card.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddInventory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stockTarget) return;
    setBusy(true);
    try {
      const res = await api.post<{ message: string }>(`/api/admin/gift-cards/${stockTarget.id}/inventory`, {
        denominationInr: Number(stDenom),
        code: stCode.trim(),
        pin: stPin.trim(),
        expiresOn: stExpiry.trim(),
      });
      success(res.message);
      setStCode('');
      setStPin('');
      setStExpiry('');
      setStockTarget(null);
      await load();
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Failed to add code.');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadLogo = async (cardId: number, file: File) => {
    const fd = new FormData();
    fd.append('logo', file);
    try {
      await api.post(`/api/admin/gift-cards/${cardId}/logo`, fd);
      success('Logo uploaded!');
      await load();
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Logo upload failed.');
    }
  };

  const handleToggleActive = async (card: AdminGiftCard) => {
    await api.patch(`/api/admin/gift-cards/${card.id}`, { isActive: !card.isActive });
    success(`${card.name} ${card.isActive ? 'hidden' : 'enabled'}.`);
    await load();
  };

  const handleDisableCode = async (id: number) => {
    try {
      await api.patch(`/api/admin/gift-cards/inventory/${id}/disable`);
      success('Voucher disabled.');
      await load();
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Cannot disable code.');
    }
  };

  return (
    <div className="space-y-5 animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#111827]">Gift Card Management &amp; Inventory</h1>
          <p className="text-xs text-[#6B7280] mt-0.5">
            Codes are encrypted at rest with AES-256-GCM. Never add fake or placeholder voucher codes.
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-white border border-[#D9DFE6] text-xs font-bold text-[#003366]">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-[#003366] text-white text-xs font-bold"
          >
            <Plus className="w-3.5 h-3.5" /> Add Brand
          </button>
        </div>
      </div>

      {/* Brands Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {cards.map((c) => (
          <div key={c.id} className="ref-card p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <GiftCardEmblem name={c.name} brandColor={c.brandColor} brandAccent={c.brandAccent} logoUrl={c.logoUrl} size="sm" />
                <div className="min-w-0">
                  <div className="font-extrabold text-sm text-[#111827] truncate">{c.name}</div>
                  <div className="text-[11px] text-[#6B7280]">{c.category}</div>
                </div>
              </div>
              <button onClick={() => handleToggleActive(c)} className={`text-[10px] font-bold px-2 py-0.5 rounded ${c.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                {c.isActive ? 'Active' : 'Hidden'}
              </button>
            </div>

            <div className="flex flex-wrap gap-1">
              {c.denominationsInr.map((d) => (
                <span key={d} className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#F2F4F7] text-[#374151]">₹{d}</span>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2 text-center bg-[#F9FAFB] rounded-xl p-2 text-[11px]">
              <div><div className="font-extrabold text-emerald-700">{c.inventory.available}</div><div className="text-[#6B7280]">Ready</div></div>
              <div><div className="font-extrabold text-blue-700">{c.inventory.delivered}</div><div className="text-[#6B7280]">Sent</div></div>
              <div><div className="font-extrabold text-gray-500">{c.inventory.disabled}</div><div className="text-[#6B7280]">Off</div></div>
            </div>

            <div className="flex gap-2">
              <button
                onClick={() => {
                  setStockTarget(c);
                  setStDenom(String(c.denominationsInr[0] || 500));
                }}
                className="flex-1 h-9 rounded bg-[#003366] text-white text-xs font-bold inline-flex items-center justify-center gap-1"
              >
                <KeyRound className="w-3.5 h-3.5" /> Add Genuine Code
              </button>
              <label className="h-9 px-3 rounded border border-[#E5E7EB] hover:bg-gray-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer text-[#374151]">
                <Upload className="w-3.5 h-3.5" /> Logo
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUploadLogo(c.id, f);
                  }}
                />
              </label>
            </div>
          </div>
        ))}
      </div>

      {/* Masked Inventory Table */}
      <div className="ref-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#D9DFE6] flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-[#111827]">Encrypted Voucher Inventory (Masked View)</h2>
          <span className="text-xs text-[#6B7280]">{inventory.length} items</span>
        </div>
        <div className="overflow-x-auto">
          <table className="classic-table">
            <thead className="bg-[#F9FAFB] border-b border-[#D9DFE6] text-[11px] font-bold uppercase text-[#6B7280]">
              <tr>
                <th className="px-4 py-2.5">Brand</th>
                <th className="px-4 py-2.5">Denomination</th>
                <th className="px-4 py-2.5">Masked Code</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Added / Delivered</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {inventory.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-2.5 font-bold">{item.brand_name}</td>
                  <td className="px-4 py-2.5 font-semibold tabular-nums">₹{item.denomination_inr}</td>
                  <td className="px-4 py-2.5 font-mono">{item.code_masked}</td>
                  <td className="px-4 py-2.5"><StatusBadge status={item.status} /></td>
                  <td className="px-4 py-2.5 text-[#6B7280]">{formatDateTime(item.delivered_at || item.created_at)}</td>
                  <td className="px-4 py-2.5 text-right">
                    {item.status === 'available' && (
                      <button onClick={() => handleDisableCode(item.id)} className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 hover:underline">
                        <Ban className="w-3 h-3" /> Disable
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {inventory.length === 0 && (
                <tr><td colSpan={6} className="text-center py-8 text-[#9CA3AF]">No inventory codes added yet. Add genuine codes above to enable instant fulfillment.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Brand Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Add Gift Card Category">
        <form onSubmit={handleCreateBrand} className="space-y-3.5">
          <input required value={bName} onChange={(e) => setBName(e.target.value)} placeholder="Brand Name (e.g. Nykaa)" className="w-full h-11 px-3.5 rounded-xl bg-[#F2F4F7] border border-[#E5E7EB] text-sm" />
          <input required value={bCategory} onChange={(e) => setBCategory(e.target.value)} placeholder="Category (Quick Commerce / Food & Dining / Shopping / Digital)" className="w-full h-11 px-3.5 rounded-xl bg-[#F2F4F7] border border-[#E5E7EB] text-sm" />
          <input value={bDesc} onChange={(e) => setBDesc(e.target.value)} placeholder="Short description" className="w-full h-11 px-3.5 rounded-xl bg-[#F2F4F7] border border-[#E5E7EB] text-sm" />
          <input required value={bDenoms} onChange={(e) => setBDenoms(e.target.value)} placeholder="Denominations INR comma-separated (100,250,500,1000)" className="w-full h-11 px-3.5 rounded-xl bg-[#F2F4F7] border border-[#E5E7EB] text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-semibold text-[#374151]">Primary Color <input type="color" value={bColor} onChange={(e) => setBColor(e.target.value)} className="w-full h-9 rounded mt-1" /></label>
            <label className="text-xs font-semibold text-[#374151]">Accent Color <input type="color" value={bAccent} onChange={(e) => setBAccent(e.target.value)} className="w-full h-9 rounded mt-1" /></label>
          </div>
          <button disabled={busy} className="w-full h-11 rounded bg-[#003366] text-white text-sm font-bold disabled:opacity-50">
            {busy ? 'Creating...' : 'Create Gift Card Category'}
          </button>
        </form>
      </Modal>

      {/* Add Genuine Code Modal */}
      <Modal open={Boolean(stockTarget)} onClose={() => setStockTarget(null)} title={`Add Genuine ${stockTarget?.name || ''} Code`} subtitle="Encrypted with AES-256-GCM before storage.">
        <form onSubmit={handleAddInventory} className="space-y-3.5">
          <input type="number" required value={stDenom} onChange={(e) => setStDenom(e.target.value)} placeholder="Denomination (INR)" className="w-full h-11 px-3.5 rounded-xl bg-[#F2F4F7] border border-[#E5E7EB] text-sm" />
          <input type="text" required minLength={6} value={stCode} onChange={(e) => setStCode(e.target.value)} placeholder="Genuine Voucher Code" className="w-full h-11 px-3.5 rounded-xl bg-[#F2F4F7] border border-[#E5E7EB] text-sm font-mono" />
          <div className="grid grid-cols-2 gap-3">
            <input type="text" value={stPin} onChange={(e) => setStPin(e.target.value)} placeholder="PIN (optional)" className="w-full h-10 px-3 rounded-xl bg-[#F2F4F7] border border-[#E5E7EB] text-xs font-mono" />
            <input type="text" value={stExpiry} onChange={(e) => setStExpiry(e.target.value)} placeholder="Expiry (YYYY-MM-DD)" className="w-full h-10 px-3 rounded-xl bg-[#F2F4F7] border border-[#E5E7EB] text-xs" />
          </div>
          <button disabled={busy} className="w-full h-11 rounded bg-[#003366] text-white text-sm font-bold disabled:opacity-50">
            {busy ? 'Encrypting & Saving...' : 'Add to Inventory'}
          </button>
        </form>
      </Modal>
    </div>
  );
};
