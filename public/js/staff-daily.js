import {
  apiFetch,
  confirmAction,
  createAutoRefresher,
  escapeHtml,
  formatTime,
  formatVnd,
  getAuthToken,
  renderOrderItemDetails,
  renderOrderStatusBadge,
  renderPayBanner,
  SHIPPING_ZONE_LABELS,
  showToast,
} from '/js/common.js?v=11';

const SIDEBAR_HTML = `
  <div class="sb-group sb-group--primary">
  <div class="sb-group-label">Làm việc hàng ngày</div>
  <button type="button" class="sb-item active" data-sec="kitchen">
    <span class="sb-item-left">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11h16v5a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-5Zm0 2H2m18 0h2M8 7h8m-4-3v3"/></svg>
      <span>Bếp &amp; Nhận đơn</span>
    </span>
    <span class="badge badge-danger hidden">0</span>
  </button>
  <button type="button" class="sb-item" data-sec="delivery">
    <span class="sb-item-left">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>
      <span>Giao hàng &amp; COD</span>
    </span>
    <span class="badge badge-warning hidden">0</span>
  </button>
  <button type="button" class="sb-item" data-sec="transfers">
    <span class="sb-item-left">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/></svg>
      <span>Nhận diện CK theo mã</span>
    </span>
    <span class="badge badge-danger hidden">0</span>
  </button>

  </div>

  <div class="sb-group sb-group--system">
  <div class="sb-group-label">Trong ca</div>
  <button type="button" class="sb-item" data-sec="outofstock">
    <span class="sb-item-left">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 12h8"/></svg>
      <span>Hết món nhanh</span>
    </span>
    <span class="badge badge-muted hidden">0</span>
  </button>
  </div>
`;

const WORKSPACE_HTML = `
  <!-- 1. BẾP & NHẬN ĐƠN -->
  <section id="sec-kitchen" class="staff-sec">
    <div class="ws-head">
      <p class="ws-head-sub">Đơn đã thanh toán và đơn COD hợp lệ tự động hiện ở đây.</p>
    </div>
    <div id="kitchenOrdersList" class="order-grid"></div>
  </section>

  <!-- 2. GIAO HÀNG & COD -->
  <section id="sec-delivery" class="staff-sec hidden">
    <div class="ws-head">
      <p class="ws-head-sub">Đơn giao xuất hiện ngay khi bếp báo nấu xong.</p>
    </div>

    <div id="cashBanner" class="cash-banner">
      <div>
        <div class="text-xs fw-800" style="text-transform:uppercase">Tiền mặt COD đang giữ trong ca</div>
        <div class="text-xs muted">Bàn giao cuối ca cho chủ quán đối soát</div>
      </div>
      <strong id="cashHoldingVal" style="font-size:24px;font-weight:800">0đ</strong>
    </div>

    <div class="tabs mb-3" id="shipSubTabs">
      <button type="button" class="tab-btn active" data-ship-tab="delivering">Đang giao (<span id="cntDelivering">0</span>)</button>
      <button type="button" class="tab-btn" data-ship-tab="history">Đã giao hôm nay</button>
    </div>

    <div id="deliveryOrdersList" class="order-grid"></div>
  </section>

  <!-- 3. TỰ ĐỘNG NHẬN DIỆN CHUYỂN KHOẢN QUA MÃ -->
  <section id="sec-transfers" class="staff-sec hidden">
    <div class="ws-head">
      <p class="ws-head-sub">Đối chiếu tiền đã nhận trước khi chuyển đơn xuống bếp.</p>
    </div>

    <div class="verify-box">
      <div class="fw-800">⚡ Tự động nhận diện mã thanh toán</div>
      <div class="text-xs muted mt-2">Dán tin nhắn biến động số dư ngân hàng (VD: <em>"MB +75,000 VND ND: QNM123456"</em>) hoặc gõ trực tiếp mã đơn <strong>QNM...</strong> rồi bấm xác nhận — hệ thống tự khớp đúng đơn và đổ chuông xuống Bếp.</div>
      <form id="autoVerifyForm" class="verify-row">
        <input id="verifyRawInput" class="input" placeholder="Dán tin nhắn ngân hàng hoặc nhập mã QNM..." required />
        <input id="verifyAmountInput" class="input" type="number" min="0" placeholder="Số tiền nhận (tùy chọn)" style="max-width:190px" />
        <button type="submit" class="btn btn-primary">✅ Nhận diện &amp; Đẩy bếp</button>
      </form>
    </div>

    <div id="pendingTransfersList" class="order-grid"></div>
  </section>

  <!-- 4. HẾT MÓN NHANH (1 CHẠM) -->
  <section id="sec-outofstock" class="staff-sec hidden">
    <div class="ws-head">
      <p class="ws-head-sub">Chạm để cập nhật món còn bán trên trang đặt món.</p>
    </div>
    <div class="card">
      <div class="toolbar">
        <input id="menuSearch" class="input" type="search" placeholder="🔍 Tìm tên món cần tắt/bật..." style="max-width:340px" />
      </div>
      <div id="quickMenuList"></div>
    </div>
  </section>

  <!-- MODAL BÁO BOM HÀNG -->
  <dialog id="boomModal" class="portal-dialog" aria-labelledby="boomTitle">
      <div class="modal-head">
        <h2 id="boomTitle">Báo khách bom hàng</h2>
        <button id="closeBoomModal" class="portal-close" type="button" aria-label="Đóng báo bom hàng">×</button>
      </div>
      <p class="muted text-sm mb-3">Nhập lý do để hệ thống tự động đưa SĐT vào danh sách đen (khóa COD các lần sau).</p>
      <form id="boomForm">
        <div class="field">
          <label for="boomReason">Lý do bắt buộc *</label>
          <textarea id="boomReason" class="textarea" rows="3" maxlength="200" required placeholder="VD: Gọi 5 lần không nghe máy..."></textarea>
        </div>
        <div class="flex gap-2">
          <button id="cancelBoom" class="btn btn-outline" type="button">Đóng</button>
          <button class="btn btn-danger" type="submit">🚫 Xác nhận báo bom</button>
        </div>
      </form>
  </dialog>
`;

const SEC_TITLES = {
  kitchen: 'Bếp & Nhận đơn',
  delivery: 'Giao hàng & COD',
  transfers: 'Duyệt chuyển khoản',
  outofstock: 'Hết món nhanh',
};
const MOBILE_LABELS = { kitchen: 'Bếp', delivery: 'Giao hàng', transfers: 'Duyệt CK', outofstock: 'Hết món' };

let activeCleanup = null;

export async function mount(root, ctx) {
  unmount();
  ctx.sidebarNav.innerHTML = SIDEBAR_HTML;
  root.innerHTML = WORKSPACE_HTML;

  const $ = (s) => root.querySelector(s);
  const roleKey = ctx.roleKey || 'staff';
  const esc = (v) => escapeHtml(v);

  const state = {
    activeSec: 'kitchen',
    kitchenOrders: [],
    readyOrders: [],
    myDeliveringOrders: [],
    completedToday: [],
    cashHoldingTotal: 0,
    shipTab: 'delivering',
    pendingTransfers: [],
    categories: [],
    menuItems: [],
    menuSearch: '',
    alarmTimer: null,
    stream: null,
    boomOrderId: null,
    pendingActions: new Set(),
    disposed: false,
  };

  function syncAlarm() {
    if (!state.kitchenOrders.some((order) => order.order_status === 'pending_confirm')) {
      if (state.alarmTimer) clearInterval(state.alarmTimer);
      state.alarmTimer = null;
      return;
    }
    if (!state.alarmTimer) state.alarmTimer = setInterval(ctx.playAlarm, 8000);
  }

  function handleError(err) {
    if (state.disposed) return;
    if (err?.status === 401) ctx.onAuthExpired?.();
    else showToast(err?.message || 'Có lỗi xảy ra khi tải dữ liệu.', 'error');
  }

  const sortByOrderSequence = (a, b) => {
    const ta = Date.parse(a.created_at || '') || 0;
    const tb = Date.parse(b.created_at || '') || 0;
    return ta - tb || Number(a.id) - Number(b.id);
  };

  function renderKitchen() {
    const active = state.kitchenOrders
      .filter((o) => ['pending_confirm', 'cooking', 'ready'].includes(o.order_status))
      .sort(sortByOrderSequence);

    $('#kitchenOrdersList').innerHTML = active.length
      ? active.map((o, idx) => {
          const isPending = o.order_status === 'pending_confirm';
          const fulfill = o.fulfillment_type === 'pickup'
            ? `<span class="badge badge-info">🏪 Tự ghé lấy${o.pickup_time ? ' · ' + esc(o.pickup_time) : ''}</span>`
            : `<span class="badge badge-warning">🛵 Giao tận nơi</span>`;
          const items = Array.isArray(o.items) ? o.items : [];
          let actionBtn = '';
          if (o.order_status === 'pending_confirm') {
            actionBtn = `<button class="btn btn-primary btn-block touch-btn" data-act="kitchen-status" data-id="${esc(o.id)}" data-status="cooking">🔥 NHẬN NẤU</button>`;
          } else if (o.order_status === 'cooking' && o.fulfillment_type === 'delivery') {
            actionBtn = `<button class="btn btn-success btn-block touch-btn" data-act="kitchen-status" data-id="${esc(o.id)}" data-status="delivering">🛵 NẤU XONG — CHUYỂN SHIP LUÔN</button>`;
          } else if (o.order_status === 'cooking') {
            actionBtn = `<button class="btn btn-success btn-block touch-btn" data-act="kitchen-status" data-id="${esc(o.id)}" data-status="ready">✅ NẤU XONG (CHỜ KHÁCH LẤY)</button>`;
          } else if (o.order_status === 'ready' && o.fulfillment_type === 'pickup') {
            actionBtn = `<button class="btn btn-success btn-block touch-btn" data-act="kitchen-status" data-id="${esc(o.id)}" data-status="completed">🎉 KHÁCH ĐÃ LẤY</button>`;
          } else {
            actionBtn = `<button class="btn btn-success btn-block touch-btn" data-act="kitchen-status" data-id="${esc(o.id)}" data-status="delivering">🛵 CHUYỂN SANG ĐANG GIAO</button>`;
          }
          const shipText = Number(o.ship_fee || 0) > 0 ? `gồm ship ${formatVnd(o.ship_fee)}` : 'Freeship';
          const addrLine = o.fulfillment_type === 'pickup'
            ? `🏪 Tự ghé lấy${o.pickup_time ? ' · ' + esc(o.pickup_time) : ''}`
            : `📍 ${esc(SHIPPING_ZONE_LABELS[o.shipping_zone] || 'Giao tận nơi')}${o.address ? ' — ' + esc(o.address) : ''}`;
          return `<article class="order-card${isPending ? ' is-pending' : ''}">
            <div class="order-top">
              <div><div class="order-code"><span class="order-seq">#${idx + 1}</span> ${esc(o.order_code)}</div><div class="order-time">Đặt lúc ${esc(formatTime(o.created_at))}</div></div>
              ${renderOrderStatusBadge(o.order_status)}
            </div>
            <div class="mt-2 flex gap-2" style="flex-wrap:wrap">${fulfill}${o.fb_name ? `<span class="badge badge-info">FB: ${esc(o.fb_name)}</span>` : ''}</div>
            <div class="order-person">👤 ${esc(o.customer_name)} · <a href="tel:${esc(o.customer_phone)}">${esc(o.customer_phone)}</a></div>
            <div class="text-xs muted" style="margin-bottom:8px;line-height:1.45">${addrLine}</div>
            <div class="order-items">
              ${items.map((it) => `<div class="order-item">
                <div class="flex justify-between items-center gap-2">
                  <span>${esc(it.qty)}× ${esc(it.name)}</span>
                  <span style="color:var(--primary);font-size:14.5px;white-space:nowrap">${formatVnd(it.lineTotal ?? (Number(it.unitPrice || it.price || 0) * Number(it.qty || 1)))}</span>
                </div>
                <div class="order-item-details">${renderOrderItemDetails(it)}</div>
              </div>`).join('')}
            </div>
            <div class="flex justify-between items-center mt-2 text-sm fw-800">
              <span class="muted">Tổng cộng (${shipText})</span>
              <span style="font-size:16px;color:var(--primary)">${formatVnd(o.total_amount)}</span>
            </div>
            <div class="pay-banner">${renderPayBanner(o)}</div>
            ${o.note ? `<div class="order-note alert alert-warning"><strong>📝 Ghi chú:</strong>&nbsp;${esc(o.note)}</div>` : ''}
            <div class="order-actions">${actionBtn}</div>
          </article>`;
        }).join('')
      : '<div class="card muted">Hiện chưa có đơn nào cần nấu. Đơn mới sẽ tự động hiện và kêu chuông!</div>';

    ctx.setNavBadge('kitchen', active.length);
    syncAlarm();
  }

  function renderDelivery() {
    // Combine delivering + any legacy 'ready' delivery orders in strict order-placement sequence (FIFO)
    const activeShipping = [...state.myDeliveringOrders, ...state.readyOrders].sort(sortByOrderSequence);
    $('#cntDelivering').textContent = String(activeShipping.length);
    $('#cashHoldingVal').textContent = formatVnd(state.cashHoldingTotal);
    $('#cashBanner').classList.toggle('has-cash', state.cashHoldingTotal > 0);

    const list = state.shipTab === 'delivering' ? activeShipping : state.completedToday;

    $('#deliveryOrdersList').innerHTML = list.length
      ? list.map((o, idx) => {
          const map = new URL('https://www.google.com/maps/search/');
          map.searchParams.set('api', '1');
          map.searchParams.set('query', o.address || '');
          const itemsSummary = (o.items || []).map((i) => `${i.qty}× ${esc(i.name)}`).join(' · ');
          let actions = '';
          if (state.shipTab === 'delivering') {
            const doneLabel = o.payment_method === 'cod' ? '✅ ĐÃ GIAO & THU TIỀN' : '✅ ĐÃ GIAO XONG';
            actions = `
              <button class="btn btn-success touch-btn" style="flex:1" data-act="ship-complete" data-id="${esc(o.id)}">${doneLabel}</button>
              <button class="btn btn-outline touch-btn" style="border-color:var(--danger);color:var(--danger)" data-act="ship-boom" data-id="${esc(o.id)}">🚫 Bom hàng</button>
            `;
          }
          const seqHtml = state.shipTab === 'delivering' ? `<span class="order-seq">#${idx + 1}</span> ` : '';
          return `<article class="order-card">
            <div class="order-top">
              <div><div class="order-code">${seqHtml}${esc(o.order_code)}</div><div class="order-time">Đặt lúc ${esc(formatTime(o.created_at))}</div></div>
              ${renderOrderStatusBadge(o.order_status)}
            </div>
            <div class="pay-banner">${renderPayBanner(o)}</div>
            <div class="order-person">${esc(o.customer_name)} ${o.fb_name ? `<span class="badge badge-info">FB: ${esc(o.fb_name)}</span>` : ''}</div>
            <div class="mt-2"><span class="badge badge-info">📍 ${esc(SHIPPING_ZONE_LABELS[o.shipping_zone] || 'Khu vực khác')}</span></div>
            <div class="mt-2 text-sm fw-800">${esc(o.address || 'Khách tự ghé lấy')}</div>
            <div class="delivery-links mt-2 flex gap-2" style="flex-wrap:wrap">
              <a class="btn btn-outline btn-sm" href="tel:${esc(o.customer_phone)}">📞 Gọi ${esc(o.customer_phone)}</a>
              ${o.address ? `<a class="btn btn-outline btn-sm" href="${esc(map.href)}" target="_blank" rel="noopener">🗺️ Mở Google Maps</a>` : ''}
            </div>
            <div class="mt-2 text-sm muted">${itemsSummary}</div>
            ${o.note ? `<div class="order-note alert alert-warning"><strong>📝 Ghi chú:</strong>&nbsp;${esc(o.note)}</div>` : ''}
            ${o.order_status === 'boom' && o.cancel_reason ? `<div class="order-note alert alert-danger"><strong>Lý do bom:</strong>&nbsp;${esc(o.cancel_reason)}</div>` : ''}
            ${actions ? `<div class="order-actions">${actions}</div>` : ''}
          </article>`;
        }).join('')
      : '<div class="card muted">Chưa có đơn hàng nào trong mục này.</div>';

    ctx.setNavBadge('delivery', activeShipping.length);
  }

  function renderTransfers() {
    const sorted = [...state.pendingTransfers].sort(sortByOrderSequence);
    $('#pendingTransfersList').innerHTML = sorted.length
      ? sorted.map((o, idx) => {
          const marked = o.customer_marked_paid === true || Number(o.customer_marked_paid) === 1;
          return `<article class="order-card${marked ? ' is-pending' : ''}">
            <div class="order-top">
              <div><div class="order-code"><span class="order-seq">#${idx + 1}</span> ${esc(o.order_code)}</div><div class="order-time">Đặt lúc ${esc(formatTime(o.created_at))}</div></div>
              ${marked ? '<span class="badge badge-danger">🔔 Khách báo đã CK!</span>' : '<span class="badge badge-warning">Chờ chuyển khoản</span>'}
            </div>
            <div class="order-person">${esc(o.customer_name)} · <a href="tel:${esc(o.customer_phone)}">${esc(o.customer_phone)}</a></div>
            <div class="pay-banner"><div class="pay-pill-cod">🏦 CẦN NHẬN: ${formatVnd(o.total_amount)} · MÃ: ${esc(o.order_code)}</div></div>
            <div class="text-sm muted">${(o.items || []).map((i) => `${i.qty}× ${esc(i.name)}`).join(', ')}</div>
            <div class="order-actions">
              <button class="btn btn-success btn-block touch-btn" data-act="confirm-transfer" data-id="${esc(o.id)}">✅ Đã nhận tiền — Đẩy ngay xuống Bếp</button>
            </div>
          </article>`;
        }).join('')
      : '<div class="card muted">Tuyệt vời! Hiện không có đơn chuyển khoản nào đang chờ đối chiếu.</div>';

    ctx.setNavBadge('transfers', state.pendingTransfers.length);
  }

  function renderQuickMenu() {
    const q = state.menuSearch.trim().toLocaleLowerCase('vi');
    const items = state.menuItems.filter((i) => !q || String(i.name || '').toLocaleLowerCase('vi').includes(q));
    const catMap = new Map(state.categories.map((c) => [String(c.id), c.name]));
    ctx.setNavBadge('outofstock', state.menuItems.filter((item) => !item.is_available).length);

    $('#quickMenuList').innerHTML = items.length
      ? items.map((item) => `<div class="list-row">
          <div>
            <strong>${esc(item.name)}</strong> <span class="badge badge-muted">${esc(catMap.get(String(item.category_id)) || '')}</span>
            <div class="muted text-xs mt-2">${formatVnd(item.price)}</div>
          </div>
          <button class="btn btn-sm ${item.is_available ? 'btn-success' : 'btn-danger'}" style="min-width:118px;min-height:42px" data-act="toggle-avail" data-id="${esc(item.id)}" data-available="${item.is_available ? 'false' : 'true'}">${item.is_available ? '✅ Còn hàng' : '🚫 ĐÃ HẾT'}</button>
        </div>`).join('')
      : '<p class="muted text-sm">Không tìm thấy món phù hợp.</p>';
  }

  const refreshKitchen = ctx.createRefresh('/api/kitchen/orders', (data) => {
    state.kitchenOrders = data.orders || [];
    renderKitchen();
  });
  const refreshDelivery = ctx.createRefresh('/api/shipper/orders', (data) => {
    state.readyOrders = data.readyOrders || [];
    state.myDeliveringOrders = data.myDeliveringOrders || [];
    state.completedToday = data.completedToday || [];
    state.cashHoldingTotal = Number(data.cashHoldingTotal || 0);
    renderDelivery();
  });
  const refreshTransfers = ctx.createRefresh('/api/staff/pending-transfers', (data) => {
    state.pendingTransfers = data.orders || [];
    renderTransfers();
  }, (data) => ctx.setShopStatus(data.shopStatus));
  const refreshMenu = ctx.createRefresh('/api/kitchen/menu', (data) => {
    state.categories = data.categories || [];
    state.menuItems = data.items || [];
    renderQuickMenu();
  });
  ctx.onShopRefresh(refreshTransfers);

  async function refreshAll() {
    const results = await Promise.allSettled([refreshKitchen(), refreshDelivery(), refreshTransfers()]);
    if (state.disposed) return;
    if (results[0].status === 'fulfilled' && results[2].status === 'fulfilled') {
      ctx.notifyNewWork([...state.kitchenOrders, ...state.pendingTransfers]);
    }
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
    ctx.reportSync();
  }

  function switchSec(sec) {
    state.activeSec = sec;
    root.querySelectorAll('.staff-sec').forEach((s) => s.classList.toggle('hidden', s.id !== `sec-${sec}`));
    ctx.selectSection(sec, SEC_TITLES[sec]);
    if (sec === 'outofstock') refreshMenu().catch(ctx.onBackgroundError);
  }

  ctx.mountNavigation(MOBILE_LABELS, switchSec);
  switchSec('kitchen');

  async function autoRefresh() {
    const requests = [refreshAll()];
    // Keep the out-of-stock badge current even when SSE has dropped.
    if (state.activeSec === 'outofstock' || !state.stream || state.stream.readyState !== EventSource.OPEN) {
      requests.push(refreshMenu());
    }
    await Promise.all(requests).catch(ctx.onBackgroundError);
  }

  function connectRealtime() {
    if (!getAuthToken(roleKey) || state.disposed) return;
    state.stream = new EventSource('/api/kitchen/stream');
    state.stream.addEventListener('open', () => {
      ctx.setRealtime(true);
      refreshAll().catch(ctx.onBackgroundError);
      refreshMenu().catch(ctx.onBackgroundError);
    }, { signal: ctx.signal });
    for (const event of ['new_order', 'order_updated']) {
      state.stream.addEventListener(event, () => refreshAll().catch(ctx.onBackgroundError), { signal: ctx.signal });
    }
    state.stream.addEventListener('menu_updated', () => refreshMenu().catch(ctx.onBackgroundError), { signal: ctx.signal });
    state.stream.addEventListener('shop_updated', () => refreshTransfers().catch(ctx.onBackgroundError), { signal: ctx.signal });
    state.stream.addEventListener('error', () => ctx.setRealtime(false), { signal: ctx.signal });
  }

  // Ship sub-tabs
  $('#shipSubTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ship-tab]');
    if (!btn) return;
    state.shipTab = btn.dataset.shipTab;
    $('#shipSubTabs').querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
    renderDelivery();
  });

  // Auto-verify transfer code form
  $('#autoVerifyForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const rawText = $('#verifyRawInput').value.trim();
    const amount = Number($('#verifyAmountInput').value || 0);
    const btn = e.currentTarget.querySelector('button[type="submit"]');
    if (btn.disabled) return;
    const ok = await confirmAction({
      title: 'Xác nhận nhận diện chuyển khoản',
      message: `Hệ thống sẽ khớp mã trong "${rawText}" để xác nhận đã nhận tiền và đẩy đơn xuống Bếp?`,
      confirmText: 'Xác nhận & Đẩy bếp',
    });
    if (!ok) return;
    btn.disabled = true;
    try {
      const res = await apiFetch('/api/staff/verify-transfer', {
        method: 'POST',
        body: JSON.stringify({ rawText, amount }),
      }, roleKey);
      if (state.disposed) return;
      $('#verifyRawInput').value = '';
      $('#verifyAmountInput').value = '';
      showToast(res.alreadyPaid ? `Đơn ${res.order.order_code} đã được xác nhận trước đó.` : `Đã nhận diện mã ${res.order.order_code} & đẩy xuống Bếp!`, 'success');
      await refreshAll();
    } catch (err) {
      handleError(err);
    } finally {
      btn.disabled = false;
    }
  });

  // Quick menu search
  $('#menuSearch').addEventListener('input', (e) => {
    state.menuSearch = e.target.value;
    renderQuickMenu();
  });

  // Delegated order/menu actions
  root.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn || btn.disabled) return;
    const act = btn.dataset.act;
    const id = Number(btn.dataset.id);

    const actionKey = act === 'toggle-avail' ? `item-${id}` : `order-${id}`;
    if (state.pendingActions.has(actionKey)) return;
    if (act === 'ship-boom') {
      state.boomOrderId = id;
      $('#boomReason').value = '';
      $('#boomModal').showModal();
      return;
    }

    let confirmCfg = null;
    if (act === 'kitchen-status') {
      const nextStatus = btn.dataset.status;
      const ord = state.kitchenOrders.find((o) => Number(o.id) === id);
      const code = ord?.order_code || `#${id}`;
      const labelMap = {
        cooking: `Nhận nấu đơn ${code}?`,
        delivering: `Nấu xong đơn ${code} và chuyển thẳng sang Đang giao?`,
        ready: `Đánh dấu đơn ${code} đã nấu xong (chờ khách lấy)?`,
        completed: `Xác nhận khách đã lấy xong đơn ${code}?`,
      };
      confirmCfg = {
        title: 'Xác nhận cập nhật đơn',
        message: labelMap[nextStatus] || `Chuyển trạng thái đơn ${code}?`,
        confirmText: 'Xác nhận',
      };
    } else if (act === 'ship-complete') {
      const ord = [...state.myDeliveringOrders, ...state.readyOrders].find((o) => Number(o.id) === id);
      const code = ord?.order_code || `#${id}`;
      confirmCfg = {
        title: 'Xác nhận giao thành công',
        message: ord?.payment_method === 'cod'
          ? `Xác nhận đã giao đơn ${code} và đã thu đủ ${formatVnd(ord.total_amount)} tiền mặt COD?`
          : `Xác nhận đã giao xong đơn ${code}?`,
        confirmText: 'Đã giao xong',
      };
    } else if (act === 'confirm-transfer') {
      const ord = state.pendingTransfers.find((o) => Number(o.id) === id);
      const code = ord?.order_code || `#${id}`;
      confirmCfg = {
        title: 'Xác nhận đã nhận tiền',
        message: `Bạn chắc chắn đã nhận đủ ${ord ? formatVnd(ord.total_amount) : ''} cho đơn ${code} và muốn đẩy xuống Bếp nấu ngay?`,
        confirmText: 'Đã nhận tiền',
      };
    } else if (act === 'toggle-avail') {
      const avail = btn.dataset.available === 'true';
      const item = state.menuItems.find((x) => Number(x.id) === id);
      const name = item?.name || 'món này';
      confirmCfg = {
        title: avail ? 'Bật bán lại món?' : 'Báo hết món?',
        message: avail
          ? `Mở bán lại "${name}" trên trang khách hàng ngay lập tức?`
          : `Chuyển "${name}" sang trạng thái HẾT MÓN ngay lập tức trên trang khách hàng?`,
        confirmText: avail ? 'Bật bán lại' : 'Báo hết món',
        danger: !avail,
      };
    }

    if (confirmCfg) {
      const ok = await confirmAction(confirmCfg);
      if (!ok) return;
    }

    state.pendingActions.add(actionKey);
    btn.disabled = true;
    try {
      if (act === 'kitchen-status') {
        const nextStatus = btn.dataset.status;
        await apiFetch(`/api/kitchen/orders/${id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus }),
        }, roleKey);
        showToast(nextStatus === 'delivering' ? 'Đã nấu xong — Chuyển thẳng sang Giao hàng!' : 'Đã cập nhật trạng thái bếp.', 'success');
        await refreshAll();
      } else if (act === 'ship-complete') {
        await apiFetch(`/api/shipper/orders/${id}/complete`, { method: 'POST', body: '{}' }, roleKey);
        showToast('Đã giao thành công!', 'success');
        await refreshAll();
      } else if (act === 'confirm-transfer') {
        const res = await apiFetch('/api/staff/verify-transfer', {
          method: 'POST',
          body: JSON.stringify({ orderId: id }),
        }, roleKey);
        showToast(`Đã xác nhận CK đơn ${res.order.order_code} & đẩy xuống Bếp!`, 'success');
        await refreshAll();
      } else if (act === 'toggle-avail') {
        const avail = btn.dataset.available === 'true';
        await apiFetch(`/api/kitchen/items/${id}/availability`, {
          method: 'PATCH',
          body: JSON.stringify({ is_available: avail }),
        }, roleKey);
        await refreshMenu();
        showToast(avail ? 'Đã bật bán lại.' : 'Đã báo hết món.', 'success');
      }
    } catch (err) {
      handleError(err);
    } finally {
      state.pendingActions.delete(actionKey);
      btn.disabled = false;
    }
  }, { signal: ctx.signal });

  const closeBoom = () => $('#boomModal').close();
  $('#closeBoomModal').addEventListener('click', closeBoom);
  $('#cancelBoom').addEventListener('click', closeBoom);
  $('#boomModal').addEventListener('close', () => { state.boomOrderId = null; });
  $('#boomForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const reason = $('#boomReason').value.trim();
    const id = state.boomOrderId;
    const actionKey = `order-${id}`;
    const btn = e.currentTarget.querySelector('button[type="submit"]');
    if (!reason || !id || btn.disabled || state.pendingActions.has(actionKey)) return;
    state.pendingActions.add(actionKey);
    btn.disabled = true;
    try {
      await apiFetch(`/api/shipper/orders/${id}/boom`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }, roleKey);
      if (state.disposed) return;
      if (state.boomOrderId === id) closeBoom();
      showToast('Đã báo bom hàng & đưa SĐT vào Blacklist.', 'success');
      await refreshAll();
    } catch (err) { handleError(err); }
    finally {
      state.pendingActions.delete(actionKey);
      btn.disabled = false;
    }
  });

  const stopAutoRefresh = createAutoRefresher(autoRefresh, 15000);
  activeCleanup = () => {
    state.disposed = true;
    stopAutoRefresh();
    if (state.stream) state.stream.close();
    if (state.alarmTimer) clearInterval(state.alarmTimer);
    state.stream = null;
    state.alarmTimer = null;
  };

  connectRealtime();
  await Promise.all([refreshAll(), refreshMenu()]).catch(ctx.onBackgroundError);
}

export function unmount() {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
}
