-- Nullable so pre-upgrade visits stay unknown. Old collectors use named columns.
-- No additional indexes, event tables, triggers or writes per advance.
ALTER TABLE ft_site_reach ADD COLUMN site TEXT;
ALTER TABLE ft_site_reach ADD COLUMN audience TEXT;
ALTER TABLE ft_site_reach ADD COLUMN source TEXT;
ALTER TABLE ft_site_reach ADD COLUMN attribution TEXT;
ALTER TABLE ft_site_reach ADD COLUMN landing INTEGER;
ALTER TABLE ft_site_reach ADD COLUMN latency TEXT;
ALTER TABLE ft_site_reach ADD COLUMN ttfb TEXT;
