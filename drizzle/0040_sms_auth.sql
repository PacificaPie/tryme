-- Never store raw phone numbers, SMS codes, client IPs or session secrets.
CREATE TABLE ft_sms_index_key (
  id INTEGER PRIMARY KEY CHECK (id=1),
  key_tag TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE ft_sms_accounts (
  phone_tag TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE ft_sms_sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL REFERENCES ft_sms_accounts(owner_id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX ft_sms_sessions_expiry ON ft_sms_sessions(expires_at);
--> statement-breakpoint
CREATE TABLE ft_sms_requests (
  id TEXT PRIMARY KEY NOT NULL,
  phone_tag TEXT NOT NULL,
  network_tag TEXT NOT NULL,
  bind_owner TEXT NOT NULL,
  sent_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL CHECK(state IN ('pending','ready','spent'))
);
--> statement-breakpoint
CREATE INDEX ft_sms_by_time ON ft_sms_requests(sent_at);
--> statement-breakpoint
CREATE INDEX ft_sms_by_phone ON ft_sms_requests(phone_tag, sent_at);
--> statement-breakpoint
CREATE INDEX ft_sms_by_network ON ft_sms_requests(network_tag, sent_at);
