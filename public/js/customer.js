import {
  apiFetch,
  confirmAction,
  createAutoRefresher,
  escapeHtml,
  formatVnd,
  formatTime,
  renderOrderStatusBadge,
  renderPaymentStatusBadge,
  renderOrderItemDetails,
  SHIPPING_ZONE_LABELS,
  showToast,
} from './common.js?v=12';

const params = new URLSearchParams(window.location.search);
const SHOP_SLUG = params.get('shop') || 'quan-nha-meo';
const URL_SOURCE = params.get('src') || (params.get('fb_name') || params.get('psid') ? 'fb' : 'web');
const URL_FB_NAME = params.get('fb_name') || '';
const URL_FB_PSID = (params.get('psid') || '').trim();
if (URL_FB_PSID) {
  try { localStorage.setItem('qnm_fb_psid', URL_FB_PSID); } catch {}
}
function getSavedFbPsid() {
  try { return URL_FB_PSID || localStorage.getItem('qnm_fb_psid') || ''; } catch { return URL_FB_PSID || ''; }
}
const HERO_PNG = '/images/hero-banner.png';
const DEFAULT_PHONE = '0900123456';
const storefront = document.getElementById('storefrontContent');
const heroPhoto = document.getElementById('heroPhoto');
const menuContainer = document.getElementById('menuContainer');
const menuControls = document.getElementById('menuControls');
const categoryTabs = document.getElementById('categoryTabs');
const searchInput = document.getElementById('searchInput');
const clearSearchButton = document.getElementById('btnClearSearch');
const shopNoticeDialog = document.getElementById('shopNoticeDialog');
let dialogOpener = null;
let lastAnnouncedStatusKey = '';

const state = {
  shop: null,
  shopNotice: null,
  categories: [],
  items: [],
  toppings: [],
  shiftStatus: null,
  selectedCategory: 'all',
  search: '',
  cart: [],
  placingOrder: false,
  modalItem: null,
  modalQty: 1,
  modalSpicy: 1,
  modalSeparateBroth: true,
  modalSugar: '100%',
  modalIce: 'Bình thường',
  modalToppingIds: new Set(),
  fulfillmentType: 'delivery',
  paymentMethod: 'vietqr',
  trust: null,
  activeTrackCode: '',
  trackEventSource: null,
};

const BEST_SELLERS = [
  'Mỳ cay thập cẩm',
  'Mỳ cay hải sản',
  'Mỳ cay bò',
  'Combo chiên 4 món',
  'Trà đào cam sả',
  'Trà sữa TCĐĐ',
  'Matcha latte',
  'Kimchi handmade',
];
const CATEGORY_TAB_NAMES = {
  'my-cay': 'Mỳ cay',
  'dac-biet': 'Đặc biệt',
};

function searchKey(text) {
  return String(text ?? '').toLocaleLowerCase('vi-VN').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function safeImageUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(value, window.location.href);
    return ['http:', 'https:'].includes(url.protocol) ? value.trim() : '';
  } catch {
    return '';
  }
}

function photoSource(value) {
  return safeImageUrl(value) || heroPhoto.getAttribute('src') || HERO_PNG;
}

function foodPhoto(value, className = '') {
  return `<img ${className ? `class="${className}" ` : ''}src="${escapeHtml(photoSource(value))}" alt="" loading="lazy" decoding="async" data-food-photo />`;
}

function recoverFoodPhoto(img) {
  const src = img.getAttribute('src');
  if (!src) return;
  if (!img.dataset.triedFormat && /^\/images\/[\w-]+\.(png|jpg)$/i.test(src)) {
    img.dataset.triedFormat = 'true';
    img.src = src.replace(/\.(png|jpg)$/i, (ext) => ext.toLowerCase() === '.png' ? '.jpg' : '.png');
  } else if (img !== heroPhoto && !img.dataset.triedHero) {
    const fallback = photoSource();
    img.dataset.triedHero = 'true';
    if (src !== fallback) {
      delete img.dataset.triedFormat;
      img.src = fallback;
    }
  }
}

function getPhoneNumber(value) {
  return String(value ?? '').replace(/[^0-9]/g, '').slice(0, 15);
}

function getHotline() {
  const digits = getPhoneNumber(state.shop?.phone) || DEFAULT_PHONE;
  return { digits, label: digits === DEFAULT_PHONE ? '0900 123 456' : digits };
}

function getSavedProfile() {
  try {
    return JSON.parse(localStorage.getItem('qnm_customer_profile')) || {};
  } catch {
    return {};
  }
}

function saveProfile(profile) {
  try {
    localStorage.setItem('qnm_customer_profile', JSON.stringify(profile));
  } catch {
    // Checkout can complete when browser storage is unavailable.
  }
}

function isOrderFinished(order) {
  if (!order) return false;
  return ['completed', 'cancelled', 'boom'].includes(order.order_status);
}

async function syncActiveOrdersByPhone(phoneOverride = null) {
  const rawPhone = phoneOverride !== null ? phoneOverride : (state.activeTrackPhone || getSavedProfile().phone || '');
  const phone = getPhoneNumber(rawPhone);
  if (phone.length < 9) {
    state.activePhoneOrders = [];
    renderRecentOrderCount();
    renderRecentOrderChips();
    return [];
  }
  try {
    const res = await apiFetch(`/api/public/orders-by-phone?shop=${encodeURIComponent(SHOP_SLUG)}&phone=${encodeURIComponent(phone)}`);
    state.activeTrackPhone = phone;
    state.activePhoneOrders = Array.isArray(res.orders) ? res.orders.filter((x) => x?.order && !isOrderFinished(x.order)) : [];
  } catch {
    // Keep current list if offline
  }
  renderRecentOrderCount();
  renderRecentOrderChips();
  return state.activePhoneOrders;
}

function renderRecentOrderCount() {
  const count = (state.activePhoneOrders || []).length;
  const targets = [document.getElementById('recentOrderCount'), ...document.querySelectorAll('[data-order-count]')].filter(Boolean);
  for (const badge of targets) {
    badge.textContent = count;
    badge.classList.toggle('hidden', count === 0);
  }
}

function openModal(id) {
  const dialog = document.getElementById(id);
  const activeDialog = document.querySelector('.store-backdrop.open');
  if (dialog === activeDialog) return;
  if (activeDialog) closeModal(activeDialog.id);
  dialogOpener = document.activeElement;
  dialog.querySelector('.store-sheet-scroll').scrollTop = 0;
  dialog.classList.add('open');
  document.body.classList.add('modal-visible');
  storefront.inert = true;
  dialog.querySelector('[data-close]').focus({ preventScroll: true });
}

function closeModal(id) {
  const dialog = document.getElementById(id);
  if (!dialog.classList.contains('open')) return;
  if (id === 'trackModal') stopOrderTracking();
  dialog.classList.remove('open');
  document.body.classList.remove('modal-visible');
  storefront.inert = false;
  if (dialogOpener?.isConnected && dialogOpener.getClientRects().length) {
    dialogOpener.focus({ preventScroll: true });
  } else {
    document.getElementById('btnOpenTrack').focus({ preventScroll: true });
  }
  dialogOpener = null;
}

let loadShopInFlight = null;
async function loadShop(silent = false) {
  if (loadShopInFlight) return loadShopInFlight;
  loadShopInFlight = (async () => {
    const data = await apiFetch(`/api/public/shop?shop=${encodeURIComponent(SHOP_SLUG)}`);
    const prevAvail = new Map(state.items.map((i) => [Number(i.id), Boolean(i.is_available)]));
    state.shop = data.shop;
    state.categories = data.categories;
    state.items = data.items;
    state.toppings = data.toppings;
    state.shiftStatus = data.shiftStatus;

    renderHeader();
    renderShopNotice();
    renderCategories();
    renderMenu();
    if (document.getElementById('checkoutModal').classList.contains('open')) {
      updateCheckoutTotalsAndPaymentRules();
    }

    if (silent && state.modalItem && document.getElementById('itemModal').classList.contains('open')) {
      const freshModal = state.items.find((i) => Number(i.id) === Number(state.modalItem.id));
      if (!freshModal || !freshModal.is_available) {
        closeModal('itemModal');
        showToast(`Món "${state.modalItem.name}" vừa tạm hết hàng!`, 'error');
      } else {
        state.modalItem = freshModal;
        renderItemModalBody();
      }
    }

    if (silent && state.cart.length > 0) {
      for (const entry of state.cart) {
        const fresh = state.items.find((i) => Number(i.id) === Number(entry.itemId));
        if (fresh && !fresh.is_available && prevAvail.get(Number(entry.itemId)) !== false) {
          showToast(`Lưu ý: "${fresh.name}" trong giỏ hàng vừa tạm hết!`, 'error');
        }
      }
    }
  })().finally(() => {
    loadShopInFlight = null;
  });
  return loadShopInFlight;
}

function connectPublicRealtime() {
  const es = new EventSource(`/api/public/stream?shop=${encodeURIComponent(SHOP_SLUG)}`);
  const refresh = () => {
    // An ongoing request may have read the shop before this event.
    const pending = loadShopInFlight?.catch(() => {}) || Promise.resolve();
    pending.then(() => loadShop(true)).catch(() => {});
  };
  es.addEventListener('connected', refresh);
  es.addEventListener('menu_updated', refresh);
  es.addEventListener('shop_updated', refresh);
  es.addEventListener('order_updated', () => syncActiveOrdersByPhone().catch(() => {}));
  createAutoRefresher(() => Promise.all([loadShop(true), syncActiveOrdersByPhone()]), 20000);
}

function renderHeader() {
  const { shop, shiftStatus } = state;
  document.title = `${shop.name} · Đặt món trực tiếp`;
  document.getElementById('shopNameTop').textContent = shop.name;
  document.getElementById('heroShopName').textContent = shop.name;
  document.getElementById('heroTagline').textContent = shop.tagline;
  document.getElementById('heroAddress').textContent = shop.address;
  const hotline = getHotline();
  const phone = document.getElementById('heroPhone');
  phone.href = `tel:${hotline.digits}`;
  phone.lastElementChild.textContent = hotline.label;
  const freeship = document.getElementById('heroFreeShip');
  freeship.title = shop.free_ship_zones_note || '';
  if (shop.free_ship_zones_note) {
    const span = freeship.querySelector('span');
    if (span) span.textContent = shop.free_ship_zones_note;
    const highlightFreeShip = document.getElementById('highlightFreeShip');
    if (highlightFreeShip) highlightFreeShip.textContent = shop.free_ship_zones_note;
  }
  const hoursText = `${shop.morning_open || '09:30'}–${shop.morning_close || '14:00'} & ${shop.evening_open || '16:30'}–${shop.evening_close || '21:30'}`;
  const highlightHours = document.getElementById('highlightHours');
  if (highlightHours) highlightHours.textContent = hoursText;
  const footerName = document.getElementById('footerShopName');
  if (footerName) footerName.textContent = shop.name;
  const footerMeta = document.getElementById('footerShopMeta');
  if (footerMeta) footerMeta.textContent = `${shop.address} · Hotline ${hotline.label} · Mở cửa ${hoursText}`;
  document.querySelector('#shippingZone option[value="other"]').textContent =
    `Khu vực xa hơn (+${formatVnd(shop.default_ship_fee || 15000)} phí ship)`;

  const strip = document.getElementById('shiftStrip');
  const compactShift = {
    midday_break: 'Nghỉ trưa · Nhận đặt trước',
    paused: 'Tạm ngưng nhận đơn',
    closed_temp: 'Nghỉ bán tạm thời',
    closed: 'Ngoài giờ mở cửa',
  };
  strip.dataset.shift = shiftStatus.isOpen ? 'open' : 'closed';
  strip.lastElementChild.textContent = shiftStatus.isOpen ? 'Đang mở cửa' : compactShift[shiftStatus.code] || shiftStatus.label;
  strip.title = [shiftStatus.label, shiftStatus.nextShiftText].filter(Boolean).join(' · ');

  const alerts = [];
  if (URL_SOURCE === 'fb' || URL_FB_NAME) {
    alerts.push(`<div class="alert alert-info mb-2">💬 <div>Bạn đang đặt từ <strong>Fanpage Facebook</strong>${URL_FB_NAME ? ` (${escapeHtml(URL_FB_NAME)})` : ''}.</div></div>`);
  }
  document.getElementById('bannerAlerts').innerHTML = alerts.join('');
}

function getShopNotice(shop) {
  if (shop.is_closed_temp) {
    return {
      status: 'closed',
      icon: '🔴',
      title: 'Quán đang nghỉ bán tạm thời',
      message: shop.close_reason || 'Hẹn gặp lại bạn khi quán mở bán nhé!',
      canOrder: false,
    };
  }
  if (shop.is_paused) {
    return {
      status: 'paused',
      icon: '⏸️',
      title: 'Quán đang tạm ngưng nhận đơn',
      message: shop.pause_message || 'Bạn quay lại sau ít phút nhé!',
      canOrder: false,
    };
  }
  if (shop.is_overloaded) {
    return {
      status: 'busy',
      icon: '🔥',
      title: 'Quán đang đông khách',
      message: `Thời gian chờ dự kiến khoảng ${shop.overload_minutes} phút. Bạn vẫn có thể đặt món trước nhé!`,
      canOrder: true,
    };
  }
  return null;
}

function isOrderingBlocked() {
  return state.shopNotice?.canOrder === false;
}

function renderPlaceOrderButton() {
  const button = document.getElementById('btnPlaceOrder');
  button.disabled = state.placingOrder || isOrderingBlocked();
  button.textContent = state.placingOrder ? 'Đang gửi đơn...' : 'Xác nhận đặt đơn';
}

function renderShopNotice() {
  const notice = getShopNotice(state.shop);
  state.shopNotice = notice;
  const key = notice ? JSON.stringify([notice.status, notice.message]) : '';
  if (key === lastAnnouncedStatusKey) return;
  lastAnnouncedStatusKey = key;

  const blocked = isOrderingBlocked();
  const banner = document.getElementById('shopStatusBanner');
  banner.classList.toggle('hidden', !notice);
  document.getElementById('heroMenuAction').textContent = blocked ? 'Xem thực đơn' : 'Đặt món ngay';
  document.getElementById('btnAddToCart').disabled = blocked;
  document.getElementById('btnBuyNowModal').disabled = blocked;
  renderPlaceOrderButton();

  const itemNotice = document.getElementById('itemOrderNotice');
  const checkoutNotice = document.getElementById('checkoutOrderNotice');
  itemNotice.classList.toggle('hidden', !blocked);
  checkoutNotice.classList.toggle('hidden', !notice);
  if (notice) {
    banner.dataset.status = checkoutNotice.dataset.status = notice.status;
    banner.querySelector('.store-status-icon').textContent = notice.icon;
    banner.querySelector('strong').textContent = notice.title;
    banner.querySelector('p').textContent = notice.message;
    checkoutNotice.textContent = `${notice.title}. ${notice.message}`;
    if (blocked) itemNotice.textContent = checkoutNotice.textContent;
  }
  if (document.getElementById('checkoutModal').classList.contains('open')) renderCheckoutModal();

  if (!notice) {
    shopNoticeDialog.close();
    return;
  }
  shopNoticeDialog.dataset.status = notice.status;
  shopNoticeDialog.querySelector('.store-status-icon').textContent = notice.icon;
  document.getElementById('shopNoticeTitle').textContent = notice.title;
  document.getElementById('shopNoticeMessage').textContent = notice.message;
  if (!shopNoticeDialog.open) shopNoticeDialog.showModal();
}

function renderCategories() {
  const categories = [{ id: 'all', name: 'Tất cả' }, ...state.categories];
  categoryTabs.innerHTML = categories.map((category) => {
    const id = String(category.id);
    const items = id === 'all' ? state.items : state.items.filter((item) => String(item.category_id) === id);
    const active = state.selectedCategory === id;
    const label = SHOP_SLUG === 'quan-nha-meo' ? CATEGORY_TAB_NAMES[category.slug] || category.name : category.name;
    return `<button type="button" class="tab-btn${active ? ' active' : ''}" aria-label="${escapeHtml(category.name)} · ${items.length} món" aria-pressed="${active}" data-cat="${escapeHtml(id)}">
      ${foodPhoto(id === 'all' ? '' : items.find((item) => item.image_url)?.image_url, 'store-cat-photo')}
      <span>${escapeHtml(label)}</span><span class="store-cat-count">${items.length}</span>
    </button>`;
  }).join('');
}

function getItemCartQty(itemId) {
  return state.cart
    .filter((entry) => Number(entry.itemId) === Number(itemId))
    .reduce((sum, entry) => sum + Number(entry.qty || 0), 0);
}

function syncCartBadges() {
  const qtyByItem = new Map();
  for (const entry of state.cart) {
    const id = String(entry.itemId);
    qtyByItem.set(id, (qtyByItem.get(id) || 0) + Number(entry.qty || 0));
  }
  menuContainer.querySelectorAll('.menu-card[data-item-id]').forEach((card) => {
    const qty = qtyByItem.get(String(card.dataset.itemId)) || 0;
    const photo = card.querySelector('.menu-photo');
    if (!photo) return;
    let pill = photo.querySelector('.store-cart-qty-pill');
    if (qty > 0) {
      if (!pill) {
        pill = document.createElement('span');
        pill.className = 'store-cart-qty-pill';
        photo.appendChild(pill);
      }
      pill.textContent = `×${qty}`;
    } else if (pill) {
      pill.remove();
    }
  });
}

function renderMenuCard(item, { featured = false, categoryName } = {}) {
  const name = escapeHtml(item.name);
  const soldOut = !item.is_available;
  const orderDisabled = isOrderingBlocked() ? 'disabled' : '';
  const isNew = searchKey(item.description).includes('mon moi');
  const inCartQty = getItemCartQty(item.id);
  let tag = '';
  if (soldOut) {
    tag = '';
  } else if (isNew) {
    tag = '<span class="store-photo-tag new">Mới</span>';
  } else if (featured) {
    tag = '<span class="store-photo-tag hot">Bán chạy</span>';
  } else if (item.option_type === 'noodle') {
    tag = '<span class="store-photo-tag">7 cấp cay</span>';
  }

  return `<article class="menu-card${soldOut ? ' sold-out' : ''}" data-item-id="${escapeHtml(item.id)}">
    <div class="menu-photo">
      ${foodPhoto(item.image_url)}
      ${tag}
      ${soldOut ? '<div class="store-soldout-overlay"><span>HẾT MÓN</span></div>' : ''}
      ${!soldOut && inCartQty > 0 ? `<span class="store-cart-qty-pill">×${inCartQty}</span>` : ''}
    </div>
    <div class="menu-card-info">
      <div class="menu-name" title="${name}">${name}</div>
      ${featured && categoryName ? `<span class="store-feature-category">${escapeHtml(categoryName)}</span>` : ''}
      ${featured ? '' : `<p class="menu-desc">${escapeHtml(item.description)}</p>`}
      <strong class="menu-price">${formatVnd(item.price)}</strong>
      ${
        soldOut
          ? '<div class="store-soldout-bar" aria-disabled="true">Tạm hết món</div>'
          : `<div class="store-card-actions">
              <button type="button" class="store-card-btn" data-card-add="${escapeHtml(item.id)}" ${orderDisabled}>＋ Giỏ hàng</button>
              <button type="button" class="store-card-btn buy-now" data-card-buy="${escapeHtml(item.id)}" ${orderDisabled}>Mua ngay</button>
            </div>`
      }
    </div>
  </article>`;
}

function renderBestSellers(categoryMap) {
  const byName = new Map(state.items.map((item) => [searchKey(item.name), item]));
  const items = BEST_SELLERS.map((name) => {
    const key = searchKey(name);
    return byName.get(key) || [...byName].find(([itemKey]) => itemKey.startsWith(`${key} `))?.[1];
  }).filter(Boolean);
  if (!items.length) return '';

  return `<section aria-labelledby="bestSellerTitle">
    <div class="store-section-head">
      <h2 class="store-title" id="bestSellerTitle">Món bán chạy nhất</h2>
      <div class="store-carousel-actions">
        <button type="button" class="store-icon-btn" data-carousel="-1" aria-label="Món nổi bật trước" aria-controls="bestSellerCarousel" disabled>←</button>
        <button type="button" class="store-icon-btn" data-carousel="1" aria-label="Món nổi bật tiếp theo" aria-controls="bestSellerCarousel">→</button>
      </div>
    </div>
    <div class="store-carousel" id="bestSellerCarousel">
      ${items.map((item) => renderMenuCard(item, { featured: true, categoryName: categoryMap.get(String(item.category_id))?.name })).join('')}
    </div>
  </section>`;
}

function updateCarouselControls() {
  const carousel = document.getElementById('bestSellerCarousel');
  if (!carousel) return;
  menuContainer.querySelector('[data-carousel="-1"]').disabled = carousel.scrollLeft < 2;
  menuContainer.querySelector('[data-carousel="1"]').disabled = carousel.scrollWidth - carousel.clientWidth - carousel.scrollLeft < 2;
}

function renderMenu() {
  if (!state.shop) return;
  const search = state.search.trim();
  const words = searchKey(search).split(' ').filter(Boolean);
  const allCategories = state.selectedCategory === 'all';
  const categoryMap = new Map(state.categories.map((category) => [String(category.id), category]));
  const filtered = state.items.filter((item) => {
    if (!allCategories && String(item.category_id) !== state.selectedCategory) return false;
    const haystack = searchKey(`${item.name} ${item.description ?? ''}`);
    return words.every((word) => haystack.includes(word));
  });

  const grouped = new Map();
  for (const item of filtered) {
    const id = String(item.category_id);
    if (!grouped.has(id)) grouped.set(id, []);
    grouped.get(id).push(item);
  }

  const groups = [...grouped].map(([categoryId, items]) => `<div class="store-menu-group">
    ${allCategories || search ? `<div class="store-group-head"><h3>${escapeHtml(categoryMap.get(categoryId)?.name || 'Món khác')}</h3><span class="store-group-count">${items.length} món</span></div>` : ''}
    <div class="menu-grid">${items.map((item) => renderMenuCard(item)).join('')}</div>
  </div>`).join('');
  const empty = search ? `Không tìm thấy món cho “${escapeHtml(search)}”.` : 'Chưa có món trong danh mục này.';
  const heading = search ? 'Kết quả tìm kiếm' : allCategories ? 'Thực đơn' : categoryMap.get(state.selectedCategory)?.name || 'Thực đơn';

  menuContainer.innerHTML = `${!search && allCategories ? renderBestSellers(categoryMap) : ''}
    <section class="store-menu-list" aria-labelledby="menuTitle">
      <div class="store-section-head">
        <h2 class="store-title" id="menuTitle">${escapeHtml(heading)}</h2>
        <span class="store-group-count" role="status">${filtered.length} món</span>
      </div>
      ${groups || `<p class="store-empty">${empty}</p>`}
    </section>`;
  document.getElementById('bestSellerCarousel')?.addEventListener('scroll', updateCarouselControls, { passive: true });
  updateCarouselControls();
}

function openItemModal(itemId) {
  const item = state.items.find((i) => i.id === Number(itemId));
  if (!item || !item.is_available) return;
  state.modalItem = item;
  state.modalQty = 1;
  state.modalSpicy = 1;
  state.modalSeparateBroth = true;
  state.modalSugar = '100%';
  state.modalIce = 'Bình thường';
  state.modalToppingIds = new Set();

  document.getElementById('modalItemName').textContent = item.name;
  document.getElementById('modalItemPrice').textContent = formatVnd(item.price);
  document.getElementById('modalItemDesc').textContent = item.description || '';
  const photo = document.getElementById('modalItemPhoto');
  delete photo.dataset.triedFormat;
  delete photo.dataset.triedHero;
  photo.src = photoSource(item.image_url);
  document.getElementById('modalItemNote').value = '';
  renderItemModalBody();
  openModal('itemModal');
}

function renderChoiceGroup(title, key, choices) {
  return `<fieldset class="store-fieldset">
    <legend class="store-field-label">${title}</legend>
    <div class="chip-grid">
      ${choices.map(({ value, label, selected, cssClass = '' }) => `<button type="button" class="choice-chip ${cssClass}${selected ? ' selected' : ''}" aria-pressed="${selected}" data-${key}="${escapeHtml(value)}">${escapeHtml(label ?? value)}</button>`).join('')}
    </div>
  </fieldset>`;
}

function renderItemModalBody() {
  const item = state.modalItem;
  const wrap = document.getElementById('modalItemOptions');
  let html = '';

  if (item.option_type === 'noodle') {
    html += renderChoiceGroup('🌶️ Cấp độ cay', 'spicy',
      Array.from({ length: 8 }, (_, level) => ({
        value: level,
        label: level === 0 ? '0 · Không cay' : `Cấp ${level}`,
        selected: state.modalSpicy === level,
        cssClass: `spice-option ${level === 0 ? 'zero' : level <= 2 ? 'mild' : 'hot'}`,
      }))
    );
    html += `<div class="field">
      <label class="broth-option">
        <span aria-hidden="true">🥣</span>
        <span>Đựng riêng nước dùng &amp; mì<small>Khuyên dùng để mì giữ độ dai</small></span>
        <input type="checkbox" id="chkSeparateBroth" ${state.modalSeparateBroth ? 'checked' : ''} />
      </label>
    </div>`;
  } else if (item.option_type === 'drink') {
    html += renderChoiceGroup('🍬 Mức đường', 'sugar', ['100%', '70%', '50%', '30%']
      .map((value) => ({ value, selected: state.modalSugar === value })));
    html += renderChoiceGroup('🧊 Mức đá', 'ice', ['Bình thường', 'Ít đá', 'Riêng đá', 'Không đá']
      .map((value) => ({ value, selected: state.modalIce === value })));

    const toppings = state.toppings.filter((t) => t.is_available);
    if (toppings.length > 0) {
      html += renderChoiceGroup('🧋 Thêm topping <span class="muted">(tùy chọn)</span>', 'topping',
        toppings.map((topping) => ({
          value: topping.id,
          label: `${topping.name} +${formatVnd(topping.price)}`,
          selected: state.modalToppingIds.has(topping.id),
        })));
    }
  }

  wrap.innerHTML = html;
  updateModalPrice();
}

function updateModalPrice() {
  const item = state.modalItem;
  if (!item) return;
  let topSum = 0;
  for (const tid of state.modalToppingIds) {
    const t = state.toppings.find((x) => x.id === tid);
    if (t) topSum += t.price;
  }
  const total = (item.price + topSum) * state.modalQty;
  document.getElementById('modalQtyVal').textContent = String(state.modalQty);
  document.getElementById('modalQtyMinus').disabled = state.modalQty === 1;
  document.getElementById('modalQtyPlus').disabled = state.modalQty === 20;
  document.getElementById('btnAddToCart').textContent = '＋ Thêm giỏ';
  document.getElementById('btnBuyNowModal').textContent = `Mua ngay · ${formatVnd(total)}`;
}

function openCheckoutFlow() {
  const saved = getSavedProfile();
  if (saved.phone && !document.getElementById('custPhone').value) document.getElementById('custPhone').value = saved.phone;
  if (saved.name && !document.getElementById('custName').value) document.getElementById('custName').value = saved.name;
  if ((URL_FB_NAME || saved.fbName) && !document.getElementById('custFbName').value) {
    document.getElementById('custFbName').value = URL_FB_NAME || saved.fbName;
  }
  if (saved.address && !document.getElementById('custAddress').value) document.getElementById('custAddress').value = saved.address;
  if (saved.shippingZone) document.getElementById('shippingZone').value = saved.shippingZone;
  renderCheckoutModal();
  openModal('checkoutModal');
  if (document.getElementById('custPhone').value) {
    checkTrustForPhone(document.getElementById('custPhone').value);
  }
}

function addModalItemToCart(buyNow = false) {
  if (isOrderingBlocked()) return showToast(state.shopNotice.title, 'error');
  const item = state.modalItem;
  if (!item) return;
  const chosenToppings = state.toppings.filter((t) => state.modalToppingIds.has(t.id));
  const unitPrice = item.price + chosenToppings.reduce((s, t) => s + t.price, 0);

  state.cart.push({
    itemId: item.id,
    name: item.name,
    imageUrl: item.image_url,
    optionType: item.option_type,
    qty: state.modalQty,
    spicyLevel: item.option_type === 'noodle' ? state.modalSpicy : null,
    separateBroth: item.option_type === 'noodle' ? state.modalSeparateBroth : false,
    sugarLevel: item.option_type === 'drink' ? state.modalSugar : '',
    iceLevel: item.option_type === 'drink' ? state.modalIce : '',
    toppingIds: chosenToppings.map((t) => t.id),
    toppings: chosenToppings,
    itemNote: document.getElementById('modalItemNote').value.trim(),
    unitPrice,
  });

  closeModal('itemModal');
  renderCartBar();
  if (buyNow) {
    openCheckoutFlow();
  } else {
    showToast(`Đã thêm ${state.modalQty}x ${item.name}`, 'success');
  }
}

function quickBuyItem(itemId) {
  if (isOrderingBlocked()) return showToast(state.shopNotice.title, 'error');
  const item = state.items.find((i) => i.id === Number(itemId));
  if (!item || !item.is_available) return;
  // Mỳ cay & Đồ uống cần chọn cấp độ cay / đường-đá -> mở modal tùy chọn nhanh
  if (item.option_type === 'noodle' || item.option_type === 'drink') {
    openItemModal(item.id);
    return;
  }
  // Đồ ăn vặt / Đặc biệt -> thêm thẳng vào giỏ & mở màn hình Thanh toán ngay!
  state.cart.push({
    itemId: item.id,
    name: item.name,
    imageUrl: item.image_url,
    optionType: item.option_type,
    qty: 1,
    spicyLevel: null,
    separateBroth: false,
    sugarLevel: '',
    iceLevel: '',
    toppingIds: [],
    toppings: [],
    itemNote: '',
    unitPrice: item.price,
  });
  renderCartBar();
  openCheckoutFlow();
}

function getCartSubtotal() {
  return state.cart.reduce((s, c) => s + c.unitPrice * c.qty, 0);
}

function getShipFee() {
  if (!state.shop) return 0;
  if (state.fulfillmentType === 'pickup') return 0;
  const zone = document.getElementById('shippingZone').value;
  return zone === 'other' ? Number(state.shop.default_ship_fee || 15000) : 0;
}

function renderCartBar() {
  const bar = document.getElementById('cartBar');
  const count = state.cart.reduce((s, c) => s + c.qty, 0);
  bar.classList.toggle('hidden', count === 0);
  document.body.classList.toggle('cart-visible', count !== 0);
  document.getElementById('cartBarCount').textContent = `${count} món`;
  document.getElementById('cartBarTotal').textContent = formatVnd(getCartSubtotal());
  syncCartBadges();
}

function renderCheckoutModal() {
  const listEl = document.getElementById('cartItemsList');
  if (state.cart.length === 0) {
    listEl.innerHTML = `<div class="alert alert-warning">Giỏ hàng đang trống.</div>`;
  } else {
    listEl.innerHTML = state.cart
      .map(
        (c, idx) => `
      <div class="store-cart-item">
        ${foodPhoto(c.imageUrl)}
        <div class="store-cart-item-info">
          <strong>${escapeHtml(c.name)}</strong>
          <div class="store-item-details">${renderOrderItemDetails(c)}</div>
        </div>
        <div class="store-cart-item-price">
          <strong>${formatVnd(c.unitPrice * c.qty)}</strong>
          <div class="qty-box" role="group" aria-label="Số lượng ${escapeHtml(c.name)}">
            <button type="button" class="qty-btn" data-cart-dec="${idx}" aria-label="Giảm số lượng">−</button>
            <span class="fw-800">${c.qty}</span>
            <button type="button" class="qty-btn" data-cart-inc="${idx}" aria-label="Tăng số lượng" ${c.qty >= 50 || isOrderingBlocked() ? 'disabled' : ''}>+</button>
          </div>
        </div>
      </div>`
      )
      .join('');
  }
  updateCheckoutTotalsAndPaymentRules();
}

function updateCheckoutTotalsAndPaymentRules() {
  const subtotal = getCartSubtotal();
  const shipFee = getShipFee();
  const total = subtotal + shipFee;

  document.getElementById('sumSubtotal').textContent = formatVnd(subtotal);
  document.getElementById('sumShipFee').textContent = shipFee === 0 && state.fulfillmentType === 'delivery' ? 'Freeship · 0đ' : formatVnd(shipFee);
  document.getElementById('sumTotal').textContent = formatVnd(total);

  const zone = document.getElementById('shippingZone').value;
  const maxCod = Number(state.shop?.cod_max_amount || 150000);
  const trust = state.trust;

  let codAllowed = false;
  let codReason = `Dành cho khách quen (≥1 đơn thành công), trong vùng freeship, đơn ≤ ${formatVnd(maxCod)}`;

  if (trust) {
    if (trust.isBlacklisted) {
      codAllowed = false;
      codReason = 'Tài khoản SĐT này bắt buộc chuyển khoản trước 100% qua VietQR.';
    } else if (!trust.codAllowedByHistory) {
      codAllowed = false;
      codReason = 'Khách đặt lần đầu cần chuyển khoản trước VietQR. Từ đơn thứ 2 sẽ mở khóa COD!';
    } else if (state.fulfillmentType === 'delivery' && zone === 'other') {
      codAllowed = false;
      codReason = 'Giao ngoài vùng freeship cần chuyển khoản trước qua VietQR.';
    } else if (total > maxCod) {
      codAllowed = false;
      codReason = `Đơn trên ${formatVnd(maxCod)} cần chuyển khoản trước qua VietQR để bếp yên tâm chế biến.`;
    } else {
      codAllowed = true;
      codReason = `✨ Khách quen (${trust.successfulOrders} đơn thành công) — Được mở khóa thanh toán khi nhận hàng!`;
    }
  }

  const optCod = document.getElementById('optCod');
  const optQr = document.getElementById('optVietQr');
  document.getElementById('codReasonText').textContent = codReason;

  if (!codAllowed) state.paymentMethod = 'vietqr';
  optCod.classList.toggle('disabled', !codAllowed);
  optCod.setAttribute('aria-disabled', String(!codAllowed));
  setPressed(optQr, state.paymentMethod === 'vietqr');
  setPressed(optCod, state.paymentMethod === 'cod');
}

let trustTimer = null;
let trustRequest = 0;
async function checkTrustForPhone(phone) {
  const request = ++trustRequest;
  const clean = getPhoneNumber(phone);
  const box = document.getElementById('trustStatusBox');
  if (clean.length < 9) {
    return;
  }
  box.innerHTML = '<span class="badge badge-muted store-trust-badge">Đang kiểm tra số điện thoại…</span>';
  try {
    const data = await apiFetch(`/api/public/trust?phone=${encodeURIComponent(clean)}&shop=${encodeURIComponent(SHOP_SLUG)}`);
    if (request !== trustRequest) return;
    state.trust = data;
    if (data.customerName && !document.getElementById('custName').value.trim()) {
      document.getElementById('custName').value = data.customerName;
    }
    if (data.lastAddress && !document.getElementById('custAddress').value.trim()) {
      document.getElementById('custAddress').value = data.lastAddress;
    }
    if (data.isBlacklisted) {
      box.innerHTML = '<span class="badge badge-danger store-trust-badge">🛡️ Số điện thoại cần thanh toán trước</span>';
    } else if (data.codAllowedByHistory) {
      box.innerHTML = `<span class="badge badge-success store-trust-badge">⭐ Khách quen · ${escapeHtml(data.successfulOrders)} đơn thành công</span>`;
    } else {
      box.innerHTML = '<span class="badge badge-info store-trust-badge">👋 Khách mới · Thanh toán trước qua VietQR</span>';
    }
  } catch {
    if (request !== trustRequest) return;
    state.trust = null;
    box.innerHTML = '<span class="badge badge-warning store-trust-badge">Chưa kiểm tra được số điện thoại</span>';
  }
  updateCheckoutTotalsAndPaymentRules();
}

async function placeOrder() {
  if (state.placingOrder) return;
  if (isOrderingBlocked()) return showToast(state.shopNotice.title, 'error');
  if (state.cart.length === 0) return showToast('Giỏ hàng đang trống', 'error');
  const submittedItems = [...state.cart];
  const customerPhone = document.getElementById('custPhone').value.trim();
  const customerName = document.getElementById('custName').value.trim();
  const fbName = document.getElementById('custFbName').value.trim();
  const shippingZone = document.getElementById('shippingZone').value;
  const address = document.getElementById('custAddress').value.trim();
  const pickupTime = document.getElementById('pickupTime').value;
  const note = document.getElementById('orderNote').value.trim();

  state.placingOrder = true;
  renderPlaceOrderButton();
  try {
    const res = await apiFetch('/api/public/orders', {
      method: 'POST',
      body: JSON.stringify({
        shopSlug: SHOP_SLUG,
        customerName,
        customerPhone,
        fbName,
        fbPsid: getSavedFbPsid(),
        source: URL_SOURCE,
        fulfillmentType: state.fulfillmentType,
        shippingZone,
        address,
        pickupTime,
        note,
        paymentMethod: state.paymentMethod,
        items: submittedItems.map((c) => ({
          itemId: c.itemId,
          qty: c.qty,
          spicyLevel: c.spicyLevel,
          separateBroth: c.separateBroth,
          sugarLevel: c.sugarLevel,
          iceLevel: c.iceLevel,
          toppingIds: c.toppingIds,
          itemNote: c.itemNote,
        })),
      }),
    });

    saveProfile({ phone: customerPhone, name: customerName, fbName, address, shippingZone });
    state.activeTrackPhone = getPhoneNumber(customerPhone);
    state.activePhoneOrders = [
      { order: res.order, vietqrUrl: res.vietqrUrl, bankInfo: res.bankInfo },
      ...(state.activePhoneOrders || []).filter((x) => x.order?.order_code !== res.order.order_code),
    ];
    renderRecentOrderCount();
    state.cart = state.cart.filter((item) => !submittedItems.includes(item));
    renderCartBar();
    closeModal('checkoutModal');
    showToast('Đặt đơn thành công!', 'success');
    openOrderTracker(res.order.order_code, res);
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    state.placingOrder = false;
    renderPlaceOrderButton();
  }
}

let trackPollTimer = null;
function closeTrackStream() {
  if (state.trackEventSource) {
    state.trackEventSource.close();
    state.trackEventSource = null;
  }
  if (trackPollTimer) {
    clearInterval(trackPollTimer);
    trackPollTimer = null;
  }
}

let trackRequest = 0;
function stopOrderTracking() {
  trackRequest++;
  closeTrackStream();
}

async function openOrderTracker(code, preloaded = null) {
  const request = ++trackRequest;
  closeTrackStream();
  state.activeTrackCode = code;
  renderRecentOrderChips();
  openModal('trackModal');
  const phoneInput = document.getElementById('trackCodeInput');
  if (phoneInput && !phoneInput.value.trim()) {
    const savedPhone = state.activeTrackPhone || getSavedProfile().phone || '';
    if (savedPhone) phoneInput.value = savedPhone;
  }
  const content = document.getElementById('trackContent');
  if (!code) {
    content.innerHTML = '<p class="muted text-sm">Nhập số điện thoại đặt hàng để xem các đơn đang xử lý.</p>';
    return;
  }
  content.innerHTML = '<p class="muted text-sm">Đang tải đơn hàng…</p>';

  try {
    const data = preloaded || (await apiFetch(`/api/public/orders/${encodeURIComponent(code)}`));
    if (request !== trackRequest) return;
    let lastPayStatus = data.order.payment_status;
    if (isOrderFinished(data.order)) {
      state.activePhoneOrders = (state.activePhoneOrders || []).filter((x) => x.order?.order_code !== data.order.order_code);
      renderRecentOrderCount();
      renderRecentOrderChips();
    }
    renderTrackedOrder(data.order, data.vietqrUrl, data.bankInfo);

    const handleUpdated = (nextOrder) => {
      if (request !== trackRequest || !nextOrder) return;
      if (lastPayStatus === 'waiting_transfer' && nextOrder.payment_status === 'paid') {
        showToast('🎉 SePay đã tự động xác nhận thanh toán! Bếp đang tiếp nhận đơn.', 'success');
      }
      lastPayStatus = nextOrder.payment_status;
      if (isOrderFinished(nextOrder)) {
        state.activePhoneOrders = (state.activePhoneOrders || []).filter((x) => x.order?.order_code !== nextOrder.order_code);
      } else {
        state.activePhoneOrders = (state.activePhoneOrders || []).map((x) => (x.order?.order_code === nextOrder.order_code ? { ...x, order: nextOrder } : x));
      }
      renderRecentOrderCount();
      renderRecentOrderChips();
      renderTrackedOrder(nextOrder, data.vietqrUrl, data.bankInfo);
      if (lastPayStatus !== 'waiting_transfer' && trackPollTimer) {
        clearInterval(trackPollTimer);
        trackPollTimer = null;
      }
    };

    const es = new EventSource(`/api/public/orders/${encodeURIComponent(code)}/stream`);
    es.addEventListener('order_updated', (ev) => {
      try {
        const payload = JSON.parse(ev.data);
        handleUpdated(payload.order);
      } catch {}
    });
    state.trackEventSource = es;

    // 5-second silent fallback poll while waiting for SePay automatic confirmation
    if (lastPayStatus === 'waiting_transfer') {
      trackPollTimer = setInterval(async () => {
        if (request !== trackRequest || document.visibilityState === 'hidden') return;
        try {
          const fresh = await apiFetch(`/api/public/orders/${encodeURIComponent(code)}`);
          handleUpdated(fresh.order);
        } catch {}
      }, 5000);
    }
  } catch (err) {
    if (request === trackRequest) content.innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message)}</div>`;
  }
}

async function lookupOrdersByPhone(rawPhone) {
  const phone = getPhoneNumber(rawPhone);
  const content = document.getElementById('trackContent');
  if (phone.length < 9) {
    content.innerHTML = '<div class="alert alert-warning">Vui lòng nhập đúng số điện thoại đặt hàng (tối thiểu 9 số).</div>';
    return;
  }
  const profile = getSavedProfile();
  if (profile.phone !== phone) saveProfile({ ...profile, phone });
  state.activeTrackPhone = phone;
  document.getElementById('trackCodeInput').value = phone;
  content.innerHTML = '<p class="muted text-sm">Đang kiểm tra đơn hàng theo số điện thoại…</p>';
  try {
    const res = await apiFetch(`/api/public/orders-by-phone?shop=${encodeURIComponent(SHOP_SLUG)}&phone=${encodeURIComponent(phone)}`);
    state.activePhoneOrders = Array.isArray(res.orders) ? res.orders.filter((x) => x?.order && !isOrderFinished(x.order)) : [];
    renderRecentOrderCount();
    renderRecentOrderChips();
    if (state.activePhoneOrders.length > 0) {
      const first = state.activePhoneOrders[0];
      await openOrderTracker(first.order.order_code, first);
    } else {
      closeTrackStream();
      state.activeTrackCode = '';
      content.innerHTML = `<div class="card" style="box-shadow:none"><p class="muted text-sm" style="margin:0">Hiện không có đơn hàng nào đang xử lý với SĐT <strong>${escapeHtml(phone)}</strong>.</p></div>`;
    }
  } catch (err) {
    content.innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message)}</div>`;
  }
}

function renderRecentOrderChips() {
  const list = state.activePhoneOrders || [];
  const wrap = document.getElementById('recentOrderChips');
  if (!wrap || list.length === 0) {
    if (wrap) wrap.innerHTML = '';
    return;
  }
  wrap.innerHTML = list
    .map((entry, idx) => {
      const o = entry.order;
      const timeLabel = formatTime(o.created_at).split(' ')[0] || `#${idx + 1}`;
      return `<button type="button" class="choice-chip ${state.activeTrackCode === o.order_code ? 'selected' : ''}" data-recent-code="${escapeHtml(o.order_code)}">🧾 Đơn ${escapeHtml(timeLabel)} · ${formatVnd(o.total_amount)}</button>`;
    })
    .join('');
}

function renderTrackedOrder(order, vietqrUrl, bankInfo) {
  const wrap = document.getElementById('trackContent');
  const steps =
    order.fulfillment_type === 'pickup'
      ? [
          { key: 'pending_confirm', label: 'Chờ bếp' },
          { key: 'cooking', label: 'Đang nấu' },
          { key: 'ready', label: 'Nấu xong' },
          { key: 'completed', label: 'Đã lấy' },
        ]
      : [
          { key: 'pending_confirm', label: 'Chờ bếp' },
          { key: 'cooking', label: 'Đang nấu' },
          { key: 'delivering', label: 'Đang giao' },
          { key: 'completed', label: 'Hoàn thành' },
        ];

  const orderIndex = steps.findIndex((s) => s.key === order.order_status);
  const isTerminalFail = ['cancelled', 'boom'].includes(order.order_status);

  let qrHtml = '';
  if (!isTerminalFail && order.payment_method === 'vietqr' && order.payment_status === 'waiting_transfer' && order.order_status === 'pending_payment') {
    const qrProxyUrl = `/api/public/orders/${encodeURIComponent(order.order_code)}/qr`;
    const qrDownloadUrl = `${qrProxyUrl}?download=1`;
    qrHtml = `
      <div class="qr-box">
        <div class="fw-800" style="color:var(--primary);font-size:16px">Quét mã QR để thanh toán — Tự động xác nhận sau 2–5 giây</div>
        <div class="text-xs muted mb-2">Số tiền: <strong>${formatVnd(order.total_amount)}</strong> • Mở app ngân hàng quét mã QR (không sửa nội dung)</div>
        <img src="${escapeHtml(qrProxyUrl)}" alt="Mã VietQR thanh toán dùng 1 lần" />
        <div class="text-xs mt-2">
          Ngân hàng: <strong>${escapeHtml(bankInfo?.bankId || '')}</strong> • STK: <strong>${escapeHtml(bankInfo?.bankAccount || '')}</strong> • Chủ TK: <strong>${escapeHtml(bankInfo?.bankOwner || '')}</strong>
        </div>
        <div class="text-xs mt-2" style="color:var(--success);font-weight:700">● Đang tự động chờ xác nhận thanh toán... Không cần chụp màn hình gửi quán!</div>
        <div class="text-xs muted mt-1">🔒 Mỗi mã QR chỉ dùng 1 lần cho đơn này và tự hủy ngay khi thanh toán xong.</div>
        <div class="mt-2 flex gap-2" style="justify-content:center;flex-wrap:wrap">
          <a class="btn btn-primary btn-sm" href="${escapeHtml(qrDownloadUrl)}" download="QR-ThanhToan-QuanNhaMeo.png">📥 Tải mã QR về máy</a>
          <button type="button" class="btn btn-outline btn-sm" data-copy="${escapeHtml(bankInfo?.bankAccount || '')}">📋 Copy STK</button>
          ${
            order.customer_marked_paid
              ? '<span class="badge badge-info">⏳ Đã báo quán — Đang đối soát...</span>'
              : `<button type="button" class="btn btn-outline btn-sm" id="btnMarkTransferred" data-code="${escapeHtml(order.order_code)}">Đã CK quá 1 phút? Báo quán</button>`
          }
        </div>
      </div>`;
  }

  const canCancel = ['pending_payment', 'pending_confirm'].includes(order.order_status);
  const hotline = getHotline();

  wrap.innerHTML = `
    <div class="card store-tracked-order" style="box-shadow:none">
      <div class="flex justify-between items-center gap-2 mb-2" style="flex-wrap:wrap">
        <div>
          <div class="fw-800" style="font-size:17px">Đơn hàng của bạn</div>
          <div class="text-xs muted">Đặt lúc: ${escapeHtml(formatTime(order.created_at))}</div>
        </div>
        <div class="flex gap-2" style="flex-wrap:wrap">
          ${renderOrderStatusBadge(order.order_status)}
          ${order.order_status === 'pending_payment' && order.payment_status === 'waiting_transfer' ? '' : renderPaymentStatusBadge(order.payment_status)}
        </div>
      </div>

      ${
        isTerminalFail
          ? `<div class="alert alert-danger mb-2">Đơn hàng đã kết thúc (${order.order_status === 'boom' ? 'Không nhận hàng' : 'Đã hủy'})${order.cancel_reason ? `: ${escapeHtml(order.cancel_reason)}` : ''}</div>`
          : `<div class="stepper">
              ${steps
                .map((s, idx) => {
                  const cls = orderIndex > idx || order.order_status === 'completed' ? 'done' : orderIndex === idx ? 'active' : '';
                  return `<div class="step-item ${cls}"${cls === 'active' ? ' aria-current="step"' : ''}><div class="step-dot">${cls === 'done' ? '✓' : idx + 1}</div><div>${s.label}</div></div>`;
                })
                .join('')}
            </div>`
      }

      ${qrHtml}

      <div class="text-sm mb-2">
        <div><strong>Người nhận:</strong> ${escapeHtml(order.customer_name)} (${escapeHtml(order.customer_phone)})${order.fb_name ? ` • FB: ${escapeHtml(order.fb_name)}` : ''}</div>
        <div><strong>Hình thức:</strong> ${
          order.fulfillment_type === 'pickup'
            ? `🏪 Tự ghé quán lấy (${escapeHtml(order.pickup_time || 'Khi làm xong')})`
            : `🛵 Giao tận nơi — ${escapeHtml(SHIPPING_ZONE_LABELS[order.shipping_zone] || '')} — ${escapeHtml(order.address)}`
        }</div>
        ${order.shipper_name ? `<div><strong>Người giao:</strong> ${escapeHtml(order.shipper_name)}</div>` : ''}
        ${order.note ? `<div><strong>Ghi chú:</strong> ${escapeHtml(order.note)}</div>` : ''}
      </div>

      <div style="border-top:1px solid var(--border);padding-top:8px">
        ${order.items
          .map(
            (i) => `<div class="flex justify-between text-sm mb-2">
              <div><strong>${escapeHtml(i.qty)}x ${escapeHtml(i.name)}</strong><div class="mt-2 store-item-details">${renderOrderItemDetails({
                ...i,
                spicyLevel: i.spicyLevel == null ? null : Number(i.spicyLevel),
              })}</div></div>
              <strong>${formatVnd(i.lineTotal)}</strong>
            </div>`
          )
          .join('')}
        <div class="flex justify-between fw-800 mt-2" style="color:var(--primary);font-size:16px">
          <span>Tổng cộng ${order.fulfillment_type === 'pickup' ? '' : order.ship_fee ? `(gồm ship ${formatVnd(order.ship_fee)})` : '(Freeship)'}</span>
          <span>${formatVnd(order.total_amount)}</span>
        </div>
      </div>

      <div class="mt-3 flex justify-between items-center gap-2" style="flex-wrap:wrap">
        <a href="tel:${escapeHtml(hotline.digits)}" class="btn btn-outline btn-sm">📞 Gọi quán: ${escapeHtml(hotline.label)}</a>
        ${
          canCancel
            ? `<button type="button" class="btn btn-danger btn-sm" id="btnCancelOrder" data-code="${escapeHtml(order.order_code)}" data-phone="${escapeHtml(order.customer_phone)}">Hủy đơn</button>`
            : !isTerminalFail && order.order_status !== 'completed'
              ? '<span class="text-xs muted">Bếp đã tiếp nhận. Vui lòng gọi quán nếu cần đổi món.</span>'
              : ''
        }
      </div>
    </div>
  `;
}

function setPressed(button, pressed) {
  button.classList.toggle('selected', pressed);
  button.setAttribute('aria-pressed', String(pressed));
}

function updateSearch() {
  state.search = searchInput.value;
  clearSearchButton.classList.toggle('hidden', !state.search);
  renderMenu();
}

function clearSearch() {
  searchInput.value = '';
  searchInput.focus({ preventScroll: true });
  updateSearch();
}

document.addEventListener('error', (e) => {
  if (e.target.matches?.('img[data-food-photo]')) recoverFoodPhoto(e.target);
}, true);
if (heroPhoto.complete && !heroPhoto.naturalWidth) recoverFoodPhoto(heroPhoto);
window.addEventListener('resize', updateCarouselControls);
window.addEventListener('storage', (e) => {
  if (e.key === 'qnm_recent_orders' || e.key === null) renderRecentOrderCount();
});

categoryTabs.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-cat]');
  if (!btn) return;
  state.selectedCategory = btn.dataset.cat;
  categoryTabs.querySelectorAll('[data-cat]').forEach((tab) => {
    tab.classList.toggle('active', tab === btn);
    tab.setAttribute('aria-pressed', String(tab === btn));
  });
  const menuTop = menuContainer.getBoundingClientRect().top;
  if (menuTop < menuControls.offsetHeight) window.scrollBy(0, menuTop - menuControls.offsetHeight);
  renderMenu();
});

document.querySelectorAll('[data-open-search]').forEach((button) => {
  button.addEventListener('click', () => {
    menuControls.scrollIntoView({
      block: 'start',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
    searchInput.focus({ preventScroll: true });
  });
});
clearSearchButton.addEventListener('click', clearSearch);
searchInput.addEventListener('input', updateSearch);
searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && searchInput.value) {
    e.preventDefault();
    clearSearch();
  }
});

menuContainer.addEventListener('click', (e) => {
  const move = e.target.closest('[data-carousel]');
  if (move) {
    const carousel = document.getElementById('bestSellerCarousel');
    const gap = parseFloat(getComputedStyle(carousel).columnGap) || 0;
    const cardWidth = carousel.firstElementChild.getBoundingClientRect().width + gap;
    const distance = cardWidth * Math.max(1, Math.floor(carousel.clientWidth / cardWidth));
    carousel.scrollBy({
      left: Number(move.dataset.carousel) * distance,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
    return;
  }
  const buyBtn = e.target.closest('[data-card-buy]');
  if (buyBtn) {
    quickBuyItem(buyBtn.dataset.cardBuy);
    return;
  }
  const addBtn = e.target.closest('[data-card-add]');
  if (addBtn) {
    openItemModal(addBtn.dataset.cardAdd);
    return;
  }
  const card = e.target.closest('[data-item-id]');
  if (!card || card.classList.contains('sold-out')) return;
  openItemModal(card.dataset.itemId);
});

document.getElementById('modalItemOptions').addEventListener('click', (e) => {
  const btn = e.target.closest('.choice-chip');
  if (!btn) return;
  const { spicy, sugar, ice, topping } = btn.dataset;
  if (topping !== undefined) {
    const id = Number(topping);
    const selected = !state.modalToppingIds.has(id);
    if (selected) state.modalToppingIds.add(id);
    else state.modalToppingIds.delete(id);
    setPressed(btn, selected);
    updateModalPrice();
    return;
  }
  if (spicy !== undefined) state.modalSpicy = Number(spicy);
  if (sugar !== undefined) state.modalSugar = sugar;
  if (ice !== undefined) state.modalIce = ice;
  btn.parentElement.querySelectorAll('.choice-chip').forEach((choice) => setPressed(choice, choice === btn));
});

document.getElementById('modalItemOptions').addEventListener('change', (e) => {
  if (e.target.id === 'chkSeparateBroth') {
    state.modalSeparateBroth = e.target.checked;
  }
});

document.getElementById('modalQtyMinus').addEventListener('click', () => {
  state.modalQty = Math.max(1, state.modalQty - 1);
  updateModalPrice();
});
document.getElementById('modalQtyPlus').addEventListener('click', () => {
  state.modalQty = Math.min(20, state.modalQty + 1);
  updateModalPrice();
});
document.getElementById('btnAddToCart').addEventListener('click', () => addModalItemToCart(false));
document.getElementById('btnBuyNowModal').addEventListener('click', () => addModalItemToCart(true));

function restoreCheckoutProfile() {
  const saved = getSavedProfile();
  if (saved.phone) document.getElementById('custPhone').value = saved.phone;
  if (saved.name) document.getElementById('custName').value = saved.name;
  document.getElementById('custFbName').value = URL_FB_NAME || saved.fbName || '';
  if (saved.address) document.getElementById('custAddress').value = saved.address;
  if (['b8', 'b9_dhtn', 'other'].includes(saved.shippingZone)) document.getElementById('shippingZone').value = saved.shippingZone;
}

document.getElementById('btnOpenCart').addEventListener('click', () => {
  renderCheckoutModal();
  openModal('checkoutModal');
  if (document.getElementById('custPhone').value) {
    checkTrustForPhone(document.getElementById('custPhone').value);
  }
});

document.getElementById('cartItemsList').addEventListener('click', (e) => {
  const dec = e.target.closest('[data-cart-dec]');
  const inc = e.target.closest('[data-cart-inc]');
  if (!dec && !inc) return;
  if (inc && isOrderingBlocked()) return;
  const index = Number(dec ? dec.dataset.cartDec : inc.dataset.cartInc);
  const item = state.cart[index];
  const removed = dec && item.qty <= 1;
  const keyboard = e.detail === 0;
  if (dec) {
    if (removed) state.cart.splice(index, 1);
    else item.qty--;
  } else {
    item.qty = Math.min(50, item.qty + 1);
  }
  renderCartBar();
  renderCheckoutModal();
  if (keyboard) {
    const target = document.querySelector(inc && item.qty < 50
      ? `[data-cart-inc="${index}"]`
      : `[data-cart-dec="${Math.min(index, state.cart.length - 1)}"]`);
    (target || document.querySelector('[data-close="checkoutModal"]')).focus({ preventScroll: true });
  }
});

document.querySelectorAll('[data-fulfill]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.fulfillmentType = btn.dataset.fulfill;
    document.querySelectorAll('[data-fulfill]').forEach((b) => setPressed(b, b === btn));
    document.getElementById('deliveryFields').classList.toggle('hidden', state.fulfillmentType !== 'delivery');
    document.getElementById('pickupFields').classList.toggle('hidden', state.fulfillmentType !== 'pickup');
    updateCheckoutTotalsAndPaymentRules();
  });
});

document.getElementById('shippingZone').addEventListener('change', updateCheckoutTotalsAndPaymentRules);
document.getElementById('custPhone').addEventListener('input', (e) => {
  clearTimeout(trustTimer);
  trustRequest++;
  state.trust = null;
  document.getElementById('trustStatusBox').replaceChildren();
  updateCheckoutTotalsAndPaymentRules();
  const value = e.target.value;
  trustTimer = setTimeout(() => checkTrustForPhone(value), 350);
});

document.getElementById('optVietQr').addEventListener('click', () => {
  state.paymentMethod = 'vietqr';
  updateCheckoutTotalsAndPaymentRules();
});
document.getElementById('optCod').addEventListener('click', () => {
  if (document.getElementById('optCod').classList.contains('disabled')) {
    showToast(document.getElementById('codReasonText').textContent, 'error');
    return;
  }
  state.paymentMethod = 'cod';
  updateCheckoutTotalsAndPaymentRules();
});

document.getElementById('btnPlaceOrder').addEventListener('click', placeOrder);

function openActiveOrderModal() {
  openModal('trackModal');
  const savedPhone = getPhoneNumber(state.activeTrackPhone || getSavedProfile().phone || '');
  const input = document.getElementById('trackCodeInput');
  if (savedPhone.length >= 9) {
    if (input) input.value = savedPhone;
    lookupOrdersByPhone(savedPhone);
  } else {
    closeTrackStream();
    state.activeTrackCode = '';
    renderRecentOrderChips();
    document.getElementById('trackContent').innerHTML = '<p class="muted text-sm">Nhập số điện thoại bạn đã đặt hàng để xem các đơn đang xử lý.</p>';
    input?.focus();
  }
}

document.getElementById('btnOpenTrack').addEventListener('click', openActiveOrderModal);
document.querySelectorAll('[data-open-track]').forEach((btn) => {
  btn.addEventListener('click', openActiveOrderModal);
});

document.getElementById('trackOrderForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const phone = document.getElementById('trackCodeInput').value.trim();
  lookupOrdersByPhone(phone);
});

document.getElementById('recentOrderChips').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-recent-code]');
  if (!btn) return;
  const matched = (state.activePhoneOrders || []).find((x) => x.order?.order_code === btn.dataset.recentCode);
  openOrderTracker(btn.dataset.recentCode, matched || null);
});

document.getElementById('trackContent').addEventListener('click', async (e) => {
  const copyBtn = e.target.closest('[data-copy]');
  if (copyBtn) {
    try {
      await navigator.clipboard.writeText(copyBtn.dataset.copy);
      showToast(`Đã sao chép: ${copyBtn.dataset.copy}`, 'success');
    } catch {
      showToast(copyBtn.dataset.copy);
    }
    return;
  }
  const markBtn = e.target.closest('#btnMarkTransferred');
  if (markBtn) {
    try {
      const code = markBtn.dataset.code;
      await apiFetch(`/api/public/orders/${encodeURIComponent(code)}/mark-transferred`, { method: 'POST', body: '{}' });
      showToast('Đã báo quán kiểm tra chuyển khoản!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
    return;
  }
  const cancelBtn = e.target.closest('#btnCancelOrder');
  if (cancelBtn) {
    const ok = await confirmAction({
      title: 'Xác nhận hủy đơn',
      message: 'Bạn chắc chắn muốn hủy đơn hàng này?',
      confirmText: 'Hủy đơn',
      danger: true,
    });
    if (!ok) return;
    try {
      await apiFetch(`/api/public/orders/${encodeURIComponent(cancelBtn.dataset.code)}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ phone: cancelBtn.dataset.phone, reason: 'Khách tự hủy trên web' }),
      });
      showToast('Đã hủy đơn hàng', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }
});

document.querySelectorAll('[data-close]').forEach((button) => {
  button.addEventListener('click', () => closeModal(button.dataset.close));
});

document.querySelectorAll('.modal-backdrop').forEach((bd) => {
  bd.addEventListener('click', (e) => {
    if (e.target === bd) closeModal(bd.id);
  });
});

document.addEventListener('keydown', (e) => {
  if (shopNoticeDialog.open) return;
  const dialog = document.querySelector('.store-backdrop.open');
  if (!dialog) return;
  if (e.key === 'Escape') {
    closeModal(dialog.id);
  } else if (e.key === 'Tab') {
    const focusable = [...dialog.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href]')]
      .filter((element) => element.getClientRects().length > 0);
    const first = focusable[0];
    const last = focusable.at(-1);
    if (e.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
      e.preventDefault();
      first?.focus();
    }
  }
});

restoreCheckoutProfile();
renderRecentOrderCount();
syncActiveOrdersByPhone();
loadShop()
  .then(() => connectPublicRealtime())
  .catch((err) => {
    menuContainer.innerHTML = `<div class="alert alert-danger mt-3">Lỗi tải thực đơn: ${escapeHtml(err.message)}</div>`;
  });
