import {
  apiFetch,
  escapeHtml,
  formatTime,
  formatVnd,
  getAuthToken,
  renderOrderStatusBadge,
  renderPayBanner,
  SHIPPING_ZONE_LABELS,
  showToast,
} from '/js/common.js';

const TEMPLATE = `
<main class="container ship-main">
  <div class="ship-head">
    <h1 class="ship-title">Đơn giao hàng</h1>
    <button id="refreshButton" class="btn btn-outline" type="button">↻ Làm mới</button>
  </div>
  <div id="cashSummary" class="summary-sticky">
    <div class="cash-label">💵 Tiền mặt COD bạn đang giữ (cần nộp cuối ca):</div>
    <div id="cashTotal" class="cash-total">0đ</div>
  </div>
  <div class="tabs" role="tablist" aria-label="Đơn giao hàng">
    <button class="tab-btn active" type="button" role="tab" data-tab="ready" aria-selected="true">Chờ giao <span id="readyCount" class="badge badge-warning">0</span></button>
    <button class="tab-btn" type="button" role="tab" data-tab="delivering" aria-selected="false">Đang giao <span id="deliveringCount" class="badge badge-info">0</span></button>
    <button class="tab-btn" type="button" role="tab" data-tab="history" aria-selected="false">Lịch sử hôm nay</button>
  </div>
  <section id="deliveryList" class="delivery-list mt-3" aria-live="polite"></section>
</main>

<div id="boomModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="boomTitle">
  <div class="modal-sheet">
    <div class="modal-head">
      <h2 id="boomTitle">Báo khách bom hàng</h2>
      <button id="closeBoomModal" class="btn btn-ghost" type="button" aria-label="Đóng">✕</button>
    </div>
    <p class="muted">Ghi rõ lý do khách không nhận để hệ thống đưa SĐT vào danh sách đen (khóa COD).</p>
    <form id="boomForm">
      <div class="field">
        <label for="boomReason">Lý do bắt buộc</label>
        <textarea class="textarea" id="boomReason" name="reason" rows="4" maxlength="200" required placeholder="Ví dụ: gọi nhiều lần không nghe máy..."></textarea>
      </div>
      <div id="boomError" class="login-error" role="alert"></div>
      <div class="flex gap-2">
        <button id="cancelBoom" class="btn btn-outline btn-lg" type="button">Quay lại</button>
        <button class="btn btn-danger btn-lg" type="submit">🚫 Gửi báo bom</button>
      </div>
    </form>
  </div>
</div>
`;

let activeCleanup = null;

export async function mount(root, ctx) {
  unmount();
  root.innerHTML = TEMPLATE;

  const $ = (sel) => root.querySelector(sel);
  const roleKey = ctx.roleKey || 'staff';
  const esc = (v) => escapeHtml(v);
  const state = {
    readyOrders: [],
    myDeliveringOrders: [],
    completedToday: [],
    cashHoldingTotal: 0,
    activeTab: 'ready',
    stream: null,
    boomOrderId: null,
    disposed: false,
  };

  function closeBoomModal() {
    $('#boomModal')?.classList.remove('open');
    state.boomOrderId = null;
  }

  function handleError(error) {
    if (state.disposed) return;
    if (error?.status === 401) ctx.onAuthExpired?.();
    else showToast(error?.message || 'Không tải được dữ liệu giao hàng.', 'error');
  }

  function orderActions(order, tab) {
    if (tab === 'ready') {
      return '<button class="btn btn-primary btn-lg btn-block delivery-main-action" type="button" data-action="claim" data-id="' +
        esc(order.id) + '">🛵 NHẬN GIAO ĐƠN NÀY</button>';
    }
    if (tab === 'delivering') {
      return '<div class="delivery-actions"><button class="btn btn-success btn-lg delivery-main-action" type="button" data-action="complete" data-id="' +
        esc(order.id) + '">✅ ĐÃ GIAO & THU TIỀN</button><button class="btn btn-outline btn-lg" type="button" data-action="boom" data-id="' +
        esc(order.id) + '" style="border-color:var(--danger);color:var(--danger)">🚫 BÁO BOM HÀNG</button></div>';
    }
    return order.order_status === 'boom' && order.cancel_reason
      ? '<div class="alert alert-danger delivery-note"><strong>Lý do:</strong> ' + esc(order.cancel_reason) + '</div>'
      : '';
  }

  function renderDeliveryCard(order, tab) {
    const phone = String(order.customer_phone || '').replace(/[^\d+]/g, '');
    const map = new URL('https://www.google.com/maps/search/');
    map.searchParams.set('api', '1');
    map.searchParams.set('query', String(order.address || ''));
    const zone = SHIPPING_ZONE_LABELS[order.shipping_zone] || 'Khu vực khác';
    const items = Array.isArray(order.items) ? order.items : [];
    const itemSummary = items.length
      ? items.map((item) => esc(item.name || 'Món') + ' × ' + esc(item.qty ?? 1)).join(' · ')
      : 'Chưa có thông tin món';
    const fb = order.fb_name ? '<div class="mt-2"><span class="badge badge-info">FB: ' + esc(order.fb_name) + '</span></div>' : '';
    const note = order.note ? '<div class="alert alert-warning delivery-note mt-2"><strong>📝 Ghi chú:</strong> ' + esc(order.note) + '</div>' : '';
    const extra = tab === 'history'
      ? '<div class="muted text-sm mt-2">' + esc(order.shipper_name || '') +
        (order.created_at ? ' · ' + esc(formatTime(order.updated_at || order.created_at)) : '') + '</div>'
      : '';
    const addressLink = order.address
      ? '<a class="btn btn-outline btn-block mt-2" href="' + esc(map.href) + '" target="_blank" rel="noopener">🗺️ Mở Bản Đồ</a>'
      : '';
    return '<article class="card delivery-card' + (tab === 'history' ? ' history-card' : '') + '">' +
      '<div class="flex items-center justify-between gap-2"><strong style="font-size:20px">' +
      esc(order.order_code || ('#' + order.id)) + '</strong>' + renderOrderStatusBadge(order.order_status) + '</div>' +
      '<div class="pay-banner">' + renderPayBanner(order) + '</div>' +
      '<div class="delivery-customer">' + esc(order.customer_name || 'Khách hàng') + '</div>' + fb +
      '<div class="mt-2"><span class="badge badge-info">📍 ' + esc(zone) + '</span></div>' +
      '<div class="delivery-address">' + esc(order.address || 'Khách tự ghé lấy') + '</div>' + addressLink +
      '<a class="btn btn-outline btn-block delivery-phone mt-2" href="tel:' + esc(phone) + '">📞 Gọi khách · ' +
      esc(order.customer_phone || '') + '</a><div class="delivery-items">' + itemSummary + '</div>' +
      note + extra + '<div class="mt-3">' + orderActions(order, tab) + '</div></article>';
  }

  function renderList() {
    if (state.disposed) return;
    const lists = { ready: state.readyOrders, delivering: state.myDeliveringOrders, history: state.completedToday };
    const list = Array.isArray(lists[state.activeTab]) ? lists[state.activeTab] : [];
    const empty = state.activeTab === 'ready' ? 'Hiện chưa có đơn chờ giao.'
      : state.activeTab === 'delivering' ? 'Bạn chưa nhận giao đơn nào.'
      : 'Chưa có đơn trong lịch sử hôm nay.';
    $('#deliveryList').innerHTML = list.length
      ? list.map((order) => renderDeliveryCard(order, state.activeTab)).join('')
      : '<div class="card muted">' + empty + '</div>';
    $('#readyCount').textContent = String(state.readyOrders.length);
    $('#deliveringCount').textContent = String(state.myDeliveringOrders.length);
    $('#cashTotal').textContent = formatVnd(state.cashHoldingTotal);
    $('#cashSummary').classList.toggle('has-cash', Number(state.cashHoldingTotal) > 0);
  }

  async function refreshOrders() {
    const data = await apiFetch('/api/shipper/orders', {}, roleKey);
    if (state.disposed) return;
    state.readyOrders = Array.isArray(data.readyOrders) ? data.readyOrders : [];
    state.myDeliveringOrders = Array.isArray(data.myDeliveringOrders) ? data.myDeliveringOrders : [];
    state.completedToday = Array.isArray(data.completedToday) ? data.completedToday : [];
    state.cashHoldingTotal = Number(data.cashHoldingTotal || 0);
    renderList();
  }

  function connectRealtime() {
    const token = getAuthToken(roleKey);
    if (!token || state.disposed) return;
    state.stream = new EventSource('/api/shipper/stream?token=' + encodeURIComponent(token));
    state.stream.addEventListener('open', () => ctx.setConnection?.(true, 'Đang trực tuyến'));
    state.stream.addEventListener('new_order', () => refreshOrders().catch(handleError));
    state.stream.addEventListener('order_updated', () => refreshOrders().catch(handleError));
    state.stream.onerror = () => ctx.setConnection?.(false, 'Mất kết nối · đang tự nối lại');
  }

  $('#refreshButton').addEventListener('click', () => refreshOrders().catch(handleError));

  root.querySelectorAll('[data-tab]').forEach((button) => button.addEventListener('click', () => {
    state.activeTab = button.dataset.tab;
    root.querySelectorAll('[data-tab]').forEach((tab) => {
      const active = tab === button;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    renderList();
  }));

  $('#deliveryList').addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]');
    if (!button || button.disabled) return;
    const id = Number(button.dataset.id);
    if (!Number.isInteger(id) || id < 1) return;
    if (button.dataset.action === 'boom') {
      state.boomOrderId = id;
      $('#boomReason').value = '';
      $('#boomError').textContent = '';
      $('#boomModal').classList.add('open');
      setTimeout(() => $('#boomReason').focus(), 0);
      return;
    }
    button.disabled = true;
    const action = button.dataset.action;
    try {
      await apiFetch('/api/shipper/orders/' + id + '/' + action, {
        method: 'POST',
        body: JSON.stringify({}),
      }, roleKey);
      showToast(action === 'claim' ? 'Đã nhận đơn giao.' : 'Đã xác nhận giao đơn.', 'success');
      await refreshOrders();
    } catch (error) {
      handleError(error);
    } finally {
      button.disabled = false;
    }
  });

  $('#boomForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const reason = $('#boomReason').value.trim();
    if (!reason || !state.boomOrderId) {
      $('#boomError').textContent = 'Vui lòng nhập lý do báo bom hàng.';
      return;
    }
    const submit = event.currentTarget.querySelector('button[type="submit"]');
    submit.disabled = true;
    $('#boomError').textContent = '';
    try {
      await apiFetch('/api/shipper/orders/' + state.boomOrderId + '/boom', {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }, roleKey);
      closeBoomModal();
      showToast('Đã lưu báo bom hàng & đưa vào Blacklist.', 'success');
      await refreshOrders();
    } catch (error) {
      $('#boomError').textContent = error.message || 'Không gửi được báo bom.';
    } finally {
      submit.disabled = false;
    }
  });

  $('#closeBoomModal').addEventListener('click', closeBoomModal);
  $('#cancelBoom').addEventListener('click', closeBoomModal);
  $('#boomModal').addEventListener('click', (event) => {
    if (event.target === $('#boomModal')) closeBoomModal();
  });

  const onKeyDown = (event) => {
    if (event.key === 'Escape' && $('#boomModal')?.classList.contains('open')) closeBoomModal();
  };
  document.addEventListener('keydown', onKeyDown);

  activeCleanup = () => {
    state.disposed = true;
    document.removeEventListener('keydown', onKeyDown);
    if (state.stream) state.stream.close();
    state.stream = null;
  };

  try {
    await refreshOrders();
    connectRealtime();
  } catch (error) {
    handleError(error);
  }
}

export function unmount() {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
}
