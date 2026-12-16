-- Drafts are private account state, never a public card or a feed entry.
CREATE TABLE ft_card_drafts (
  owner_id text NOT NULL,
  id text NOT NULL,
  revision integer NOT NULL,
  content_json text,
  updated_at text NOT NULL,
  PRIMARY KEY (owner_id,id)
);
CREATE INDEX ft_card_drafts_owner_updated ON ft_card_drafts(owner_id,updated_at);
