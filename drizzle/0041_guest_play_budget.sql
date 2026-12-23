-- From 2026-12-23 a signed-out visitor may open a listed work and play or browse it, at the product
-- owner's request. What a visitor does is recorded like an account's play, under an actor id that
-- starts with "guest:" and holds a random id their own browser made (lib/funtrack/guest-play-routes.mjs),
-- so every count that includes guests can leave them out again without changing a table.
--
-- Anyone can make up a new guest id, so a limit per guest bounds nothing. This single row bounds how
-- much all guests together may write in one minute. Past it a visitor's play still opens and is simply
-- not recorded; accounts are not part of it. The row is created by the first guest write.
CREATE TABLE ft_guest_budget (
  id integer PRIMARY KEY NOT NULL CHECK (id = 1),
  minute text NOT NULL,
  writes integer NOT NULL
);

-- A visitor's look at a work is a view, not a person. "People who looked" on a creator's card
-- (drizzle/0035_creator_card_counts.sql) stays a count of accounts: nothing but the browser itself
-- says that two guest ids are two people, and anyone could add any number of them. The trigger is
-- the 0035 one with guests left out; the counter it feeds is unchanged.
DROP TRIGGER ft_note_creator_viewer;
CREATE TRIGGER ft_note_creator_viewer AFTER INSERT ON ft_events WHEN NEW.event_type='work_view' AND NEW.actor_id NOT LIKE 'guest:%' BEGIN
  INSERT OR IGNORE INTO ft_creator_viewers (owner_id,actor_id,first_at)
    SELECT author_id,NEW.actor_id,NEW.received_at FROM ft_works WHERE id=NEW.work_id;
END;
