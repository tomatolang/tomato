import type { DatabaseSync } from 'node:sqlite';
import type { Mailer } from '../src/seams/mailer';
import { transaction } from './database';

const DAILY = 90;
const MONTHLY = 2_700;
const SIGNUP_DAILY = 45;
const SIGNUP_MONTHLY = 1_350;
const NO_ACCOUNT_DAILY = 10;
const NO_ACCOUNT_MONTHLY = 300;

/** Reserve an attempt durably before calling Resend. Ambiguous outcomes consume budget too. */
export function budgetedMail(db: DatabaseSync, inner: Mailer, nowMs: () => number): Mailer {
  return {
    async send(message, priority = 'account') {
      const now = new Date(nowMs());
      const day = now.toISOString().slice(0, 10);
      const month = day.slice(0, 7);
      const year = now.getUTCFullYear();
      const monthIndex = now.getUTCMonth();
      const nextDay = Date.UTC(year, monthIndex, now.getUTCDate() + 1) / 1000;
      const nextMonth = Date.UTC(year, monthIndex + 1) / 1000;
      const limits = [
        { period: day, max: DAILY, reset: nextDay },
        { period: month, max: MONTHLY, reset: nextMonth },
      ];
      // Reserve capacity for account mail and for intentional signups.
      if (priority !== 'account') limits.push(
        { period: `${day}:signup`, max: SIGNUP_DAILY, reset: nextDay },
        { period: `${month}:signup`, max: SIGNUP_MONTHLY, reset: nextMonth },
      );
      if (priority === 'no_account') limits.push(
        { period: `${day}:no_account`, max: NO_ACCOUNT_DAILY, reset: nextDay },
        { period: `${month}:no_account`, max: NO_ACCOUNT_MONTHLY, reset: nextMonth },
      );
      const deferredUntil = transaction(db, () => {
        const count = db.prepare('SELECT attempts FROM origin_mail_budget WHERE period = ?');
        let reset = 0;
        for (const limit of limits) {
          if (Number(count.get(limit.period)?.attempts ?? 0) >= limit.max) reset = Math.max(reset, limit.reset);
        }
        if (reset > 0) return reset;
        const add = db.prepare(`INSERT INTO origin_mail_budget VALUES (?, 1)
          ON CONFLICT(period) DO UPDATE SET attempts = attempts + 1`);
        for (const { period } of limits) add.run(period);
        db.prepare('DELETE FROM origin_mail_budget WHERE period < ?').run(month);
        return 0;
      });
      if (deferredUntil > 0) return { ok: false, retryable: true, reason: 'local_mail_budget', deferredUntil };
      return inner.send(message);
    },
  };
}
