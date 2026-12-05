CREATE TABLE IF NOT EXISTS product_stock_movements (
  id SERIAL PRIMARY KEY,
  product_id INT REFERENCES products(id) ON DELETE CASCADE,
  type VARCHAR(20) NOT NULL CHECK (type IN ('produccion', 'merma', 'ajuste', 'venta')),
  quantity NUMERIC(12,3) NOT NULL,
  reason VARCHAR(300),
  reference_id INT,
  created_by INT REFERENCES users(id),
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_psm_product ON product_stock_movements(product_id);
