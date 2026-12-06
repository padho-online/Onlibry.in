CREATE INDEX exam_legacy_results_kind ON exam_legacy_results(kind,logged_at);
CREATE TRIGGER exam_legacy_result_preserve_update BEFORE UPDATE ON exam_legacy_results
BEGIN SELECT RAISE(ABORT,'Imported result is immutable'); END;
CREATE TRIGGER exam_legacy_result_preserve_delete BEFORE DELETE ON exam_legacy_results
BEGIN SELECT RAISE(ABORT,'Imported result is immutable'); END;
