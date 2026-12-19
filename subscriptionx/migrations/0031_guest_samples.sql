CREATE TABLE guest_samples (
  guest_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('book', 'pdf')),
  resource_id TEXT NOT NULL,
  PRIMARY KEY (guest_id, kind)
) WITHOUT ROWID;
