export function formatVnd(amount) {
  return `${Math.round(Number(amount || 0)).toLocaleString('vi-VN')}đ`;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatTime(isoOrSql) {
  if (!isoOrSql) return '';
  const normalized = String(isoOrSql).includes('T') ? isoOrSql : String(isoOrSql).replace(' ', 'T') + 'Z';
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return String(isoOrSql);
  return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) +
    ' ' +
    d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
}

export const ORDER_STATUS_META = {
  pending_payment: { label: 'Chờ chuyển khoản', cls: 'badge-warning' },
  pending_confirm: { label: 'Chờ bếp nhận', cls: 'badge-danger' },
  cooking: { label: 'Bếp đang nấu', cls: 'badge-info' },
  ready: { label: 'Đã nấu xong', cls: 'badge-warning' },
  delivering: { label: 'Đang giao hàng', cls: 'badge-info' },
  completed: { label: 'Hoàn thành', cls: 'badge-success' },
  cancelled: { label: 'Đã hủy', cls: 'badge-muted' },
  boom: { label: 'Bom hàng', cls: 'badge-danger' },
};

export const PAYMENT_STATUS_META = {
  unpaid_cod: { label: 'Chưa thanh toán (COD)', cls: 'badge-danger' },
  waiting_transfer: { label: 'Chờ chuyển khoản', cls: 'badge-warning' },
  paid: { label: 'Đã chuyển khoản', cls: 'badge-success' },
  cod_collected: { label: 'Shipper đã thu tiền mặt', cls: 'badge-warning' },
  cod_settled: { label: 'Đã nộp quỹ', cls: 'badge-success' },
  refund_needed: { label: 'Cần hoàn tiền', cls: 'badge-danger' },
  refunded: { label: 'Đã hoàn tiền', cls: 'badge-muted' },
};

export const SHIPPING_ZONE_LABELS = {
  b8: 'Nội thành / dưới 2km (Freeship)',
  b9_dhtn: 'Khu vực lân cận 2–3km (Freeship)',
  other: 'Khu vực xa hơn',
};

export function renderOrderStatusBadge(status) {
  const meta = ORDER_STATUS_META[status] || { label: status, cls: 'badge-muted' };
  return `<span class="badge ${meta.cls}">${escapeHtml(meta.label)}</span>`;
}

export function renderPaymentStatusBadge(status) {
  const meta = PAYMENT_STATUS_META[status] || { label: status, cls: 'badge-muted' };
  return `<span class="badge ${meta.cls}">${escapeHtml(meta.label)}</span>`;
}

export function renderPayBanner(order) {
  if (order.payment_method === 'cod' && !['cod_settled', 'paid'].includes(order.payment_status)) {
    return `<div class="pay-pill-cod">💵 THU HỘ COD: ${formatVnd(order.total_amount)}</div>`;
  }
  if (order.payment_status === 'paid') {
    return `<div class="pay-pill-paid">✅ ĐÃ CHUYỂN KHOẢN ${formatVnd(order.total_amount)} · KHÔNG THU TIỀN</div>`;
  }
  if (order.payment_status === 'cod_settled') {
    return `<div class="pay-pill-paid">✅ ĐÃ THU ${formatVnd(order.total_amount)} &amp; NỘP QUỸ</div>`;
  }
  if (order.payment_status === 'waiting_transfer') {
    return `<div class="pay-pill-cod">⏳ CHỜ CHUYỂN KHOẢN: ${formatVnd(order.total_amount)}</div>`;
  }
  return renderPaymentStatusBadge(order.payment_status);
}

export function renderOrderItemDetails(item) {
  const parts = [];
  if (item.optionType === 'noodle' && item.spicyLevel !== null && item.spicyLevel !== undefined) {
    const cls = item.spicyLevel === 0 ? 'zero' : item.spicyLevel <= 2 ? 'mild' : '';
    parts.push(`<span class="spicy-tag ${cls}">🌶️ Cấp ${item.spicyLevel}</span>`);
    if (item.separateBroth) {
      parts.push(`<span class="badge badge-info">🥣 Riêng nước &amp; mì</span>`);
    }
  }
  if (item.optionType === 'drink') {
    if (item.sugarLevel) parts.push(`<span class="badge badge-muted">Đường: ${escapeHtml(item.sugarLevel)}</span>`);
    if (item.iceLevel) {
      const iceText = /đá/i.test(String(item.iceLevel)) ? String(item.iceLevel) : `Đá: ${item.iceLevel}`;
      parts.push(`<span class="badge badge-muted">${escapeHtml(iceText)}</span>`);
    }
  }
  if (Array.isArray(item.toppings) && item.toppings.length > 0) {
    const names = item.toppings.map((t) => `+ ${escapeHtml(t.name)}`).join(', ');
    parts.push(`<span class="badge badge-warning">${names}</span>`);
  }
  if (item.itemNote) {
    parts.push(`<span class="badge badge-muted">📝 ${escapeHtml(item.itemNote)}</span>`);
  }
  return parts.join(' ');
}

export function showToast(message, type = 'info') {
  let wrap = document.querySelector('.toast-wrap');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.className = 'toast-wrap';
    document.body.appendChild(wrap);
  }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  wrap.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s';
    setTimeout(() => el.remove(), 260);
  }, 3200);
}

const STAFF_TOKEN_KEY = 'qnm_token_staff';
const STAFF_USER_KEY = 'qnm_user_staff';

export function getAuthToken(roleKey = 'staff') {
  return localStorage.getItem(STAFF_TOKEN_KEY) || localStorage.getItem(`qnm_token_${roleKey}`) || '';
}

export function setAuthSession(_roleKey, token, user) {
  localStorage.setItem(STAFF_TOKEN_KEY, token);
  localStorage.setItem(STAFF_USER_KEY, JSON.stringify(user));
}

export function getAuthUser(roleKey = 'staff') {
  try {
    const raw = localStorage.getItem(STAFF_USER_KEY) || localStorage.getItem(`qnm_user_${roleKey}`);
    return JSON.parse(raw || 'null');
  } catch {
    return null;
  }
}

export function clearAuthSession() {
  for (const key of ['staff', 'admin', 'kitchen', 'shipper']) {
    localStorage.removeItem(`qnm_token_${key}`);
    localStorage.removeItem(`qnm_user_${key}`);
  }
}

export async function apiFetch(url, options = {}, roleKey = null) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (roleKey) {
    const token = getAuthToken(roleKey);
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

// Zero-asset Web Audio "Ting-Ting!" doorbell for kitchen alarm
let audioCtx = null;
export function playTingTing() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!audioCtx) audioCtx = new AudioCtx();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const now = audioCtx.currentTime;
    const notes = [
      { freq: 880, start: 0, dur: 0.18 },
      { freq: 1174.66, start: 0.18, dur: 0.32 },
    ];
    for (const n of notes) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.freq, now + n.start);
      gain.gain.setValueAtTime(0.001, now + n.start);
      gain.gain.exponentialRampToValueAtTime(0.35, now + n.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + n.start + n.dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.dur + 0.02);
    }
  } catch {
    // Browser autoplay policy before first click
  }
}

// Sleek top-layer confirmation dialog (works above any open modal/dialog on desktop & mobile)
export function confirmAction({
  title = 'Xác nhận thao tác',
  message = 'Bạn có chắc chắn muốn thực hiện thay đổi này?',
  confirmText = 'Xác nhận',
  cancelText = 'Hủy',
  danger = false,
} = {}) {
  return new Promise((resolve) => {
    let dialog = document.getElementById('qnmGlobalConfirmDialog');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'qnmGlobalConfirmDialog';
      dialog.className = 'qnm-confirm-dialog';
      dialog.innerHTML = `
        <div class="qnm-confirm-body">
          <h3 id="qnmConfirmTitle" style="margin:0 0 8px;font-size:18px;font-weight:800"></h3>
          <p id="qnmConfirmMsg" style="margin:0 0 18px;color:var(--text-muted);font-size:14.5px;line-height:1.5"></p>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <button type="button" id="qnmConfirmCancel" class="btn btn-outline"></button>
            <button type="button" id="qnmConfirmOk" class="btn"></button>
          </div>
        </div>
      `;
      document.body.appendChild(dialog);
    }

    const titleEl = dialog.querySelector('#qnmConfirmTitle');
    const msgEl = dialog.querySelector('#qnmConfirmMsg');
    const cancelBtn = dialog.querySelector('#qnmConfirmCancel');
    const okBtn = dialog.querySelector('#qnmConfirmOk');

    titleEl.textContent = title;
    msgEl.textContent = message;
    cancelBtn.textContent = cancelText;
    okBtn.textContent = confirmText;
    okBtn.className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;

    let settled = false;
    function finish(result) {
      if (settled) return;
      settled = true;
      dialog.removeEventListener('close', onClose);
      dialog.removeEventListener('click', onBackdrop);
      cancelBtn.removeEventListener('click', onCancel);
      okBtn.removeEventListener('click', onOk);
      if (dialog.open) dialog.close();
      resolve(result);
    }

    const onOk = () => finish(true);
    const onCancel = () => finish(false);
    const onClose = () => finish(false);
    const onBackdrop = (e) => {
      if (e.target === dialog) finish(false);
    };

    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
    dialog.addEventListener('close', onClose);
    dialog.addEventListener('click', onBackdrop);

    if (dialog.open) dialog.close();
    dialog.showModal();
    okBtn.focus();
  });
}

// Automatic silent refresh manager (complements SSE, pauses when tab hidden, refreshes on focus/online)
export function createAutoRefresher(refreshFn, intervalMs = 15000) {
  let stopped = false;
  let running = false;

  async function trigger() {
    if (stopped || running || document.visibilityState === 'hidden') return;
    running = true;
    try {
      await refreshFn();
    } catch {
      // Errors handled inside refreshFn
    } finally {
      running = false;
    }
  }

  const timer = setInterval(trigger, intervalMs);
  const onVisible = () => {
    if (document.visibilityState === 'visible') trigger();
  };
  const onOnline = () => trigger();

  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', onOnline);

  return () => {
    stopped = true;
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('online', onOnline);
  };
}
