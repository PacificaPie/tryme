-- Append-only cover audit. Existing discovery audit rows and snapshots stay intact.
CREATE TABLE ft_operation_cover_actions (
  seq integer PRIMARY KEY AUTOINCREMENT,
  work_id text NOT NULL REFERENCES ft_works(id),
  revision integer NOT NULL CHECK(revision > 0),
  action text NOT NULL DEFAULT 'cover' CHECK(action = 'cover'),
  actor_id text NOT NULL,
  reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 1000),
  before_json text NOT NULL CHECK(json_valid(before_json)),
  after_json text NOT NULL CHECK(json_valid(after_json)),
  idempotency_key text NOT NULL,
  request_hash text NOT NULL,
  metadata_id text NOT NULL UNIQUE,
  initial_metadata_id text NOT NULL,
  cover_key text NOT NULL,
  cover_mime text NOT NULL CHECK(cover_mime IN ('image/png','image/jpeg','image/webp')),
  created_at text NOT NULL,
  UNIQUE(work_id, revision),
  UNIQUE(actor_id, idempotency_key)
);
--> statement-breakpoint
CREATE TRIGGER ft_operation_cover_apply AFTER INSERT ON ft_operation_cover_actions
BEGIN
  INSERT INTO ft_work_metadata(id,work_id,name,description,cover_key,cover_mime,created_at,created_by)
    SELECT NEW.initial_metadata_id,w.id,w.name,w.description,v.cover_key,v.cover_mime,w.created_at,NEW.actor_id
    FROM ft_works w JOIN ft_work_versions v ON v.work_id=w.id AND v.ordinal=1
    WHERE w.id=NEW.work_id AND w.initial_metadata_id IS NULL;
  INSERT INTO ft_work_metadata(id,work_id,name,description,cover_key,cover_mime,created_at,created_by)
    SELECT NEW.metadata_id,id,name,description,NEW.cover_key,NEW.cover_mime,NEW.created_at,NEW.actor_id
    FROM ft_works WHERE id=NEW.work_id;
  UPDATE ft_works SET current_metadata_id=NEW.metadata_id,
    initial_metadata_id=COALESCE(initial_metadata_id,NEW.initial_metadata_id),revision=revision+1,updated_at=NEW.created_at
    WHERE id=NEW.work_id;
  INSERT INTO ft_work_operations(work_id,revision,hidden,excluded,boost,updated_at)
    VALUES(NEW.work_id,NEW.revision,0,0,0,NEW.created_at)
    ON CONFLICT(work_id) DO UPDATE SET revision=excluded.revision,updated_at=excluded.updated_at;
END;
--> statement-breakpoint
CREATE TRIGGER ft_operation_cover_no_update BEFORE UPDATE ON ft_operation_cover_actions
BEGIN SELECT RAISE(ABORT,'OPERATIONS_AUDIT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER ft_operation_cover_no_delete BEFORE DELETE ON ft_operation_cover_actions
BEGIN SELECT RAISE(ABORT,'OPERATIONS_AUDIT_IMMUTABLE'); END;
--> statement-breakpoint
-- Idempotency keys are shared with ordinary operations, even when two different
-- works/actions race between the initial replay read and the final INSERT.
CREATE TRIGGER ft_operation_cover_key BEFORE INSERT ON ft_operation_cover_actions
WHEN EXISTS(SELECT 1 FROM ft_operation_actions WHERE actor_id=NEW.actor_id AND idempotency_key=NEW.idempotency_key)
BEGIN SELECT RAISE(ABORT,'OPERATIONS_KEY_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER ft_operation_action_cover_key BEFORE INSERT ON ft_operation_actions
WHEN EXISTS(SELECT 1 FROM ft_operation_cover_actions WHERE actor_id=NEW.actor_id AND idempotency_key=NEW.idempotency_key)
BEGIN SELECT RAISE(ABORT,'OPERATIONS_KEY_CONFLICT'); END;
