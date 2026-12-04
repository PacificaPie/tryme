-- LOCAL SYNTHETIC DATABASE ONLY. Apply all migrations first. This checks D1's
-- real trigger/JSON behavior; API permission/CAS tests live in operations.test.
INSERT OR IGNORE INTO ft_works(id,author_id,author_name,name,description,source,current_version_id,url,created_at,idempotency_key,request_hash)
VALUES('ops-fixture-work','ops-fixture-author','Local fixture','Local operations verification','Synthetic data','url','ops-fixture-version','https://example.test','2026-12-03T00:00:00.000Z','ops-fixture-publish','fixture');
INSERT OR IGNORE INTO ft_work_versions(id,work_id,version,created_at)
VALUES('ops-fixture-version','ops-fixture-work','v1','2026-12-03T00:00:00.000Z');
INSERT OR IGNORE INTO ft_operation_actions(work_id,revision,action,actor_id,reason,before_json,after_json,idempotency_key,request_hash,created_at)
VALUES('ops-fixture-work',1,'categorize','ops-fixture-admin','Local D1 atomic category + controls verification',
  '{"hidden":0,"excluded":0,"boost":0,"category":"other","discoveryRevision":1,"operationsRevision":0}',
  '{"hidden":1,"excluded":0,"boost":100,"category":"game","discoveryRevision":2,"operationsRevision":1}',
  'ops-fixture-decision','fixture','2026-12-03T00:01:00.000Z');
SELECT w.author_id,w.archived_at,d.category,d.visibility,d.revision discovery_revision,o.hidden,o.boost,o.revision operations_revision,
  (SELECT COUNT(*) FROM ft_operation_actions WHERE work_id=w.id) audit_count
FROM ft_works w JOIN ft_work_discovery d ON d.work_id=w.id JOIN ft_work_operations o ON o.work_id=w.id WHERE w.id='ops-fixture-work';
