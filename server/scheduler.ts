import { db, runInTransaction } from './db.js';
import { purgeExpiredSessions } from './auth.js';
import { formatUsdt } from './decimal.js';

/**
 * Automatically monitors pending deposits whose 2-hour review deadline has expired.
 * - NEVER auto-approves any deposit!
 * - Transitions overdue deposits to 'requires_attention'.
 * - Creates an admin notification so admins immediately see overdue reviews.
 */
export function scanOverdueDeposits(): number {
  const nowIso = new Date().toISOString();
  let updatedCount = 0;

  runInTransaction(() => {
    const overdue = db.prepare(`
      SELECT id, reference_code, amount_micro, network, user_id
      FROM deposits
      WHERE status IN ('pending_review', 'under_verification')
        AND review_deadline_at <= ?
    `).all(nowIso) as Array<{
      id: number;
      reference_code: string;
      amount_micro: number;
      network: string;
      user_id: number;
    }>;

    const updateStmt = db.prepare(`
      UPDATE deposits
      SET status = 'requires_attention',
          overdue_notified_at = COALESCE(overdue_notified_at, ?),
          updated_at = ?
      WHERE id = ? AND status IN ('pending_review', 'under_verification')
    `);

    const notifStmt = db.prepare(`
      INSERT INTO admin_notifications (type, title, message, entity_type, entity_id)
      VALUES ('deposit_overdue', ?, ?, 'deposit', ?)
    `);

    for (const dep of overdue) {
      const res = updateStmt.run(nowIso, nowIso, dep.id);
      if (res.changes === 1) {
        updatedCount += 1;
        notifStmt.run(
          'Overdue Deposit Requires Attention',
          `Deposit ${dep.reference_code} (${formatUsdt(dep.amount_micro)} USDT via ${dep.network}) exceeded the 2-hour review window.`,
          dep.id,
        );
      }
    }

    const overdueInr = db.prepare(`
      SELECT id, reference_code, amount_inr_paise, method
      FROM inr_deposits
      WHERE status IN ('pending_review', 'under_verification')
        AND review_deadline_at <= ?
    `).all(nowIso) as Array<{
      id: number;
      reference_code: string;
      amount_inr_paise: number;
      method: string;
    }>;

    const updateInrStmt = db.prepare(`
      UPDATE inr_deposits
      SET status = 'requires_attention',
          overdue_notified_at = COALESCE(overdue_notified_at, ?),
          updated_at = ?
      WHERE id = ? AND status IN ('pending_review', 'under_verification')
    `);

    const notifInrStmt = db.prepare(`
      INSERT INTO admin_notifications (type, title, message, entity_type, entity_id)
      VALUES ('inr_deposit_overdue', ?, ?, 'inr_deposit', ?)
    `);

    for (const dep of overdueInr) {
      const res = updateInrStmt.run(nowIso, nowIso, dep.id);
      if (res.changes === 1) {
        updatedCount += 1;
        notifInrStmt.run(
          'Overdue INR Deposit Requires Attention',
          `INR deposit ${dep.reference_code} (${dep.method}) exceeded the 2-hour review window.`,
          dep.id,
        );
      }
    }
  });

  return updatedCount;
}

let timerHandle: NodeJS.Timeout | null = null;

export function startBackgroundJobs(): void {
  scanOverdueDeposits();
  purgeExpiredSessions();
  timerHandle = setInterval(() => {
    try {
      scanOverdueDeposits();
      purgeExpiredSessions();
    } catch (err) {
      console.error('[scheduler] error during background check:', err instanceof Error ? err.message : err);
    }
  }, 30_000);
  timerHandle.unref?.();
}

export function stopBackgroundJobs(): void {
  if (timerHandle) {
    clearInterval(timerHandle);
    timerHandle = null;
  }
}
