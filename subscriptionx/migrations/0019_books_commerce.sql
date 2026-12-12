ALTER TABLE books_catalog ADD COLUMN sale_price_paise INTEGER NOT NULL DEFAULT 0 CHECK(sale_price_paise BETWEEN 0 AND 10000000);
ALTER TABLE books_catalog ADD COLUMN purchase_permissions INTEGER NOT NULL DEFAULT 1 CHECK(purchase_permissions BETWEEN 1 AND 7 AND (purchase_permissions & 1)=1);
ALTER TABLE sub_packages ADD COLUMN book_permissions INTEGER CHECK(book_permissions BETWEEN 0 AND 7);
ALTER TABLE sub_entitlement_rules ADD COLUMN book_permissions INTEGER CHECK(book_permissions BETWEEN 0 AND 7);
