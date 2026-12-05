import {
  apiFetch,
  escapeHtml,
  formatTime,
  getAuthToken,
  playTingTing,
  renderOrderItemDetails,
  renderOrderStatusBadge,
  renderPayBanner,
  showToast,
} from '/js/common.js';

const TEMPLATE = `
<main class="container staff-main">
  <div class="staff-head">
    <h1 class="staff-title">Bếp hôm nay</h1>
    <div class="staff-actions">
      <button id="soundToggle" class="btn btn-warning touch-btn" type="button" aria-pressed="true">🔔 Chuông báo đơn: BẬT</button>
      <button id="testSound" class="btn btn-outline touch-btn" type="button">Thử chuông</button>
    </div>
  </div>
  <div class="tabs mt-3" role="tablist" aria-label="Khu vực bếp">
    <button class="tab-btn active" type="button" role="tab" data-tab="orders" aria-selected="true">Đơn đang làm <span id="activeCount" class="badge badge-danger">0</span></button>
    <button class="tab-btn" type="button" role="tab" data-tab="menu" aria-selected="false">Hết món nhanh (1 chạm)</button>
  </div>
  <section id="ordersPanel" class="mt-3" aria-label="Đơn đang làm">
    <div id="ordersList" class="order-grid"></div>
  </section>
  <section id="menuPanel" class="mt-3 hidden" aria-label="Quản lý tình trạng món">
    <div class="card">
      <h2>Hết món nhanh (1 chạm)</h2>
      <p class="muted">Chạm một lần để báo hết món hoặc bật bán lại ngay.</p>
      <div class="field"><label for="menuSearch">Tìm món</label><input id="menuSearch" class="input" type="search" placeholder="Nhập tên món..."></div>
      <div id="menuList"></div>
    </div>
  </section>
</main>
`;

let activeCleanup = null;

export async function mount(root, ctx) {
  unmount();
  root.innerHTML = TEMPLATE;

  const $ = (sel) => root.querySelector(sel);
  const roleKey = ctx.roleKey || 'staff';
  const state = {
    orders: [],
    categories: [],
    menuItems: [],
    activeTab: 'orders',
    menuSearch: '',
    soundEnabled: true,
    alarmTimer: null,
    stream: null,
    disposed: false,
  };

  const esc = (v) => escapeHtml(v);
  const isActiveOrder = (order) => ['pending_confirm', 'cooking', 'ready'].includes(order.order_status);
  const pendingCount = () => state.orders.filter((o) => o.order_status === 'pending_confirm').length;

  function syncAlarm(playImmediately = false) {
    if (state.disposed || !state.soundEnabled || pendingCount() === 0) {
      if (state.alarmTimer) clearInterval(state.alarmTimer);
      state.alarmTimer = null;
      return;
    }
    if (playImmediately) playTingTing();
    if (!state.alarmTimer) {
      state.alarmTimer = setInterval(() => {
        if (state.disposed || !state.soundEnabled || pendingCount() === 0) return syncAlarm();
        playTingTing();
      }, 8000);
    }
  }

  function handleLoadError(error) {
    if (state.disposed) return;
    if (error?.status === 401) ctx.onAuthExpired?.();
    else showToast(error?.message || 'Không tải được dữ liệu bếp.', 'error');
  }

  function orderAction(order) {
    if (order.order_status === 'pending_confirm') {
      return `<button class="btn btn-primary btn-lg btn-block touch-btn" data-action="order-status" data-id="${esc(order.id)}" data-status="cooking">🔥 NHẬN NẤU</button>`;
    }
    if (order.order_status === 'cooking') {
      return `<button class="btn btn-success btn-lg btn-block touch-btn" data-action="order-status" data-id="${esc(order.id)}" data-status="ready">✅ NẤU XONG</button>`;
    }
    if (order.order_status === 'ready' && order.fulfillment_type === 'pickup') {
      return `<button class="btn btn-success btn-lg btn-block touch-btn" data-action="order-status" data-id="${esc(order.id)}" data-status="completed">🎉 KHÁCH ĐÃ LẤY</button>`;
    }
    if (order.order_status === 'ready') return '<div class="alert alert-info">Đã nấu xong — chờ shipper đến nhận.</div>';
    return '';
  }

  function renderOrderCard(order) {
    const pending = order.order_status === 'pending_confirm';
    const fulfillment = order.fulfillment_type === 'pickup'
      ? `<span class="badge badge-info">🏪 Tự ghé lấy${order.pickup_time ? ' · ' + esc(order.pickup_time) : ''}</span>`
      : '<span class="badge badge-warning">🛵 Giao tận nơi</span>';
    const phone = String(order.customer_phone || '').replace(/[^\d+]/g, '');
    const customer = `<div class="order-person">${esc(order.customer_name || 'Khách hàng')} <span class="muted">·</span> <a href="tel:${esc(phone)}">${esc(order.customer_phone || '')}</a></div>`;
    const fb = order.fb_name ? `<div class="mt-2"><span class="badge badge-info">FB: ${esc(order.fb_name)}</span></div>` : '';
    const items = Array.isArray(order.items) ? order.items : [];
    const itemsHtml = items.length
      ? items.map((item) => `<div class="order-item">
          <div>${esc(item.name || 'Món')} <span class="badge badge-muted">× ${esc(item.qty ?? 1)}</span></div>
          <div class="order-item-details">${renderOrderItemDetails(item)}</div>
        </div>`).join('')
      : '<div class="muted">Chưa có thông tin món.</div>';
    const note = order.note
      ? `<div class="order-note alert alert-warning"><strong>📝 Ghi chú đơn:</strong>&nbsp;${esc(order.note)}</div>`
      : '';
    return `<article class="card order-card${pending ? ' is-pending' : ''}">
      <div class="order-top">
        <div><div class="order-code">${esc(order.order_code || ('#' + order.id))}</div><div class="order-time">${esc(formatTime(order.created_at))}</div></div>
        ${renderOrderStatusBadge(order.order_status)}
      </div>
      <div class="mt-2">${fulfillment}</div>${customer}${fb}
      <div class="pay-banner">${renderPayBanner(order)}</div>
      <div class="order-items">${itemsHtml}</div>${note}
      <div class="order-actions">${orderAction(order)}</div>
    </article>`;
  }

  function renderOrders() {
    if (state.disposed) return;
    const active = state.orders.filter(isActiveOrder);
    active.sort((a, b) => {
      const rank = { pending_confirm: 0, cooking: 1, ready: 2 };
      return rank[a.order_status] - rank[b.order_status] || Number(b.id) - Number(a.id);
    });
    $('#activeCount').textContent = String(active.length);
    $('#ordersList').innerHTML = active.length
      ? active.map(renderOrderCard).join('')
      : '<div class="card muted">Chưa có đơn đang làm. Đơn mới sẽ hiện tự động ở đây.</div>';
    syncAlarm();
  }

  function categoryName(id) {
    return state.categories.find((c) => String(c.id) === String(id))?.name || 'Danh mục khác';
  }

  function renderMenu() {
    if (state.disposed) return;
    const query = state.menuSearch.trim().toLocaleLowerCase('vi');
    const filtered = state.menuItems.filter((item) => !query || String(item.name || '').toLocaleLowerCase('vi').includes(query));
    const groups = new Map();
    for (const item of filtered) {
      const key = String(item.category_id);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    const order = state.categories.map((c) => String(c.id));
    const keys = [...groups.keys()].sort((a, b) => {
      const ai = order.indexOf(a), bi = order.indexOf(b);
      return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi);
    });
    $('#menuList').innerHTML = keys.length
      ? keys.map((key) => `<section class="menu-group"><h3>${esc(categoryName(key))}</h3>
          ${groups.get(key).map((item) => `<div class="menu-row">
            <div><div class="menu-row-name">${esc(item.name)}</div><div class="muted text-sm">${esc(item.description || '')}</div></div>
            <button class="btn ${item.is_available ? 'btn-success' : 'btn-danger'} menu-toggle" type="button" data-action="availability" data-id="${esc(item.id)}" data-available="${item.is_available ? 'false' : 'true'}">${item.is_available ? '✅ Còn hàng' : '🚫 ĐÃ HẾT'}</button>
          </div>`).join('')}
        </section>`).join('')
      : '<p class="muted">Không tìm thấy món phù hợp.</p>';
  }

  async function refreshOrders() {
    const previousPending = pendingCount();
    const data = await apiFetch('/api/kitchen/orders', {}, roleKey);
    if (state.disposed) return;
    state.orders = Array.isArray(data.orders) ? data.orders : [];
    renderOrders();
    if (state.soundEnabled && previousPending === 0 && pendingCount() > 0) syncAlarm(true);
  }

  async function refreshMenu() {
    const data = await apiFetch('/api/kitchen/menu', {}, roleKey);
    if (state.disposed) return;
    state.categories = Array.isArray(data.categories) ? data.categories : [];
    state.menuItems = Array.isArray(data.items) ? data.items : [];
    renderMenu();
  }

  function handleOrderEvent(event, isNewOrder) {
    let payload = {};
    try { payload = JSON.parse(event.data || '{}'); } catch {}
    const order = payload.order;
    if (order?.id != null) {
      const old = state.orders.find((entry) => String(entry.id) === String(order.id));
      state.orders = [order, ...state.orders.filter((entry) => String(entry.id) !== String(order.id))];
      renderOrders();
      if (order.order_status === 'pending_confirm' && (isNewOrder || old?.order_status !== 'pending_confirm')) {
        syncAlarm(true);
      }
    }
    refreshOrders().catch(handleLoadError);
  }

  function connectRealtime() {
    const token = getAuthToken(roleKey);
    if (!token || state.disposed) return;
    state.stream = new EventSource(`/api/kitchen/stream?token=${encodeURIComponent(token)}`);
    state.stream.addEventListener('open', () => ctx.setConnection?.(true, 'Đang trực tuyến'));
    state.stream.addEventListener('new_order', (ev) => handleOrderEvent(ev, true));
    state.stream.addEventListener('order_updated', (ev) => handleOrderEvent(ev, false));
    state.stream.addEventListener('menu_updated', () => refreshMenu().catch(handleLoadError));
    state.stream.addEventListener('shop_updated', () => showToast('Thông tin quán vừa được cập nhật.'));
    state.stream.onerror = () => ctx.setConnection?.(false, 'Mất kết nối · đang tự nối lại');
  }

  $('#soundToggle').addEventListener('click', (event) => {
    state.soundEnabled = !state.soundEnabled;
    event.currentTarget.textContent = `🔔 Chuông báo đơn: ${state.soundEnabled ? 'BẬT' : 'TẮT'}`;
    event.currentTarget.setAttribute('aria-pressed', String(state.soundEnabled));
    syncAlarm(state.soundEnabled && pendingCount() > 0);
  });
  $('#testSound').addEventListener('click', () => playTingTing());

  root.querySelectorAll('[data-tab]').forEach((button) => button.addEventListener('click', () => {
    state.activeTab = button.dataset.tab;
    root.querySelectorAll('[data-tab]').forEach((tab) => {
      const active = tab === button;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    $('#ordersPanel').classList.toggle('hidden', state.activeTab !== 'orders');
    $('#menuPanel').classList.toggle('hidden', state.activeTab !== 'menu');
  }));

  $('#menuSearch').addEventListener('input', (event) => {
    state.menuSearch = event.currentTarget.value;
    renderMenu();
  });

  root.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]');
    if (!button || button.disabled) return;
    const id = Number(button.dataset.id);
    if (!Number.isInteger(id) || id < 1) return;
    button.disabled = true;
    try {
      if (button.dataset.action === 'order-status') {
        await apiFetch(`/api/kitchen/orders/${id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: button.dataset.status }),
        }, roleKey);
        showToast('Đã cập nhật trạng thái đơn.', 'success');
        await refreshOrders();
      } else if (button.dataset.action === 'availability') {
        const isAvailable = button.dataset.available === 'true';
        await apiFetch(`/api/kitchen/items/${id}/availability`, {
          method: 'PATCH',
          body: JSON.stringify({ is_available: isAvailable }),
        }, roleKey);
        const item = state.menuItems.find((entry) => Number(entry.id) === id);
        if (item) item.is_available = isAvailable;
        renderMenu();
        showToast(isAvailable ? 'Đã bật bán món.' : 'Đã báo hết món.', 'success');
      }
    } catch (error) {
      handleLoadError(error);
    } finally {
      button.disabled = false;
    }
  });

  activeCleanup = () => {
    state.disposed = true;
    if (state.stream) state.stream.close();
    if (state.alarmTimer) clearInterval(state.alarmTimer);
    state.stream = null;
    state.alarmTimer = null;
  };

  try {
    await Promise.all([refreshOrders(), refreshMenu()]);
    connectRealtime();
  } catch (error) {
    handleLoadError(error);
  }
}

export function unmount() {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
}
