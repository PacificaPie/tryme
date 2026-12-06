-- Only whitelisted AI settings are accepted by the application. No credentials.
CREATE TABLE ft_runtime_config (
  key text PRIMARY KEY,
  value_json text NOT NULL CHECK(json_valid(value_json)),
  revision integer NOT NULL CHECK(revision > 0),
  updated_at text NOT NULL,
  updated_by text NOT NULL
);
--> statement-breakpoint
CREATE TABLE ft_runtime_config_revisions (
  seq integer PRIMARY KEY AUTOINCREMENT,
  key text NOT NULL,
  revision integer NOT NULL CHECK(revision > 0),
  value_json text NOT NULL CHECK(json_valid(value_json)),
  previous_json text NOT NULL CHECK(json_valid(previous_json)),
  actor_id text NOT NULL,
  reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 1000),
  idempotency_key text NOT NULL,
  request_hash text NOT NULL,
  created_at text NOT NULL,
  UNIQUE(key,revision),
  UNIQUE(actor_id,idempotency_key)
);
--> statement-breakpoint
CREATE TRIGGER ft_runtime_config_apply AFTER INSERT ON ft_runtime_config_revisions
BEGIN
  INSERT INTO ft_runtime_config(key,value_json,revision,updated_at,updated_by)
    VALUES(NEW.key,NEW.value_json,NEW.revision,NEW.created_at,NEW.actor_id)
    ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,revision=excluded.revision,
      updated_at=excluded.updated_at,updated_by=excluded.updated_by;
END;
--> statement-breakpoint
CREATE TRIGGER ft_runtime_config_no_update BEFORE UPDATE ON ft_runtime_config_revisions
BEGIN SELECT RAISE(ABORT,'CONFIG_AUDIT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER ft_runtime_config_no_delete BEFORE DELETE ON ft_runtime_config_revisions
BEGIN SELECT RAISE(ABORT,'CONFIG_AUDIT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE INDEX ft_discovery_category_visibility ON ft_work_discovery(category,visibility,work_id);
