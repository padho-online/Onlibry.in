CREATE TABLE books_activity_events (
  book_id TEXT NOT NULL REFERENCES books_catalog(id),
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  actor TEXT NOT NULL,
  location TEXT NOT NULL,
  PRIMARY KEY(book_id,day,kind,actor,location)
) WITHOUT ROWID;

CREATE TABLE books_activity_daily (
  book_id TEXT NOT NULL REFERENCES books_catalog(id),
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  total INTEGER NOT NULL CHECK (total>0),
  PRIMARY KEY(book_id,day,kind)
) WITHOUT ROWID;

CREATE TRIGGER books_activity_count AFTER INSERT ON books_activity_events
BEGIN
  INSERT INTO books_activity_daily(book_id,day,kind,total) VALUES(NEW.book_id,NEW.day,NEW.kind,1)
  ON CONFLICT(book_id,day,kind) DO UPDATE SET total=total+1;
END;
