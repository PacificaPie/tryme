-- Uploads remain disabled until storage inventory is verified and the feature is explicitly enabled.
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

CREATE TABLE ft_large_uploads (
  id TEXT PRIMARY KEY REFERENCES ft_upload_guard_reservations(id),
  owner_id TEXT NOT NULL,
  filename TEXT NOT NULL,
  byte_size INTEGER NOT NULL CHECK(byte_size>0 AND byte_size<=100000000),
  manifest_json TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  multipart_id TEXT,
  status TEXT NOT NULL CHECK(status IN ('creating','uploading','verifying','ready','cleanup','deleted')),
  content_hash TEXT,
  lease_token TEXT,
  lease_until TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX ft_large_upload_owner ON ft_large_uploads(owner_id,created_at);
CREATE TABLE ft_large_upload_parts (
  upload_id TEXT NOT NULL REFERENCES ft_large_uploads(id),
  part_number INTEGER NOT NULL CHECK(part_number BETWEEN 1 AND 12),
  etag TEXT NOT NULL,
  byte_size INTEGER NOT NULL CHECK(byte_size>0),
  PRIMARY KEY(upload_id,part_number)
);
ALTER TABLE ft_publish_drafts ADD COLUMN upload_id TEXT REFERENCES ft_large_uploads(id);
ALTER TABLE ft_publish_drafts ADD COLUMN game_bytes INTEGER;

CREATE TABLE ft_storage_writes (
  id TEXT PRIMARY KEY REFERENCES ft_upload_guard_reservations(id),
  object_key TEXT NOT NULL,
  succeeded INTEGER NOT NULL CHECK(succeeded IN (0,1)),
  created_at TEXT NOT NULL,
  checked_at TEXT
);
CREATE INDEX ft_storage_writes_key ON ft_storage_writes(object_key);
CREATE INDEX ft_storage_writes_check ON ft_storage_writes(succeeded,checked_at);
