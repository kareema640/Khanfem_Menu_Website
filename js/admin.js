'use strict';
(() => {
  const $ = selector => document.querySelector(selector);
  const login = $('#admLogin'), loginForm = $('#admLoginForm'), dashboard = $('#admDashboard'), panel = $('#admPanel');
  if (!login || !loginForm || !dashboard || !panel) return;
  let activeTab = 'orders';
  const orderFilters = { status: '', fulfillment: '', q: '', from: '', to: '' };
  const reservationFilters = { status: '', date: '', q: '' };
  let reservationsById = new Map();
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const money = (value, code = 'EGP') => code === 'USD' ? `$${Number(value || 0).toFixed(2)}` : `${code} ${Number(value || 0).toFixed(2)}`;
  async function api(path, options = {}) {
    const response = await fetch(`/api${path}`, { credentials: 'same-origin', ...options, headers: { 'Content-Type': 'application/json', ...(options.headers || {}) } });
    const body = response.status === 204 ? {} : await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || `Request failed (${response.status})`);
    return body;
  }
  function showLoggedOut(error = '') { login.classList.remove('adm-hidden'); dashboard.classList.add('adm-hidden'); $('#admLoginError').textContent = error; }
  async function loadOverview() {
    const { orders, revenue, bestSellers, reservationCount, rating } = await api('/admin/overview');
    $('#admStats').innerHTML = [
      ['Orders', orders.total], ['Paid revenue', money(revenue.total)], ['Today', money(revenue.today)],
      ['Upcoming reservations', reservationCount], ['Approved reviews', `${rating.average} / 5 · ${rating.count}`],
      ['Best sellers', bestSellers.slice(0, 3).map(item => `${esc(item.name)} (${item.quantity})`).join('<br>') || 'No sales yet']
    ].map(([label, value]) => `<div class="adm-stat"><small>${label}</small><strong>${value}</strong></div>`).join('');
  }
  async function loadReports() {
    const from = $('#reportFrom')?.value || '';
    const to = $('#reportTo')?.value || '';
    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    const result = await api(`/admin/reports${params.size ? `?${params}` : ''}`);
    const summaryTable = (rows, field) => `<table class="adm-table"><thead><tr><th>${field === 'weekStarting' ? 'Week starting' : 'Month'}</th><th>Placed orders</th><th>Paid orders</th><th>Paid revenue</th><th>Pending cash value</th></tr></thead><tbody>${rows.map(row=>`<tr><td>${esc(row[field])}</td><td>${row.orders}</td><td>${row.paidOrders}</td><td>${money(row.revenue,row.currencyCode)}</td><td>${money(row.pendingCashValue,row.currencyCode)}</td></tr>`).join('')||'<tr><td colspan="5">No summary rows.</td></tr>'}</tbody></table>`;
    panel.innerHTML = `<form id="reportFiltersForm" class="adm-filters"><label class="adm-filter">From<input id="reportFrom" name="from" type="date" value="${esc(from)}"></label><label class="adm-filter">To<input id="reportTo" name="to" type="date" value="${esc(to)}"></label><button class="adm-btn adm-btn--primary" type="submit">Apply period</button></form><p class="adm-note">${esc(result.revenueDefinition)}</p><h3>Daily totals</h3><table class="adm-table"><thead><tr><th>Date</th><th>Placed orders</th><th>Paid orders</th><th>Paid revenue</th><th>Pending cash value</th></tr></thead><tbody>${result.daily.map(row=>`<tr><td>${esc(row.day)}</td><td>${row.orders}</td><td>${row.paidOrders}</td><td>${money(row.revenue,row.currencyCode)}</td><td>${money(row.pendingCashValue,row.currencyCode)}</td></tr>`).join('')||'<tr><td colspan="5">No report rows for this period.</td></tr>'}</tbody></table><h3>Weekly summaries</h3>${summaryTable(result.weekly,'weekStarting')}<h3>Monthly summaries</h3>${summaryTable(result.monthly,'month')}`;
  }
  const orderStatuses = ['pending','confirmed','preparing','ready_for_pickup','out_for_delivery','delivered','completed','cancelled'];
  const statusOptions = { delivery:['pending','confirmed','preparing','out_for_delivery','delivered','completed','cancelled'], pickup:['pending','confirmed','preparing','ready_for_pickup','completed','cancelled'] };
  const orderStatusLabel = (status, fulfillment) => status === 'completed' && fulfillment === 'pickup' ? 'Picked Up' : ({ready_for_pickup:'Ready for Pickup',out_for_delivery:'Out for Delivery'}[status] || status[0].toUpperCase()+status.slice(1));
  function filterSelect(name, label, options, selected) {
    return `<label class="adm-filter">${label}<select name="${name}">${options.map(([value,text])=>`<option value="${esc(value)}" ${value===selected?'selected':''}>${esc(text)}</option>`).join('')}</select></label>`;
  }
  async function loadOrders() {
    const params = new URLSearchParams(Object.entries(orderFilters).filter(([, value]) => value));
    const query = params.size ? `?${params}` : '';
    const data = await api(`/admin/orders${query}`);
    panel.innerHTML = `<form id="orderFiltersForm" class="adm-filters" role="search">
      ${filterSelect('status','Status',[['','All statuses'],...orderStatuses.map(status=>[status,status.replaceAll('_',' ')])],orderFilters.status)}
      ${filterSelect('fulfillment','Type',[['','All types'],['delivery','Delivery'],['pickup','Pickup']],orderFilters.fulfillment)}
      <label class="adm-filter">Search<input name="q" type="search" maxlength="120" value="${esc(orderFilters.q)}" placeholder="Order, name, phone"></label>
      <label class="adm-filter">From<input name="from" type="date" value="${esc(orderFilters.from)}"></label>
      <label class="adm-filter">To<input name="to" type="date" value="${esc(orderFilters.to)}"></label>
      <button class="adm-btn adm-btn--primary" type="submit">Apply</button><button class="adm-btn" type="button" data-clear-order-filters>Clear</button>
    </form>
    <table class="adm-table"><thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Total / payment</th><th>Status</th></tr></thead><tbody>${data.orders.map(order => `<tr><td>${esc(order.orderNumber)}<br><small>${esc(order.fulfillment)} · ${esc(new Date(order.createdAt).toLocaleString())}</small><div><button class="adm-btn" type="button" data-order-detail="${esc(order.orderNumber)}">Details</button></div></td><td>${esc(order.customerName)}<br>${esc(order.phone)}</td><td>${order.items.map(item => `${item.qty} × ${esc(item.name)}`).join('<br>')}</td><td>${money(order.total,order.currencyCode)}<br><small>Payment: ${esc(order.paymentStatus)}</small></td><td>${esc(orderStatusLabel(order.status,order.fulfillment))}<div class="adm-row-actions"><select data-order-status="${esc(order.orderNumber)}" aria-label="New status for ${esc(order.orderNumber)}">${(statusOptions[order.fulfillment] || orderStatuses).map(s => `<option value="${s}" ${s===order.status?'selected':''}>${esc(orderStatusLabel(s,order.fulfillment))}</option>`).join('')}</select><button class="adm-btn" data-save-order="${esc(order.orderNumber)}">Save</button></div></td></tr>`).join('') || '<tr><td colspan="5">No orders found.</td></tr>'}</tbody></table>
    <div id="orderDetailMount" aria-live="polite"></div>`;
  }
  async function loadOrderDetail(orderNumber) {
    const target = $('#orderDetailMount');
    if (!target) return;
    const { order } = await api(`/admin/orders/${encodeURIComponent(orderNumber)}`);
    target.innerHTML = `<section class="adm-panel"><div class="adm-section-title"><h3>Order ${esc(order.order_number)}</h3><button class="adm-btn" type="button" data-close-order-detail>Close</button></div>
      <p><strong>Customer:</strong> ${esc(order.customer_name)} · ${esc(order.customer_phone)} · ${esc(order.customer_email)}</p>
      <p><strong>Fulfillment:</strong> ${esc(order.fulfillment)} ${order.delivery_address?`· ${esc(order.delivery_address)}`:''} ${order.customer_notes?`· Note: ${esc(order.customer_notes)}`:''}</p>
      <p><strong>Payment:</strong> ${esc(order.payment_method)} / ${esc(order.payment_status)} · ${money(order.total_amount,order.currency_code)}</p>
      <h4>Saved item snapshots</h4><ul>${order.items.map(item=>`<li>${item.qty} × ${esc(item.name)}${item.size?` · ${esc(item.size)}`:''} · ${money(item.unitPrice,order.currency_code)} each${item.addons.length?` · ${item.addons.map(addon=>esc(addon.label)).join(', ')}`:''}</li>`).join('')}</ul>
      <h4>Status history</h4><ol>${order.history.map(event=>`<li>${esc(event.status)} · ${esc(new Date(event.createdAt).toLocaleString())}${event.note?` · ${esc(event.note)}`:''}</li>`).join('')}</ol></section>`;
  }
  async function loadReservations() {
    const params=new URLSearchParams(Object.entries(reservationFilters).filter(([,value])=>value));
    const data = await api(`/admin/reservations${params.size?`?${params}`:''}`);
    reservationsById=new Map(data.reservations.map(r=>[String(r.id),r]));
    panel.innerHTML = `<form id="reservationFiltersForm" class="adm-filters" role="search">${filterSelect('status','Status',[['','All statuses'],...['pending','confirmed','rejected','cancelled','completed'].map(s=>[s,s])],reservationFilters.status)}<label class="adm-filter">Date<input name="date" type="date" value="${esc(reservationFilters.date)}"></label><label class="adm-filter">Search<input name="q" type="search" maxlength="100" value="${esc(reservationFilters.q)}" placeholder="Reference, name, phone"></label><button class="adm-btn adm-btn--primary" type="submit">Apply</button><button class="adm-btn" type="button" data-clear-res-filters>Clear</button></form>
      <table class="adm-table"><thead><tr><th>Ref</th><th>Customer</th><th>Guests</th><th>Date/time</th><th>Status</th></tr></thead><tbody>${data.reservations.map(r => `<tr><td>${esc(r.reservationNumber)}<br><button class="adm-btn" type="button" data-res-detail="${esc(r.id)}">Details</button></td><td>${esc(r.customerName)}<br>${esc(r.phone)}<br>${esc(r.email)}</td><td>${esc(r.guestsLabel)}</td><td>${esc(r.date)} ${esc(String(r.time).slice(0,5))}</td><td>${esc(r.status)}<div class="adm-row-actions"><select data-res-status="${esc(r.id)}" aria-label="New reservation status">${[...new Set([r.status,'confirmed','rejected','cancelled','completed'])].map(s=>`<option value="${s}" ${s===r.status?'selected':''}>${s}</option>`).join('')}</select><button class="adm-btn" data-save-res="${esc(r.id)}">Save</button></div></td></tr>`).join('') || '<tr><td colspan="5">No reservations.</td></tr>'}</tbody></table><div id="reservationDetailMount" aria-live="polite"></div>`;
  }
  function showReservationDetail(id) {
    const reservation=reservationsById.get(String(id));
    if(!reservation)return;
    $('#reservationDetailMount').innerHTML=`<section class="adm-panel"><div class="adm-section-title"><h3>Reservation ${esc(reservation.reservationNumber)}</h3><button class="adm-btn" type="button" data-close-res-detail>Close</button></div><p><strong>${esc(reservation.customerName)}</strong> · ${esc(reservation.phone)} · ${esc(reservation.email)}</p><p>${esc(reservation.date)} ${esc(String(reservation.time).slice(0,5))} · ${esc(reservation.guestsLabel)} guests · ${esc(reservation.status)}</p><p><strong>Occasion:</strong> ${esc(reservation.occasion||'—')}</p><p><strong>Special requests:</strong> ${esc(reservation.specialRequests||'—')}</p><p><strong>Pre-order:</strong> ${money(reservation.preOrderTotal)}</p></section>`;
  }
  async function loadReviews() {
    const data = await api('/admin/reviews?status=pending');
    panel.innerHTML = `<table class="adm-table"><thead><tr><th>Customer</th><th>Rating</th><th>Review</th><th>Moderation</th></tr></thead><tbody>${data.reviews.map(r=>`<tr><td>${esc(r.name)}<br><small>${esc(r.email)}</small></td><td>${r.rating}/5</td><td>${esc(r.review)}</td><td><div class="adm-row-actions"><button class="adm-btn" data-review="${esc(r.id)}" data-moderation="approved">Approve</button><button class="adm-btn" data-review="${esc(r.id)}" data-moderation="rejected">Reject</button></div></td></tr>`).join('') || '<tr><td colspan="4">No pending reviews.</td></tr>'}</tbody></table>`;
  }
  async function loadProducts() {
    const [data,categoryData] = await Promise.all([api('/admin/products'),api('/admin/categories')]);
    const activeCategories=categoryData.categories.filter(category=>category.active);
    const categoryOptions=(selected,allowInactive=false)=>[...activeCategories,...(allowInactive?categoryData.categories.filter(category=>!category.active&&category.id===selected):[])].map(category=>`<option value="${esc(category.id)}" ${category.id===selected?'selected':''}>${esc(category.name)}</option>`).join('');
    panel.innerHTML = `<form id="productCreateForm" class="adm-filters"><label class="adm-filter">Product ID<input name="id" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" required maxlength="120" placeholder="new-product"></label><label class="adm-filter">Name<input name="name" required minlength="2" maxlength="160"></label><label class="adm-filter">Category<select name="category" required>${activeCategories.map(category=>`<option value="${esc(category.id)}">${esc(category.name)}</option>`).join('')}</select></label><label class="adm-filter">Price (EGP)<input name="price" type="number" min="0" max="100000" step="0.01" required></label><label class="adm-filter">Description<input name="description" maxlength="2000"></label><label class="adm-filter">Image path<input name="image" maxlength="500"></label><label><input type="checkbox" name="available" checked> Available</label><label><input type="checkbox" name="active" checked> Active</label><label><input type="checkbox" name="featured"> Featured</label><button class="adm-btn adm-btn--primary" type="submit">Add product</button></form>
      <table class="adm-table"><thead><tr><th>Identity and description</th><th>Category</th><th>Price (EGP)</th><th>Image path</th><th>Flags</th><th>Actions</th></tr></thead><tbody>${data.products.map(p=>`<tr><td><small>${esc(p.id)}</small><br><input data-prod-name="${esc(p.id)}" value="${esc(p.name)}" maxlength="160" aria-label="Name for ${esc(p.id)}"><br><textarea data-prod-description="${esc(p.id)}" maxlength="2000" aria-label="Description for ${esc(p.id)}">${esc(p.description)}</textarea></td><td><select data-prod-category="${esc(p.id)}">${categoryOptions(p.category,true)}</select></td><td><input type="number" step="0.01" min="0" value="${Number(p.price)}" data-price="${esc(p.id)}" aria-label="Price for ${esc(p.name)}"></td><td><input data-prod-image="${esc(p.id)}" value="${esc(p.image||'')}" maxlength="500" aria-label="Image path for ${esc(p.name)}"></td><td><label><input type="checkbox" data-prod-active="${esc(p.id)}" ${p.active?'checked':''}> Active</label><br><label><input type="checkbox" data-prod-available="${esc(p.id)}" ${p.available?'checked':''}> Available</label><br><label><input type="checkbox" data-prod-featured="${esc(p.id)}" ${p.featured?'checked':''}> Featured</label></td><td><button class="adm-btn" data-save-product="${esc(p.id)}">Save</button></td></tr>`).join('')}</tbody></table>`;
  }
  async function loadCategories() {
    const { categories } = await api('/admin/categories');
    const parentOptions = categories.filter(category=>category.active).map(category=>`<option value="${esc(category.id)}">${esc(category.name)}</option>`).join('');
    panel.innerHTML = `<form id="categoryCreateForm" class="adm-filters"><label class="adm-filter">New category ID<input name="id" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" required maxlength="120" placeholder="seasonal-menu"></label><label class="adm-filter">Name<input name="name" required minlength="2" maxlength="100"></label><label class="adm-filter">Description<input name="description" maxlength="1000"></label><label class="adm-filter">Parent<select name="parent"><option value="">No parent</option>${parentOptions}</select></label><label><input type="checkbox" name="isGroup"> Group</label><button class="adm-btn adm-btn--primary" type="submit">Add category</button></form>
      <table class="adm-table"><thead><tr><th>Category</th><th>Description</th><th>Parent</th><th>Flags</th><th>Actions</th></tr></thead><tbody>${categories.map(category=>`<tr><td><input data-cat-name="${esc(category.id)}" value="${esc(category.name)}" maxlength="100" aria-label="Name for ${esc(category.id)}"><br><small>${esc(category.id)}</small></td><td><input data-cat-description="${esc(category.id)}" value="${esc(category.description)}" maxlength="1000" aria-label="Description for ${esc(category.name)}"></td><td><select data-cat-parent="${esc(category.id)}"><option value="">No parent</option>${categories.filter(parent=>parent.active&&parent.id!==category.id).map(parent=>`<option value="${esc(parent.id)}" ${parent.id===category.parent?'selected':''}>${esc(parent.name)}</option>`).join('')}</select></td><td><label><input type="checkbox" data-cat-active="${esc(category.id)}" ${category.active?'checked':''}> Active</label><br><label><input type="checkbox" data-cat-group="${esc(category.id)}" ${category.isGroup?'checked':''}> Group</label></td><td><div class="adm-row-actions"><button class="adm-btn" data-save-category="${esc(category.id)}">Save</button><button class="adm-btn" data-deactivate-category="${esc(category.id)}" ${category.active?'':'disabled'}>Deactivate</button></div></td></tr>`).join('') || '<tr><td colspan="5">No categories.</td></tr>'}</tbody></table>`;
  }
  async function loadTab({throwOnError=false} = {}) {
    $('#admPanelTitle').textContent = activeTab[0].toUpperCase()+activeTab.slice(1);
    $('#admError').textContent = '';
    try { if (activeTab==='orders') await loadOrders(); else if (activeTab==='reservations') await loadReservations(); else if(activeTab==='reviews') await loadReviews(); else if(activeTab==='products') await loadProducts(); else if(activeTab==='categories') await loadCategories(); else await loadReports(); }
    catch (error) { $('#admError').textContent = error.message; if (/owner access|sign in/i.test(error.message)) showLoggedOut(error.message); if (throwOnError) throw error; }
  }
  async function showDashboard(user) { login.classList.add('adm-hidden'); dashboard.classList.remove('adm-hidden'); $('#admWelcome').textContent = `Signed in as ${user.name} · Owner`; await loadOverview(); await loadTab(); }
  loginForm.addEventListener('submit', async event => { event.preventDefault(); const form = new FormData(event.currentTarget); try { const { user } = await api('/auth/login',{method:'POST',body:JSON.stringify({email:form.get('email'),password:form.get('password')})}); if(user.role!=='admin'){await api('/auth/logout',{method:'POST'});throw new Error('This account does not have owner access.');} await showDashboard(user); } catch(error) { showLoggedOut(error.message); } });
  $('#admLogout').addEventListener('click', async () => { try { await api('/auth/logout',{method:'POST'}); } finally { showLoggedOut(); } });
  let refreshPromise = null;
  const refreshButton = $('#admRefresh');
  refreshButton.addEventListener('click', () => {
    if (refreshPromise) return refreshPromise;
    const label = refreshButton.textContent;
    refreshButton.disabled = true; refreshButton.setAttribute('aria-busy','true'); refreshButton.textContent = 'Refreshing…';
    $('#admError').textContent = '';
    refreshPromise = Promise.all([loadOverview(), loadTab({throwOnError:true})])
      .catch(error => { $('#admError').textContent = `Refresh failed: ${error.message}`; })
      .finally(() => { refreshButton.disabled = false; refreshButton.removeAttribute('aria-busy'); refreshButton.textContent = label; refreshPromise = null; });
    return refreshPromise;
  });
  document.querySelectorAll('[data-tab]').forEach(button => button.addEventListener('click',()=>{activeTab=button.dataset.tab;document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-selected',String(b===button)));loadTab();}));
  panel.addEventListener('submit', async event => {
    if(!['categoryCreateForm','productCreateForm','orderFiltersForm','reservationFiltersForm','reportFiltersForm'].includes(event.target.id))return;
    event.preventDefault();
    try {
      const form=new FormData(event.target);
      if(event.target.id==='categoryCreateForm'){
        await api('/admin/categories',{method:'POST',body:JSON.stringify({id:form.get('id'),name:form.get('name'),description:form.get('description'),parent:form.get('parent')||null,isGroup:form.has('isGroup')})});
        await loadCategories();
      } else if(event.target.id==='productCreateForm'){
        await api('/admin/products',{method:'POST',body:JSON.stringify({id:form.get('id'),name:form.get('name'),category:form.get('category'),price:Number(form.get('price')),description:form.get('description'),image:form.get('image')||null,available:form.has('available'),active:form.has('active'),featured:form.has('featured')})});
        await loadProducts();
      } else if(event.target.id==='orderFiltersForm'){
        for (const key of Object.keys(orderFilters)) orderFilters[key] = String(form.get(key) || '').trim();
        await loadOrders();
      } else if(event.target.id==='reportFiltersForm'){
        await loadReports();
      } else {
        for (const key of Object.keys(reservationFilters)) reservationFilters[key] = String(form.get(key) || '').trim();
        await loadReservations();
      }
    } catch(error){$('#admError').textContent=error.message;}
  });
  panel.addEventListener('click', async event => {
    const button=event.target.closest('button'); if(!button) return;
    try {
      if(button.dataset.clearOrderFilters!==undefined){Object.keys(orderFilters).forEach(key=>orderFilters[key]='');await loadOrders();}
      else if(button.dataset.clearResFilters!==undefined){Object.keys(reservationFilters).forEach(key=>reservationFilters[key]='');await loadReservations();}
      else if(button.dataset.orderDetail){await loadOrderDetail(button.dataset.orderDetail);}
      else if(button.dataset.closeOrderDetail!==undefined){$('#orderDetailMount').innerHTML='';}
      else if(button.dataset.resDetail){showReservationDetail(button.dataset.resDetail);}
      else if(button.dataset.closeResDetail!==undefined){$('#reservationDetailMount').innerHTML='';}
      else if(button.dataset.saveCategory){const id=button.dataset.saveCategory;await api(`/admin/categories/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({name:panel.querySelector(`[data-cat-name="${CSS.escape(id)}"]`).value,description:panel.querySelector(`[data-cat-description="${CSS.escape(id)}"]`).value,parent:panel.querySelector(`[data-cat-parent="${CSS.escape(id)}"]`).value||null,active:panel.querySelector(`[data-cat-active="${CSS.escape(id)}"]`).checked,isGroup:panel.querySelector(`[data-cat-group="${CSS.escape(id)}"]`).checked})});}
      else if(button.dataset.deactivateCategory){await api(`/admin/categories/${encodeURIComponent(button.dataset.deactivateCategory)}`,{method:'DELETE'});}
      else if(button.dataset.saveOrder){const select=panel.querySelector(`[data-order-status="${CSS.escape(button.dataset.saveOrder)}"]`);await api(`/admin/orders/${encodeURIComponent(button.dataset.saveOrder)}/status`,{method:'PATCH',body:JSON.stringify({status:select.value})});}
      else if(button.dataset.saveRes){const select=panel.querySelector(`[data-res-status="${CSS.escape(button.dataset.saveRes)}"]`);await api(`/admin/reservations/${encodeURIComponent(button.dataset.saveRes)}/status`,{method:'PATCH',body:JSON.stringify({status:select.value})});}
      else if(button.dataset.review){await api(`/admin/reviews/${encodeURIComponent(button.dataset.review)}/moderation`,{method:'PATCH',body:JSON.stringify({status:button.dataset.moderation})});}
      else if(button.dataset.saveProduct){const id=button.dataset.saveProduct;const product=panel.querySelector(`[data-prod-name="${CSS.escape(id)}"]`);const description=panel.querySelector(`[data-prod-description="${CSS.escape(id)}"]`);const category=panel.querySelector(`[data-prod-category="${CSS.escape(id)}"]`);const price=Number(panel.querySelector(`[data-price="${CSS.escape(id)}"]`).value);const image=panel.querySelector(`[data-prod-image="${CSS.escape(id)}"]`).value;const active=panel.querySelector(`[data-prod-active="${CSS.escape(id)}"]`).checked;const available=panel.querySelector(`[data-prod-available="${CSS.escape(id)}"]`).checked;const featured=panel.querySelector(`[data-prod-featured="${CSS.escape(id)}"]`).checked;await api(`/admin/products/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({name:product.value,description:description.value,category:category.value,price,image,active,available,featured})});}
      if(!['orderDetail','closeOrderDetail','clearOrderFilters','clearResFilters','resDetail','closeResDetail'].some(key=>button.dataset[key]!==undefined)){await loadOverview();await loadTab();}
    } catch(error) { $('#admError').textContent=error.message; }
  });
  api('/auth/session').then(({user})=>{
    if(user && user.role!=='admin'){ window.location.replace('account.html'); return; }
    user?.role==='admin'?showDashboard(user):showLoggedOut();
  }).catch(()=>showLoggedOut());
})();
