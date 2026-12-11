(function () {
  'use strict';

  const root = document.getElementById('accountPanel');
  if (!root || !window.MENU) return;

  const AUTH = window.KEHNFAN_AUTH;
  const CART = window.KEHNFAN_CART;
  const currency = window.MENU.currency || 'EGP';
  const money = (value, code = currency) => code === 'USD' ? `$${Number(value || 0).toFixed(2)}` : `${code} ${Number(value || 0).toFixed(2)}`;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

  const LABELS = {
    pending: 'Order Placed', confirmed: 'Confirmed', preparing: 'Preparing',
    ready_for_pickup: 'Ready for Pickup', out_for_delivery: 'Out for Delivery',
    delivered: 'Delivered', completed: 'Completed', cancelled: 'Cancelled', rejected: 'Rejected'
  };

  const state = { user: null, stats: null, orders: [], reservations: [] };
  let activeTab = 'orders';
  let refreshTimer = null;

  function fmtDateTime(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  function fmtDate(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  }

  function fmtTime(value) {
    const text = String(value || '');
    const match = /^(\d{2}):(\d{2})/.exec(text);
    if (!match) return text;
    let hour = Number(match[1]);
    const suffix = hour >= 12 ? 'PM' : 'AM';
    hour = hour % 12 || 12;
    return `${hour}:${match[2]} ${suffix}`;
  }

  function badge(status) {
    return `<span class="account-badge account-badge--${esc(status)}">${esc(LABELS[status] || status)}</span>`;
  }

  function renderIdentity() {
    const target = document.getElementById('accountIdentity');
    if (!target || !state.user) return;
    const owner = state.user.role === 'admin';
    target.innerHTML = `<strong>${esc(state.user.name)}${owner ? ' &middot; Owner' : ''}</strong><span>${esc(state.user.email)}${state.user.phone ? ` &middot; ${esc(state.user.phone)}` : ''}</span>`;
    const ownerLink = document.getElementById('accountOwnerLink');
    if (ownerLink) ownerLink.hidden = !owner;
  }

  function renderStats() {
    const target = document.getElementById('accountStats');
    if (!target || !state.stats) return;
    const cards = [
      ['Orders', state.stats.orders],
      ['Active orders', state.stats.activeOrders],
      ['Reservations', state.stats.reservations],
      ['Upcoming', state.stats.upcomingReservations]
    ];
    target.innerHTML = cards.map(([label, value]) => `<div class="account-stat"><small>${label}</small><strong>${Number(value || 0)}</strong></div>`).join('');
  }

  function renderOrders() {
    if (!state.orders.length) {
      return `<div class="account-empty">
        <p class="eyebrow">NO ORDERS YET</p>
        <p>Your placed orders and their live tracking will appear here.</p>
        <a class="btn btn--olive" href="order.html">Browse the menu &rarr;</a>
      </div>`;
    }
    return `<div class="account-list">${state.orders.map(order => `
      <article class="account-card">
        <div class="account-card__top">
          <div class="account-card__title"><strong>${esc(order.orderNumber)}</strong>${badge(order.status)}</div>
          <span class="account-card__meta">${esc(fmtDateTime(order.createdAt))}</span>
        </div>
        <p class="account-card__meta">${order.fulfillment === 'delivery' ? 'Delivery' : 'Pickup'}${order.pickupTime ? ` &middot; ${esc(order.pickupTime)}` : ''} &middot; ${Number(order.itemQty || 0)} ${Number(order.itemQty || 0) === 1 ? 'item' : 'items'}</p>
        <p class="account-card__items">${esc(order.firstItem || 'Menu items')}${Number(order.itemQty || 0) > 1 ? ' <span>and more</span>' : ''}</p>
        <div class="account-card__foot">
          <span class="account-card__total">Total <strong>${money(order.total, order.currencyCode)}</strong> &middot; Payment ${esc(order.paymentStatus)}</span>
          <div class="account-card__actions">
            <a class="btn btn--olive" href="tracking.html?order=${encodeURIComponent(order.orderNumber)}">Track order &rarr;</a>
          </div>
        </div>
      </article>`).join('')}</div>`;
  }

  function renderReservations() {
    if (!state.reservations.length) {
      return `<div class="account-empty">
        <p class="eyebrow">NO RESERVATIONS YET</p>
        <p>Book a table and your reservation will stay here until the visit is completed.</p>
        <a class="btn btn--olive" href="reservations.html">Book a table &rarr;</a>
      </div>`;
    }
    return `<div class="account-list">${state.reservations.map(reservation => `
      <article class="account-card">
        <div class="account-card__top">
          <div class="account-card__title"><strong>${esc(reservation.reservationNumber)}</strong>${badge(reservation.status)}</div>
          <span class="account-card__meta">Booked ${esc(fmtDateTime(reservation.createdAt))}</span>
        </div>
        <p class="account-card__meta">${esc(fmtDate(reservation.date))} &middot; ${esc(fmtTime(reservation.time))} &middot; ${esc(reservation.partySizeLabel || `${reservation.partySize} guests`)}</p>
        ${reservation.occasion ? `<p class="account-card__items">Occasion: ${esc(reservation.occasion)}</p>` : ''}
        ${reservation.specialRequests ? `<p class="account-card__items">Requests: ${esc(reservation.specialRequests)}</p>` : ''}
        ${reservation.cancellable ? `<div class="account-card__foot"><span class="account-note">You can cancel this reservation before its scheduled time.</span><div class="account-card__actions"><button class="btn res-btn-outline" type="button" data-cancel-reservation="${esc(reservation.id)}">Cancel reservation</button></div></div>` : ''}
      </article>`).join('')}</div>`;
  }

  function render() {
    root.innerHTML = activeTab === 'orders' ? renderOrders() : renderReservations();
  }

  function setTab(tab, updateHash = true) {
    activeTab = tab === 'reservations' ? 'reservations' : 'orders';
    document.querySelectorAll('[data-account-tab]').forEach(button => {
      const isActive = button.dataset.accountTab === activeTab;
      button.classList.toggle('is-active', isActive);
      button.setAttribute('aria-selected', String(isActive));
    });
    if (updateHash) {
      history.replaceState(null, '', activeTab === 'reservations' ? '#reservations' : '#orders');
    }
    render();
  }

  async function api(path, options = {}) {
    const response = await fetch(`/api${path}`, {
      credentials: 'same-origin',
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
    });
    if (response.status === 401) {
      window.location.replace(AUTH ? AUTH.loginUrl('account.html') : 'login.html?next=account.html');
      throw new Error('unauthorized');
    }
    const body = response.status === 204 ? {} : await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || `Request failed (${response.status})`);
    return body;
  }

  async function loadAll(showSpinner = true) {
    if (showSpinner) root.innerHTML = '<p class="account-loading">Loading your account…</p>';
    try {
      const [profile, orders, reservations] = await Promise.all([
        api('/account'),
        api('/account/orders'),
        api('/account/reservations')
      ]);
      state.user = profile.user;
      state.stats = profile.stats;
      state.orders = orders.orders || [];
      state.reservations = reservations.reservations || [];
      renderIdentity();
      renderStats();
      render();
    } catch (error) {
      if (error.message === 'unauthorized') return;
      root.innerHTML = `<p class="res-error" role="alert">${esc(error.message)}</p>`;
    }
  }

  document.querySelectorAll('[data-account-tab]').forEach(button => {
    button.addEventListener('click', () => setTab(button.dataset.accountTab));
  });

  const refreshButton = document.getElementById('accountRefresh');
  if (refreshButton) {
    refreshButton.addEventListener('click', () => loadAll(false));
  }

  const logoutButton = document.getElementById('accountLogout');
  if (logoutButton) {
    logoutButton.addEventListener('click', () => {
      if (AUTH) AUTH.logout();
      else window.location.href = 'index.html';
    });
  }

  root.addEventListener('click', async event => {
    const button = event.target.closest('[data-cancel-reservation]');
    if (!button) return;
    if (!window.confirm('Cancel this reservation? This cannot be undone.')) return;
    button.disabled = true;
    try {
      await api(`/account/reservations/${encodeURIComponent(button.dataset.cancelReservation)}/cancel`, { method: 'POST' });
      await loadAll(false);
    } catch (error) {
      if (error.message !== 'unauthorized') {
        window.alert(error.message);
        button.disabled = false;
      }
    }
  });

  window.addEventListener('hashchange', () => {
    setTab(window.location.hash === '#reservations' ? 'reservations' : 'orders', false);
  });

  if (!AUTH) {
    window.location.replace('login.html?next=account.html');
  } else {
    AUTH.ready.then(user => {
      if (!user) {
        window.location.replace(AUTH.loginUrl('account.html'));
        return;
      }
      if (window.location.hash === '#reservations') setTab('reservations', false);
      loadAll();
      refreshTimer = setInterval(() => {
        if (!document.hidden && activeTab === 'orders') loadAll(false);
      }, 15000);
    });
  }
})();
