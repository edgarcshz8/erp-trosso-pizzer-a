CREATE TABLE IF NOT EXISTS shift_stock_snapshots (
  id SERIAL PRIMARY KEY,
  shift_id INT REFERENCES shifts(id) ON DELETE CASCADE,
  item_type VARCHAR(10) NOT NULL CHECK (item_type IN ('supply', 'product')),
  item_id INT NOT NULL,
  item_name VARCHAR(200) NOT NULL,
  unit VARCHAR(20),
  quantity NUMERIC(12,3) NOT NULL,
  snapshot_type VARCHAR(10) NOT NULL CHECK (snapshot_type IN ('opening', 'closing')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sss_shift ON shift_stock_snapshots(shift_id);
