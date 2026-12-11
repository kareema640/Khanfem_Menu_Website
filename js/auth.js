(function () {
  'use strict';

  const state = { user: null };

  async function loadSession() {
    try {
      const response = await fetch('/api/auth/session', { credentials: 'same-origin' });
      if (!response.ok) throw new Error('session unavailable');
      const data = await response.json();
      state.user = data && data.user ? data.user : null;
    } catch {
      state.user = null;
    }
    return state.user;
  }

  const ready = loadSession();

  function safeNext(next) {
    const value = String(next || '').trim();
    if (!value) return 'account.html';
    if (/^[a-z0-9][a-z0-9._-]*\.html(?:[?#][^\s]*)?$/i.test(value)) return value;
    return 'account.html';
  }

  function loginUrl(next) {
    const target = safeNext(next);
    return target === 'account.html' ? 'login.html' : `login.html?next=${encodeURIComponent(target)}`;
  }

  async function logout() {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } finally {
      window.location.href = 'index.html';
    }
  }

  window.KEHNFAN_AUTH = {
    get user() { return state.user; },
    ready,
    refresh: loadSession,
    loginUrl,
    safeNext,
    logout
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function renderAccountControl() {
    const tools = document.querySelector('.nav__tools');
    if (!tools) return;
    const existing = document.getElementById('navAccount');
    if (existing) existing.remove();

    const wrap = el('div', 'nav__account');
    wrap.id = 'navAccount';
    const user = state.user;

    if (!user) {
      const link = el('a', 'nav__signin', 'Sign in');
      link.href = loginUrl('account.html');
      wrap.appendChild(link);
      tools.insertBefore(wrap, tools.querySelector('.nav__cart-btn') || null);
      return;
    }

    const firstName = String(user.name || user.email || 'Account').trim().split(/\s+/)[0];
    const button = el('button', 'nav__account-btn');
    button.type = 'button';
    button.id = 'navAccountBtn';
    button.setAttribute('aria-haspopup', 'true');
    button.setAttribute('aria-expanded', 'false');
    const avatar = el('span', 'nav__account-avatar', firstName.charAt(0).toUpperCase());
    avatar.setAttribute('aria-hidden', 'true');
    button.appendChild(avatar);
    button.appendChild(el('span', 'nav__account-name', firstName));

    const drop = el('div', 'nav__account-drop');
    drop.id = 'navAccountDrop';
    drop.hidden = true;
    drop.appendChild(el('p', 'nav__account-email', user.email || ''));
    if (user.role === 'admin') drop.appendChild(el('p', 'nav__account-role', 'OWNER ACCOUNT'));

    const myAccount = el('a', '', 'My account');
    myAccount.href = 'account.html';
    const myOrders = el('a', '', 'My orders');
    myOrders.href = 'account.html#orders';
    const myReservations = el('a', '', 'My reservations');
    myReservations.href = 'account.html#reservations';
    drop.append(myAccount, myOrders, myReservations);

    if (user.role === 'admin') {
      const dashboard = el('a', 'is-owner', 'Owner Dashboard →');
      dashboard.href = 'admin.html';
      drop.appendChild(dashboard);
    }

    const signOut = el('button', '', 'Sign out');
    signOut.type = 'button';
    signOut.addEventListener('click', logout);
    drop.appendChild(signOut);

    button.addEventListener('click', event => {
      event.stopPropagation();
      const isOpen = !drop.hidden;
      drop.hidden = isOpen;
      button.setAttribute('aria-expanded', String(!isOpen));
    });

    wrap.append(button, drop);
    tools.insertBefore(wrap, tools.querySelector('.nav__cart-btn') || null);
  }

  document.addEventListener('click', event => {
    const drop = document.getElementById('navAccountDrop');
    const button = document.getElementById('navAccountBtn');
    if (!drop || drop.hidden) return;
    if (button && button.contains(event.target)) return;
    drop.hidden = true;
    if (button) button.setAttribute('aria-expanded', 'false');
  });

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const drop = document.getElementById('navAccountDrop');
    const button = document.getElementById('navAccountBtn');
    if (drop && !drop.hidden) {
      drop.hidden = true;
      if (button) {
        button.setAttribute('aria-expanded', 'false');
        button.focus();
      }
    }
  });

  ready.then(renderAccountControl);
})();
