CREATE INDEX idx_orders_test ON orders (user_id);
ALTER TABLE orders DROP COLUMN legacy_ref;
