import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ChevronLeft, Clock, Send } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import type { SupportMessage, SupportTicket } from '../../lib/types';
import { formatDateTime } from '../../lib/format';

export const SupportPage: React.FC = () => {
  const { error } = useToast();
  const [ticket, setTicket] = useState<SupportTicket | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  const ticketIdRef = useRef<number | null>(null);
  const lastMsgIdRef = useRef<number>(0);
  const endRef = useRef<HTMLDivElement | null>(null);
  const prevCountRef = useRef<number>(0);

  const scrollToBottom = useCallback(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  const fetchFull = useCallback(async () => {
    try {
      const data = await api.get<{ ticket: SupportTicket | null; messages: SupportMessage[] }>(
        '/api/support/current',
      );
      setTicket(data.ticket);
      setMessages(data.messages);
      ticketIdRef.current = data.ticket?.id ?? null;
      lastMsgIdRef.current = data.messages.length ? data.messages[data.messages.length - 1].id : 0;
    } catch {
      // keep existing UI state on transient hiccup
    } finally {
      setLoading(false);
    }
  }, []);

  const pollUpdates = useCallback(async () => {
    if (!ticketIdRef.current) {
      await fetchFull();
      return;
    }
    try {
      const data = await api.get<{ ticket: SupportTicket | null; messages: SupportMessage[] }>(
        `/api/support/current?ticketId=${ticketIdRef.current}&afterId=${lastMsgIdRef.current}`,
      );
      if (!data.ticket) return;
      setTicket(data.ticket);
      if (data.messages.length > 0) {
        setMessages((prev) => {
          const existingIds = new Set(prev.map((m) => m.id));
          const fresh = data.messages.filter((m) => !existingIds.has(m.id));
          if (!fresh.length) return prev;
          lastMsgIdRef.current = fresh[fresh.length - 1].id;
          return [...prev, ...fresh];
        });
      }
    } catch {
      // ignore transient network errors during polling
    }
  }, [fetchFull]);

  useEffect(() => {
    void fetchFull();
    const timer = window.setInterval(() => {
      void pollUpdates();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [fetchFull, pollUpdates]);

  useEffect(() => {
    if (messages.length > prevCountRef.current) {
      scrollToBottom();
    }
    prevCountRef.current = messages.length;
  }, [messages.length, scrollToBottom]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;

    setSending(true);
    try {
      const data = await api.post<{ ticket: SupportTicket; messages: SupportMessage[] }>(
        '/api/support/messages',
        { body: text },
      );

      const isSwitchedTicket = ticketIdRef.current !== data.ticket.id;
      setTicket(data.ticket);
      ticketIdRef.current = data.ticket.id;

      if (isSwitchedTicket) {
        setMessages(data.messages);
        lastMsgIdRef.current = data.messages.length ? data.messages[data.messages.length - 1].id : 0;
      } else {
        setMessages((prev) => {
          const existingIds = new Set(prev.map((m) => m.id));
          const fresh = data.messages.filter((m) => !existingIds.has(m.id));
          const merged = [...prev, ...fresh];
          lastMsgIdRef.current = merged.length ? merged[merged.length - 1].id : 0;
          return merged;
        });
      }
      setDraft('');
    } catch (err) {
      error(err instanceof ApiError ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto pb-4 animate-fade-up">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3 mb-3">
        <Link
          to="/profile"
          className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F3D6E] hover:underline"
        >
          <ChevronLeft className="w-4 h-4" /> Back to Account
        </Link>
        {ticket && (
          <span className="text-[11px] font-mono text-[#64748B]">Ref: {ticket.referenceCode}</span>
        )}
      </div>

      <div className="ref-card overflow-hidden flex flex-col h-[calc(100vh-210px)] min-h-[460px] max-h-[700px]">
        {/* Header */}
        <div className="px-4 py-3 bg-[#0F3D6E] text-white flex items-center justify-between gap-3">
          <div>
            <h1 className="text-sm font-bold leading-tight">Live Support</h1>
            <p className="text-[11px] text-blue-100 mt-0.5">
              {ticket?.status === 'active' && ticket.assignedAdminName
                ? `Connected with ${ticket.assignedAdminName}`
                : ticket?.status === 'waiting'
                  ? 'Waiting for an agent to accept your request…'
                  : 'Send a message to connect with our support team'}
            </p>
          </div>
          {ticket?.status === 'active' ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-[#15803D] text-white text-[11px] font-semibold">
              <CheckCircle2 className="w-3 h-3" /> Connected
            </span>
          ) : ticket?.status === 'waiting' ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-[#D97706] text-white text-[11px] font-semibold">
              <Clock className="w-3 h-3" /> Waiting
            </span>
          ) : null}
        </div>

        {/* Status Advisory Bar */}
        {ticket?.status === 'waiting' && (
          <div className="px-4 py-2.5 bg-[#FFFBEB] border-b border-[#FDE68A] text-xs text-[#92400E] flex items-center gap-2">
            <Clock className="w-3.5 h-3.5 shrink-0 text-[#D97706]" />
            <span>No support person is connected right now. We will connect you to an agent soon.</span>
          </div>
        )}

        {/* Messages Area */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F8FAFC]">
          {loading ? (
            <div className="text-center text-xs text-[#64748B] py-10">Loading chat…</div>
          ) : messages.length === 0 ? (
            <div className="text-center py-12 px-4">
              <div className="text-sm font-bold text-[#0F3D6E]">How can we help you?</div>
              <p className="text-xs text-[#64748B] mt-1 max-w-xs mx-auto leading-relaxed">
                Send your message below. If no agent is available right now, we will connect you to an agent soon.
              </p>
            </div>
          ) : (
            messages.map((m) => {
              if (m.senderType === 'system') {
                return (
                  <div key={m.id} className="flex justify-center">
                    <div className="max-w-[88%] px-3 py-1.5 rounded bg-[#E2E8F0] text-[#334155] text-[11.5px] text-center">
                      {m.body}
                    </div>
                  </div>
                );
              }
              const isUser = m.senderType === 'user';
              return (
                <div key={m.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                  <div className="text-[10.5px] text-[#64748B] mb-0.5 px-1">
                    {isUser ? 'You' : m.senderName} · {formatDateTime(m.createdAt)}
                  </div>
                  <div
                    className={`max-w-[82%] px-3.5 py-2.5 rounded-md text-[13px] leading-relaxed whitespace-pre-wrap break-words border ${
                      isUser
                        ? 'bg-[#0F3D6E] text-white border-[#0F3D6E]'
                        : 'bg-white text-[#1F2937] border-[#CBD5E1]'
                    }`}
                  >
                    {m.body}
                  </div>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        {/* Input Composer */}
        <form onSubmit={handleSend} className="p-3 bg-white border-t border-[#D9DFE6] flex items-end gap-2">
          <textarea
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend(e);
              }
            }}
            placeholder={
              ticket?.status === 'closed'
                ? 'Chat closed — send a new message to start again…'
                : 'Type your message…'
            }
            className="flex-1 min-h-[40px] max-h-28 px-3 py-2 rounded border border-[#CBD5E1] bg-white text-sm text-[#1F2937] resize-none focus:outline-none focus:border-[#1967D2]"
          />
          <button
            type="submit"
            disabled={sending || !draft.trim()}
            className="h-10 px-4 rounded bg-[#0F3D6E] hover:bg-[#164E87] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{sending ? 'Sending' : 'Send'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
