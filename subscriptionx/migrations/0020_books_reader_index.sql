ALTER TABLE books_catalog ADD COLUMN sample_text TEXT NOT NULL DEFAULT '' CHECK(length(sample_text)<=1800);
ALTER TABLE books_versions ADD COLUMN sample_text TEXT NOT NULL DEFAULT '' CHECK(length(sample_text)<=1800);
ALTER TABLE books_versions ADD COLUMN reader_manifest TEXT CHECK(reader_manifest IS NULL OR json_valid(reader_manifest));
ALTER TABLE books_versions ADD COLUMN search_index TEXT CHECK(search_index IS NULL OR json_valid(search_index));
