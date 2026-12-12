CREATE TABLE books_pdf_jobs (
  book_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  render_revision INTEGER NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('queued','rendering','ready','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  due_at INTEGER NOT NULL,
  lease TEXT,
  PRIMARY KEY(book_id,version,render_revision),
  FOREIGN KEY(book_id,version) REFERENCES books_versions(book_id,version)
);
CREATE INDEX books_pdf_jobs_due ON books_pdf_jobs(render_revision,due_at)
WHERE state IN ('queued','rendering');
