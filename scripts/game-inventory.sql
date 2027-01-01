-- Read-only. Compatible with main before 0045. No titles, URLs or actor identifiers.
WITH catalog AS (
  SELECT d.category,w.devices,w.source,coalesce(o.excluded,0)=0 AS recommendable
  FROM ft_works w JOIN ft_work_discovery d ON w.id=d.work_id
  LEFT JOIN ft_work_operations o ON o.work_id=w.id
  WHERE w.archived_at IS NULL AND d.visibility='listed' AND coalesce(o.hidden,0)=0
)
SELECT count(*) FILTER (WHERE category='game') AS discoverable_games,
  count(*) FILTER (WHERE category='other') AS unclassified,
  count(*) FILTER (WHERE category='website') AS websites,
  count(*) FILTER (WHERE category='game' AND source='url') AS linked_games,
  count(*) FILTER (WHERE category='game' AND devices IS NULL) AS device_unknown,
  count(*) FILTER (WHERE category='game' AND recommendable) AS recommendable_games,
  count(*) FILTER (WHERE category='game' AND recommendable AND (devices IS NULL OR devices IN ('desktop','both'))) AS desktop_pool,
  count(*) FILTER (WHERE category='game' AND recommendable AND devices IN ('mobile','both')) AS mobile_pool,
  count(*) FILTER (WHERE category='game' AND recommendable AND devices='both') AS both_pool
FROM catalog;
