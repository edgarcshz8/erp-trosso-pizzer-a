const express = require('express');
const router = express.Router();
const pool = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const multer = require('multer');
const { uploadToR2, deleteFromR2 } = require('../lib/r2');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

// GET /api/products
router.get('/', requireAuth, async (req, res) => {
  try {
    const { category_id, active, is_pizza } = req.query;
    let query = `
      SELECT p.*, c.name as category_name,
        json_agg(DISTINCT jsonb_build_object('id', ps.id, 'name', ps.name, 'price', ps.price, 'wholesale_price', ps.wholesale_price, 'portion_pct', ps.portion_pct))
          FILTER (WHERE ps.id IS NOT NULL) as sizes,
        CASE
          WHEN p.type = 'reventa' THEN (p.stock > 0)
          WHEN NOT EXISTS (SELECT 1 FROM recipes r WHERE r.product_id = p.id AND r.size_id IS NULL) THEN true
          WHEN EXISTS (
            SELECT 1 FROM recipes r
            JOIN supplies s ON r.supply_id = s.id
            WHERE r.product_id = p.id AND r.size_id IS NULL AND s.stock < r.quantity
          ) THEN false
          ELSE true
        END as in_stock
      FROM products p
      LEFT JOIN categories c ON p.category_id = c.id
      LEFT JOIN product_sizes ps ON ps.product_id = p.id AND ps.active = true
      WHERE 1=1
    `;
    const params = [];
    let idx = 1;

    if (category_id) { query += ` AND p.category_id = $${idx++}`; params.push(category_id); }
    if (active !== undefined) { query += ` AND p.active = $${idx++}`; params.push(active === 'true'); }
    if (is_pizza !== undefined) { query += ` AND p.is_pizza = $${idx++}`; params.push(is_pizza === 'true'); }

    query += ' GROUP BY p.id, c.id ORDER BY c.sort_order ASC, p.name ASC';

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error de servidor' });
  }
});

// GET /api/products/:id
router.get('/:id', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT p.*, c.name as category_name,
        json_agg(DISTINCT jsonb_build_object('id', ps.id, 'name', ps.name, 'price', ps.price, 'wholesale_price', ps.wholesale_price, 'portion_pct', ps.portion_pct))
          FILTER (WHERE ps.id IS NOT NULL) as sizes
      FROM products p
      LEFT JOIN categories c ON p.category_id = c.id
      LEFT JOIN product_sizes ps ON ps.product_id = p.id AND ps.active = true
      WHERE p.id = $1
      GROUP BY p.id, c.id
    `, [req.params.id]);
    if (!result.rows[0]) return res.status(404).json({ error: 'Producto no encontrado' });
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error de servidor' });
  }
});

// POST /api/products
router.post('/', requireAdmin, upload.single('image'), async (req, res) => {
  try {
    const { name, category_id, price, wholesale_price, type, indirect_cost, is_pizza, half_half_rule, description, stock } = req.body;
    if (!name || !type) return res.status(400).json({ error: 'Nombre y tipo requeridos' });

    const image_url = req.file
      ? await uploadToR2(req.file.buffer, req.file.originalname, 'products')
      : null;

    const result = await pool.query(`
      INSERT INTO products (name, category_id, image_url, price, wholesale_price, type, indirect_cost, is_pizza, half_half_rule, description, stock)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *
    `, [name, category_id || null, image_url, price || 0, wholesale_price || null,
        type, indirect_cost || 0, is_pizza === 'true' || is_pizza === true, half_half_rule || 'expensive',
        description || null, stock || 0]);

    // Handle sizes
    const sizes = req.body.sizes ? JSON.parse(req.body.sizes) : [];
    for (const size of sizes) {
      await pool.query(
        'INSERT INTO product_sizes (product_id, name, price, wholesale_price, portion_pct) VALUES ($1, $2, $3, $4, $5)',
        [result.rows[0].id, size.name, size.price, size.wholesale_price || null, size.portion_pct || null]
      );
    }

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error de servidor' });
  }
});

// PUT /api/products/:id
router.put('/:id', requireAdmin, upload.single('image'), async (req, res) => {
  const { id } = req.params;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existing = await client.query('SELECT * FROM products WHERE id = $1', [id]);
    if (!existing.rows[0]) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Producto no encontrado' });
    }

    const { name, category_id, price, wholesale_price, type, indirect_cost, is_pizza, half_half_rule, active, description, stock } = req.body;

    let image_url = existing.rows[0].image_url;
    if (req.file) {
      await deleteFromR2(existing.rows[0].image_url);
      image_url = await uploadToR2(req.file.buffer, req.file.originalname, 'products');
    }

    const result = await client.query(`
      UPDATE products SET
        name = COALESCE($1, name),
        category_id = $2,
        image_url = $3,
        price = COALESCE($4, price),
        wholesale_price = $5,
        type = COALESCE($6, type),
        indirect_cost = COALESCE($7, indirect_cost),
        is_pizza = COALESCE($8, is_pizza),
        half_half_rule = COALESCE($9, half_half_rule),
        active = COALESCE($10, active),
        description = $11,
        stock = COALESCE($13, stock)
      WHERE id = $12 RETURNING *
    `, [name, category_id || null, image_url, price, wholesale_price || null,
        type, indirect_cost, is_pizza !== undefined ? (is_pizza === 'true' || is_pizza === true) : existing.rows[0].is_pizza,
        half_half_rule, active !== undefined ? (active === 'true' || active === true) : existing.rows[0].active,
        description !== undefined ? (description || null) : existing.rows[0].description, id,
        stock !== undefined ? parseFloat(stock) : null]);

    // Update sizes if provided
    if (req.body.sizes !== undefined) {
      const rawSizes = req.body.sizes;
      const sizes = typeof rawSizes === 'string' ? JSON.parse(rawSizes) : rawSizes;

      // IDs present in the request (existing sizes being kept/updated)
      const incomingIds = sizes.filter(s => s.id).map(s => parseInt(s.id));

      // All current sizes for this product (including inactive)
      const currentSizes = await client.query(
        'SELECT id FROM product_sizes WHERE product_id = $1',
        [id]
      );

      // Handle sizes that were removed from the request
      for (const row of currentSizes.rows) {
        if (incomingIds.includes(row.id)) continue;

        // Check if referenced by any sale_item
        const refCheck = await client.query(
          'SELECT 1 FROM sale_items WHERE size_id = $1 LIMIT 1',
          [row.id]
        );
        if (refCheck.rows.length > 0) {
          // Referenced in sales: soft-delete to preserve history
          await client.query(
            'UPDATE product_sizes SET active = false WHERE id = $1',
            [row.id]
          );
        } else {
          // Not referenced: safe hard delete (recipes.size_id has ON DELETE CASCADE)
          await client.query('DELETE FROM product_sizes WHERE id = $1', [row.id]);
        }
      }

      // Upsert incoming sizes
      for (const size of sizes) {
        if (!size.name || size.price === '' || size.price === undefined || size.price === null) continue;
        if (size.id) {
          // UPDATE existing — validate ownership to prevent cross-product tampering
          await client.query(
            `UPDATE product_sizes
             SET name = $1, price = $2, wholesale_price = $3, portion_pct = $4, active = true
             WHERE id = $5 AND product_id = $6`,
            [size.name, size.price, size.wholesale_price || null, size.portion_pct || null,
             parseInt(size.id), parseInt(id)]
          );
        } else {
          // INSERT new size
          await client.query(
            'INSERT INTO product_sizes (product_id, name, price, wholesale_price, portion_pct) VALUES ($1, $2, $3, $4, $5)',
            [id, size.name, size.price, size.wholesale_price || null, size.portion_pct || null]
          );
        }
      }
    }

    await client.query('COMMIT');
    res.json(result.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: 'Error de servidor' });
  } finally {
    client.release();
  }
});

// DELETE /api/products/:id (soft delete)
router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    await pool.query('UPDATE products SET active = false WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error de servidor' });
  }
});

// POST /api/products/:id/slice-adjust — ajusta trozos disponibles
router.post('/:id/slice-adjust', requireAuth, async (req, res) => {
  const { id } = req.params;
  const { quantity, deduct_supplies } = req.body; // quantity ya con signo (positivo=agregar, negativo=merma)
  if (!quantity) return res.status(400).json({ error: 'Cantidad requerida' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const qty = parseInt(quantity);
    const prodResult = await client.query('SELECT * FROM products WHERE id = $1 AND active = true', [id]);
    if (!prodResult.rows[0]) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Producto no encontrado' });
    }
    const product = prodResult.rows[0];

    const newSliceStock = Math.max(0, (product.slice_stock || 0) + qty);
    const result = await client.query(
      'UPDATE products SET slice_stock = $1 WHERE id = $2 RETURNING slice_stock',
      [newSliceStock, id]
    );

    // Descontar insumos via receta solo si es elaborado, se están agregando trozos y el flag está activo
    const shouldDeduct = (deduct_supplies === true || deduct_supplies === 'true') && qty > 0 && product.type === 'elaborado';
    if (shouldDeduct) {
      const slicePctRes = await client.query("SELECT value FROM settings WHERE key = 'pizza_slice_pct'");
      const pct = slicePctRes.rows[0]?.value ? parseFloat(slicePctRes.rows[0].value) : null;
      if (pct != null) {
        const supplyQty = qty * (pct / 100); // trozos → fracción de pizza entera
        const recipes = await client.query(
          'SELECT r.*, s.name as supply_name FROM recipes r JOIN supplies s ON r.supply_id = s.id WHERE r.product_id = $1 AND r.size_id IS NULL',
          [id]
        );
        for (const recipe of recipes.rows) {
          const deductQty = parseFloat(recipe.quantity) * supplyQty;
          await client.query(
            'UPDATE supplies SET stock = GREATEST(0, stock - $1) WHERE id = $2',
            [deductQty, recipe.supply_id]
          );
          await client.query(
            'INSERT INTO stock_movements (supply_id, type, quantity, reason, created_by) VALUES ($1, $2, $3, $4, $5)',
            [recipe.supply_id, 'ajuste', -deductQty, `Trozos ${product.name} (${qty} trozos)`, req.user.id]
          );
        }
      }
    }

    await client.query('COMMIT');
    res.json({ slice_stock: result.rows[0].slice_stock });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: 'Error de servidor' });
  } finally {
    client.release();
  }
});

// GET /api/products/:id/movements
router.get('/:id/movements', requireAuth, async (req, res) => {
  try {
    const { limit = 50 } = req.query;
    const result = await pool.query(`
      SELECT psm.*, u.name as user_name
      FROM product_stock_movements psm
      LEFT JOIN users u ON psm.created_by = u.id
      WHERE psm.product_id = $1
      ORDER BY psm.created_at DESC
      LIMIT $2
    `, [req.params.id, limit]);
    res.json(result.rows);
  } catch (err) {
    if (err.code === '42P01') return res.json([]);
    console.error(err);
    res.status(500).json({ error: 'Error de servidor' });
  }
});

// POST /api/products/:id/purchase — producción: sube stock y descuenta insumos via receta
router.post('/:id/purchase', requireAuth, async (req, res) => {
  const { id } = req.params;
  const { quantity, reason, deduct_supplies } = req.body;
  if (!quantity || parseFloat(quantity) <= 0) return res.status(400).json({ error: 'Cantidad inválida' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const qty = parseFloat(quantity);
    const prodResult = await client.query('SELECT * FROM products WHERE id = $1 AND active = true', [id]);
    if (!prodResult.rows[0]) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Producto no encontrado' });
    }
    const product = prodResult.rows[0];

    const newStock = parseFloat(product.stock || 0) + qty;
    await client.query('UPDATE products SET stock = $1 WHERE id = $2', [newStock, id]);

    // Descontar insumos via receta solo si es elaborado y el flag está activo
    const shouldDeduct = deduct_supplies === true || deduct_supplies === 'true';
    if (product.type === 'elaborado' && shouldDeduct) {
      const recipes = await client.query(
        'SELECT r.*, s.name as supply_name FROM recipes r JOIN supplies s ON r.supply_id = s.id WHERE r.product_id = $1 AND r.size_id IS NULL',
        [id]
      );
      for (const recipe of recipes.rows) {
        const deductQty = parseFloat(recipe.quantity) * qty;
        await client.query(
          'UPDATE supplies SET stock = GREATEST(0, stock - $1) WHERE id = $2',
          [deductQty, recipe.supply_id]
        );
        await client.query(
          'INSERT INTO stock_movements (supply_id, type, quantity, reason, created_by) VALUES ($1, $2, $3, $4, $5)',
          [recipe.supply_id, 'ajuste', -deductQty, `Producción ${product.name} (${qty} un.)`, req.user.id]
        );
      }
    }

    await client.query(
      'INSERT INTO product_stock_movements (product_id, type, quantity, reason, created_by) VALUES ($1, $2, $3, $4, $5)',
      [id, 'produccion', qty, reason || null, req.user.id]
    );

    await client.query('COMMIT');
    res.json({ stock: newStock });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: 'Error de servidor' });
  } finally {
    client.release();
  }
});

// POST /api/products/:id/adjust — merma o ajuste manual
router.post('/:id/adjust', requireAuth, async (req, res) => {
  const { id } = req.params;
  const { quantity, type, reason } = req.body;
  if (!quantity) return res.status(400).json({ error: 'Cantidad requerida' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const qty = parseFloat(quantity); // ya con signo (negativo para merma)
    const prodResult = await client.query('SELECT * FROM products WHERE id = $1 AND active = true', [id]);
    if (!prodResult.rows[0]) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Producto no encontrado' });
    }
    const product = prodResult.rows[0];

    const newStock = Math.max(0, parseFloat(product.stock || 0) + qty);
    await client.query('UPDATE products SET stock = $1 WHERE id = $2', [newStock, id]);


    await client.query(
      'INSERT INTO product_stock_movements (product_id, type, quantity, reason, created_by) VALUES ($1, $2, $3, $4, $5)',
      [id, type || 'ajuste', qty, reason || null, req.user.id]
    );

    await client.query('COMMIT');
    res.json({ stock: newStock });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: 'Error de servidor' });
  } finally {
    client.release();
  }
});

module.exports = router;
