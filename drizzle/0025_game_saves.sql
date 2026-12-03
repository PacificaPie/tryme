-- A player's progress in a hosted work, kept with their account so it follows them across visits and devices.
-- One row per player and work, not per version: an updated game still finds what its earlier version saved.
-- The whole save is replaced on each write. Saves are not analytics: writing one never needs or creates a
-- play session or an event.
CREATE TABLE ft_work_saves (
  actor_id TEXT NOT NULL,
  work_id TEXT NOT NULL REFERENCES ft_works(id),
  data_json TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (actor_id, work_id)
);
CREATE INDEX ft_work_saves_work ON ft_work_saves(work_id);
