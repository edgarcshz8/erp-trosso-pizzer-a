-- Add fulfillment_type column to web_orders: 'pickup' = pickup at store, 'delivery' = home delivery
ALTER TABLE web_orders ADD COLUMN IF NOT EXISTS fulfillment_type VARCHAR(20) DEFAULT 'delivery';
