CREATE TABLE IF NOT EXISTS shift_product_counts (
  id SERIAL PRIMARY KEY,
  shift_id INT REFERENCES shifts(id) ON DELETE CASCADE,
  product_id INT REFERENCES products(id),
  product_name VARCHAR(200) NOT NULL,
  counted_qty NUMERIC(10,3) NOT NULL DEFAULT 0,
  observation VARCHAR(500),
  created_at TIMESTAMPTZ DEFAULT NOW()
);
