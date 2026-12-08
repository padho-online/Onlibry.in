ALTER TABLE sub_explanation_permissions ADD COLUMN order_id TEXT;
CREATE INDEX idx_sub_explanation_order ON sub_explanation_permissions(order_id);
ALTER TABLE sub_content_prices ADD COLUMN scope_metadata TEXT;
