-- Variants follow the exact source cover, including restored metadata.
CREATE TABLE ft_game_portraits (
 work_id TEXT NOT NULL REFERENCES ft_works(id) ON DELETE CASCADE,
 source_key TEXT NOT NULL PRIMARY KEY,
 object_key TEXT NOT NULL UNIQUE,
 mime TEXT NOT NULL
);
CREATE INDEX ft_portraits_work ON ft_game_portraits(work_id);
