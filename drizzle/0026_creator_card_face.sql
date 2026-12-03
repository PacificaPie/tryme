-- The portrait face of the default card: a stable public code per account (the
-- QR on the card), a creator number, an optional latin name and portrait, and a
-- per-creator play counter. Additive only: no existing value is rewritten, and a
-- Worker deployed before this migration keeps working without reading any of it.
ALTER TABLE ft_profiles ADD COLUMN latin_name text NOT NULL DEFAULT '';
ALTER TABLE ft_profiles ADD COLUMN portrait_url text NOT NULL DEFAULT '';
-- Random, unrelated to the account id, assigned once and never changed.
ALTER TABLE ft_profiles ADD COLUMN public_code text;
-- Creator number in the order of each account's first saved card.
ALTER TABLE ft_profiles ADD COLUMN serial integer;
ALTER TABLE ft_profiles ADD COLUMN joined_at text NOT NULL DEFAULT '';

UPDATE ft_profiles SET public_code=lower(hex(randomblob(5))) WHERE public_code IS NULL;
UPDATE ft_profiles SET
  serial=(SELECT ranked.n FROM (
    SELECT author_id,ROW_NUMBER() OVER (ORDER BY MIN(created_at),author_id) AS n FROM ft_cards GROUP BY author_id
  ) ranked WHERE ranked.author_id=ft_profiles.id),
  joined_at=COALESCE((SELECT MIN(created_at) FROM ft_cards WHERE author_id=ft_profiles.id),'')
WHERE id IN (SELECT author_id FROM ft_cards);
CREATE UNIQUE INDEX ft_profiles_public_code ON ft_profiles(public_code);
CREATE UNIQUE INDEX ft_profiles_serial ON ft_profiles(serial);

-- Every later profile row gets its code here, whichever statement creates it.
CREATE TRIGGER ft_profiles_assign_public_code AFTER INSERT ON ft_profiles WHEN NEW.public_code IS NULL BEGIN
  UPDATE ft_profiles SET public_code=lower(hex(randomblob(5))) WHERE id=NEW.id;
END;
-- The creator number is taken once, when an account saves its first card. A first
-- card is written before its profile row, so either insert can be the one that assigns.
CREATE TRIGGER ft_cards_assign_creator_serial AFTER INSERT ON ft_cards BEGIN
  UPDATE ft_profiles SET serial=(SELECT COALESCE(MAX(serial),0)+1 FROM ft_profiles),joined_at=NEW.created_at
    WHERE id=NEW.author_id AND serial IS NULL;
END;
CREATE TRIGGER ft_profiles_assign_creator_serial AFTER INSERT ON ft_profiles
  WHEN NEW.serial IS NULL AND EXISTS (SELECT 1 FROM ft_cards WHERE author_id=NEW.id) BEGIN
  UPDATE ft_profiles SET serial=(SELECT COALESCE(MAX(serial),0)+1 FROM ft_profiles),
    joined_at=(SELECT MIN(created_at) FROM ft_cards WHERE author_id=NEW.id) WHERE id=NEW.id;
END;

-- "Plays" on a card: other people starting to play this creator's works. Kept
-- as a counter so a public card read never scans the event log.
CREATE TABLE ft_creator_stats (
  owner_id text PRIMARY KEY,
  plays integer NOT NULL DEFAULT 0,
  updated_at text NOT NULL
);
INSERT INTO ft_creator_stats (owner_id,plays,updated_at)
  SELECT w.author_id,COUNT(*),MAX(e.received_at) FROM ft_events e JOIN ft_works w ON w.id=e.work_id
  WHERE e.event_type='play_start' AND e.actor_id<>w.author_id GROUP BY w.author_id;
CREATE TRIGGER ft_count_creator_play AFTER INSERT ON ft_events WHEN NEW.event_type='play_start' BEGIN
  INSERT OR IGNORE INTO ft_creator_stats (owner_id,plays,updated_at)
    SELECT author_id,0,NEW.received_at FROM ft_works WHERE id=NEW.work_id AND author_id<>NEW.actor_id;
  UPDATE ft_creator_stats SET plays=plays+1,updated_at=NEW.received_at
    WHERE owner_id=(SELECT author_id FROM ft_works WHERE id=NEW.work_id AND author_id<>NEW.actor_id);
END;
