const express = require('express');
const router = express.Router();
const pool = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');

async function deductStock(client, productId, sizeId, quantity, saleId, userId, isHalfHalf = false, isTrozo = false) {
  const prodResult = await client.query('SELECT type FROM products WHERE id = $1', [productId]);
  if (!prodResult.rows[0]) return;

  // Detectar si es venta de trozo y resolver multiplicador de insumos
  let isTrozoSale = isTrozo;
  let multiplier = isHalfHalf ? 0.5 : 1;
  if (sizeId) {
    const sizeRes = await client.query('SELECT name FROM product_sizes WHERE id = $1', [sizeId]);
    const sizeName = (sizeRes.rows[0]?.name || '').toLowerCase();
    if (sizeName.includes('trozo')) {
      isTrozoSale = true;
      const settingRes = await client.query("SELECT value FROM settings WHERE key = 'pizza_slice_pct'");
      const pct = settingRes.rows[0]?.value;
      if (pct != null) multiplier = parseFloat(pct) / 100;
    }
  } else if (isTrozo) {
    const settingRes = await client.query("SELECT value FROM settings WHERE key = 'pizza_slice_pct'");
    const pct = settingRes.rows[0]?.value;
    if (pct != null) multiplier = parseFloat(pct) / 100;
  }

  const productType = prodResult.rows[0].type;

  if (isTrozoSale) {
    // Trozo: descontar 1 unidad de slice_stock por trozo vendido
    await client.query(
      'UPDATE products SET slice_stock = GREATEST(0, slice_stock - $1) WHERE id = $2',
      [quantity, productId]
    );
  } else {
    // Pizza entera u otro producto: descontar stock normal
    const deductQty = quantity * multiplier;
    await client.query(
      'UPDATE products SET stock = GREATEST(0, stock - $1) WHERE id = $2',
      [deductQty, productId]
    );
    try {
      await client.query(
        'INSERT INTO product_stock_movements (product_id, type, quantity, reason, reference_id, created_by) VALUES ($1, $2, $3, $4, $5, $6)',
        [productId, 'venta', -deductQty, `Venta #${saleId}`, saleId, userId]
      );
    } catch {}
  }

  // Descontar insumos via receta (elaborado) — siempre en proporción al multiplier
  if (productType === 'elaborado') {
    const supplyQty = quantity * multiplier;
    let recipeQuery = 'SELECT r.*, s.stock FROM recipes r JOIN supplies s ON r.supply_id = s.id WHERE r.product_id = $1';
    const recipeParams = [productId];
    if (sizeId) {
      recipeQuery += ' AND (r.size_id = $2 OR r.size_id IS NULL)';
      recipeParams.push(sizeId);
    } else {
      recipeQuery += ' AND r.size_id IS NULL';
    }
    const recipes = await client.query(recipeQuery, recipeParams);
    for (const recipe of recipes.rows) {
      const supplyDeduct = parseFloat(recipe.quantity) * supplyQty;
      await client.query(
        'UPDATE supplies SET stock = GREATEST(0, stock - $1) WHERE id = $2',
        [supplyDeduct, recipe.supply_id]
      );
      await client.query(
        'INSERT INTO stock_movements (supply_id, type, quantity, reason, reference_id, created_by) VALUES ($1, $2, $3, $4, $5, $6)',
        [recipe.supply_id, 'venta', -supplyDeduct, `Venta #${saleId}`, saleId, userId]
      );
    }
  }
}

// GET /api/sales/delivery-count  — pending delivery orders badge
router.get('/delivery-count', requireAuth, async (req, res) => {
  try {
    const r = await pool.query("SELECT COUNT(*) FROM sales WHERE channel='delivery' AND status='pending'");
    res.json({ count: parseInt(r.rows[0].count) });
  } catch {
    res.json({ count: 0 });
  }
});

// GET /api/sales
router.get('/', requireAuth, async (req, res) => {
  try {
    const { date_from, date_to, channel, status, shift_id, limit = 100, offset = 0 } = req.query;

    let query = `
      SELECT sa.*, u.name as cashier_name,
        EXISTS(SELECT 1 FROM web_orders wo WHERE wo.sale_id = sa.id) as from_web,
        json_agg(DISTINCT jsonb_build_object(
          'id', si.id, 'product_id', si.product_id, 'quantity', si.quantity,
          'unit_price', si.unit_price, 'discount', si.discount, 'notes', si.notes,
          'is_half_half', si.is_half_half, 'half1_product_id', si.half1_product_id,
          'half2_product_id', si.half2_product_id, 'size_id', si.size_id,
          'product_name', COALESCE(p.name, si.notes)
        )) FILTER (WHERE si.id IS NOT NULL) as items
      FROM sales sa
      LEFT JOIN users u ON sa.created_by = u.id
      LEFT JOIN sale_items si ON si.sale_id = sa.id
      LEFT JOIN products p ON si.product_id = p.id
      WHERE 1=1
    `;
    const params = [];
    let idx = 1;

    if (date_from) { query += ` AND sa.created_at >= $${idx++}`; params.push(date_from); }
    if (date_to) { query += ` AND sa.created_at <= $${idx++}`; params.push(date_to + ' 23:59:59'); }
    if (channel) { query += ` AND sa.channel = $${idx++}`; params.push(channel); }
    if (status) { query += ` AND sa.status = $${idx++}`; params.push(status); }
    if (shift_id) { query += ` AND sa.shift_id = $${idx++}`; params.push(shift_id); }

    query += ` GROUP BY sa.id, u.name ORDER BY sa.created_at DESC LIMIT $${idx++} OFFSET $${idx++}`;
    params.push(limit, offset);

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error de servidor' });
  }
});

// GET /api/sales/:id
router.get('/:id', requireAuth, async (req, res) => {
  try {
    const saleResult = await pool.query(`
      SELECT sa.*, u.name as cashier_name
      FROM sales sa LEFT JOIN users u ON sa.created_by = u.id
      WHERE sa.id = $1
    `, [req.params.id]);

    if (!saleResult.rows[0]) return res.status(404).json({ error: 'Venta no encontrada' });

    const itemsResult = await pool.query(`
      SELECT si.*, p.name as product_name, ps.name as size_name,
        p1.name as half1_name, p2.name as half2_name,
        json_agg(DISTINCT jsonb_build_object(
          'id', sie.id, 'extra_id', sie.extra_id, 'quantity', sie.quantity,
          'unit_price', sie.unit_price, 'extra_name', ei.name
        )) FILTER (WHERE sie.id IS NOT NULL) as extras
      FROM sale_items si
      LEFT JOIN products p ON si.product_id = p.id
      LEFT JOIN product_sizes ps ON si.size_id = ps.id
      LEFT JOIN products p1 ON si.half1_product_id = p1.id
      LEFT JOIN products p2 ON si.half2_product_id = p2.id
      LEFT JOIN sale_item_extras sie ON sie.sale_item_id = si.id
      LEFT JOIN extra_ingredients ei ON sie.extra_id = ei.id
      WHERE si.sale_id = $1
      GROUP BY si.id, p.name, ps.name, p1.name, p2.name
    `, [req.params.id]);

    res.json({ ...saleResult.rows[0], items: itemsResult.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error de servidor' });
  }
});

// POST /api/sales
router.post('/', requireAuth, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { items, channel, payment_method, cash_received, wholesale, customer_name, customer_address } = req.body;

    if (!items || items.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'La venta debe tener al menos un producto' });
    }

    // Check open shift
    const shiftResult = await client.query("SELECT * FROM shifts WHERE status = 'open' ORDER BY opened_at DESC LIMIT 1");
    const shift = shiftResult.rows[0];
    // Allow sales without shift in delivery mode
    const shiftId = shift ? shift.id : null;

    // Calculate totals using discounts already computed by the POS (manual promo selection)
    let subtotal = 0;
    let totalDiscount = 0;
    const processedItems = [];

    for (const item of items) {
      const unitPrice = parseFloat(item.unit_price);
      const itemDiscount = parseFloat(item.discount) || 0;

      subtotal += unitPrice * item.quantity;
      totalDiscount += itemDiscount;
      processedItems.push({ ...item, unitPrice, itemDiscount });
    }

    const total = subtotal - totalDiscount;
    const changeGiven = payment_method === 'efectivo' && cash_received
      ? parseFloat(cash_received) - total
      : 0;

    const isDelivery = channel === 'delivery';
    const saleStatus = isDelivery && !payment_method ? 'pending' : 'paid';
    const paidAt = saleStatus === 'paid' ? 'NOW()' : null;

    // Create sale
    const saleResult = await client.query(`
      INSERT INTO sales (shift_id, channel, status, payment_method, subtotal, discount, total,
        cash_received, change_given, wholesale, customer_name, customer_address, created_by, paid_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, ${paidAt ? 'NOW()' : 'NULL'})
      RETURNING *
    `, [shiftId, channel || 'paso', saleStatus, payment_method || null,
        subtotal, totalDiscount, total, cash_received || null, changeGiven || 0,
        wholesale || false, customer_name || null, customer_address || null, req.user.id]);

    const sale = saleResult.rows[0];

    // Insert items
    for (const item of processedItems) {
      const itemResult = await client.query(`
        INSERT INTO sale_items (sale_id, product_id, size_id, quantity, unit_price, discount,
          is_half_half, half1_product_id, half2_product_id, is_slice, notes)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *
      `, [sale.id, item.product_id, item.size_id || null, item.quantity, item.unitPrice,
          item.itemDiscount || 0, item.is_half_half || false,
          item.half1_product_id || null, item.half2_product_id || null,
          item.is_slice || false, item.notes || null]);

      // Insert extras and deduct supply stock
      if (item.extras && item.extras.length > 0) {
        for (const extra of item.extras) {
          const extraQty = extra.quantity || 1;
          await client.query(
            'INSERT INTO sale_item_extras (sale_item_id, extra_id, quantity, unit_price) VALUES ($1, $2, $3, $4)',
            [itemResult.rows[0].id, extra.id, extraQty, extra.price || 0]
          );
          // Deduct supply stock if the extra has a linked supply
          await client.query(`
            UPDATE supplies SET stock = GREATEST(0, stock - ($1 * ei.quantity))
            FROM extra_ingredients ei
            WHERE ei.id = $2 AND ei.supply_id = supplies.id AND ei.supply_id IS NOT NULL
          `, [extraQty, extra.id]);
        }
      }

      // Deduct stock
      if (item.is_half_half) {
        if (item.half1_product_id) {
          await deductStock(client, item.half1_product_id, item.size_id, item.quantity, sale.id, req.user.id, true);
        }
        if (item.half2_product_id) {
          await deductStock(client, item.half2_product_id, item.size_id, item.quantity, sale.id, req.user.id, true);
        }
      } else {
        await deductStock(client, item.product_id, item.size_id, item.quantity, sale.id, req.user.id, false, item.is_slice || false);
      }
    }

    await client.query('COMMIT');

    res.status(201).json(sale);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: 'Error al registrar venta: ' + err.message });
  } finally {
    client.release();
  }
});

// PATCH /api/sales/:id/pay - mark delivery as paid
router.patch('/:id/pay', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const { payment_method, cash_received } = req.body;

    const saleResult = await pool.query('SELECT * FROM sales WHERE id = $1', [id]);
    if (!saleResult.rows[0]) return res.status(404).json({ error: 'Venta no encontrada' });

    const sale = saleResult.rows[0];
    const changeGiven = payment_method === 'efectivo' && cash_received
      ? parseFloat(cash_received) - parseFloat(sale.total)
      : 0;

    // Find current open shift to assign
    const shiftResult = await pool.query("SELECT id FROM shifts WHERE status = 'open' LIMIT 1");
    const shiftId = shiftResult.rows[0]?.id || sale.shift_id;

    const result = await pool.query(`
      UPDATE sales SET status = 'paid', payment_method = $1, cash_received = $2,
        change_given = $3, paid_at = NOW(), shift_id = $4
      WHERE id = $5 RETURNING *
    `, [payment_method, cash_received || null, changeGiven, shiftId, id]);

    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error de servidor' });
  }
});

// DELETE /api/sales/:id — reverses all stock deductions then deletes
router.delete('/:id', requireAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { id } = req.params;
    const saleRes = await client.query('SELECT * FROM sales WHERE id = $1', [id]);
    if (!saleRes.rows[0]) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Venta no encontrada' });
    }

    const itemsRes = await client.query(`
      SELECT si.*, p.type as product_type
      FROM sale_items si
      JOIN products p ON si.product_id = p.id
      WHERE si.sale_id = $1
    `, [id]);

    for (const item of itemsRes.rows) {
      const qty = parseInt(item.quantity);

      // Restaurar stock del producto
      if (item.is_half_half) {
        if (item.half1_product_id) {
          await client.query('UPDATE products SET stock = stock + $1 WHERE id = $2', [qty * 0.5, item.half1_product_id]);
        }
        if (item.half2_product_id) {
          await client.query('UPDATE products SET stock = stock + $1 WHERE id = $2', [qty * 0.5, item.half2_product_id]);
        }
      } else {
        let multiplier = 1;
        let isTrozo = item.is_slice;
        if (!isTrozo && item.size_id) {
          const sizeRes = await client.query('SELECT name FROM product_sizes WHERE id = $1', [item.size_id]);
          isTrozo = (sizeRes.rows[0]?.name || '').toLowerCase().includes('trozo');
        }
        if (isTrozo) {
          // Trozo: restore slice_stock (not products.stock)
          await client.query('UPDATE products SET slice_stock = slice_stock + $1 WHERE id = $2', [qty, item.product_id]);
          // Set multiplier for supply restoration below
          const settingRes = await client.query("SELECT value FROM settings WHERE key = 'pizza_slice_pct'");
          const pct = settingRes.rows[0]?.value;
          if (pct != null) multiplier = parseFloat(pct) / 100;
        } else {
          await client.query('UPDATE products SET stock = stock + $1 WHERE id = $2', [qty * multiplier, item.product_id]);
        }
      }

      // Restaurar insumos via receta (elaborado)
      if (item.product_type === 'elaborado') {
        const restoreProduct = async (productId, sizeId, restoreQty) => {
          let recipeQuery = 'SELECT * FROM recipes WHERE product_id = $1';
          const recipeParams = [productId];
          if (sizeId) {
            recipeQuery += ' AND (size_id = $2 OR size_id IS NULL)';
            recipeParams.push(sizeId);
          } else {
            recipeQuery += ' AND size_id IS NULL';
          }
          const recipes = await client.query(recipeQuery, recipeParams);
          for (const recipe of recipes.rows) {
            const addQty = parseFloat(recipe.quantity) * restoreQty;
            await client.query('UPDATE supplies SET stock = stock + $1 WHERE id = $2', [addQty, recipe.supply_id]);
            await client.query(
              'INSERT INTO stock_movements (supply_id, type, quantity, reason, reference_id, created_by) VALUES ($1, $2, $3, $4, $5, $6)',
              [recipe.supply_id, 'ajuste', addQty, `Anulación venta #${id}`, id, saleRes.rows[0].created_by]
            );
          }
        };

        if (item.is_half_half) {
          if (item.half1_product_id) await restoreProduct(item.half1_product_id, item.size_id, qty * 0.5);
          if (item.half2_product_id) await restoreProduct(item.half2_product_id, item.size_id, qty * 0.5);
        } else {
          let multiplier = 1;
          let isTrozo = item.is_slice;
          if (!isTrozo && item.size_id) {
            const sizeRes2 = await client.query('SELECT name FROM product_sizes WHERE id = $1', [item.size_id]);
            isTrozo = (sizeRes2.rows[0]?.name || '').toLowerCase().includes('trozo');
          }
          if (isTrozo) {
            const settingRes = await client.query("SELECT value FROM settings WHERE key = 'pizza_slice_pct'");
            const pct = settingRes.rows[0]?.value;
            if (pct != null) multiplier = parseFloat(pct) / 100;
          }
          await restoreProduct(item.product_id, item.size_id, qty * multiplier);
        }
      }

      // Restaurar insumos de extras
      const extrasRes = await client.query(`
        SELECT sie.quantity, ei.supply_id, ei.quantity as recipe_qty
        FROM sale_item_extras sie
        JOIN extra_ingredients ei ON sie.extra_id = ei.id
        WHERE sie.sale_item_id = $1 AND ei.supply_id IS NOT NULL
      `, [item.id]);

      for (const extra of extrasRes.rows) {
        const addQty = parseFloat(extra.quantity) * parseFloat(extra.recipe_qty);
        await client.query('UPDATE supplies SET stock = stock + $1 WHERE id = $2', [addQty, extra.supply_id]);
      }
    }

    // CASCADE deletes sale_items and sale_item_extras
    await client.query('DELETE FROM sales WHERE id = $1', [id]);
    await client.query('COMMIT');
    res.json({ success: true });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: 'Error de servidor' });
  } finally {
    client.release();
  }
});

module.exports = router;
