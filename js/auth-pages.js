(function () {
  'use strict';

  const AUTH = window.KEHNFAN_AUTH;
  const page = document.body.dataset.page;
  if (!AUTH || (page !== 'login' && page !== 'signup')) return;

  const params = new URLSearchParams(window.location.search);
  const next = AUTH.safeNext(params.get('next'));
  const hasNext = Boolean(params.get('next'));

  const signupLink = document.getElementById('signupLink');
  if (signupLink) signupLink.href = hasNext ? `signup.html?next=${encodeURIComponent(next)}` : 'signup.html';
  const loginLink = document.getElementById('loginLink');
  if (loginLink) loginLink.href = hasNext ? `login.html?next=${encodeURIComponent(next)}` : 'login.html';

  const banner = document.getElementById('authSessionBanner');
  const bannerText = document.getElementById('authSessionText');
  const switchBtn = document.getElementById('authSwitchUser');

  AUTH.ready.then(user => {
    if (!user || !banner) return;
    banner.hidden = false;
    if (bannerText) bannerText.textContent = `You are already signed in as ${user.email}.`;
  });

  if (switchBtn) {
    switchBtn.addEventListener('click', async () => {
      switchBtn.disabled = true;
      try {
        await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
      } finally {
        window.location.reload();
      }
    });
  }

  function showError(element, message) {
    if (!element) return;
    element.textContent = message;
    element.hidden = false;
  }

  function hideError(element) {
    if (!element) return;
    element.hidden = true;
    element.textContent = '';
  }

  function goToNext() {
    window.location.href = next;
  }

  async function postJson(path, payload) {
    const response = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await response.json().catch(() => ({}));
    return { response, data };
  }

  if (page === 'login') {
    const form = document.getElementById('loginForm');
    const errorEl = document.getElementById('loginError');
    const submit = document.getElementById('loginSubmit');
    if (!form) return;
    form.addEventListener('submit', async event => {
      event.preventDefault();
      hideError(errorEl);
      const email = String(form.email.value || '').trim();
      const password = String(form.password.value || '');
      if (!email || !password) {
        showError(errorEl, 'Enter your email and password.');
        return;
      }
      submit.disabled = true;
      submit.textContent = 'Signing in…';
      try {
        const { response, data } = await postJson('/api/auth/login', { email, password });
        if (!response.ok) {
          showError(errorEl, data.error || 'Email or password is incorrect.');
          return;
        }
        goToNext();
      } catch {
        showError(errorEl, 'We could not reach the server. Please try again.');
      } finally {
        submit.disabled = false;
        submit.textContent = 'Sign in →';
      }
    });
  }

  if (page === 'signup') {
    const form = document.getElementById('signupForm');
    const errorEl = document.getElementById('signupError');
    const submit = document.getElementById('signupSubmit');
    if (!form) return;
    form.addEventListener('submit', async event => {
      event.preventDefault();
      hideError(errorEl);
      const name = String(form.name.value || '').trim();
      const email = String(form.email.value || '').trim();
      const phone = String(form.phone.value || '').trim();
      const password = String(form.password.value || '');
      const confirm = String(form.confirm.value || '');
      if (name.length < 2) return showError(errorEl, 'Please enter your full name.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showError(errorEl, 'Please enter a valid email address.');
      if (password.length < 12) return showError(errorEl, 'Password must be at least 12 characters.');
      if (password !== confirm) return showError(errorEl, 'The two passwords do not match.');
      submit.disabled = true;
      submit.textContent = 'Creating account…';
      try {
        const { response, data } = await postJson('/api/auth/signup', { name, email, phone, password });
        if (!response.ok) {
          showError(errorEl, data.error || 'Could not create your account. Please try again.');
          return;
        }
        goToNext();
      } catch {
        showError(errorEl, 'We could not reach the server. Please try again.');
      } finally {
        submit.disabled = false;
        submit.textContent = 'Create account →';
      }
    });
  }
})();
