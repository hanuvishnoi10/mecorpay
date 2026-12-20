import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, RefreshCw, Send, XCircle } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import type { SupportMessage, SupportTicket } from '../../lib/types';
import { formatDateTime } from '../../lib/format';

export const AdminSupportPage: React.FC = () => {
  const { success, error } = useToast();
  const [filter, setFilter] = useState<'all' | 'waiting' | 'active' | 'closed'>('all');
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [waitingCount, setWaitingCount] = useState(0);
  const [activeCount, setActiveCount] = useState(0);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [activeTicket, setActiveTicket] = useState<SupportTicket | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const selectedIdRef = useRef<number | null>(null);
  const lastMsgIdRef = useRef<number>(0);
  const endRef = useRef<HTMLDivElement | null>(null);
  const prevCountRef = useRef<number>(0);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  const loadTickets = useCallback(async () => {
    try {
      const res = await api.get<{
        tickets: SupportTicket[];
        waitingCount: number;
        activeCount: number;
      }>(`/api/admin/support/tickets?status=${filter}`);
      setTickets(res.tickets);
      setWaitingCount(res.waitingCount);
      setActiveCount(res.activeCount);
    } catch {
      // ignore transient errors during polling
    }
  }, [filter]);

  const loadConversation = useCallback(async (ticketId: number, incremental: boolean) => {
    try {
      const afterId = incremental ? lastMsgIdRef.current : 0;
      const res = await api.get<{ ticket: SupportTicket; messages: SupportMessage[] }>(
        `/api/admin/support/tickets/${ticketId}/messages?afterId=${afterId}`,
      );
      if (selectedIdRef.current !== ticketId) return;
      setActiveTicket(res.ticket);
      if (!incremental) {
        setMessages(res.messages);
        lastMsgIdRef.current = res.messages.length ? res.messages[res.messages.length - 1].id : 0;
      } else if (res.messages.length > 0) {
        setMessages((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          const fresh = res.messages.filter((m) => !seen.has(m.id));
          if (!fresh.length) return prev;
          lastMsgIdRef.current = fresh[fresh.length - 1].id;
          return [...prev, ...fresh];
        });
      }
    } catch {
      // ignore transient polling error
    }
  }, []);

  useEffect(() => {
    void loadTickets();
    const timer = window.setInterval(() => {
      void loadTickets();
      if (selectedIdRef.current) {
        void loadConversation(selectedIdRef.current, true);
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [loadTickets, loadConversation]);

  useEffect(() => {
    if (messages.length > prevCountRef.current) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
    prevCountRef.current = messages.length;
  }, [messages.length]);

  const openTicket = (id: number) => {
    setSelectedId(id);
    selectedIdRef.current = id;
    lastMsgIdRef.current = 0;
    prevCountRef.current = 0;
    setMessages([]);
    void loadConversation(id, false);
    setTickets((prev) => prev.map((t) => (t.id === id ? { ...t, unreadForAdmin: 0 } : t)));
  };

  const handleAccept = async () => {
    if (!activeTicket || busy) return;
    setBusy(true);
    try {
      const res = await api.post<{ ticket: SupportTicket; message: SupportMessage }>(
        `/api/admin/support/tickets/${activeTicket.id}/accept`,
      );
      setActiveTicket((prev) => ({ ...(prev ?? res.ticket), ...res.ticket }));
      setMessages((prev) => {
        if (prev.some((m) => m.id === res.message.id)) return prev;
        lastMsgIdRef.current = res.message.id;
        return [...prev, res.message];
      });
      success(`Accepted chat ${activeTicket.referenceCode}. You can reply now.`);
      void loadTickets();
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Unable to accept request.');
    } finally {
      setBusy(false);
    }
  };

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || !draft.trim() || busy) return;
    setBusy(true);
    try {
      const res = await api.post<{ ticket: SupportTicket; message: SupportMessage }>(
        `/api/admin/support/tickets/${activeTicket.id}/reply`,
        { body: draft.trim() },
      );
      setActiveTicket((prev) => ({ ...(prev ?? res.ticket), ...res.ticket }));
      setMessages((prev) => {
        if (prev.some((m) => m.id === res.message.id)) return prev;
        lastMsgIdRef.current = res.message.id;
        return [...prev, res.message];
      });
      setDraft('');
      void loadTickets();
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Unable to send reply.');
    } finally {
      setBusy(false);
    }
  };

  const handleClose = async () => {
    if (!activeTicket || busy) return;
    setBusy(true);
    try {
      const res = await api.post<{ ticket: SupportTicket; message: SupportMessage }>(
        `/api/admin/support/tickets/${activeTicket.id}/close`,
      );
      setActiveTicket((prev) => ({ ...(prev ?? res.ticket), ...res.ticket }));
      setMessages((prev) => {
        if (prev.some((m) => m.id === res.message.id)) return prev;
        lastMsgIdRef.current = res.message.id;
        return [...prev, res.message];
      });
      success(`Closed chat ${activeTicket.referenceCode}.`);
      void loadTickets();
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Unable to close chat.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#CBD5E1]">
        <div>
          <h1 className="text-lg font-bold text-[#1B2A3B]">Support Chat Console</h1>
          <p className="text-xs text-[#64748B]">
            Waiting requests: <strong className="text-[#B45309]">{waitingCount}</strong> · Active chats:{' '}
            <strong className="text-[#15803D]">{activeCount}</strong>
          </p>
        </div>
        <button
          onClick={() => void loadTickets()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-white border border-[#CBD5E1] hover:bg-[#F8FAFC] text-xs font-semibold text-[#1B2A3B]"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left pane: Queue list */}
        <div className="lg:col-span-4 bg-white border border-[#CBD5E1] rounded-md overflow-hidden flex flex-col max-h-[680px]">
          <div className="p-2.5 bg-[#F1F5F9] border-b border-[#CBD5E1] flex flex-wrap gap-1.5">
            {(['all', 'waiting', 'active', 'closed'] as const).map((k) => (
              <button
                key={k}
                onClick={() => setFilter(k)}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold capitalize ${
                  filter === k ? 'bg-[#1B2A3B] text-white' : 'bg-white text-[#334155] border border-[#CBD5E1]'
                }`}
              >
                {k}
                {k === 'waiting' && waitingCount > 0 ? ` (${waitingCount})` : ''}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#E2E8F0]">
            {tickets.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#64748B]">No support chats yet.</div>
            ) : (
              tickets.map((t) => {
                const selected = t.id === selectedId;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => openTicket(t.id)}
                    className={`w-full text-left px-3.5 py-3 transition ${
                      selected ? 'bg-[#EBF2FA] border-l-[3px] border-l-[#0F3D6E]' : 'hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#0F172A] truncate">
                        {t.userName || t.userEmail}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded uppercase shrink-0 ${
                          t.status === 'waiting'
                            ? 'bg-[#FEF3C7] text-[#92400E]'
                            : t.status === 'active'
                              ? 'bg-[#DCFCE7] text-[#166534]'
                              : 'bg-[#F1F5F9] text-[#64748B]'
                        }`}
                      >
                        {t.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#64748B] truncate mt-0.5">
                      {t.userEmail} · {t.referenceCode}
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-1">
                      <span className="text-[11px] text-[#334155] truncate">
                        {t.lastMessagePreview || 'No messages'}
                      </span>
                      {t.unreadForAdmin > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-[#DC2626] text-white text-[10px] font-bold shrink-0">
                          {t.unreadForAdmin}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right pane: Live conversation */}
        <div className="lg:col-span-8 bg-white border border-[#CBD5E1] rounded-md overflow-hidden flex flex-col min-h-[520px] max-h-[680px]">
          {!activeTicket ? (
            <div className="flex-1 flex items-center justify-center p-8 text-center text-xs text-[#64748B]">
              Select a support chat on the left to view messages, accept requests, and reply in real time.
            </div>
          ) : (
            <>
              <div className="px-4 py-3 bg-[#F1F5F9] border-b border-[#CBD5E1] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-[#0F172A]">
                    {activeTicket.userName}{' '}
                    <span className="text-xs font-normal text-[#64748B]">({activeTicket.userPublicId})</span>
                  </div>
                  <div className="text-[11px] text-[#475569]">
                    {activeTicket.userEmail} · {activeTicket.referenceCode}
                    {activeTicket.assignedAdminName ? ` · Agent: ${activeTicket.assignedAdminName}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {activeTicket.status === 'waiting' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleAccept}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[#15803D] hover:bg-[#166534] disabled:opacity-50 text-white text-xs font-semibold"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Accept Request
                    </button>
                  )}
                  {activeTicket.status !== 'closed' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleClose}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-[#CBD5E1] bg-white hover:bg-red-50 hover:text-red-700 hover:border-red-300 text-[#334155] text-xs font-semibold"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Close Chat
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F8FAFC]">
                {messages.map((m) => {
                  if (m.senderType === 'system') {
                    return (
                      <div key={m.id} className="flex justify-center">
                        <div className="max-w-[88%] px-3 py-1 rounded bg-[#E2E8F0] text-[#334155] text-[11px] text-center">
                          {m.body}
                        </div>
                      </div>
                    );
                  }
                  const isAdmin = m.senderType === 'admin';
                  return (
                    <div key={m.id} className={`flex flex-col ${isAdmin ? 'items-end' : 'items-start'}`}>
                      <div className="text-[10.5px] text-[#64748B] mb-0.5 px-1">
                        {isAdmin ? m.senderName : activeTicket.userName || 'User'} · {formatDateTime(m.createdAt)}
                      </div>
                      <div
                        className={`max-w-[82%] px-3.5 py-2.5 rounded-md text-[13px] leading-relaxed whitespace-pre-wrap break-words border ${
                          isAdmin
                            ? 'bg-[#1B2A3B] text-white border-[#1B2A3B]'
                            : 'bg-white text-[#1F2937] border-[#CBD5E1]'
                        }`}
                      >
                        {m.body}
                      </div>
                    </div>
                  );
                })}
                <div ref={endRef} />
              </div>

              {activeTicket.status === 'waiting' ? (
                <div className="p-3 bg-[#FFFBEB] border-t border-[#FDE68A] flex items-center justify-between gap-3">
                  <span className="text-xs text-[#92400E] font-medium">
                    Click <strong>Accept Request</strong> to connect and start replying to this user.
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleAccept}
                    className="px-3.5 py-1.5 rounded bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold shrink-0"
                  >
                    Accept Request
                  </button>
                </div>
              ) : activeTicket.status === 'closed' ? (
                <div className="p-3 bg-[#F1F5F9] border-t border-[#CBD5E1] text-center text-xs text-[#64748B]">
                  This chat session is closed.
                </div>
              ) : (
                <form onSubmit={handleReply} className="p-3 bg-white border-t border-[#CBD5E1] flex items-end gap-2">
                  <textarea
                    rows={1}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleReply(e);
                      }
                    }}
                    placeholder="Type your reply to the user…"
                    className="flex-1 min-h-[38px] max-h-28 px-3 py-2 rounded border border-[#CBD5E1] text-sm resize-none focus:outline-none focus:border-[#1967D2]"
                  />
                  <button
                    type="submit"
                    disabled={busy || !draft.trim()}
                    className="h-9 px-4 rounded bg-[#0F3D6E] hover:bg-[#164E87] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" /> Reply
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
