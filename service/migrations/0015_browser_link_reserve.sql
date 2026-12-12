ALTER TABLE login_links ADD COLUMN browser_reserve INTEGER NOT NULL DEFAULT 0
  CHECK (browser_reserve = 0 OR (browser_reserve = 1 AND purpose = 'login'));

CREATE TABLE link_browser_proofs (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  browser_hash TEXT NOT NULL CHECK (length(browser_hash) <= 64),
  expires_at INTEGER NOT NULL,
  UNIQUE (account_id, browser_hash)
);
CREATE INDEX link_browser_proofs_expires ON link_browser_proofs (expires_at);

CREATE TRIGGER link_browser_proofs_mailbox_changed AFTER UPDATE OF email_hash, email_verified_at ON accounts
WHEN NEW.email_hash IS NOT OLD.email_hash OR NEW.email_verified_at IS NOT OLD.email_verified_at
BEGIN DELETE FROM link_browser_proofs WHERE account_id = NEW.id; END;

DROP TRIGGER login_links_per_mailbox;
CREATE TRIGGER login_links_per_mailbox BEFORE INSERT ON login_links
WHEN NEW.browser_reserve = 0
  AND (SELECT COUNT(*) FROM login_links WHERE email_hash = NEW.email_hash AND browser_reserve = 0 AND created_at > NEW.created_at - 86400)
    >= COALESCE((SELECT CAST(value AS INTEGER) FROM settings WHERE key = 'rate.link_per_mailbox_per_day'), 10)
BEGIN SELECT RAISE(ABORT, 'limit:rate_limited'); END;

-- Keep the reserve timestamp independently of link expiry, consumption and cleanup.
-- The counter, link and outbox message commit together.
CREATE TRIGGER login_links_browser_reserve BEFORE INSERT ON login_links
WHEN NEW.browser_reserve = 1
BEGIN
  SELECT RAISE(ABORT, 'limit:rate_limited')
  WHERE COALESCE((SELECT CAST(value AS INTEGER) FROM settings WHERE key = 'rate.link_per_mailbox_per_hour'), 3) <= 0
    OR COALESCE((SELECT CAST(value AS INTEGER) FROM settings WHERE key = 'rate.link_per_mailbox_per_day'), 10) <= 0
    OR EXISTS (
      SELECT 1 FROM rate_counters
      WHERE key = 'browser-link-reserve:' || NEW.email_hash AND window_start > NEW.created_at - 86400
    );
  INSERT INTO rate_counters (key, window_start, count) VALUES ('browser-link-reserve:' || NEW.email_hash, NEW.created_at, 1);
END;
