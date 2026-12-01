-- Add retiro column to web_orders: 'local' = pickup at store, 'delivery' = home delivery
ALTER TABLE web_orders ADD COLUMN IF NOT EXISTS retiro VARCHAR(20) DEFAULT 'delivery';
