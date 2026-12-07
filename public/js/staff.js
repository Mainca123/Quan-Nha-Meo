import {
  apiFetch,
  clearAuthSession,
  confirmAction,
  escapeHtml,
  getAuthToken,
  playTingTing,
  setAuthSession,
  showToast,
} from '/js/common.js?v=12';
import { onDeviceModeChange } from '/js/device.js?v=6';

const ROLE_KEY = 'staff';
const SHOP_SLUG = new URLSearchParams(location.search).get('shop') || 'quan-nha-meo';
const NOTIFICATION_KEY = 'qnm_notifications';
const byId = (id) => document.getElementById(id);

const loginScreen = byId('portalLoginScreen');
const appScreen = byId('portalAppScreen');
const loginForm = byId('portalLoginForm');
const loginError = byId('portalLoginError');
const sidebarNav = byId('sidebarNav');
const mobileNav = byId('mobileBottomNav');
const moreNav = byId('mobileMoreNav');
const moreMenu = byId('mobileMoreMenu');
const accountButton = byId('portalAccountBtn');
const accountMenu = byId('accountMenu');
const connection = byId('portalConnection');
const mountEl = byId('portalMount');
const shopStatusButton = byId('shopStatusBtn');
const shopDialog = byId('shopControlModal');
const shopError = byId('shopControlError');
const overloadMinutes = byId('overloadMinutes');
const pauseMessage = byId('pauseMessage');
const closeReason = byId('closeReason');
const overloadButton = byId('toggleOverload');
const pauseButton = byId('togglePause');
const closedTempButton = byId('toggleClosedTemp');
const soundButton = byId('soundToggle');
const signedInDialogs = [accountMenu, shopDialog, moreMenu];

let session = null;
let shopStatus = null;
let notificationsEnabled = localStorage.getItem(NOTIFICATION_KEY) !== 'off';

function setConnection() {
  const sync = !navigator.onLine ? 'offline' : session?.realtime ? 'live' : 'polling';
  const label = {
    offline: 'Mất mạng',
    live: 'Trực tuyến',
    polling: session?.fetchFailed ? 'Đang kết nối lại' : 'Tự động đồng bộ',
  }[sync];
  if (connection.dataset.sync !== sync || connection.firstElementChild.textContent !== label) {
    connection.dataset.sync = sync;
    connection.firstElementChild.textContent = label;
  }
}

window.addEventListener('online', setConnection);
window.addEventListener('offline', setConnection);

function getBrandName() {
  return shopStatus?.name || 'Bếp Ngon Demo';
}

function setPageTitle(title) {
  byId('portalPageTitle').textContent = title;
  document.title = `${title} · ${getBrandName()}`;
}

function renderShopStatus(shop) {
  shopStatus = shop;
  if (shop?.name) {
    const sbTitle = byId('sidebarShopName');
    if (sbTitle) sbTitle.textContent = shop.name;
    const loginTitle = byId('loginShopName');
    if (loginTitle) loginTitle.textContent = shop.name;
  }
  let state = 'loading';
  if (shop?.is_closed_temp) state = 'closed';
  else if (shop?.is_paused) state = 'paused';
  else if (shop?.is_overloaded) state = 'busy';
  else if (shop) state = 'open';
  const label = {
    loading: 'Đang tải',
    closed: '🔴 Nghỉ tạm thời',
    paused: '⏸️ Tạm ngưng',
    busy: `🔥 Quá tải ${shop?.overload_minutes ?? 35}p`,
    open: 'Đang mở',
  }[state];
  shopStatusButton.dataset.status = state;
  shopStatusButton.disabled = !shop;
  shopStatusButton.querySelector('.topbar-label').textContent = label;
  const accessibleLabel = `Trạng thái quán · ${label}`;
  shopStatusButton.setAttribute('aria-label', accessibleLabel);
  shopStatusButton.title = accessibleLabel;
  overloadButton.textContent = shop?.is_overloaded ? 'Tắt quá tải' : 'Bật quá tải';
  pauseButton.textContent = shop?.is_paused ? 'Mở nhận đơn' : 'Tạm ngưng';
  closedTempButton.textContent = shop?.is_closed_temp ? 'Mở bán lại' : 'Nghỉ bán tạm thời';
}

shopStatusButton.addEventListener('click', () => {
  if (!shopStatus) return;
  overloadMinutes.value = shopStatus.overload_minutes ?? 35;
  pauseMessage.value = shopStatus.pause_message || '';
  closeReason.value = shopStatus.close_reason || '';
  shopError.textContent = '';
  shopDialog.showModal();
});

async function saveShopStatus(fields, message) {
  const current = session;
  if (!current || current.savingShop) return;
  current.savingShop = true;
  closedTempButton.disabled = overloadButton.disabled = pauseButton.disabled = true;
  shopError.textContent = '';
  try {
    const result = await apiFetch(current.isAdmin ? '/api/admin/shop' : '/api/staff/shop-status', {
      method: 'PATCH',
      body: JSON.stringify(fields),
      signal: current.controller.signal,
    }, ROLE_KEY);
    if (session !== current) return;
    renderShopStatus(result.shopStatus || result.shop);
    showToast(message, 'success');
    // Queue a read after the write so an earlier snapshot cannot overwrite it.
    current.refreshShop?.().catch(current.handleBackgroundError);
    return true;
  } catch (error) {
    if (session !== current) return;
    if (error.status === 401) handleSessionExpired();
    else if (shopDialog.open) shopError.textContent = error.message;
    else showToast(error.message, 'error');
  } finally {
    if (session === current) {
      current.savingShop = false;
      closedTempButton.disabled = overloadButton.disabled = pauseButton.disabled = false;
    }
  }
}

byId('closedTempForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!shopStatus) return;
  const closed = !shopStatus.is_closed_temp;
  const reason = closed ? closeReason.value.trim() : '';
  const ok = await confirmAction({
    title: closed ? 'Nghỉ bán tạm thời?' : 'Mở bán lại?',
    message: closed
      ? 'Trang đặt món và bot Messenger sẽ báo khách quán nghỉ bán. Đơn mới sẽ bị khóa.'
      : 'Gỡ thông báo nghỉ bán. Quán sẽ tiếp tục nhận đơn nếu đã tắt chế độ tạm ngưng.',
    confirmText: closed ? 'Nghỉ bán tạm thời' : 'Mở bán lại',
    danger: closed,
  });
  if (!ok) return;
  const saved = await saveShopStatus(
    { is_closed_temp: closed, close_reason: reason },
    closed ? 'Đã bật nghỉ bán tạm thời.' : 'Đã gỡ chế độ nghỉ bán tạm thời.',
  );
  if (saved) closeReason.value = shopStatus.close_reason;
});

byId('overloadForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!shopStatus) return;
  const enabled = !shopStatus.is_overloaded;
  const mins = overloadMinutes.valueAsNumber;
  const ok = await confirmAction({
    title: enabled ? 'Bật cảnh báo Quá tải?' : 'Tắt cảnh báo Quá tải?',
    message: enabled
      ? `Trang khách hàng sẽ hiện ngay thông báo quán đang đông (dự kiến chờ ~${mins} phút).`
      : 'Gỡ bỏ cảnh báo quá tải và hiển thị trạng thái bình thường cho khách?',
    confirmText: enabled ? 'Bật quá tải' : 'Tắt quá tải',
    danger: enabled,
  });
  if (!ok) return;
  saveShopStatus(
    { is_overloaded: enabled, overload_minutes: mins },
    enabled ? 'Đã bật cảnh báo quá tải.' : 'Đã tắt cảnh báo quá tải.',
  );
});

byId('pauseForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!shopStatus) return;
  const paused = !shopStatus.is_paused;
  const ok = await confirmAction({
    title: paused ? 'Tạm ngưng nhận đơn?' : 'Mở nhận đơn trở lại?',
    message: paused
      ? 'Trang khách hàng sẽ khóa đặt đơn mới ngay lập tức cho đến khi bạn mở lại.'
      : 'Cho phép khách hàng đặt đơn trở lại ngay lập tức?',
    confirmText: paused ? 'Tạm ngưng' : 'Mở nhận đơn',
    danger: paused,
  });
  if (!ok) return;
  saveShopStatus(
    { is_paused: paused, pause_message: pauseMessage.value.trim() },
    paused ? 'Đã tạm ngưng nhận đơn.' : 'Đã mở nhận đơn trở lại.',
  );
});

function renderNotifications() {
  soundButton.setAttribute('aria-pressed', String(notificationsEnabled));
  soundButton.querySelector('.topbar-label').textContent = `Thông báo: ${notificationsEnabled ? 'BẬT' : 'TẮT'}`;
}

function playAlarm() {
  if (notificationsEnabled) playTingTing();
}

soundButton.addEventListener('click', () => {
  notificationsEnabled = !notificationsEnabled;
  localStorage.setItem(NOTIFICATION_KEY, notificationsEnabled ? 'on' : 'off');
  renderNotifications();
  if (notificationsEnabled) {
    playAlarm();
    if ('Notification' in window && Notification.permission === 'default') {
      try { Promise.resolve(Notification.requestPermission()).catch(() => {}); } catch {}
    }
  }
});
window.addEventListener('storage', (event) => {
  if (event.key !== NOTIFICATION_KEY) return;
  notificationsEnabled = event.newValue !== 'off';
  renderNotifications();
});
renderNotifications();

function notifyNewWork(current, orders) {
  const pending = orders.filter((order) => order.order_status === 'pending_confirm' ||
    (order.order_status === 'pending_payment' && order.customer_marked_paid));
  const latest = new Set(pending.map((order) => `${order.id}:${order.order_status}`));
  const newOrder = current.pending && pending.find((order) => !current.pending.has(`${order.id}:${order.order_status}`));
  current.pending = latest;
  if (!newOrder || !notificationsEnabled) return;
  playAlarm();
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
    const label = newOrder.order_status === 'pending_confirm' ? 'Đơn chờ bếp nhận' : 'Khách báo đã chuyển khoản';
    try {
      new Notification(label, { body: newOrder.order_code, tag: newOrder.order_code });
    } catch {
      // Some mobile browsers only support notifications from a service worker.
    }
  }
}

function renderAccount(user, isAdmin) {
  const name = user.full_name || user.username;
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toLocaleUpperCase('vi');
  const role = isAdmin ? 'Chủ quán (Admin)' : 'Nhân viên ca làm';
  accountButton.querySelector('.topbar-label').textContent = name;
  accountButton.title = name;
  for (const avatar of appScreen.querySelectorAll('.account-avatar')) avatar.textContent = initials;
  byId('accountName').textContent = name;
  byId('accountUsername').textContent = `@${user.username}`;
  byId('accountPhone').textContent = user.phone || 'Chưa có số điện thoại';
  for (const pill of [byId('sbRolePill'), byId('accountRole')]) {
    pill.textContent = role;
    pill.classList.toggle('is-admin', isAdmin);
  }
  const shopQuery = new URLSearchParams(location.search).get('shop');
  byId('portalStoreLink').href = shopQuery ? `/?shop=${encodeURIComponent(shopQuery)}` : '/';
}

accountButton.addEventListener('click', () => {
  accountButton.setAttribute('aria-expanded', 'true');
  accountMenu.showModal();
});
accountMenu.addEventListener('close', () => accountButton.setAttribute('aria-expanded', 'false'));
moreMenu.addEventListener('close', () => mobileNav.querySelector('[data-more]')?.setAttribute('aria-expanded', 'false'));
for (const dialog of signedInDialogs) {
  dialog.querySelector('[data-close-dialog]').addEventListener('click', () => dialog.close());
}
appScreen.addEventListener('click', (event) => {
  const dialog = event.target;
  if (!(dialog instanceof HTMLDialogElement) || !dialog.open) return;
  const bounds = dialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
});
onDeviceModeChange((mode) => {
  if (mode === 'desktop' && moreMenu.open) moreMenu.close();
});

function mountNavigation(mobileLabels, switchSection, signal) {
  mobileNav.innerHTML = '';
  moreNav.innerHTML = '';
  for (const button of sidebarNav.querySelectorAll('[data-sec]')) {
    const section = button.dataset.sec;
    const icon = button.querySelector('svg');
    icon.setAttribute('aria-hidden', 'true');
    const mobileLabel = mobileLabels[section];
    const item = document.createElement('button');
    item.type = 'button';
    item.dataset.sec = section;
    item.className = mobileLabel ? 'mobile-nav-item' : 'portal-menu-item';
    item.innerHTML = mobileLabel
      ? `<span class="mobile-nav-icon">${icon.outerHTML}<span class="mobile-nav-badge hidden"></span></span><span>${escapeHtml(mobileLabel)}</span>`
      : `${icon.outerHTML}<span>${escapeHtml(button.querySelector('.sb-item-left span').textContent)}</span>`;
    (mobileLabel ? mobileNav : moreNav).append(item);
  }
  if (moreNav.childElementCount) {
    mobileNav.insertAdjacentHTML('beforeend', `<button class="mobile-nav-item" type="button" data-more aria-haspopup="dialog" aria-controls="mobileMoreMenu" aria-expanded="false">
      <span class="mobile-nav-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg></span><span>Thêm</span>
    </button>`);
  }
  for (const nav of [sidebarNav, mobileNav, moreNav]) {
    nav.addEventListener('click', (event) => {
      const item = event.target.closest('button');
      if (!item) return;
      if (item.hasAttribute('data-more')) {
        item.setAttribute('aria-expanded', 'true');
        moreMenu.showModal();
        return;
      }
      if (moreMenu.open) moreMenu.close();
      switchSection(item.dataset.sec);
      window.scrollTo(0, 0);
    }, { signal });
  }
}

function selectSection(section, title) {
  for (const nav of [sidebarNav, mobileNav, moreNav]) {
    for (const button of nav.querySelectorAll('button')) {
      const active = button.dataset.sec === section ||
        (button.hasAttribute('data-more') && !!moreNav.querySelector(`[data-sec="${section}"]`));
      button.classList.toggle('active', active);
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
  }
  setPageTitle(title);
}

function setNavBadge(section, count, desktopLabel = count) {
  const badge = sidebarNav.querySelector(`[data-sec="${section}"] .badge`);
  const mobileBadge = mobileNav.querySelector(`[data-sec="${section}"] .mobile-nav-badge`);
  if (badge) {
    badge.textContent = desktopLabel;
    badge.classList.toggle('hidden', !count);
  }
  if (mobileBadge) {
    mobileBadge.textContent = count > 99 ? '99+' : String(count);
    mobileBadge.classList.toggle('hidden', !count);
  }
}

// Coalesce SSE bursts and polling for each resource, and leave unchanged cards in the DOM.
function createResourceRefresh(url, render, signal, onRead) {
  let inFlight;
  let repeat = false;
  let snapshot;
  return function refresh() {
    if (signal.aborted) return Promise.resolve();
    if (inFlight) {
      repeat = true;
      return inFlight;
    }
    inFlight = (async () => {
      do {
        repeat = false;
        const data = await apiFetch(url, { signal }, ROLE_KEY);
        if (signal.aborted || repeat) continue;
        onRead?.(data);
        const next = JSON.stringify(data);
        if (next !== snapshot) {
          render(data);
          snapshot = next;
        }
      } while (repeat && !signal.aborted);
    })().finally(() => { inFlight = null; });
    return inFlight;
  };
}

function unmountActive() {
  const current = session;
  session = null;
  current?.module?.unmount();
  current?.controller.abort();
  for (const dialog of signedInDialogs) dialog.close();
  mountEl.replaceChildren();
  sidebarNav.replaceChildren();
  mobileNav.replaceChildren();
  moreNav.replaceChildren();
  overloadButton.disabled = pauseButton.disabled = false;
  renderShopStatus(null);
}

function showLogin(message = '') {
  unmountActive();
  loginScreen.classList.remove('hidden');
  appScreen.classList.add('hidden');
  loginError.textContent = message;
  document.title = `Đăng nhập nội bộ · ${getBrandName()}`;
}

function handleSessionExpired() {
  clearAuthSession();
  showLogin('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
}

async function enterPortal(user) {
  unmountActive();
  const current = { isAdmin: user.role === 'admin', controller: new AbortController() };
  const { signal } = current.controller;
  session = current;
  loginScreen.classList.add('hidden');
  appScreen.classList.remove('hidden');
  renderAccount(user, current.isAdmin);
  setConnection();
  setPageTitle(getBrandName());

  if (location.pathname !== '/staff') history.replaceState(null, '', `/staff${location.search}`);

  current.handleBackgroundError = (error) => {
    if (signal.aborted) return;
    if (error.status === 401) handleSessionExpired();
    else {
      current.fetchFailed = true;
      setConnection();
    }
  };
  try {
    const mod = current.isAdmin ? await import('/js/admin.js?v=23') : await import('/js/staff-daily.js?v=15');
    if (signal.aborted) return;
    current.module = mod;
    await mod.mount(mountEl, {
      user,
      roleKey: ROLE_KEY,
      sidebarNav,
      signal,
      mountNavigation: (labels, switchSection) => mountNavigation(labels, switchSection, signal),
      selectSection,
      setNavBadge,
      createRefresh: (url, apply, onRead) => createResourceRefresh(url, apply, signal, onRead),
      onShopRefresh: (refresh) => { current.refreshShop = refresh; },
      setShopStatus: (shop) => { if (!current.savingShop) renderShopStatus(shop); },
      setRealtime: (online) => { current.realtime = online; setConnection(); },
      reportSync: () => { current.fetchFailed = false; setConnection(); },
      playAlarm,
      notifyNewWork: (orders) => notifyNewWork(current, orders),
      onBackgroundError: current.handleBackgroundError,
      onAuthExpired: handleSessionExpired,
    });
  } catch (error) {
    if (!signal.aborted) showToast(error.message || 'Không tải được không gian làm việc.', 'error');
  }
}

document.querySelectorAll('[data-demo-user]').forEach((btn) => {
  btn.addEventListener('click', () => {
    byId('portalUsername').value = btn.dataset.demoUser;
    byId('portalPassword').value = btn.dataset.demoPass;
    loginError.textContent = '';
  });
});

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = new FormData(loginForm);
  const username = String(form.get('username') || '').trim();
  const password = String(form.get('password') || '');
  const submitBtn = loginForm.querySelector('button[type="submit"]');
  if (submitBtn.disabled) return;
  loginError.textContent = '';
  submitBtn.disabled = true;
  try {
    const data = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password, shopSlug: SHOP_SLUG }),
    });
    setAuthSession(ROLE_KEY, data.token, data.user);
    loginForm.reset();
    await enterPortal(data.user);
  } catch (error) {
    loginError.textContent = error.message || 'Đăng nhập thất bại.';
  } finally {
    submitBtn.disabled = false;
  }
});

byId('portalLogoutBtn').addEventListener('click', () => {
  fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
  clearAuthSession();
  showLogin();
  byId('portalUsername').focus();
  showToast('Đã đăng xuất.');
});

async function restoreSession() {
  if (!getAuthToken(ROLE_KEY)) return;
  const submitBtn = loginForm.querySelector('button[type="submit"]');
  submitBtn.disabled = true;
  try {
    const { user } = await apiFetch('/api/auth/me', {}, ROLE_KEY);
    if (user?.role) await enterPortal(user);
    else handleSessionExpired();
  } catch (error) {
    if (error.status === 401) handleSessionExpired();
    else showLogin('Không thể kết nối. Vui lòng đăng nhập lại.');
  } finally {
    submitBtn.disabled = false;
  }
}

restoreSession();
