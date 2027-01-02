-- Manual fallback for an overflowing week. One complete UTC day, no visit IDs.
-- Run only after 0047. Default is yesterday. The read bound includes labelled QA.
-- Empty/overflow emits a state with NULL counters, never truncated or invented zeros.
WITH sample AS MATERIALIZED (
  SELECT channel,stage,direct,second FROM ft_site_reach
  WHERE day=date('now','-1 day') LIMIT 30001
), aggregate AS (
  SELECT count(*) scanned,count(*) FILTER(WHERE channel='qa') qa,
    count(*) FILTER(WHERE channel<>'qa') visits,
    count(*) FILTER(WHERE channel<>'qa' AND stage>=1) seen,
    count(*) FILTER(WHERE channel<>'qa' AND stage>=2) details,
    count(*) FILTER(WHERE channel<>'qa' AND stage>=3) ready,
    count(*) FILTER(WHERE channel<>'qa' AND stage>=4) starts,
    count(*) FILTER(WHERE channel<>'qa' AND stage>=5) engaged,
    count(*) FILTER(WHERE channel<>'qa' AND direct>=2) all_starts,
    count(*) FILTER(WHERE channel<>'qa' AND direct>=3) all_engaged,
    count(*) FILTER(WHERE channel<>'qa' AND second=1) second
  FROM sample
), status AS (
  SELECT *,CASE WHEN scanned>30000 THEN 'overflow' WHEN visits=0 THEN 'empty' ELSE 'ok' END state FROM aggregate
)
SELECT date('now','-1 day') day_utc,state,
  CASE WHEN state<>'overflow' THEN qa END excluded_qa,
  CASE WHEN state='ok' THEN visits END visits,
  CASE WHEN state='ok' THEN seen END seen,
  CASE WHEN state='ok' THEN details END details,
  CASE WHEN state='ok' THEN ready END ready,
  CASE WHEN state='ok' THEN starts END starts,
  CASE WHEN state='ok' THEN engaged END engaged,
  CASE WHEN state='ok' THEN all_starts END all_starts,
  CASE WHEN state='ok' THEN all_engaged END all_engaged,
  CASE WHEN state='ok' THEN second END second,
  (SELECT peak FROM ft_reach_budget WHERE day=date('now','-1 day')) peak
FROM status;
