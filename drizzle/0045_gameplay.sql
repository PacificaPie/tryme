-- Nullable and additive. Old games have no asserted genre.
ALTER TABLE ft_works ADD COLUMN gameplay TEXT CHECK(gameplay IN ('casual','action','puzzle','party','simulation','story'));
CREATE TRIGGER ft_forget_gameplay AFTER UPDATE OF category ON ft_work_discovery
WHEN OLD.category='game' AND NEW.category<>'game'
BEGIN
  UPDATE ft_works SET gameplay=NULL WHERE id=NEW.work_id AND gameplay IS NOT NULL;
END;
