(function () {
  const root = document.getElementById('trackingRoot');
  if (!root || !window.MENU) return;

  const CART = window.KEHNFAN_CART;
  const AUTH = window.KEHNFAN_AUTH || null;
  const { currency } = window.MENU;
  const getTrackingToken = () => new URLSearchParams(window.location.search).get('token') || '';
  const LAST_ORDER_KEY = 'kehnfan_last_order_v1';
  const ORDERS_MAP_KEY = 'kehnfan_orders_v1';

  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const fmtMoney = n => {
    if (CART) return CART.fmtMoney(n);
    const val = Number(n || 0);
    return Number.isInteger(val) ? currency + val : currency + Number(val.toFixed(2));
  };

  let currentOrder = null;
  let pollTimer = null;
  let pollInProgress = false;
  const mapState = { key: '' };

  function formatClock(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  function formatPaymentLabel(payment) {
    if (!payment) return 'Cash on Delivery';
    if (payment.method === 'cash-delivery') return 'Cash on Delivery';
    if (payment.method === 'cash-pickup') return 'Cash on Pickup';
    if (payment.method === 'card') return `${payment.brand || 'Card'} ·••• ${payment.last4 || ''}`.trim();
    if (payment.method === 'online') return `Online · ${payment.wallet || 'Digital Wallet'}`;
    return payment.method;
  }

  function getEtaTimeText(order) {
    const isDelivery = order.fulfillment !== 'pickup';
    const createdMs = Date.parse(order.createdAt) || Date.now();
    const etaMax = Number(order.etaMaxMinutes) || (isDelivery ? 35 : 20);
    const arrivalIso = order.estimatedArrivalAt || new Date(createdMs + etaMax * 60 * 1000).toISOString();
    return formatClock(arrivalIso);
  }

  function buildMapsExternalUrl(queryText) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(queryText || 'Nasr City, Cairo, Egypt')}`;
  }

  function directionsUrl(order) {
    const origin = 'Khanfem, Nasr City, Cairo, Egypt';
    const destination = order.address || 'Cairo, Egypt';
    return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}`;
  }

  function googleMapsEmbedUrl(order) {
    const destination = String(order.address || '').trim() || 'Nasr City, Cairo, Egypt';
    const origin = 'Khanfem Cafe, Nasr City, Cairo, Egypt';
    return `https://www.google.com/maps?saddr=${encodeURIComponent(origin)}&daddr=${encodeURIComponent(destination)}&output=embed`;
  }

  function cleanupMap() {
    mapState.key = '';
  }

  function renderMapFallback(order) {
    const canvas = document.getElementById('deliveryMap');
    if (!canvas) return;
    const foot = document.getElementById('trkMapFoot');
    if (foot) foot.hidden = true;
    const address = order.address || 'Delivery address';
    canvas.innerHTML = `<div class="ord-trk-map-fallback">
      <div class="ord-trk-map-pin" aria-hidden="true">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M12 21s-6-5.4-6-10a6 6 0 1 1 12 0c0 4.6-6 10-6 10z"/>
          <circle cx="12" cy="11" r="2.2"/>
        </svg>
      </div>
      <strong>Delivery destination</strong>
      <span>${esc(address)}</span>
      <a class="btn btn--olive ord-trk-map-link" href="${directionsUrl(order)}" target="_blank" rel="noopener noreferrer">Open in Google Maps &rarr;</a>
    </div>`;
  }

  function mapFootView(order) {
    const eta = getEtaTimeText(order);
    switch (order.orderStatus) {
      case 'out_for_delivery': return { title: 'Courier is on the way', sub: `Estimated arrival ${eta} · Demo tracking`, live: true };
      case 'delivered': return { title: 'Delivered', sub: 'Your order has arrived', live: false };
      case 'completed': return { title: 'Order completed', sub: 'Thank you for ordering', live: false };
      case 'preparing': return { title: 'Being prepared', sub: `Estimated arrival ${eta}`, live: false };
      case 'confirmed': return { title: 'Order confirmed', sub: `Estimated arrival ${eta}`, live: false };
      case 'cancelled': return { title: 'Order cancelled', sub: 'This order was cancelled', live: false };
      default: return { title: 'Order received', sub: `Estimated arrival ${eta}`, live: false };
    }
  }

  function renderMapFoot(order) {
    const foot = document.getElementById('trkMapFoot');
    if (!foot) return;
    foot.hidden = false;
    const view = mapFootView(order);
    foot.innerHTML = `<div class="ord-trk-map-state${view.live ? ' is-live' : ''}">
        <span class="ord-trk-map-pulse" aria-hidden="true"></span>
        <div><strong>${esc(view.title)}</strong><span>${esc(view.sub)}</span></div>
      </div>
      <a class="ord-trk-map-open" href="${directionsUrl(order)}" target="_blank" rel="noopener noreferrer">Google Maps &nearr;</a>`;
  }

  function renderMapEmbed(order) {
    const canvas = document.getElementById('deliveryMap');
    if (!canvas) return;
    const destination = String(order.address || '').trim();
    if (!destination) { renderMapFallback(order); return; }
    const renderKey = `${order.orderNumber}::${destination}`;
    if (mapState.key === renderKey && canvas.querySelector('.ord-trk-map-iframe')) return;
    mapState.key = renderKey;
    canvas.innerHTML = `<iframe class="ord-trk-map-iframe" title="Google Maps route from Khanfem to the delivery address" loading="lazy" referrerpolicy="no-referrer-when-downgrade" allowfullscreen src="${esc(googleMapsEmbedUrl(order))}"></iframe>
      <a class="ord-trk-map-overlay" href="${directionsUrl(order)}" target="_blank" rel="noopener noreferrer" aria-label="Open this delivery route in Google Maps">
        <span class="ord-trk-map-open-pill">Open in Google Maps <span aria-hidden="true">&nearr;</span></span>
      </a>`;
    renderMapFoot(order);
  }

  function renderMissingOrder(lookupError) {
    const signedIn = Boolean(AUTH && AUTH.user);
    const accountAction = signedIn
      ? '<a class="btn btn--olive" href="account.html#orders">My orders</a>'
      : `<a class="btn btn--olive" href="${AUTH ? esc(AUTH.loginUrl('account.html')) : 'login.html'}">Sign in to track</a>`;
    root.innerHTML = `<div class="res-card ord-trk-card ord-conf-empty">
      <p class="eyebrow">ORDER TRACKING</p>
      <h1 class="res-title res-title--center">Track your <em>order</em></h1>
      <p class="ord-conf-empty__desc">Enter your order ID to check live kitchen and delivery progress. Sign in to see every order saved to your account.</p>
      <form class="ord-lookup-form" id="trkLookupForm" novalidate>
        <input id="trkLookupInput" type="text" placeholder="e.g. KF-ORD-1234 or KF-DEMO-1003" aria-label="Order ID" required>
        <button type="submit" class="btn btn--olive">Track Order</button>
      </form>
      ${lookupError ? `<p class="res-error" role="alert">${esc(lookupError)}</p>` : ''}
      <div class="ord-conf-empty__actions">
        ${accountAction}
        <a class="btn res-btn-outline" href="order.html">Order Online &rarr;</a>
      </div>
    </div>`;
  }

  function renderTimeline(tracking, order) {
    const etaTime = getEtaTimeText(order);
    return `<ol class="ord-trk-timeline" aria-label="Order status timeline">
      ${tracking.timeline.map((step, idx) => {
        const stateCls = step.current ? ' is-current' : (step.completed ? ' is-done' : ' is-pending');
        let metaLine = '';
        if (step.timestamp) {
          metaLine = `${step.description} &middot; ${esc(formatClock(step.timestamp))}`;
        } else if (idx === 3 && order.fulfillment === 'delivery' && etaTime) {
          metaLine = `${step.description} &middot; Est. ${esc(etaTime)}`;
        } else {
          metaLine = step.description;
        }
        return `<li class="ord-trk-step${stateCls}">
          <span class="ord-trk-dot" aria-hidden="true">
            ${step.completed
              ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>'
              : ''}
          </span>
          <div class="ord-trk-step__body">
            <div class="ord-trk-step__head">
              <strong>${esc(step.label)}</strong>
              ${step.current ? '<span class="ord-trk-pill">Current</span>' : ''}
            </div>
            <p>${metaLine}</p>
          </div>
        </li>`;
      }).join('')}
    </ol>`;
  }

  function isTerminalOrder(order) {
    return Boolean(order && (order.orderStatus === 'cancelled' || order.orderStatus === 'completed'
      || (order.fulfillment !== 'pickup' && order.orderStatus === 'delivered')));
  }

  function updateConnectionStatus(message) {
    const target = document.getElementById('trkConnectionStatus');
    if (target) target.textContent = message;
  }

  function connectedMessage() {
    return `Live updates connected · Checked ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}`;
  }

  function renderTracking(order) {
    const prevOrderNumber = currentOrder ? currentOrder.orderNumber : '';
    currentOrder = order;
    const tracking = order.tracking || { status: order.orderStatus, statusLabel: order.orderStatus, stageIndex: 0, timeline: [] };
    const isDelivery = order.fulfillment !== 'pickup';
    const etaTime = getEtaTimeText(order);
    const headerState = order.orderStatus === 'cancelled'
      ? 'CANCELLED'
      : (['delivered', 'completed'].includes(order.orderStatus) ? 'DELIVERED' : `ARRIVING ${etaTime}`);
    const headerMeta = isDelivery
      ? `ORDER #${order.orderNumber} &middot; ${headerState}`
      : `ORDER #${order.orderNumber} &middot; PICKUP ${order.pickupTime || 'SOON'}`;
    const currentStatusLabel = tracking.statusLabel || String(order.orderStatus || 'pending').replaceAll('_', ' ');
    const itemCount = (order.items || []).reduce((sum, i) => sum + Number(i.qty || 0), 0);

    document.title = `Track Order #${order.orderNumber} – Khanfem`;

    // Re-rendering the same delivery order updates the header, timeline and map status in place so the map does not flicker.
    const existingTimeline = document.getElementById('trkTimelineMount');
    const existingHeaderMeta = document.getElementById('trkHeaderMeta');
    if (prevOrderNumber === order.orderNumber && existingTimeline && existingHeaderMeta) {
      existingHeaderMeta.innerHTML = headerMeta;
      existingTimeline.innerHTML = renderTimeline(tracking, order);
      if (document.getElementById('deliveryMap')) renderMapFoot(order);
      const currentStatus = document.getElementById('trkCurrentStatus');
      if (currentStatus) currentStatus.textContent = `Current status: ${currentStatusLabel}`;
      updateConnectionStatus(isTerminalOrder(order) ? `Final status · ${tracking.statusLabel || order.orderStatus}` : connectedMessage());
      loadOrderNotifications(order.orderNumber);
      return;
    }

    const mapsExternalHref = buildMapsExternalUrl(
      isDelivery ? order.address : 'Khanfem Nasr City Cairo Egypt'
    );

    const rightPanel = isDelivery
      ? `<div class="ord-trk-map-card">
          <div id="deliveryMap" class="ord-trk-map" aria-label="Delivery route map"></div>
          <div class="ord-trk-map-foot" id="trkMapFoot" hidden></div>
        </div>`
      : `<div class="ord-trk-pickup-card">
          <div class="ord-trk-pickup-top">
            <img class="ord-trk-pickup-img" src="assets/images/backgrounds/our-story.jpg" alt="Khanfem Cafe Nasr City">
            <div>
              <p class="eyebrow">PICKUP BRANCH</p>
              <h2>Khanfem &middot; Nasr City</h2>
              <p class="ord-trk-pickup-sub">Nasr City, Cairo, Egypt &middot; Open 15 hours daily</p>
            </div>
          </div>
          <div class="ord-trk-pickup-details">
            <div><span>Pickup window</span><strong>${esc(order.pickupTime || 'ASAP · 15 min')}</strong></div>
            <div><span>Order for</span><strong>${esc(order.fullName || 'Guest')}</strong></div>
            <div><span>Payment</span><strong>${esc(formatPaymentLabel(order.payment))}</strong></div>
          </div>
          <a class="btn res-btn-outline ord-trk-directions-btn" href="${mapsExternalHref}" target="_blank" rel="noopener noreferrer">Get Branch Directions &nearr;</a>
        </div>`;

    const courierBtnHtml = isDelivery
      ? (order.courierPhone
          ? `<a class="btn res-btn-outline ord-trk-call-btn" href="tel:${esc(order.courierPhone)}">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
              Call Courier
            </a>`
          : `<button type="button" class="btn res-btn-outline ord-trk-call-btn" id="trkCallCourierBtn">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
              Call Courier
            </button>`)
      : `<a class="btn res-btn-outline ord-trk-call-btn" href="tel:+201067182487">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
          Call Café
        </a>`;

    if (prevOrderNumber !== order.orderNumber) cleanupMap();

    root.innerHTML = `<div class="res-card ord-trk-card">
      <div class="ord-trk-head">
        <div>
          <h1 class="ord-trk-title">Track your <em>order</em></h1>
          <p class="eyebrow ord-trk-sub" id="trkHeaderMeta">${headerMeta}</p>
          <p class="ord-trk-current-status" id="trkCurrentStatus">Current status: ${esc(currentStatusLabel)}</p>
          <p class="ord-trk-connection" id="trkConnectionStatus" role="status" aria-live="polite">${esc(connectedMessage())}</p>
        </div>
        <a class="ord-trk-receipt-link" href="confirmation.html?order=${encodeURIComponent(order.orderNumber)}&token=${encodeURIComponent(new URLSearchParams(window.location.search).get('token') || '')}">View Order Receipt &rarr;</a>
      </div>

      <div class="ord-trk-grid">
        <div id="trkTimelineMount">
          ${renderTimeline(tracking, order)}
        </div>
        <div class="ord-trk-side">
          ${rightPanel}
        </div>
      </div>

      <div class="ord-trk-summary-strip">
        <span>${itemCount} ${itemCount === 1 ? 'item' : 'items'} &middot; Total <strong>${fmtMoney(order.total)}</strong> &middot; ${esc(formatPaymentLabel(order.payment))}</span>
      </div>
      <section class="ord-trk-notifications" id="trkNotifications" aria-live="polite"><h2>Order updates</h2><p>Loading updates…</p></section>

      <p class="ord-trk-courier-note" id="trkCourierNote" role="status" hidden>
        A direct courier phone number is not yet assigned for this order. Need help? Call Khanfem at <a href="tel:+201067182487">01067182487</a>.
      </p>

      <div class="ord-trk-actions">
        ${courierBtnHtml}
        <a class="btn btn--olive ord-trk-home-btn" href="index.html#home">Back to Home</a>
      </div>
    </div>`;

    if (isDelivery) {
      renderMapEmbed(order);
    }
    loadOrderNotifications(order.orderNumber);
  }

  async function loadOrderNotifications(orderNumber) {
    const target = document.getElementById('trkNotifications');
    if (!target) return;
    const token = getTrackingToken();
    const url = token
      ? `/api/orders/${encodeURIComponent(orderNumber)}/notifications?token=${encodeURIComponent(token)}`
      : `/api/account/orders/${encodeURIComponent(orderNumber)}/notifications`;
    try {
      const response = await fetch(url, { credentials: 'same-origin' });
      if (!response.ok) throw new Error('Unable to load order updates.');
      const { notifications = [] } = await response.json();
      target.innerHTML = `<h2>Order updates</h2>${notifications.length ? `<ul>${notifications.map(item=>`<li><strong>${esc(item.title)}</strong><p>${esc(item.message)}</p><small>${esc(new Date(item.createdAt).toLocaleString())}</small></li>`).join('')}</ul>` : '<p>No updates yet.</p>'}`;
    } catch {
      target.innerHTML = '<h2>Order updates</h2><p>Updates are temporarily unavailable.</p>';
    }
  }

  async function fetchTrackedOrder(orderNumber) {
    const token = getTrackingToken();
    if (token) {
      return fetch(`/api/orders/${encodeURIComponent(orderNumber)}?token=${encodeURIComponent(token)}`, { credentials: 'same-origin' });
    }
    const user = AUTH ? await AUTH.ready : null;
    if (!user) return null;
    return fetch(`/api/account/orders/${encodeURIComponent(orderNumber)}`, { credentials: 'same-origin' });
  }

  async function refreshOrder(orderNumber) {
    try {
      const res = await fetchTrackedOrder(orderNumber);
      if (!res) {
        renderMissingOrder('Please sign in to track this order.');
        clearInterval(pollTimer);
        return null;
      }
      if (res.status === 404) {
        updateConnectionStatus('This secure tracking link could not be validated. Check the order number and tracking link.');
        clearInterval(pollTimer);
        return null;
      }
      if (res.status === 401) {
        renderMissingOrder('Please sign in to track this order.');
        clearInterval(pollTimer);
        return null;
      }
      if (!res.ok) {
        updateConnectionStatus('Connection issue · Showing the last saved status and retrying…');
        return null;
      }
      const data = await res.json().catch(() => ({}));
      if (!data.order) {
        updateConnectionStatus('The tracking service returned an invalid response. Retrying…');
        return null;
      }
      renderTracking(data.order);
      updateConnectionStatus(isTerminalOrder(data.order) ? `Final status · ${data.order.tracking?.statusLabel || data.order.orderStatus}` : connectedMessage());
      await loadOrderNotifications(data.order.orderNumber);
      return data.order;
    } catch {
      updateConnectionStatus('Connection issue · Showing the last saved status and retrying…');
      return null;
    }
  }

  function startPolling(orderNumber) {
    clearInterval(pollTimer);
    pollTimer = setInterval(async () => {
      if (pollInProgress) return;
      pollInProgress = true;
      try {
        const updated = await refreshOrder(orderNumber);
        if (isTerminalOrder(updated)) clearInterval(pollTimer);
      } finally {
        pollInProgress = false;
      }
    }, 10000);
  }

  async function init() {
    const params = new URLSearchParams(window.location.search);
    const paramOrder = (params.get('order') || '').trim().replace(/^#/, '');
    const token = params.get('token') || '';
    const targetNumber = paramOrder;
    if (!targetNumber) {
      renderMissingOrder('');
      return;
    }
    if (!token) {
      const user = AUTH ? await AUTH.ready : null;
      if (!user) {
        renderMissingOrder('This order is linked to a customer account. Please sign in to view it.');
        return;
      }
    }

    try {
      const res = await fetchTrackedOrder(targetNumber);
      if (!res) {
        renderMissingOrder('Please sign in to track this order.');
        return;
      }
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data && data.order) {
          renderTracking(data.order);
          await loadOrderNotifications(data.order.orderNumber);
          if (isTerminalOrder(data.order)) updateConnectionStatus(`Final status · ${data.order.tracking?.statusLabel || data.order.orderStatus}`);
          else startPolling(data.order.orderNumber);
          return;
        }
      }
      if (res.status === 401) {
        renderMissingOrder('Please sign in with the account used to place this order.');
        return;
      }
      renderMissingOrder(token ? 'Order not found or tracking link expired.' : 'Order not found in your account.');
    } catch {
      renderMissingOrder('Unable to load order tracking right now.');
    }
  }

  root.addEventListener('click', e => {
    if (e.target.closest('#trkCallCourierBtn')) {
      const note = document.getElementById('trkCourierNote');
      if (note) note.hidden = false;
    }
  });

  root.addEventListener('submit', e => {
    if (e.target && e.target.id === 'trkLookupForm') {
      e.preventDefault();
      const input = document.getElementById('trkLookupInput');
      const code = input ? input.value.trim().replace(/^#/, '') : '';
      if (!code) return;
      const token = getTrackingToken();
      window.location.href = token
        ? `tracking.html?order=${encodeURIComponent(code.toUpperCase())}&token=${encodeURIComponent(token)}`
        : `tracking.html?order=${encodeURIComponent(code.toUpperCase())}`;
    }
  });

  init();
})();
