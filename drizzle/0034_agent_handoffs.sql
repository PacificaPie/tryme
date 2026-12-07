CREATE TABLE ft_agent_handoffs (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  code_hash text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','uploaded','claimed','replaced','locked')),
  failed_attempts integer NOT NULL DEFAULT 0,
  created_at text NOT NULL,
  code_expires_at text NOT NULL,
  uploaded_at text,
  keep_until text,
  claimed_at text,
  name text,
  description text,
  category text,
  filename text,
  game_key text,
  game_bytes integer,
  content_hash text,
  cover_key text,
  cover_mime text
);
CREATE INDEX ft_agent_handoffs_owner ON ft_agent_handoffs(owner_id, created_at);
