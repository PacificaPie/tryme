-- Each ephemeral page visit only advances. No URL, account, per-work identifier or event payload.
CREATE TABLE ft_site_reach (
  day TEXT NOT NULL, visit TEXT NOT NULL, channel TEXT NOT NULL, device TEXT NOT NULL,
  entry TEXT NOT NULL, surface TEXT NOT NULL,
  stage INTEGER NOT NULL CHECK(stage BETWEEN 0 AND 5),
  direct INTEGER NOT NULL CHECK(direct BETWEEN 0 AND 3),
  second INTEGER NOT NULL CHECK(second IN (0,1)),
  PRIMARY KEY(day,visit)
) WITHOUT ROWID;
CREATE TABLE ft_reach_budget (
  day TEXT PRIMARY KEY NOT NULL, minute TEXT NOT NULL, writes INTEGER NOT NULL, peak INTEGER NOT NULL
);
-- Only actual changes spend the shared budget. The cap and increment are in one statement.
CREATE TRIGGER ft_reach_insert AFTER INSERT ON ft_site_reach BEGIN
  INSERT INTO ft_reach_budget VALUES(NEW.day,strftime('%H:%M','now'),1,1)
    ON CONFLICT(day) DO UPDATE SET minute=excluded.minute,
      peak=max(peak,iif(minute=excluded.minute,writes+1,1)),
      writes=iif(minute=excluded.minute,writes+1,1);
END;
CREATE TRIGGER ft_reach_update AFTER UPDATE ON ft_site_reach BEGIN
  INSERT INTO ft_reach_budget VALUES(NEW.day,strftime('%H:%M','now'),1,1)
    ON CONFLICT(day) DO UPDATE SET minute=excluded.minute,
      peak=max(peak,iif(minute=excluded.minute,writes+1,1)),
      writes=iif(minute=excluded.minute,writes+1,1);
END;
