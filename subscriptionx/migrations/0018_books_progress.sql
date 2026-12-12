CREATE TABLE books_account_progress (
  uid TEXT NOT NULL,
  book_id TEXT NOT NULL REFERENCES books_catalog(id),
  state TEXT NOT NULL CHECK(json_valid(state) AND length(CAST(state AS BLOB)) <= 131072),
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(uid, book_id)
);
CREATE INDEX books_saved_account ON books_account_progress(uid, updated_at DESC, book_id)
WHERE json_extract(state, '$.saved') = 1;
