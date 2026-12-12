ALTER TABLE books_catalog ADD COLUMN free_offline INTEGER NOT NULL DEFAULT 0 CHECK(free_offline IN (0,1));
