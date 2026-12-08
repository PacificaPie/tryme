-- A creator card prints three numbers. Two of them change meaning here, at the product owner's request
-- (2026-12-08): "plays started by other people" becomes every time a work was opened to be played or
-- browsed, and "people who bookmarked" becomes people who have looked at the creator's works. Both are
-- counted the way the data page counts 打开试玩 / 外链点击 and 访问人数, over all time and with the
-- creator's own visits included, as that page counts them by default.
--
-- They stay counters, so a public card read never scans the event log:
--   viewers    distinct signed-in accounts with a work_view on any of the creator's works
--   opens      play sessions created on the creator's hosted works, plus outbound clicks on linked ones
--   own_opens  the part of opens that is the creator's own, kept apart so that "other people only"
--              could be shown later without counting everything again
-- ft_creator_stats.plays (starts by other people) and its trigger are left as they are; nothing reads it.
ALTER TABLE ft_creator_stats ADD COLUMN viewers integer NOT NULL DEFAULT 0;
ALTER TABLE ft_creator_stats ADD COLUMN opens integer NOT NULL DEFAULT 0;
ALTER TABLE ft_creator_stats ADD COLUMN own_opens integer NOT NULL DEFAULT 0;

-- One row the first time an account looks at any work of a creator. It is what makes "people" countable
-- without reading every view again; the creator's own first look is a row too (owner_id = actor_id).
CREATE TABLE ft_creator_viewers (
  owner_id text NOT NULL,
  actor_id text NOT NULL,
  first_at text NOT NULL,
  PRIMARY KEY (owner_id,actor_id)
);

-- What has already happened.
INSERT INTO ft_creator_viewers (owner_id,actor_id,first_at)
  SELECT w.author_id,e.actor_id,MIN(e.received_at) FROM ft_events e JOIN ft_works w ON w.id=e.work_id
  WHERE e.event_type='work_view' GROUP BY w.author_id,e.actor_id;
INSERT OR IGNORE INTO ft_creator_stats (owner_id,plays,updated_at)
  SELECT owner_id,0,MAX(first_at) FROM ft_creator_viewers GROUP BY owner_id;
INSERT OR IGNORE INTO ft_creator_stats (owner_id,plays,updated_at)
  SELECT w.author_id,0,MAX(s.created_at) FROM ft_play_sessions s JOIN ft_works w ON w.id=s.work_id GROUP BY w.author_id;
INSERT OR IGNORE INTO ft_creator_stats (owner_id,plays,updated_at)
  SELECT w.author_id,0,MAX(e.received_at) FROM ft_events e JOIN ft_works w ON w.id=e.work_id
  WHERE e.event_type='outbound_click' GROUP BY w.author_id;
UPDATE ft_creator_stats SET viewers=t.n FROM (
  SELECT owner_id owner,COUNT(*) n FROM ft_creator_viewers GROUP BY owner_id
) t WHERE ft_creator_stats.owner_id=t.owner;
UPDATE ft_creator_stats SET opens=opens+t.n,own_opens=own_opens+t.own FROM (
  SELECT w.author_id owner,COUNT(*) n,SUM(s.actor_id=w.author_id) own
  FROM ft_play_sessions s JOIN ft_works w ON w.id=s.work_id GROUP BY w.author_id
) t WHERE ft_creator_stats.owner_id=t.owner;
UPDATE ft_creator_stats SET opens=opens+t.n,own_opens=own_opens+t.own FROM (
  SELECT w.author_id owner,COUNT(*) n,SUM(e.actor_id=w.author_id) own
  FROM ft_events e JOIN ft_works w ON w.id=e.work_id WHERE e.event_type='outbound_click' GROUP BY w.author_id
) t WHERE ft_creator_stats.owner_id=t.owner;

-- From here on. A view notes the pair; a new pair is one more person.
CREATE TRIGGER ft_note_creator_viewer AFTER INSERT ON ft_events WHEN NEW.event_type='work_view' BEGIN
  INSERT OR IGNORE INTO ft_creator_viewers (owner_id,actor_id,first_at)
    SELECT author_id,NEW.actor_id,NEW.received_at FROM ft_works WHERE id=NEW.work_id;
END;
CREATE TRIGGER ft_count_creator_viewer AFTER INSERT ON ft_creator_viewers BEGIN
  INSERT OR IGNORE INTO ft_creator_stats (owner_id,plays,updated_at) VALUES (NEW.owner_id,0,NEW.first_at);
  UPDATE ft_creator_stats SET viewers=viewers+1,updated_at=NEW.first_at WHERE owner_id=NEW.owner_id;
END;
-- Opening a hosted work to play or browse it creates a play session; opening a linked one is an outbound click.
CREATE TRIGGER ft_count_creator_open AFTER INSERT ON ft_play_sessions BEGIN
  INSERT OR IGNORE INTO ft_creator_stats (owner_id,plays,updated_at)
    SELECT author_id,0,NEW.created_at FROM ft_works WHERE id=NEW.work_id;
  UPDATE ft_creator_stats SET opens=opens+1,own_opens=own_opens+(owner_id=NEW.actor_id),updated_at=NEW.created_at
    WHERE owner_id=(SELECT author_id FROM ft_works WHERE id=NEW.work_id);
END;
CREATE TRIGGER ft_count_creator_outbound AFTER INSERT ON ft_events WHEN NEW.event_type='outbound_click' BEGIN
  INSERT OR IGNORE INTO ft_creator_stats (owner_id,plays,updated_at)
    SELECT author_id,0,NEW.received_at FROM ft_works WHERE id=NEW.work_id;
  UPDATE ft_creator_stats SET opens=opens+1,own_opens=own_opens+(owner_id=NEW.actor_id),updated_at=NEW.received_at
    WHERE owner_id=(SELECT author_id FROM ft_works WHERE id=NEW.work_id);
END;
