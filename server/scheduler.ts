import { execute, nowIso, queryAll, runInTransaction } from './db.js';
import { purgeExpiredSessions } from './auth.js';
import { formatUsdt } from './decimal.js';

export async function scanOverdueDeposits(): Promise<number> {
  const ts = nowIso();
  let updatedCount = 0;

  await runInTransaction(async (client) => {
    const overdue = await queryAll<{
      id: number;
      reference_code: string;
      amount_micro: string;
      network: string;
    }>(
      `SELECT id, reference_code, amount_micro::text AS amount_micro, network
       FROM deposits
       WHERE status IN ('pending_review', 'under_verification')
         AND review_deadline_at <= $1`,
      [ts],
      client,
    );

    for (const dep of overdue) {
      const res = await execute(
        `UPDATE deposits
         SET status = 'requires_attention',
             overdue_notified_at = COALESCE(overdue_notified_at, $1),
             updated_at = $1
         WHERE id = $2 AND status IN ('pending_review', 'under_verification')`,
        [ts, dep.id],
        client,
      );
      if (res.rowCount === 1) {
        updatedCount += 1;
        await execute(
          `INSERT INTO admin_notifications (type, title, message, entity_type, entity_id, created_at)
           VALUES ('deposit_overdue', $1, $2, 'deposit', $3, $4)`,
          [
            'Overdue Deposit Requires Attention',
            `Deposit ${dep.reference_code} (${formatUsdt(BigInt(dep.amount_micro))} USDT via ${dep.network}) exceeded the 2-hour review window.`,
            dep.id,
            ts,
          ],
          client,
        );
      }
    }

    const overdueInr = await queryAll<{
      id: number;
      reference_code: string;
      method: string;
    }>(
      `SELECT id, reference_code, method
       FROM inr_deposits
       WHERE status IN ('pending_review', 'under_verification')
         AND review_deadline_at <= $1`,
      [ts],
      client,
    );

    for (const dep of overdueInr) {
      const res = await execute(
        `UPDATE inr_deposits
         SET status = 'requires_attention',
             overdue_notified_at = COALESCE(overdue_notified_at, $1),
             updated_at = $1
         WHERE id = $2 AND status IN ('pending_review', 'under_verification')`,
        [ts, dep.id],
        client,
      );
      if (res.rowCount === 1) {
        updatedCount += 1;
        await execute(
          `INSERT INTO admin_notifications (type, title, message, entity_type, entity_id, created_at)
           VALUES ('inr_deposit_overdue', $1, $2, 'inr_deposit', $3, $4)`,
          [
            'Overdue INR Deposit Requires Attention',
            `INR deposit ${dep.reference_code} (${dep.method}) exceeded the 2-hour review window.`,
            dep.id,
            ts,
          ],
          client,
        );
      }
    }
  });

  return updatedCount;
}

let timerHandle: NodeJS.Timeout | null = null;

export function startBackgroundJobs(): void {
  void scanOverdueDeposits().catch((err) => console.error('[scheduler]', err instanceof Error ? err.message : err));
  void purgeExpiredSessions().catch((err) => console.error('[scheduler]', err instanceof Error ? err.message : err));
  timerHandle = setInterval(() => {
    void scanOverdueDeposits().catch((err) => console.error('[scheduler]', err instanceof Error ? err.message : err));
    void purgeExpiredSessions().catch((err) => console.error('[scheduler]', err instanceof Error ? err.message : err));
  }, 30_000);
  timerHandle.unref?.();
}

export function stopBackgroundJobs(): void {
  if (timerHandle) {
    clearInterval(timerHandle);
    timerHandle = null;
  }
}
