'use strict';

require('dotenv').config();
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { withTransaction, closePool } = require('../src/db/pool');

const ownerPassword = 'Khanfem@Owner2026';
const customerPassword = 'Khanfem@12345';

const demoUsers = [
  { key: 'owner', name: 'Khanfem Demo Owner', email: 'owner@khanfem.demo', phone: '01000000001', role: 'admin', password: ownerPassword },
  { key: 'sara', name: 'Sara Hassan', email: 'sara@khanfem.demo', phone: '01011111111', role: 'customer', password: customerPassword },
  { key: 'omar', name: 'Omar Khaled', email: 'omar@khanfem.demo', phone: '01022222222', role: 'customer', password: customerPassword },
  { key: 'nour', name: 'Nour Adel', email: 'nour@khanfem.demo', phone: '01033333333', role: 'customer', password: customerPassword }
];

const sequences = {
  pickup: ['pending', 'confirmed', 'preparing', 'ready_for_pickup', 'completed'],
  delivery: ['pending', 'confirmed', 'preparing', 'out_for_delivery', 'delivered', 'completed']
};

const orderSeeds = [
  {
    number: 'KF-DEMO-1001', customer: 'sara', fulfillment: 'delivery', status: 'delivered', payment: 'paid', minutesAgo: 3 * 24 * 60,
    address: '18 Abbas El Akkad, Nasr City, Cairo', instructions: 'Please ring the bell twice.',
    items: [['turkey-cheese-melt-sandwich', 1], ['americano', 2]]
  },
  {
    number: 'KF-DEMO-1002', customer: 'omar', fulfillment: 'pickup', status: 'ready_for_pickup', payment: 'pending', minutesAgo: 25,
    pickupTime: 'ASAP · 15 min',
    items: [['brownies', 2], ['salted-caramel-frappe', 1]]
  },
  {
    number: 'KF-DEMO-1003', customer: 'sara', fulfillment: 'delivery', status: 'preparing', payment: 'pending', minutesAgo: 12,
    address: '12 Mostafa El Nahas, Nasr City, Cairo', instructions: '',
    items: [['crispy-croissant-ice-cream', 1], ['stuffed-with-creamy-chicken-salad-croissant', 1], ['americano', 1]]
  },
  {
    number: 'KF-DEMO-1004', customer: 'nour', fulfillment: 'pickup', status: 'pending', payment: 'pending', minutesAgo: 5,
    pickupTime: '9:30',
    items: [['brownies', 1], ['americano', 1]]
  },
  {
    number: 'KF-DEMO-1005', customer: 'omar', fulfillment: 'delivery', status: 'out_for_delivery', payment: 'pending', minutesAgo: 30,
    address: '5 Makram Ebeid, Nasr City, Cairo', instructions: 'Call on arrival.',
    items: [['turkey-cheese-melt-sandwich', 2], ['salted-caramel-frappe', 2]]
  },
  {
    number: 'KF-DEMO-1006', customer: 'nour', fulfillment: 'delivery', status: 'cancelled', payment: 'pending', minutesAgo: 24 * 60,
    address: '33 El Nasr Road, Nasr City, Cairo', instructions: '',
    items: [['brownies', 1]]
  },
  {
    number: 'KF-DEMO-1007', customer: 'sara', fulfillment: 'pickup', status: 'completed', payment: 'paid', minutesAgo: 5 * 24 * 60,
    pickupTime: '9:15',
    items: [['stuffed-with-creamy-chicken-salad-croissant', 1], ['salted-caramel-frappe', 1]]
  },
  {
    number: 'KF-DEMO-1008', customer: 'omar', fulfillment: 'delivery', status: 'confirmed', payment: 'pending', minutesAgo: 8,
    address: '7 Hussein Kamel El Din, Nasr City, Cairo', instructions: '',
    items: [['crispy-croissant-ice-cream', 2]]
  }
];

const reservationSeeds = [
  { number: 'KF-RSV-2001', customer: 'sara', dayOffset: 2, time: '10:00', party: 2, status: 'confirmed', occasion: 'Birthday', requests: 'Window table if possible.' },
  { number: 'KF-RSV-2002', customer: 'omar', dayOffset: 1, time: '09:00', party: 4, status: 'pending', occasion: '', requests: '' },
  { number: 'KF-RSV-2003', customer: 'nour', dayOffset: 4, time: '11:00', party: 3, status: 'confirmed', occasion: 'Anniversary', requests: 'Quiet corner.' },
  { number: 'KF-RSV-2004', customer: 'sara', dayOffset: -6, time: '10:30', party: 2, status: 'completed', occasion: '', requests: '' },
  { number: 'KF-RSV-2005', customer: 'omar', dayOffset: -2, time: '09:30', party: 6, status: 'cancelled', occasion: 'Family gathering', requests: '' },
  { number: 'KF-RSV-2006', customer: 'nour', dayOffset: 6, time: '08:30', party: 2, status: 'pending', occasion: '', requests: 'Stroller space please.' }
];

function sha(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function orderHistory(status, fulfillment) {
  const sequence = sequences[fulfillment] || sequences.delivery;
  if (status === 'cancelled') return ['pending', 'cancelled'];
  const index = sequence.indexOf(status);
  return sequence.slice(0, index < 0 ? 1 : index + 1);
}

async function seed() {
  await withTransaction(async client => {
    const settingsResult = await client.query(`SELECT currency_code, delivery_fee::float8 AS delivery_fee FROM restaurant_settings WHERE id=1`);
    const settings = settingsResult.rows[0];
    const deliveryFee = Number(settings.delivery_fee);

    const userIds = new Map();
    for (const user of demoUsers) {
      const hash = await bcrypt.hash(user.password, 12);
      const result = await client.query(
        `INSERT INTO users(full_name,email,phone,password_hash,role,is_active) VALUES($1,$2,$3,$4,$5,TRUE)
         ON CONFLICT (email_normalized) DO UPDATE SET full_name=EXCLUDED.full_name, phone=EXCLUDED.phone,
           password_hash=EXCLUDED.password_hash, role=EXCLUDED.role, is_active=TRUE, updated_at=now()
         RETURNING id`,
        [user.name, user.email, user.phone, hash, user.role]
      );
      userIds.set(user.key, result.rows[0].id);
    }
    const ownerId = userIds.get('owner');
    const usersByKey = new Map(demoUsers.map(user => [user.key, user]));

    const productResult = await client.query(`SELECT p.id,p.legacy_id,p.slug,p.name,p.price::float8 AS price,c.slug AS category FROM products p JOIN categories c ON c.id=p.category_id`);
    const products = new Map(productResult.rows.map(product => [product.legacy_id, product]));

    await client.query(`DELETE FROM payments WHERE order_id IN (SELECT id FROM orders WHERE is_demo=TRUE)`);
    await client.query(`DELETE FROM orders WHERE is_demo=TRUE`);
    await client.query(`DELETE FROM reservations WHERE is_demo=TRUE`);

    let orderCount = 0;
    for (const seedOrder of orderSeeds) {
      const user = usersByKey.get(seedOrder.customer);
      const userId = userIds.get(seedOrder.customer);
      if (!user) throw new Error(`Unknown demo customer ${seedOrder.customer}`);
      const lines = seedOrder.items.map(([id, qty]) => {
        const product = products.get(id);
        if (!product) throw new Error(`Demo order ${seedOrder.number} references missing product ${id}. Run npm run db:seed first.`);
        return { product, qty, lineTotal: Math.round(Number(product.price) * qty * 100) / 100 };
      });
      const subtotal = Math.round(lines.reduce((sum, line) => sum + line.lineTotal, 0) * 100) / 100;
      const fee = seedOrder.fulfillment === 'delivery' ? deliveryFee : 0;
      const total = Math.round((subtotal + fee) * 100) / 100;
      const createdAt = new Date(Date.now() - seedOrder.minutesAgo * 60_000);
      const eta = new Date(createdAt.getTime() + (seedOrder.fulfillment === 'delivery' ? 35 : 20) * 60_000);
      const tokenHash = sha(crypto.randomBytes(32));

      const orderResult = await client.query(
        `INSERT INTO orders(order_number,tracking_token_hash,user_id,customer_name,customer_phone,customer_email,fulfillment,
           order_status,payment_status,payment_method,delivery_address,delivery_instructions,pickup_time,customer_notes,
           subtotal,discount_amount,delivery_fee,total_amount,currency_code,estimated_arrival_at,is_demo,created_at,updated_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'',$14,0,$15,$16,$17,$18,TRUE,$19,$19)
         ON CONFLICT (order_number) DO NOTHING RETURNING id`,
        [seedOrder.number, tokenHash, userId, user.name, user.phone, user.email, seedOrder.fulfillment,
          seedOrder.status, seedOrder.payment, seedOrder.fulfillment === 'delivery' ? 'cash-delivery' : 'cash-pickup',
          seedOrder.fulfillment === 'delivery' ? seedOrder.address : null,
          seedOrder.instructions || '', seedOrder.fulfillment === 'pickup' ? seedOrder.pickupTime : null,
          subtotal, fee, total, settings.currency_code, eta, createdAt]
      );
      if (!orderResult.rowCount) continue;
      const orderId = orderResult.rows[0].id;
      orderCount += 1;

      for (const line of lines) {
        await client.query(
          `INSERT INTO order_items(order_id,product_id,product_legacy_id,product_name_snapshot,product_slug_snapshot,product_category_snapshot,quantity,size_name,unit_price,line_total,created_at)
           VALUES($1,$2,$3,$4,$5,$6,$7,'Regular',$8,$9,$10)`,
          [orderId, line.product.id, line.product.legacy_id, line.product.name, line.product.slug, line.product.category, line.qty, line.product.price, line.lineTotal, createdAt]
        );
      }

      await client.query(
        `INSERT INTO payments(order_id,amount,currency_code,payment_method,payment_status,created_at,updated_at)
         VALUES($1,$2,$3,$4,$5,$6,$6)`,
        [orderId, total, settings.currency_code, seedOrder.fulfillment === 'delivery' ? 'cash-delivery' : 'cash-pickup', seedOrder.payment, createdAt]
      );

      const history = orderHistory(seedOrder.status, seedOrder.fulfillment);
      const startMs = createdAt.getTime();
      const spanMs = Math.max(60_000, Date.now() - startMs);
      const times = history.map((_, index) => new Date(startMs + (spanMs * (index + 1)) / (history.length + 1)));
      let previous = null;
      for (let index = 0; index < history.length; index += 1) {
        const status = history[index];
        await client.query(
          `INSERT INTO order_status_history(order_id,previous_status,new_status,changed_by,note,created_at)
           VALUES($1,$2,$3,$4,$5,$6)`,
          [orderId, previous, status, status === 'pending' ? null : ownerId, status === 'pending' ? 'Order placed' : '', times[index]]
        );
        const eventKey = status === 'pending' ? 'order_placed' : `status:${status}`;
        const title = status === 'pending' ? 'Order received' : `Order ${status.replaceAll('_', ' ')}`;
        const message = status === 'pending'
          ? `We received order ${seedOrder.number}.`
          : `Order ${seedOrder.number} is now ${status.replaceAll('_', ' ')}.`;
        await client.query(
          `INSERT INTO notifications(user_id,order_id,event_key,notification_type,title,message,created_at)
           VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (order_id,event_key) DO NOTHING`,
          [userId, orderId, eventKey, status === 'pending' ? 'order_placed' : 'order_status', title, message, times[index]]
        );
        previous = status;
      }
    }

    for (const reservation of reservationSeeds) {
      const user = usersByKey.get(reservation.customer);
      const userId = userIds.get(reservation.customer);
      const createdAt = new Date(Date.now() - Math.max(1, Math.abs(reservation.dayOffset)) * 12 * 60 * 60_000);
      await client.query(
        `INSERT INTO reservations(reservation_number,user_id,customer_name,customer_phone,customer_email,party_size,party_size_label,
           reservation_date,reservation_time,duration_minutes,special_requests,occasion,status,pre_order_total,is_demo,created_at,updated_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,current_date + $8::int,$9::time,90,$10,$11,$12,0,TRUE,$13,$13)`,
        [reservation.number, userId, user.name, user.phone, user.email, reservation.party, `${reservation.party} guests`,
          reservation.dayOffset, reservation.time, reservation.requests || '', reservation.occasion || '', reservation.status, createdAt]
      );
    }

    console.log('Demo data seeded successfully (orders and reservations are marked is_demo=TRUE).');
    console.log(`  Demo owner:    owner@khanfem.demo / ${ownerPassword}`);
    console.log(`  Demo customer: sara@khanfem.demo / ${customerPassword}`);
    console.log(`  Demo customer: omar@khanfem.demo / ${customerPassword}`);
    console.log(`  Demo customer: nour@khanfem.demo / ${customerPassword}`);
    console.log(`  ${orderCount} demo orders and ${reservationSeeds.length} demo reservations are ready for the presentation.`);
  });
}

seed().catch(error => {
  console.error(`Demo seed failed: ${error.message}`);
  process.exitCode = 1;
}).finally(closePool);
