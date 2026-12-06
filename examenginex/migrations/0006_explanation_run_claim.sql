ALTER TABLE exam_explanations ADD COLUMN run_token TEXT;
CREATE INDEX exam_explanations_content ON exam_explanations(question_id,content_hash,language,status,updated_at);
