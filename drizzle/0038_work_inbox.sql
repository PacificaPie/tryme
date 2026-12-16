CREATE TABLE ft_work_inbox (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0),
 content_json TEXT NOT NULL, prefix TEXT NOT NULL UNIQUE, updated_at TEXT NOT NULL
);
CREATE INDEX ft_work_inbox_owner ON ft_work_inbox(owner_id,updated_at);
CREATE TABLE ft_work_inbox_cleanup (prefix TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL);
CREATE TRIGGER ft_work_inbox_replaced AFTER UPDATE OF prefix ON ft_work_inbox
BEGIN INSERT INTO ft_work_inbox_cleanup VALUES(OLD.prefix,OLD.owner_id); END;
