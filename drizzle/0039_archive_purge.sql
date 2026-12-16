-- No titles, snapshots or files in deletion markers. Reject delayed writes.
CREATE TABLE ft_purged_works (id TEXT PRIMARY KEY, guard INTEGER NOT NULL CHECK(guard=1));
CREATE TABLE ft_purge_objects (owner_id TEXT NOT NULL, object_key TEXT PRIMARY KEY);
CREATE TRIGGER ft_card_no_purged_work BEFORE INSERT ON ft_cards
WHEN EXISTS (SELECT 1 FROM json_each(NEW.snapshot_json,'$.works') j JOIN ft_purged_works p ON p.id=json_extract(j.value,'$.id'))
BEGIN SELECT RAISE(ABORT,'purged work'); END;
CREATE TRIGGER ft_draft_no_purged_work BEFORE INSERT ON ft_card_drafts
WHEN EXISTS (SELECT 1 FROM json_each(NEW.content_json,'$.ids') j JOIN ft_purged_works p ON p.id=j.value)
 OR EXISTS (SELECT 1 FROM json_each(NEW.content_json,'$.update.works') j JOIN ft_purged_works p ON p.id=json_extract(j.value,'$.id'))
BEGIN SELECT RAISE(ABORT,'purged work'); END;
CREATE TRIGGER ft_draft_update_no_purged_work BEFORE UPDATE OF content_json ON ft_card_drafts
WHEN EXISTS (SELECT 1 FROM json_each(NEW.content_json,'$.ids') j JOIN ft_purged_works p ON p.id=j.value)
 OR EXISTS (SELECT 1 FROM json_each(NEW.content_json,'$.update.works') j JOIN ft_purged_works p ON p.id=json_extract(j.value,'$.id'))
BEGIN SELECT RAISE(ABORT,'purged work'); END;

-- Preserve the global spend counters without retaining user or work identifiers.
CREATE TABLE ft_purged_media_usage (
 kind TEXT NOT NULL CHECK(kind IN ('cover','video')),
 day TEXT NOT NULL,
 reserved_seconds INTEGER NOT NULL,
 PRIMARY KEY(kind,day)
);
