-- Additive: no inferred targets or notification backfill for historical @text.
-- Like notification sources, target IDs intentionally have no FK: deleting a
-- target must not erase the reply, its receipt, or the original routing evidence.
ALTER TABLE ft_comments ADD COLUMN reply_to_id text;
ALTER TABLE ft_comments ADD COLUMN reply_to_author_id text
  CHECK ((reply_to_id IS NULL) = (reply_to_author_id IS NULL));

-- The application resolves the author; this transaction-time check also protects
-- against deletion between lookup and insert, and against mismatched raw writes.
CREATE TRIGGER ft_validate_comment_reply_target BEFORE INSERT ON ft_comments
WHEN NEW.reply_to_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT,'INVALID_COMMENT_REPLY_TARGET') WHERE NOT EXISTS (
    SELECT 1 FROM ft_comments target JOIN ft_comments root ON root.id=NEW.parent_id
    WHERE target.id=NEW.reply_to_id AND target.author_id=NEW.reply_to_author_id
      AND target.work_id=NEW.work_id AND root.work_id=NEW.work_id AND root.parent_id IS NULL
      AND (target.id=root.id OR target.parent_id=root.id)
  );
END;

DROP TRIGGER ft_notify_comment;
CREATE TRIGGER ft_notify_comment AFTER INSERT ON ft_comments BEGIN
  -- Concrete target and root author both get replies; UNION and the event index
  -- deduplicate overlaps. Old clients with no target retain root-only routing.
  INSERT OR IGNORE INTO ft_notifications(recipient_id,actor_id,kind,target_id,work_id,created_at)
    SELECT recipient_id,NEW.author_id,'reply',NEW.id,NEW.work_id,NEW.created_at FROM (
      SELECT NEW.reply_to_author_id AS recipient_id WHERE NEW.reply_to_id IS NOT NULL
      UNION
      SELECT author_id FROM ft_comments WHERE id=NEW.parent_id AND work_id=NEW.work_id
    ) WHERE recipient_id<>NEW.author_id;
  -- The owner gets a comment event only if they did not already get a reply.
  INSERT OR IGNORE INTO ft_notifications(recipient_id,actor_id,kind,target_id,work_id,created_at)
    SELECT w.author_id,NEW.author_id,'comment',NEW.id,NEW.work_id,NEW.created_at
    FROM ft_works w WHERE w.id=NEW.work_id AND w.author_id<>NEW.author_id
      AND NOT EXISTS (SELECT 1 FROM ft_notifications n WHERE n.target_id=NEW.id AND n.recipient_id=w.author_id AND n.kind='reply');
END;
