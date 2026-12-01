const express = require('express');
const router = express.Router();
const pool = require('../db');
const { randomUUID } = require('crypto');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const jwt = require('jsonwebtoken');

// ── SSE: push notifications to connected POS clients ─────────────────────────
const sseClients = new Set();

function broadcastNewOrder() {
  for (const client of sseClients) {
    client.write('data: {"type":"new_order"}\n\n');
  }
}

// GET /api/web-orders/events — SSE stream (token via query param, no session cookie needed)
router.get('/events', (req, res) => {
  const token = req.query.token;
  if (!token) return res.status(401).end();
  try {
    jwt.verify(token, process.env.JWT_SECRET || 'secret');
  } catch {
    return res.status(401).end();
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  res.write('data: {"type":"connected"}\n\n');

  sseClients.add(res);
  req.on('close', () => sseClients.delete(res));
});

// ── API Key middleware ────────────────────────────────────────────────────────
async function requireApiKey(req, res, next) {
  const key = req.headers['x-api-key'];
  if (!key) {
    return res.status(401).json({ code: 'MISSING_API_KEY', message: 'Header X-Api-Key requerido.' });
  }
  try {
    const r = await pool.query("SELECT value FROM settings WHERE key = 'web_api_key'");
    if (!r.rows[0] || r.rows[0].value !== key) {
      return res.status(401).json({ code: 'INVALID_API_KEY', message: 'API key inválida o no configurada.' });
    }
    next();
  } catch (err) {
    console.error('requireApiKey', err);
    res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Error al validar API key.' });
  }
}

// ── Admin: view / regenerate API key ─────────────────────────────────────────

// GET /api/web-orders/api-key
router.get('/api-key', requireAdmin, async (req, res) => {
  try {
    const r = await pool.query("SELECT value FROM settings WHERE key = 'web_api_key'");
    res.json({ api_key: r.rows[0]?.value || null });
  } catch (err) {
    res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Error al obtener API key.' });
  }
});

// POST /api/web-orders/api-key/regenerate
router.post('/api-key/regenerate', requireAdmin, async (req, res) => {
  try {
    const newKey = randomUUID();
    await pool.query(
      "INSERT INTO settings (key, value) VALUES ('web_api_key', $1) ON CONFLICT (key) DO UPDATE SET value = $1",
      [newKey]
    );
    res.json({ api_key: newKey });
  } catch (err) {
    res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Error al regenerar API key.' });
  }
});

// ── Public endpoint: receive order from website ───────────────────────────────

/**
 * POST /api/web-orders
 * Headers: X-Api-Key: <key>
 * Body:
 * {
 *   "customer_name": "string (required)",
 *   "customer_address": "string",
 *   "fulfillment_type": "pickup" | "delivery",   // "pickup" = retiro en el local, "delivery" = despacho a domicilio
 *   "items": [
 *     {
 *       "product_name": "string",
 *       "size_name": "string",
 *       "quantity": 1,
 *       "unit_price": 14990,
 *       "extras": ["Champiñones", "Pimentones"]
 *     }
 *   ],
 *   "subtotal": 47470,
 *   "delivery_cost": 3000,
 *   "total": 50470,
 *   "payment_method": "transferencia",
 *   "notes": "string"
 * }
 */
router.post('/', requireApiKey, async (req, res) => {
  const { customer_name, customer_address, fulfillment_type, items, subtotal, delivery_cost, total, payment_method, notes } = req.body;

  if (!customer_name?.trim()) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', field: 'customer_name', message: 'customer_name es requerido.' });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', field: 'items', message: 'items debe ser un array con al menos un elemento.' });
  }
  if (total == null || isNaN(parseFloat(total))) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', field: 'total', message: 'total es requerido y debe ser numérico.' });
  }

  const fulfillment = fulfillment_type === 'pickup' ? 'pickup' : 'delivery';

  try {
    const result = await pool.query(
      `INSERT INTO web_orders
         (customer_name, customer_address, fulfillment_type, items, subtotal, delivery_cost, total, payment_method, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING id, received_at`,
      [
        customer_name.trim(),
        customer_address?.trim() || null,
        fulfillment,
        JSON.stringify(items),
        parseFloat(subtotal) || 0,
        parseFloat(delivery_cost) || 0,
        parseFloat(total),
        payment_method || null,
        notes?.trim() || null,
      ]
    );
    broadcastNewOrder();
    res.status(201).json({
      success: true,
      order_id: result.rows[0].id,
      received_at: result.rows[0].received_at,
      message: 'Pedido recibido correctamente.',
    });
  } catch (err) {
    console.error('POST /web-orders', err);
    res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Error al registrar el pedido. Inténtalo de nuevo.' });
  }
});

// ── Authenticated endpoints ───────────────────────────────────────────────────

// GET /api/web-orders?status=pending&date_from=2026-01-01&date_to=2026-12-31
router.get('/', requireAuth, async (req, res) => {
  try {
    const { status, date_from, date_to, prep_status } = req.query;
    const params = [];
    const conditions = [];
    if (status) { conditions.push(`wo.status = $${params.length + 1}`); params.push(status); }
    if (prep_status) { conditions.push(`wo.prep_status = $${params.length + 1}`); params.push(prep_status); }
    if (date_from) { conditions.push(`wo.received_at >= $${params.length + 1}`); params.push(date_from); }
    if (date_to) { conditions.push(`wo.received_at < ($${params.length + 1}::date + interval '1 day')`); params.push(date_to); }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const r = await pool.query(
      `SELECT wo.*, u.name as processed_by_name
       FROM web_orders wo
       LEFT JOIN users u ON wo.processed_by = u.id
       ${where}
       ORDER BY wo.received_at DESC`,
      params
    );
    res.json(r.rows);
  } catch (err) {
    console.error('GET /web-orders', err);
    res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Error al obtener pedidos.' });
  }
});

// GET /api/web-orders/pending-count  (for POS badge)
router.get('/pending-count', requireAuth, async (req, res) => {
  try {
    const r = await pool.query("SELECT COUNT(*) FROM web_orders WHERE status = 'pending'");
    res.json({ count: parseInt(r.rows[0].count) });
  } catch (err) {
    res.status(500).json({ count: 0 });
  }
});

// PATCH /api/web-orders/:id/accept  — creates a sale from the web order
router.patch('/:id/accept', requireAuth, async (req, res) => {
  const { id } = req.params;
  try {
    const orderR = await pool.query('SELECT * FROM web_orders WHERE id = $1', [id]);
    const order = orderR.rows[0];
    if (!order) return res.status(404).json({ code: 'NOT_FOUND', message: 'Pedido no encontrado.' });
    if (order.status !== 'pending') return res.status(400).json({ code: 'ALREADY_PROCESSED', message: 'Este pedido ya fue procesado.' });

    const shiftR = await pool.query("SELECT id FROM shifts WHERE status = 'open' LIMIT 1");
    const shiftId = shiftR.rows[0]?.id || null;

    const items = Array.isArray(order.items) ? order.items : JSON.parse(order.items);

    // Always start as channel='web'; delivery orders move to channel='delivery' when prep_status='done'
    const saleR = await pool.query(
      `INSERT INTO sales (shift_id, channel, status, payment_method, subtotal, discount, total,
         customer_name, customer_address, created_by)
       VALUES ($1,'web','pending',$2,$3,0,$4,$5,$6,$7) RETURNING id`,
      [
        shiftId,
        order.payment_method || null,
        parseFloat(order.subtotal),
        parseFloat(order.total),
        order.customer_name,
        order.customer_address || null,
        req.user.id,
      ]
    );
    const saleId = saleR.rows[0].id;

    for (const item of items) {
      const extrasStr = Array.isArray(item.extras) && item.extras.length > 0
        ? item.extras.join(', ')
        : null;
      const notesStr = [
        item.product_name,
        item.size_name ? `(${item.size_name})` : null,
        extrasStr ? `Extras: ${extrasStr}` : null,
      ].filter(Boolean).join(' ');

      await pool.query(
        `INSERT INTO sale_items (sale_id, product_id, size_id, quantity, unit_price, notes)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [
          saleId,
          item.product_id || null,
          item.size_id || null,
          parseInt(item.quantity) || 1,
          parseFloat(item.unit_price) || 0,
          notesStr || null,
        ]
      );
    }

    // If there's a delivery cost, store it as an ingreso movement on the shift for tracking
    // (optional — delivery cost is included in total, so just store in the sale metadata)

    await pool.query(
      `UPDATE web_orders
       SET status='accepted', prep_status='preparing', sale_id=$1, processed_at=NOW(), processed_by=$2
       WHERE id=$3`,
      [saleId, req.user.id, id]
    );

    res.json({ success: true, sale_id: saleId });
  } catch (err) {
    console.error('PATCH /web-orders/:id/accept', err);
    res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Error al aceptar el pedido.' });
  }
});

// PATCH /api/web-orders/:id/prep-status  — update kitchen preparation status
router.patch('/:id/prep-status', requireAuth, async (req, res) => {
  const { id } = req.params;
  const { prep_status } = req.body;
  if (!['preparing', 'done'].includes(prep_status)) {
    return res.status(400).json({ code: 'VALIDATION_ERROR', message: 'prep_status debe ser "preparing" o "done".' });
  }
  try {
    const r = await pool.query(
      `UPDATE web_orders SET prep_status=$1 WHERE id=$2 AND status='accepted' RETURNING id, sale_id, fulfillment_type`,
      [prep_status, id]
    );
    if (!r.rows[0]) return res.status(404).json({ code: 'NOT_FOUND', message: 'Pedido no encontrado o no aceptado.' });

    // When marked done and it's a delivery order, move the sale to channel='delivery'
    // so it appears in the delivery panel for the driver
    const { sale_id, fulfillment_type } = r.rows[0];
    if (prep_status === 'done' && fulfillment_type === 'delivery' && sale_id) {
      await pool.query(`UPDATE sales SET channel='delivery' WHERE id=$1`, [sale_id]);
    }

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Error al actualizar estado.' });
  }
});

// PATCH /api/web-orders/:id/reject
router.patch('/:id/reject', requireAuth, async (req, res) => {
  const { id } = req.params;
  try {
    const r = await pool.query(
      `UPDATE web_orders
       SET status='rejected', processed_at=NOW(), processed_by=$1
       WHERE id=$2 AND status='pending'
       RETURNING id`,
      [req.user.id, id]
    );
    if (!r.rows[0]) return res.status(404).json({ code: 'NOT_FOUND', message: 'Pedido no encontrado o ya procesado.' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Error al rechazar el pedido.' });
  }
});

module.exports = router;
