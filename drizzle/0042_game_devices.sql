-- Unmarked games retain desktop eligibility. No inferred phone support.
ALTER TABLE ft_works ADD COLUMN devices TEXT CHECK(devices IN ('desktop','mobile','both'));
CREATE TRIGGER ft_forget_game_devices AFTER UPDATE OF category ON ft_work_discovery
WHEN NEW.category <> 'game' AND OLD.category='game'
BEGIN
  UPDATE ft_works SET devices=NULL WHERE id=NEW.work_id;
END;
