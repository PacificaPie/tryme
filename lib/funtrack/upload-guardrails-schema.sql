-- Integration schema, NOT an assigned production migration. Apply through a
-- numbered migration only after reconciling feat/large-html-upload's schema.
-- The baseline must contain all pre-existing retained bytes before ready=1.
CREATE TABLE ft_upload_guard_inventory (
  owner_id TEXT PRIMARY KEY,
  bytes INTEGER NOT NULL CHECK(bytes>=0),
  ready INTEGER NOT NULL DEFAULT 0 CHECK(ready IN (0,1))
);
INSERT INTO ft_upload_guard_inventory(owner_id,bytes,ready) VALUES('*',0,0);
CREATE TABLE ft_upload_guard_reservations (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(owner_id<>'*'),
  bytes INTEGER NOT NULL CHECK(bytes>0),
  day TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('active','retained','cleanup','deleted')),
  transferred_bytes INTEGER NOT NULL DEFAULT 0 CHECK(transferred_bytes>=0),
  expires_at TEXT NOT NULL,
  policy_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX ft_upload_guard_owner_day ON ft_upload_guard_reservations(owner_id,day);
CREATE INDEX ft_upload_guard_day ON ft_upload_guard_reservations(day);
CREATE INDEX ft_upload_guard_state_expiry ON ft_upload_guard_reservations(state,expires_at);
CREATE TABLE ft_upload_guard_parts (
  id TEXT PRIMARY KEY,
  upload_id TEXT NOT NULL REFERENCES ft_upload_guard_reservations(id),
  owner_id TEXT NOT NULL,
  part_number INTEGER NOT NULL,
  bytes INTEGER NOT NULL CHECK(bytes>0),
  created_at TEXT NOT NULL,
  UNIQUE(upload_id,part_number)
);
CREATE INDEX ft_upload_guard_parts_owner ON ft_upload_guard_parts(owner_id);
