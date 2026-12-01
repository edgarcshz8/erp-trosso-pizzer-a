-- Track kitchen preparation status for accepted web orders
ALTER TABLE web_orders ADD COLUMN IF NOT EXISTS prep_status VARCHAR(20);
-- NULL = pending/not started, 'preparing' = accepted and being prepared, 'done' = ready
