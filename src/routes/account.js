'use strict';

const express = require('express');
const { query } = require('../db/pool');
const { AppError } = require('../utils/errors');
const { requireUser } = require('../middleware/auth');
const { publicOrder } = require('./orders');

const router = express.Router();

const sequences = {
  pickup: ['pending', 'confirmed', 'preparing', 'ready_for_pickup', 'completed'],
  delivery: ['pending', 'confirmed', 'preparing', 'out_for_delivery', 'delivered', 'completed']
};
const labels = {
  pending: 'Order Received', confirmed: 'Confirmed', preparing: 'Being Prepared',
  ready_for_pickup: 'Ready for Pickup', out_for_delivery: 'On the Way',
  delivered: 'Delivered', completed: 'Completed', cancelled: 'Cancelled'
};

function statusView(order) {
  const status = order.status || order.order_status;
  const sequence = sequences[order.fulfillment] || sequences.delivery;
  return { statusLabel: labels[status] || status, stageIndex: Math.max(0, sequence.indexOf(status)) };
}

router.get('/account', requireUser, async (req, res) => {
  const [profile, orderCounts, reservationCounts] = await Promise.all([
    query(`SELECT id,full_name AS name,email,phone,role,created_at AS "createdAt" FROM users WHERE id=$1`, [req.session.user.id]),
    query(`SELECT count(*)::int AS total,count(*) FILTER (WHERE order_status IN ('pending','confirmed','preparing','ready_for_pickup','out_for_delivery'))::int AS active FROM orders WHERE user_id=$1`, [req.session.user.id]),
    query(`SELECT count(*)::int AS total,count(*) FILTER (WHERE status IN ('pending','confirmed') AND reservation_date>=current_date)::int AS upcoming FROM reservations WHERE user_id=$1`, [req.session.user.id])
  ]);
  if (!profile.rowCount) throw new AppError(401, 'Please sign in again.', 'UNAUTHENTICATED');
  res.json({
    user: profile.rows[0],
    stats: {
      orders: orderCounts.rows[0].total,
      activeOrders: orderCounts.rows[0].active,
      reservations: reservationCounts.rows[0].total,
      upcomingReservations: reservationCounts.rows[0].upcoming
    }
  });
});

router.get('/account/orders', requireUser, async (req, res) => {
  const result = await query(`SELECT o.id,o.order_number AS "orderNumber",o.fulfillment,o.order_status AS status,o.payment_status AS "paymentStatus",o.currency_code AS "currencyCode",o.total_amount::float8 AS total,o.created_at AS "createdAt",o.estimated_arrival_at AS "estimatedArrivalAt",o.pickup_time AS "pickupTime",
      (SELECT COALESCE(sum(i.quantity),0)::int FROM order_items i WHERE i.order_id=o.id) AS "itemQty",
      (SELECT i.product_name_snapshot FROM order_items i WHERE i.order_id=o.id ORDER BY i.created_at LIMIT 1) AS "firstItem"
    FROM orders o WHERE o.user_id=$1 ORDER BY o.created_at DESC LIMIT 100`, [req.session.user.id]);
  res.json({ orders: result.rows.map(order => ({ ...order, ...statusView(order) })) });
});

router.get('/account/orders/:orderNumber', requireUser, async (req, res) => {
  const number = String(req.params.orderNumber || '').toUpperCase();
  const result = await query(`SELECT * FROM orders WHERE order_number=$1 AND user_id=$2`, [number, req.session.user.id]);
  if (!result.rowCount) throw new AppError(404, 'Order not found in your account.', 'NOT_FOUND');
  const order = result.rows[0];
  const [items, history, notifications] = await Promise.all([
    query(`SELECT oi.product_legacy_id,oi.product_name_snapshot,oi.size_name,oi.quantity,oi.unit_price,oi.line_total,
        COALESCE(json_agg(json_build_object('id',x.option_id,'label',x.option_label_snapshot,'price',x.unit_price_snapshot)) FILTER(WHERE x.id IS NOT NULL),'[]') AS options
      FROM order_items oi LEFT JOIN order_item_options x ON x.order_item_id=oi.id WHERE oi.order_id=$1 GROUP BY oi.id ORDER BY oi.created_at`, [order.id]),
    query(`SELECT new_status,created_at FROM order_status_history WHERE order_id=$1 ORDER BY created_at`, [order.id]),
    query(`SELECT id,title,message,notification_type AS type,read_at AS "readAt",created_at AS "createdAt" FROM notifications WHERE order_id=$1 ORDER BY created_at DESC`, [order.id])
  ]);
  const rows = items.rows.map(item => ({ ...item, options: typeof item.options === 'string' ? JSON.parse(item.options) : item.options }));
  res.json({ order: publicOrder(order, rows, history.rows), notifications: notifications.rows });
});

router.get('/account/orders/:orderNumber/notifications', requireUser, async (req, res) => {
  const number = String(req.params.orderNumber || '').toUpperCase();
  const order = await query(`SELECT id FROM orders WHERE order_number=$1 AND user_id=$2`, [number, req.session.user.id]);
  if (!order.rowCount) throw new AppError(404, 'Order not found in your account.', 'NOT_FOUND');
  const result = await query(`SELECT id,title,message,notification_type AS type,read_at AS "readAt",created_at AS "createdAt" FROM notifications WHERE order_id=$1 ORDER BY created_at DESC`, [order.rows[0].id]);
  res.json({ notifications: result.rows });
});

router.get('/account/reservations', requireUser, async (req, res) => {
  const result = await query(`SELECT id,reservation_number AS "reservationNumber",party_size AS "partySize",party_size_label AS "partySizeLabel",
      to_char(reservation_date,'YYYY-MM-DD') AS date,reservation_time AS time,status,occasion,special_requests AS "specialRequests",pre_order_total::float8 AS "preOrderTotal",created_at AS "createdAt",
      (status IN ('pending','confirmed') AND (reservation_date > current_date OR (reservation_date = current_date AND reservation_time > now()::time))) AS cancellable
    FROM reservations WHERE user_id=$1 ORDER BY reservation_date DESC,reservation_time DESC LIMIT 100`, [req.session.user.id]);
  res.json({ reservations: result.rows });
});

router.post('/account/reservations/:id/cancel', requireUser, async (req, res) => {
  const result = await query(`UPDATE reservations SET status='cancelled',updated_at=now()
    WHERE id::text=$1 AND user_id=$2 AND status IN ('pending','confirmed')
      AND (reservation_date > current_date OR (reservation_date = current_date AND reservation_time > now()::time))
    RETURNING id,reservation_number AS "reservationNumber",status`, [req.params.id, req.session.user.id]);
  if (!result.rowCount) throw new AppError(409, 'This reservation can no longer be cancelled.', 'RESERVATION_NOT_CANCELLABLE');
  res.json({ reservation: result.rows[0] });
});

module.exports = { router };
