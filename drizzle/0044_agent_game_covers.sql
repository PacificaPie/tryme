-- Existing one-cover handoffs keep their original meaning.
ALTER TABLE ft_agent_handoffs ADD COLUMN devices TEXT CHECK (devices IN ('desktop','mobile','both'));
ALTER TABLE ft_agent_handoffs ADD COLUMN portrait_key TEXT;
ALTER TABLE ft_agent_handoffs ADD COLUMN portrait_mime TEXT;
