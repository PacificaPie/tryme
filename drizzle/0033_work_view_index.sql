-- Feed ranking and live view counts read only work_view events. Keep received_at
-- and actor_id in the index for snapshot bounds and exclusion of the author.
CREATE INDEX ft_events_view_work_received ON ft_events(work_id,received_at,actor_id) WHERE event_type='work_view';
