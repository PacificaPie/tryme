-- Quota ledger for the AI helpers (description polish, cover, portrait). One row per attempt.
-- It holds who asked, for which helper, through which provider and model, and how it ended.
-- It never holds a prompt, a photo, a screenshot or a generated result: none of those are stored anywhere.
-- status is 'running', 'done' or 'failed'; reason is the API error code of a failed attempt and nothing else.
-- Daily limits count 'done' rows, plus 'running' rows for a few minutes; 'failed' rows are not counted.
-- Additive only: no existing table or row is touched.
CREATE TABLE ft_ai_attempts (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  kind text NOT NULL,
  status text NOT NULL,
  provider text NOT NULL,
  model text NOT NULL,
  reason text,
  created_at text NOT NULL,
  finished_at text
);
-- "How many of this helper has this account used today".
CREATE INDEX ft_ai_attempts_owner_kind_created ON ft_ai_attempts(owner_id, kind, created_at);
-- "How many has the whole site used today".
CREATE INDEX ft_ai_attempts_created ON ft_ai_attempts(created_at);
