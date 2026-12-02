-- Private bookmarks: at most one row per work and account, read only by that
-- account. Unlike ft_work_likes this table has no triggers: a favourite never
-- notifies the creator and feeds no count, ranking credit or analytics.
-- 0020 stays reserved. Additive only: no existing row is rewritten or backfilled.
CREATE TABLE ft_work_favorites (
  work_id text NOT NULL REFERENCES ft_works(id),
  actor_id text NOT NULL,
  created_at text NOT NULL,
  PRIMARY KEY (work_id, actor_id)
);
-- "My favourites, newest first" and the per-account write cap both read by actor.
CREATE INDEX ft_work_favorites_actor_created ON ft_work_favorites(actor_id, created_at, work_id);
