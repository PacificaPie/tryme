-- A streamed storage write (storage-budget.mjs open()) stores one large object as a multipart upload
-- while its bytes arrive. Two facts about a write still under way are kept, so that one the Worker never
-- finished can be settled within minutes instead of holding its reservation for a day: the multipart
-- upload to abort, and when a part last arrived.
-- Additive: bounded writes leave both NULL, and nothing reads them for those.
ALTER TABLE ft_storage_writes ADD COLUMN multipart_id text;
ALTER TABLE ft_storage_writes ADD COLUMN active_at text;
