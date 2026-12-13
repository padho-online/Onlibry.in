CREATE INDEX books_continue_account ON books_account_progress(uid,updated_at DESC,book_id)
WHERE json_type(state,'$.last')='object';
