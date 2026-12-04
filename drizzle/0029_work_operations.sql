-- Discovery controls only. Never revoke artifact/card access or author choices.
CREATE TABLE ft_work_operations (
  work_id text PRIMARY KEY REFERENCES ft_works(id),
  revision integer NOT NULL CHECK(revision > 0),
  hidden integer NOT NULL CHECK(hidden IN (0,1)),
  excluded integer NOT NULL CHECK(excluded IN (0,1)),
  boost integer NOT NULL CHECK(boost BETWEEN 0 AND 200),
  updated_at text NOT NULL
);
--> statement-breakpoint
CREATE TABLE ft_operation_actions (
  seq integer PRIMARY KEY AUTOINCREMENT,
  work_id text NOT NULL REFERENCES ft_works(id),
  revision integer NOT NULL CHECK(revision > 0),
  action text NOT NULL CHECK(action IN ('hide','restore','categorize','recommend')),
  actor_id text NOT NULL,
  reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 1000),
  before_json text NOT NULL CHECK(json_valid(before_json)),
  after_json text NOT NULL CHECK(json_valid(after_json)),
  idempotency_key text NOT NULL,
  request_hash text NOT NULL,
  created_at text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX ft_operation_work_revision ON ft_operation_actions(work_id,revision);
--> statement-breakpoint
CREATE UNIQUE INDEX ft_operation_actor_key ON ft_operation_actions(actor_id,idempotency_key);
--> statement-breakpoint
CREATE INDEX ft_operation_work_seq ON ft_operation_actions(work_id,seq);
--> statement-breakpoint
-- One INSERT SELECT checks all three revisions and captures the actual before
-- state. This trigger commits the audit, controls and category in one statement.
CREATE TRIGGER ft_operation_apply AFTER INSERT ON ft_operation_actions
BEGIN
  INSERT INTO ft_work_operations(work_id,revision,hidden,excluded,boost,updated_at)
  VALUES(NEW.work_id,NEW.revision,json_extract(NEW.after_json,'$.hidden'),
    json_extract(NEW.after_json,'$.excluded'),json_extract(NEW.after_json,'$.boost'),NEW.created_at)
  ON CONFLICT(work_id) DO UPDATE SET revision=excluded.revision,hidden=excluded.hidden,
    excluded=excluded.excluded,boost=excluded.boost,updated_at=excluded.updated_at;
  UPDATE ft_work_discovery SET category=json_extract(NEW.after_json,'$.category'),
    revision=revision+1,updated_at=NEW.created_at WHERE work_id=NEW.work_id AND NEW.action='categorize';
END;
--> statement-breakpoint
CREATE TRIGGER ft_operation_no_update BEFORE UPDATE ON ft_operation_actions
BEGIN SELECT RAISE(ABORT,'OPERATIONS_AUDIT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER ft_operation_no_delete BEFORE DELETE ON ft_operation_actions
BEGIN SELECT RAISE(ABORT,'OPERATIONS_AUDIT_IMMUTABLE'); END;
