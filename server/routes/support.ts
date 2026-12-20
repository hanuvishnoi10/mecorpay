import { Router } from 'express';
import { z } from 'zod';
import { execute, generateRefCode, logAdminActivity, nowIso, queryAll, queryOne, runInTransaction } from '../db.js';
import { requireAdmin, requireUser } from '../auth.js';
import { getClientIp } from '../security.js';

export const supportRouter = Router();
export const adminSupportRouter = Router();

// ======================== USER SUPPORT CHAT ========================
supportRouter.use(requireUser);

function formatTicket(t: Record<string, unknown>) {
  return {
    id: Number(t.id),
    referenceCode: String(t.reference_code),
    userId: Number(t.user_id),
    userPublicId: t.user_public_id ? String(t.user_public_id) : undefined,
    userEmail: t.user_email ? String(t.user_email) : undefined,
    userName: t.user_name ? String(t.user_name) : undefined,
    status: String(t.status) as 'waiting' | 'active' | 'closed',
    assignedAdminId: t.assigned_admin_id ? Number(t.assigned_admin_id) : null,
    assignedAdminName: t.assigned_admin_name ? String(t.assigned_admin_name) : null,
    acceptedAt: (t.accepted_at as string | null) ?? null,
    closedAt: (t.closed_at as string | null) ?? null,
    lastMessageAt: String(t.last_message_at),
    lastMessagePreview: t.last_message_preview ? String(t.last_message_preview) : '',
    unreadForAdmin: Number(t.unread_for_admin ?? 0),
    unreadForUser: Number(t.unread_for_user ?? 0),
    createdAt: String(t.created_at),
  };
}

function formatTicketForUser(t: Record<string, unknown>) {
  const isAssigned = Boolean(t.assigned_admin_id || t.assigned_admin_name || t.status === 'active');
  return {
    ...formatTicket(t),
    assignedAdminId: null,
    assignedAdminName: isAssigned ? 'Support Agent' : null,
  };
}

function formatMessage(m: Record<string, unknown>) {
  return {
    id: Number(m.id),
    ticketId: Number(m.ticket_id),
    senderType: String(m.sender_type) as 'user' | 'admin' | 'system',
    senderName: String(m.sender_name),
    body: String(m.body),
    createdAt: String(m.created_at),
  };
}

function formatMessageForUser(m: Record<string, unknown>) {
  const base = formatMessage(m);
  if (base.senderType === 'admin') {
    return { ...base, senderName: 'Support Agent' };
  }
  if (base.senderType === 'system' && base.body.includes('has accepted your request and joined the chat.')) {
    return { ...base, body: 'A support agent has accepted your request and joined the chat.' };
  }
  return base;
}

supportRouter.get('/current', async (req, res) => {
  const afterId = Math.max(0, Number(req.query.afterId || 0) || 0);
  const ticketIdParam = Number(req.query.ticketId || 0) || 0;

  let ticket = ticketIdParam
    ? await queryOne(
        'SELECT * FROM support_tickets WHERE id = $1 AND user_id = $2',
        [ticketIdParam, req.user!.id],
      )
    : await queryOne(
        `SELECT * FROM support_tickets
         WHERE user_id = $1
         ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'waiting' THEN 1 ELSE 2 END, id DESC
         LIMIT 1`,
        [req.user!.id],
      );

  if (!ticket) {
    res.json({ ticket: null, messages: [] });
    return;
  }

  const messages = await queryAll(
    `SELECT id, ticket_id, sender_type, sender_name, body, created_at
     FROM support_messages
     WHERE ticket_id = $1 AND id > $2
     ORDER BY id ASC
     LIMIT 300`,
    [ticket.id, afterId],
  );

  if (Number(ticket.unread_for_user || 0) > 0) {
    await execute('UPDATE support_tickets SET unread_for_user = 0 WHERE id = $1', [ticket.id]);
    ticket.unread_for_user = 0;
  }

  res.json({
    ticket: formatTicketForUser(ticket),
    messages: messages.map(formatMessageForUser),
  });
});

const sendMsgSchema = z.object({
  body: z.string().trim().min(1, 'Please enter a message').max(1500, 'Message is too long (max 1500 characters)'),
});

supportRouter.post('/messages', async (req, res) => {
  const parsed = sendMsgSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid message.' });
    return;
  }

  const ts = nowIso();
  const userId = req.user!.id;
  const userName = req.user!.full_name;
  const text = parsed.data.body;

  const result = await runInTransaction(async (client) => {
    let ticket = await queryOne(
      `SELECT * FROM support_tickets
       WHERE user_id = $1 AND status IN ('waiting', 'active')
       ORDER BY id DESC LIMIT 1 FOR UPDATE`,
      [userId],
      client,
    );

    const newMessages: Record<string, unknown>[] = [];
    let isNewTicket = false;

    if (!ticket) {
      isNewTicket = true;
      const ref = generateRefCode('SUP');
      ticket = await queryOne(
        `INSERT INTO support_tickets (
          reference_code, user_id, status, last_message_at, unread_for_admin, unread_for_user, created_at, updated_at
        ) VALUES ($1, $2, 'waiting', $3, 1, 0, $3, $3)
        RETURNING *`,
        [ref, userId, ts],
        client,
      );

      await execute(
        `INSERT INTO admin_notifications (type, title, message, entity_type, entity_id, created_at)
         VALUES ('support_request', $1, $2, 'support_ticket', $3, $4)`,
        [
          'New Support Chat Request',
          `${req.user!.email} started a support chat (${ref}). Open Support Chat to accept.`,
          ticket!.id,
          ts,
        ],
        client,
      );
    } else {
      ticket = await queryOne(
        `UPDATE support_tickets
         SET last_message_at = $1,
             unread_for_admin = unread_for_admin + 1,
             updated_at = $1
         WHERE id = $2
         RETURNING *`,
        [ts, ticket.id],
        client,
      );
    }

    const userMsg = await queryOne(
      `INSERT INTO support_messages (ticket_id, sender_type, sender_id, sender_name, body, created_at)
       VALUES ($1, 'user', $2, $3, $4, $5)
       RETURNING id, ticket_id, sender_type, sender_name, body, created_at`,
      [ticket!.id, userId, userName, text, ts],
      client,
    );
    newMessages.push(userMsg!);

    if (isNewTicket) {
      const sysMsg = await queryOne(
        `INSERT INTO support_messages (ticket_id, sender_type, sender_id, sender_name, body, created_at)
         VALUES ($1, 'system', NULL, 'Support', $2, $3)
         RETURNING id, ticket_id, sender_type, sender_name, body, created_at`,
        [
          ticket!.id,
          'No agent is connected yet. We will connect you to a support agent soon — please wait here.',
          nowIso(),
        ],
        client,
      );
      newMessages.push(sysMsg!);
    }

    return { ticket: ticket!, messages: newMessages, isNewTicket };
  });

  res.status(result.isNewTicket ? 201 : 200).json({
    ticket: formatTicketForUser(result.ticket),
    messages: result.messages.map(formatMessageForUser),
  });
});

// ======================== ADMIN SUPPORT CONSOLE ========================
adminSupportRouter.use(requireAdmin);

adminSupportRouter.get('/tickets', async (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (status !== 'all' && ['waiting', 'active', 'closed'].includes(status)) {
    clauses.push('t.status = $1');
    params.push(status);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

  const rows = await queryAll(
    `SELECT t.*,
            u.public_id AS user_public_id,
            u.email AS user_email,
            u.full_name AS user_name,
            (SELECT m.body FROM support_messages m WHERE m.ticket_id = t.id AND m.sender_type != 'system' ORDER BY m.id DESC LIMIT 1) AS last_message_preview
     FROM support_tickets t
     JOIN users u ON u.id = t.user_id
     ${where}
     ORDER BY
       CASE t.status WHEN 'waiting' THEN 0 WHEN 'active' THEN 1 ELSE 2 END,
       t.last_message_at DESC
     LIMIT 200`,
    params,
  );

  const counts = await queryOne<{ waiting: string; active: string; unread: string }>(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'waiting')::text AS waiting,
       COUNT(*) FILTER (WHERE status = 'active')::text AS active,
       COALESCE(SUM(unread_for_admin), 0)::text AS unread
     FROM support_tickets`,
  );

  res.json({
    tickets: rows.map(formatTicket),
    waitingCount: Number(counts?.waiting || 0),
    activeCount: Number(counts?.active || 0),
    unreadTotal: Number(counts?.unread || 0),
  });
});

adminSupportRouter.get('/tickets/:id/messages', async (req, res) => {
  const id = Number(req.params.id);
  const afterId = Math.max(0, Number(req.query.afterId || 0) || 0);

  const ticket = await queryOne(
    `SELECT t.*,
            u.public_id AS user_public_id,
            u.email AS user_email,
            u.full_name AS user_name
     FROM support_tickets t
     JOIN users u ON u.id = t.user_id
     WHERE t.id = $1`,
    [id],
  );
  if (!ticket) {
    res.status(404).json({ error: 'Support ticket not found.' });
    return;
  }

  const messages = await queryAll(
    `SELECT id, ticket_id, sender_type, sender_name, body, created_at
     FROM support_messages
     WHERE ticket_id = $1 AND id > $2
     ORDER BY id ASC
     LIMIT 500`,
    [id, afterId],
  );

  if (Number(ticket.unread_for_admin || 0) > 0) {
    await execute('UPDATE support_tickets SET unread_for_admin = 0 WHERE id = $1', [id]);
    ticket.unread_for_admin = 0;
  }

  res.json({
    ticket: formatTicketForUser(ticket),
    messages: messages.map(formatMessageForUser),
  });
});

adminSupportRouter.post('/tickets/:id/accept', async (req, res) => {
  const id = Number(req.params.id);
  const ts = nowIso();

  try {
    const result = await runInTransaction(async (client) => {
      const existing = await queryOne<{ id: number; status: string; reference_code: string }>(
        'SELECT id, status, reference_code FROM support_tickets WHERE id = $1 FOR UPDATE',
        [id],
        client,
      );
      if (!existing) throw new Error('NOT_FOUND');
      if (existing.status === 'closed') throw new Error('CLOSED');
      if (existing.status === 'active') throw new Error('ALREADY_ACTIVE');

      const updated = await queryOne(
        `UPDATE support_tickets
         SET status = 'active',
             assigned_admin_id = $1,
             assigned_admin_name = $2,
             accepted_at = $3,
             unread_for_admin = 0,
             unread_for_user = unread_for_user + 1,
             updated_at = $3
         WHERE id = $4
         RETURNING *`,
        [req.admin!.id, req.admin!.full_name, ts, id],
        client,
      );

      const sysMsg = await queryOne(
        `INSERT INTO support_messages (ticket_id, sender_type, sender_id, sender_name, body, created_at)
         VALUES ($1, 'system', NULL, 'Support', $2, $3)
         RETURNING id, ticket_id, sender_type, sender_name, body, created_at`,
        [id, 'A support agent has accepted your request and joined the chat.', ts],
        client,
      );

      await logAdminActivity(
        {
          adminId: req.admin!.id,
          adminEmail: req.admin!.email,
          action: 'support_ticket_accepted',
          entityType: 'support_ticket',
          entityId: id,
          details: { referenceCode: existing.reference_code },
          ipAddress: getClientIp(req),
        },
        client,
      );

      return { ticket: updated!, message: sysMsg! };
    });

    res.json({
      ticket: formatTicket(result.ticket),
      message: formatMessage(result.message),
    });
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === 'NOT_FOUND') {
        res.status(404).json({ error: 'Support ticket not found.' });
        return;
      }
      if (err.message === 'CLOSED') {
        res.status(409).json({ error: 'This support chat is already closed.' });
        return;
      }
      if (err.message === 'ALREADY_ACTIVE') {
        res.status(409).json({ error: 'This support chat has already been accepted.' });
        return;
      }
    }
    throw err;
  }
});

adminSupportRouter.post('/tickets/:id/reply', async (req, res) => {
  const id = Number(req.params.id);
  const parsed = sendMsgSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid message.' });
    return;
  }

  const ts = nowIso();
  try {
    const result = await runInTransaction(async (client) => {
      const existing = await queryOne<{ id: number; status: string }>(
        'SELECT id, status FROM support_tickets WHERE id = $1 FOR UPDATE',
        [id],
        client,
      );
      if (!existing) throw new Error('NOT_FOUND');
      if (existing.status === 'waiting') throw new Error('ACCEPT_FIRST');
      if (existing.status === 'closed') throw new Error('CLOSED');

      const msg = await queryOne(
        `INSERT INTO support_messages (ticket_id, sender_type, sender_id, sender_name, body, created_at)
         VALUES ($1, 'admin', $2, $3, $4, $5)
         RETURNING id, ticket_id, sender_type, sender_name, body, created_at`,
        [id, req.admin!.id, req.admin!.full_name, parsed.data.body, ts],
        client,
      );

      const updated = await queryOne(
        `UPDATE support_tickets
         SET last_message_at = $1,
             unread_for_user = unread_for_user + 1,
             unread_for_admin = 0,
             updated_at = $1
         WHERE id = $2
         RETURNING *`,
        [ts, id],
        client,
      );

      return { ticket: updated!, message: msg! };
    });

    res.status(201).json({
      ticket: formatTicket(result.ticket),
      message: formatMessage(result.message),
    });
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === 'NOT_FOUND') {
        res.status(404).json({ error: 'Support ticket not found.' });
        return;
      }
      if (err.message === 'ACCEPT_FIRST') {
        res.status(409).json({ error: 'Please accept the support request first before replying.' });
        return;
      }
      if (err.message === 'CLOSED') {
        res.status(409).json({ error: 'This support chat is already closed.' });
        return;
      }
    }
    throw err;
  }
});

adminSupportRouter.post('/tickets/:id/close', async (req, res) => {
  const id = Number(req.params.id);
  const ts = nowIso();

  try {
    const result = await runInTransaction(async (client) => {
      const existing = await queryOne<{ id: number; status: string; reference_code: string }>(
        'SELECT id, status, reference_code FROM support_tickets WHERE id = $1 FOR UPDATE',
        [id],
        client,
      );
      if (!existing) throw new Error('NOT_FOUND');
      if (existing.status === 'closed') throw new Error('ALREADY_CLOSED');

      const updated = await queryOne(
        `UPDATE support_tickets
         SET status = 'closed',
             closed_at = $1,
             unread_for_admin = 0,
             unread_for_user = unread_for_user + 1,
             updated_at = $1
         WHERE id = $2
         RETURNING *`,
        [ts, id],
        client,
      );

      const sysMsg = await queryOne(
        `INSERT INTO support_messages (ticket_id, sender_type, sender_id, sender_name, body, created_at)
         VALUES ($1, 'system', NULL, 'Support', $2, $3)
         RETURNING id, ticket_id, sender_type, sender_name, body, created_at`,
        [id, 'This chat session has been closed by support. Send a new message anytime if you need help again.', ts],
        client,
      );

      await logAdminActivity(
        {
          adminId: req.admin!.id,
          adminEmail: req.admin!.email,
          action: 'support_ticket_closed',
          entityType: 'support_ticket',
          entityId: id,
          details: { referenceCode: existing.reference_code },
          ipAddress: getClientIp(req),
        },
        client,
      );

      return { ticket: updated!, message: sysMsg! };
    });

    res.json({
      ticket: formatTicket(result.ticket),
      message: formatMessage(result.message),
    });
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === 'NOT_FOUND') {
        res.status(404).json({ error: 'Support ticket not found.' });
        return;
      }
      if (err.message === 'ALREADY_CLOSED') {
        res.status(409).json({ error: 'This chat is already closed.' });
        return;
      }
    }
    throw err;
  }
});
