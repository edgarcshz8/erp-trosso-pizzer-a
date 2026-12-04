const express = require('express');
const router = express.Router();
const pool = require('../db');
const { randomUUID } = require('crypto');
const { requireAuth } = require('../middleware/auth');

function makeErrId() {
  return randomUUID().split('-')[0];
}

function logErr(context, err, extra = {}) {
  const id = makeErrId();
  console.error(`[ERR:${id}] ${context}`, JSON.stringify(extra), '\n', err?.stack || err);
  return id;
}

// Validate a numeric payment field. Returns an error object or null.
function validateAmount(value, label, field) {
  if (value === undefined || value === null || value === '') return null;
  const n = parseFloat(value);
  if (isNaN(n) || n < 0) {
    return {
      code: 'VALIDATION_ERROR',
      field,
      message: `El monto de ${label} debe ser un número mayor o igual a 0.`,
    };
  }
  return null;
}

// GET /api/shifts
router.get('/', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT s.*, u.name as user_name,
        COALESCE(SUM(CASE WHEN sa.payment_method = 'efectivo' AND sa.status = 'paid' THEN sa.total ELSE 0 END), 0) as sales_cash,
        COALESCE(SUM(CASE WHEN sa.payment_method = 'transferencia' AND sa.status = 'paid' THEN sa.total ELSE 0 END), 0) as sales_transfer,
        COALESCE(SUM(CASE WHEN sa.payment_method = 'tarjeta' AND sa.status = 'paid' THEN sa.total ELSE 0 END), 0) as sales_card,
        COALESCE(SUM(CASE WHEN sa.payment_method = 'junaeb' AND sa.status = 'paid' THEN sa.total ELSE 0 END), 0) as sales_junaeb,
        COALESCE(SUM(CASE WHEN sa.status = 'paid' THEN sa.total ELSE 0 END), 0) as total_sales,
        COUNT(CASE WHEN sa.status = 'paid' THEN 1 END) as sale_count
      FROM shifts s
      LEFT JOIN users u ON s.user_id = u.id
      LEFT JOIN sales sa ON sa.shift_id = s.id
      GROUP BY s.id, u.name
      ORDER BY s.opened_at DESC
    `);
    res.json(result.rows);
  } catch (err) {
    const id = logErr('GET /shifts', err);
    res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Error al obtener los turnos.', error_id: id });
  }
});

// GET /api/shifts/current
router.get('/current', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT s.*, u.name as user_name
      FROM shifts s
      LEFT JOIN users u ON s.user_id = u.id
      WHERE s.status = 'open'
      ORDER BY s.opened_at DESC
      LIMIT 1
    `);
    res.json(result.rows[0] || null);
  } catch (err) {
    const id = logErr('GET /shifts/current', err);
    res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Error al obtener el turno actual.', error_id: id });
  }
});

// GET /api/shifts/last-counts — product counts from most recent closed shift
// MUST be registered before /:id to prevent Express matching 'last-counts' as :id
router.get('/last-counts', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT spc.*, s.closed_at
      FROM shift_product_counts spc
      JOIN shifts s ON spc.shift_id = s.id
      WHERE s.status = 'closed'
      ORDER BY s.closed_at DESC, spc.product_name ASC
      LIMIT 200
    `);
    res.json(result.rows);
  } catch (err) {
    // If migration 009 hasn't been applied yet, return empty array gracefully
    if (err.code === '42P01') return res.json([]);
    const id = logErr('GET /shifts/last-counts', err);
    res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Error al obtener el conteo anterior.', error_id: id });
  }
});

// GET /api/shifts/:id
router.get('/:id', requireAuth, async (req, res) => {
  try {
    const shiftResult = await pool.query(`
      SELECT s.*, u.name as user_name
      FROM shifts s LEFT JOIN users u ON s.user_id = u.id
      WHERE s.id = $1
    `, [req.params.id]);

    if (!shiftResult.rows[0]) return res.status(404).json({ code: 'SHIFT_NOT_FOUND', message: 'Turno no encontrado.' });

    const salesResult = await pool.query(`
      SELECT sa.*, u.name as cashier_name
      FROM sales sa
      LEFT JOIN users u ON sa.created_by = u.id
      WHERE sa.shift_id = $1
      ORDER BY sa.created_at DESC
    `, [req.params.id]);

    const movResult = await pool.query(
      'SELECT * FROM shift_movements WHERE shift_id = $1 ORDER BY created_at ASC',
      [req.params.id]
    );

    // Product counts — graceful if migration 009 not applied yet
    let productCountsRows = [];
    try {
      const cr = await pool.query(
        'SELECT * FROM shift_product_counts WHERE shift_id = $1 ORDER BY product_name ASC',
        [req.params.id]
      );
      productCountsRows = cr.rows;
    } catch {}

    // Stock snapshots — graceful if migration 013 not applied yet
    let stockSnapshotsRows = [];
    let soldByItem = {};
    try {
      const sr = await pool.query(
        'SELECT * FROM shift_stock_snapshots WHERE shift_id = $1 ORDER BY item_name ASC',
        [req.params.id]
      );
      stockSnapshotsRows = sr.rows;

      if (stockSnapshotsRows.length > 0) {
        // Reventa products sold: sum sale_items.quantity
        const productIds = [...new Set(stockSnapshotsRows.filter(s => s.item_type === 'product').map(s => parseInt(s.item_id)))];
        if (productIds.length > 0) {
          const soldRes = await pool.query(`
            SELECT si.product_id, SUM(si.quantity) AS qty_sold
            FROM sale_items si
            JOIN sales sa ON si.sale_id = sa.id
            WHERE sa.shift_id = $1 AND sa.status = 'paid' AND si.product_id = ANY($2)
            GROUP BY si.product_id
          `, [req.params.id, productIds]);
          for (const row of soldRes.rows) {
            soldByItem[`product_${row.product_id}`] = parseFloat(row.qty_sold);
          }
        }

        // Supplies consumed via sales: stock_movements type='venta' quantities are stored negative
        const supplyIds = [...new Set(stockSnapshotsRows.filter(s => s.item_type === 'supply').map(s => parseInt(s.item_id)))];
        if (supplyIds.length > 0) {
          const consumedRes = await pool.query(`
            SELECT sm.supply_id, SUM(ABS(sm.quantity)) AS qty_consumed
            FROM stock_movements sm
            JOIN sales sa ON sm.reference_id = sa.id
            WHERE sa.shift_id = $1 AND sm.type = 'venta' AND sm.supply_id = ANY($2)
            GROUP BY sm.supply_id
          `, [req.params.id, supplyIds]);
          for (const row of consumedRes.rows) {
            soldByItem[`supply_${row.supply_id}`] = parseFloat(row.qty_consumed);
          }
        }
      }
    } catch {}

    const sales = salesResult.rows;
    const totalsByCash = sales.filter(s => s.status === 'paid').reduce((acc, s) => {
      const method = s.payment_method || 'efectivo';
      acc[method] = (acc[method] || 0) + parseFloat(s.total);
      return acc;
    }, {});

    const ingresos = movResult.rows.filter(m => m.type === 'ingreso').reduce((s, m) => s + parseFloat(m.amount), 0);
    const retiros = movResult.rows.filter(m => m.type === 'retiro').reduce((s, m) => s + parseFloat(m.amount), 0);

    const itemsResult = await pool.query(`
      SELECT p.name, SUM(si.quantity) as qty_sold,
        SUM(si.unit_price * si.quantity - COALESCE(si.discount, 0)) as revenue
      FROM sale_items si
      JOIN products p ON si.product_id = p.id
      JOIN sales sa ON si.sale_id = sa.id
      WHERE sa.shift_id = $1 AND sa.status = 'paid'
      GROUP BY p.id, p.name
      ORDER BY revenue DESC
    `, [req.params.id]);

    res.json({
      shift: shiftResult.rows[0],
      sales: salesResult.rows,
      movements: movResult.rows,
      items_summary: itemsResult.rows,
      product_counts: productCountsRows,
      stock_snapshots: stockSnapshotsRows,
      sold_by_item: soldByItem,
      totals: {
        by_method: totalsByCash,
        total_sales: Object.values(totalsByCash).reduce((s, v) => s + v, 0),
        ingresos,
        retiros,
        expected_cash: parseFloat(shiftResult.rows[0].opening_amount || 0) + (totalsByCash.efectivo || 0) + ingresos - retiros
      }
    });
  } catch (err) {
    const id = logErr('GET /shifts/:id', err, { shift_id: req.params.id });
    res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Error al obtener el detalle del turno.', error_id: id });
  }
});

// POST /api/shifts/open
router.post('/open', requireAuth, async (req, res) => {
  try {
    const existing = await pool.query("SELECT id FROM shifts WHERE status = 'open' LIMIT 1");
    if (existing.rows[0]) {
      return res.status(400).json({
        code: 'SHIFT_ALREADY_OPEN',
        message: 'Ya existe un turno abierto. Recarga la página.',
        shift_id: existing.rows[0].id,
      });
    }

    const { opening_amount, count_observations } = req.body;

    // Save observations on previous shift product counts — graceful if table missing
    if (Array.isArray(count_observations) && count_observations.length > 0) {
      try {
        for (const item of count_observations) {
          if (item.id && item.observation != null && item.observation.trim() !== '') {
            await pool.query(
              'UPDATE shift_product_counts SET observation = $1 WHERE id = $2',
              [item.observation.trim(), item.id]
            );
          }
        }
      } catch (obsErr) {
        if (obsErr.code !== '42P01') {
          logErr('POST /shifts/open — count_observations', obsErr);
        }
      }
    }

    const result = await pool.query(
      'INSERT INTO shifts (user_id, opening_amount, status) VALUES ($1, $2, $3) RETURNING *',
      [req.user.id, parseFloat(opening_amount) || 0, 'open']
    );

    // Take opening stock snapshot — graceful if migration 013 not applied yet
    try {
      const shiftId = result.rows[0].id;
      const [supRes, prodRes] = await Promise.all([
        pool.query("SELECT id, name, unit, stock FROM supplies WHERE active = true ORDER BY name"),
        pool.query("SELECT id, name, stock FROM products WHERE active = true AND type = 'reventa' ORDER BY name"),
      ]);
      for (const s of supRes.rows) {
        await pool.query(
          'INSERT INTO shift_stock_snapshots (shift_id, item_type, item_id, item_name, unit, quantity, snapshot_type) VALUES ($1,$2,$3,$4,$5,$6,$7)',
          [shiftId, 'supply', s.id, s.name, s.unit, parseFloat(s.stock) || 0, 'opening']
        );
      }
      for (const p of prodRes.rows) {
        await pool.query(
          'INSERT INTO shift_stock_snapshots (shift_id, item_type, item_id, item_name, unit, quantity, snapshot_type) VALUES ($1,$2,$3,$4,$5,$6,$7)',
          [shiftId, 'product', p.id, p.name, 'unidad', parseFloat(p.stock) || 0, 'opening']
        );
      }
    } catch (snapErr) {
      if (snapErr.code !== '42P01') logErr('POST /shifts/open — stock snapshot', snapErr);
    }

    res.status(201).json(result.rows[0]);
  } catch (err) {
    const id = logErr('POST /shifts/open', err);
    res.status(500).json({
      code: 'INTERNAL_ERROR',
      message: `No pudimos abrir el turno. Inténtalo de nuevo. (código: ${id})`,
      error_id: id,
    });
  }
});

// POST /api/shifts/:id/close
router.post('/:id/close', requireAuth, async (req, res) => {
  const { id } = req.params;

  // Validate payment amounts
  const amountFields = [
    { key: 'counted_cash',     label: 'Efectivo' },
    { key: 'counted_transfer', label: 'Transferencia' },
    { key: 'counted_card',     label: 'Tarjeta' },
    { key: 'counted_junaeb',   label: 'Junaeb' },
  ];
  for (const f of amountFields) {
    const valErr = validateAmount(req.body[f.key], f.label, f.key);
    if (valErr) return res.status(400).json(valErr);
  }

  const { counted_cash, counted_transfer, counted_card, counted_junaeb, notes, product_counts } = req.body;

  try {
    const shift = await pool.query("SELECT * FROM shifts WHERE id = $1 AND status = 'open'", [id]);
    if (!shift.rows[0]) {
      return res.status(404).json({
        code: 'SHIFT_ALREADY_CLOSED',
        message: 'Este turno ya fue cerrado. Recarga la página para abrir uno nuevo.',
      });
    }

    const result = await pool.query(`
      UPDATE shifts SET
        status = 'closed', closed_at = NOW(),
        counted_cash = $1, counted_transfer = $2, counted_card = $3, counted_junaeb = $4, notes = $5
      WHERE id = $6 RETURNING *
    `, [
      parseFloat(counted_cash) || 0,
      parseFloat(counted_transfer) || 0,
      parseFloat(counted_card) || 0,
      parseFloat(counted_junaeb) || 0,
      notes || null,
      id,
    ]);

    // Take closing stock snapshot — graceful if migration 013 not applied yet
    try {
      const [supRes, prodRes] = await Promise.all([
        pool.query("SELECT id, name, unit, stock FROM supplies WHERE active = true ORDER BY name"),
        pool.query("SELECT id, name, stock FROM products WHERE active = true AND type = 'reventa' ORDER BY name"),
      ]);
      for (const s of supRes.rows) {
        await pool.query(
          'INSERT INTO shift_stock_snapshots (shift_id, item_type, item_id, item_name, unit, quantity, snapshot_type) VALUES ($1,$2,$3,$4,$5,$6,$7)',
          [id, 'supply', s.id, s.name, s.unit, parseFloat(s.stock) || 0, 'closing']
        );
      }
      for (const p of prodRes.rows) {
        await pool.query(
          'INSERT INTO shift_stock_snapshots (shift_id, item_type, item_id, item_name, unit, quantity, snapshot_type) VALUES ($1,$2,$3,$4,$5,$6,$7)',
          [id, 'product', p.id, p.name, 'unidad', parseFloat(p.stock) || 0, 'closing']
        );
      }
    } catch (snapErr) {
      if (snapErr.code !== '42P01') logErr('POST /shifts/:id/close — stock snapshot', snapErr);
    }

    res.json(result.rows[0]);
  } catch (err) {
    const errId = logErr('POST /shifts/:id/close', err, { shift_id: id, payload: req.body });
    res.status(500).json({
      code: 'INTERNAL_ERROR',
      message: `No pudimos cerrar el turno por un problema nuestro. Tus datos siguen aquí; inténtalo de nuevo en unos segundos. Si persiste, contacta a soporte (código: ${errId}).`,
      error_id: errId,
    });
  }
});

// POST /api/shifts/:id/movements
router.post('/:id/movements', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const { type, amount, reason } = req.body;
    if (!type || !amount) return res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Tipo y monto requeridos.' });

    const shift = await pool.query("SELECT * FROM shifts WHERE id = $1 AND status = 'open'", [id]);
    if (!shift.rows[0]) return res.status(404).json({ code: 'SHIFT_NOT_FOUND', message: 'Turno no encontrado o cerrado.' });

    const result = await pool.query(
      'INSERT INTO shift_movements (shift_id, type, amount, reason) VALUES ($1, $2, $3, $4) RETURNING *',
      [id, type, amount, reason || null]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    const id = logErr('POST /shifts/:id/movements', err);
    res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Error al registrar movimiento.', error_id: id });
  }
});

module.exports = router;
