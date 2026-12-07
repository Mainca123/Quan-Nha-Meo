import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEST_DB = path.resolve(__dirname, '..', 'data', 'test_e2e.db');
if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);

process.env.SQLITE_PATH = TEST_DB;
process.env.DATABASE_URL = '';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-secret';

const { startServer } = await import('../src/server.js');
const { closeDb } = await import('../src/db.js');

const PORT = 3456;
const BASE = `http://127.0.0.1:${PORT}`;
const server = await startServer(PORT);

async function api(url, opts = {}) {
  const res = await fetch(BASE + url, {
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

try {
  // 1. Health & RAM check
  const health = await api('/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);
  console.log(`✓ Health OK — DB: ${health.data.db}, RAM: ${health.data.ramMB} MB, Heap: ${health.data.heapMB} MB`);
  assert.ok(health.data.ramMB < 180, `RAM too high: ${health.data.ramMB}MB`);

  // 2. Public shop & 64+ real menu items check
  const shopRes = await api('/api/public/shop');
  assert.equal(shopRes.status, 200);
  assert.equal(shopRes.data.shop.name, 'Bếp Ngon Demo');
  assert.equal(shopRes.data.shop.is_closed_temp, false);
  assert.equal(shopRes.data.shop.close_reason, '');
  assert.ok(shopRes.data.items.length >= 60, `Expected >= 60 menu items, got ${shopRes.data.items.length}`);
  assert.equal(shopRes.data.toppings.length, 4);
  console.log(`✓ Loaded ${shopRes.data.items.length} menu items & ${shopRes.data.toppings.length} toppings for ${shopRes.data.shop.name}`);

  const myCayItem = shopRes.data.items.find((i) => i.name.includes('Mỳ cay bò'));
  const traSuaItem = shopRes.data.items.find((i) => i.name.includes('Trà sữa TCĐĐ'));
  assert.ok(myCayItem && traSuaItem);

  // 3. Anti-boom rule: First-time customer blocked from COD, must use VietQR
  const badCod = await api('/api/public/orders', {
    method: 'POST',
    body: JSON.stringify({
      customerName: 'Khách Mới',
      customerPhone: '0987000111',
      fbName: 'Khach Moi FB',
      source: 'fb',
      fulfillmentType: 'delivery',
      shippingZone: 'b8',
      address: 'Nhà 12 đường B8',
      paymentMethod: 'cod',
      items: [{ itemId: myCayItem.id, qty: 1, spicyLevel: 2, separateBroth: true }],
    }),
  });
  assert.equal(badCod.status, 400);
  console.log('✓ Anti-boom: First-time customer correctly blocked from COD');

  // 4. First-time customer places VietQR order -> starts at pending_payment (NOT in kitchen yet!)
  const qrOrderRes = await api('/api/public/orders', {
    method: 'POST',
    body: JSON.stringify({
      customerName: 'Khách Mới',
      customerPhone: '0987000111',
      fbName: 'Khach Moi FB',
      source: 'fb',
      fulfillmentType: 'delivery',
      shippingZone: 'b8',
      address: 'Nhà 12 đường B8',
      paymentMethod: 'vietqr',
      items: [
        { itemId: myCayItem.id, qty: 1, spicyLevel: 3, separateBroth: true, itemNote: 'Không hành' },
        { itemId: traSuaItem.id, qty: 1, sugarLevel: '70%', iceLevel: 'Ít đá', toppingIds: [1] },
      ],
    }),
  });
  assert.equal(qrOrderRes.status, 201);
  assert.equal(qrOrderRes.data.order.order_status, 'pending_payment');
  assert.equal(qrOrderRes.data.order.payment_status, 'waiting_transfer');
  assert.equal(qrOrderRes.data.order.ship_fee, 0); // Freeship B8!
  assert.ok(qrOrderRes.data.vietqrUrl.includes('qr.sepay.vn/img'));
  const qrOrder = qrOrderRes.data.order;
  console.log(`✓ SePay QR Order ${qrOrder.order_code} created (${qrOrder.total_amount}đ, Freeship B8, waiting transfer)`);

  // 5. Login as Kitchen, Shipper, Admin
  const adminLogin = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: 'admin', password: 'admin123' }),
  });
  assert.equal(adminLogin.status, 200);
  const adminHeaders = { Authorization: `Bearer ${adminLogin.data.token}` };

  const kitchenLogin = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: 'bep', password: 'bep123' }),
  });
  assert.equal(kitchenLogin.status, 200);
  const kitchenHeaders = { Authorization: `Bearer ${kitchenLogin.data.token}` };

  const shipLogin = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: 'ship', password: 'ship123' }),
  });
  assert.equal(shipLogin.status, 200);
  const shipHeaders = { Authorization: `Bearer ${shipLogin.data.token}` };

  // Verify unpaid VietQR order is NOT shown in kitchen queue yet
  const kBefore = await api('/api/kitchen/orders', { headers: kitchenHeaders });
  assert.equal(kBefore.data.orders.find((o) => o.id === qrOrder.id), undefined);
  console.log('✓ Unpaid VietQR order hidden from Kitchen (prevents ghost cooking)');

  // 6. Official SePay Webhook arrives (Authorization: Apikey <key>) -> order auto-confirms & pushes to Kitchen!
  // First test underpaid transfer (must NOT confirm order!)
  const underpaidRes = await api('/api/webhooks/sepay', {
    method: 'POST',
    headers: { Authorization: 'Apikey test-secret' },
    body: JSON.stringify({
      id: 90001,
      gateway: 'MBBank',
      transactionDate: '2026-12-05 18:10:00',
      accountNumber: '0900123456',
      code: qrOrder.order_code,
      content: `${qrOrder.order_code} chuyen thieu`,
      transferType: 'in',
      transferAmount: 10000,
      referenceCode: 'FT261205UNDER',
    }),
  });
  assert.equal(underpaidRes.status, 200);
  assert.equal(underpaidRes.data.success, true);
  assert.equal(underpaidRes.data.status, 'underpaid');

  // Now full SePay payment arrives
  const whRes = await api('/api/webhooks/sepay', {
    method: 'POST',
    headers: { Authorization: 'Apikey test-secret' },
    body: JSON.stringify({
      id: 90002,
      gateway: 'MBBank',
      transactionDate: '2026-12-05 18:10:30',
      accountNumber: '0900123456',
      code: qrOrder.order_code,
      content: `Chuyen khoan ${qrOrder.order_code} Quan Nha Meo`,
      transferType: 'in',
      transferAmount: qrOrder.total_amount,
      referenceCode: 'FT261205001',
    }),
  });
  assert.equal(whRes.status, 200);
  assert.equal(whRes.data.success, true);
  assert.equal(whRes.data.status, 'matched');

  // Duplicate retry of same SePay id must be idempotent
  const dupRes = await api('/api/webhooks/sepay', {
    method: 'POST',
    headers: { Authorization: 'Apikey test-secret' },
    body: JSON.stringify({
      id: 90002,
      gateway: 'MBBank',
      transferType: 'in',
      transferAmount: qrOrder.total_amount,
      content: qrOrder.order_code,
    }),
  });
  assert.equal(dupRes.status, 200);
  assert.equal(dupRes.data.duplicate, true);

  const kAfter = await api('/api/kitchen/orders', { headers: kitchenHeaders });
  const kOrder = kAfter.data.orders.find((o) => o.id === qrOrder.id);
  assert.ok(kOrder);
  assert.equal(kOrder.order_status, 'pending_confirm');
  assert.equal(kOrder.payment_status, 'paid');
  console.log('✓ Official SePay Webhook (Apikey + idempotency + underpaid guard) auto-confirmed & pushed to Kitchen');

  // 7. Kitchen cooks -> ready; Customer cannot cancel once cooking!
  const cookRes = await api(`/api/kitchen/orders/${qrOrder.id}/status`, {
    method: 'PATCH',
    headers: kitchenHeaders,
    body: JSON.stringify({ status: 'cooking' }),
  });
  assert.equal(cookRes.status, 200);

  const cancelBlocked = await api(`/api/public/orders/${qrOrder.order_code}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ phone: '0987000111' }),
  });
  assert.equal(cancelBlocked.status, 400);
  console.log('✓ Customer cancel properly blocked once Kitchen started cooking');

  await api(`/api/kitchen/orders/${qrOrder.id}/status`, {
    method: 'PATCH',
    headers: kitchenHeaders,
    body: JSON.stringify({ status: 'ready' }),
  });

  // 8. Shipper claims & completes -> customer becomes returning customer (unlocks COD!)
  await api(`/api/shipper/orders/${qrOrder.id}/claim`, { method: 'POST', headers: shipHeaders });
  await api(`/api/shipper/orders/${qrOrder.id}/complete`, { method: 'POST', headers: shipHeaders });

  const trustNow = await api('/api/public/trust?phone=0987000111');
  assert.equal(trustNow.data.codAllowedByHistory, true);
  console.log('✓ After 1 successful order, customer automatically unlocked COD privilege');

  // 9. Returning customer places COD order -> goes straight to kitchen -> shipper collects COD -> admin settles cash!
  const codOrderRes = await api('/api/public/orders', {
    method: 'POST',
    body: JSON.stringify({
      customerName: 'Khách Mới',
      customerPhone: '0987000111',
      fulfillmentType: 'delivery',
      shippingZone: 'b9_dhtn',
      address: 'Cổng Phân hiệu ĐH Thái Nguyên',
      paymentMethod: 'cod',
      items: [{ itemId: myCayItem.id, qty: 1, spicyLevel: 1, separateBroth: true }],
    }),
  });
  assert.equal(codOrderRes.status, 201);
  const codOrder = codOrderRes.data.order;
  assert.equal(codOrder.order_status, 'pending_confirm');
  assert.equal(codOrder.payment_status, 'unpaid_cod');

  await api(`/api/kitchen/orders/${codOrder.id}/status`, { method: 'PATCH', headers: kitchenHeaders, body: JSON.stringify({ status: 'cooking' }) });
  await api(`/api/kitchen/orders/${codOrder.id}/status`, { method: 'PATCH', headers: kitchenHeaders, body: JSON.stringify({ status: 'ready' }) });
  await api(`/api/shipper/orders/${codOrder.id}/claim`, { method: 'POST', headers: shipHeaders });
  await api(`/api/shipper/orders/${codOrder.id}/complete`, { method: 'POST', headers: shipHeaders });

  const shipState = await api('/api/shipper/orders', { headers: shipHeaders });
  assert.equal(shipState.data.cashHoldingTotal, codOrder.total_amount);

  const settleRes = await api('/api/admin/cod-settle', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ shipperId: shipLogin.data.user.id }),
  });
  assert.equal(settleRes.data.settledAmount, codOrder.total_amount);
  console.log(`✓ COD lifecycle & cash reconciliation passed (${codOrder.total_amount}đ settled)`);

  // 10. Admin creates new staff account + Kitchen toggles out-of-stock + Shipper reports boom -> Blacklist!
  const newStaff = await api('/api/admin/users', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ username: 'ship2', password: 'password123', full_name: 'Anh Ship Mới', phone: '0988111222', role: 'shipper' }),
  });
  assert.equal(newStaff.status, 201);

  const outOfStock = await api(`/api/kitchen/items/${traSuaItem.id}/availability`, {
    method: 'PATCH',
    headers: kitchenHeaders,
    body: JSON.stringify({ is_available: false }),
  });
  assert.equal(outOfStock.status, 200);

  // Test boom report puts customer into Blacklist
  const boomOrderRes = await api('/api/public/orders', {
    method: 'POST',
    body: JSON.stringify({
      customerName: 'Khách Bom Thử',
      customerPhone: '0912345678', // seeded returning customer
      fulfillmentType: 'delivery',
      shippingZone: 'b8',
      address: 'B8 Test',
      paymentMethod: 'cod',
      items: [{ itemId: myCayItem.id, qty: 1, spicyLevel: 0 }],
    }),
  });
  const boomOrder = boomOrderRes.data.order;
  await api(`/api/kitchen/orders/${boomOrder.id}/status`, { method: 'PATCH', headers: kitchenHeaders, body: JSON.stringify({ status: 'ready' }) });
  await api(`/api/shipper/orders/${boomOrder.id}/claim`, { method: 'POST', headers: shipHeaders });
  await api(`/api/shipper/orders/${boomOrder.id}/boom`, {
    method: 'POST',
    headers: shipHeaders,
    body: JSON.stringify({ reason: 'Gọi 5 lần không nghe máy' }),
  });
  const trustAfterBoom = await api('/api/public/trust?phone=0912345678');
  assert.equal(trustAfterBoom.data.isBlacklisted, true);
  console.log('✓ Boom report automatically blacklisted phone & locked future COD');

  // 11. Test unified Staff account (nv / nv123) + auto transfer verification by bank SMS code!
  const nvLogin = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: 'nv', password: 'nv123' }),
  });
  assert.equal(nvLogin.status, 200);
  const nvHeaders = { Authorization: `Bearer ${nvLogin.data.token}` };

  const qrOrder2Res = await api('/api/public/orders', {
    method: 'POST',
    body: JSON.stringify({
      customerName: 'Sinh Viên Test Mã CK',
      customerPhone: '0987111222',
      fulfillmentType: 'delivery',
      shippingZone: 'b8',
      address: 'Nhà 5 đường B8',
      paymentMethod: 'vietqr',
      items: [{ itemId: myCayItem.id, qty: 1, spicyLevel: 2, separateBroth: true }],
    }),
  });
  assert.equal(qrOrder2Res.status, 201);
  const code2 = qrOrder2Res.data.order.order_code;

  // Staff pastes raw bank SMS containing QNM code -> auto-recognizes and pushes to kitchen!
  const autoVerify = await api('/api/staff/verify-transfer', {
    method: 'POST',
    headers: nvHeaders,
    body: JSON.stringify({ rawText: `MB +50,000 VND ND: Chuyen tien don ${code2} Quan Nha Meo` }),
  });
  assert.equal(autoVerify.status, 200);
  assert.equal(autoVerify.data.order.payment_status, 'paid');
  assert.equal(autoVerify.data.order.order_status, 'pending_confirm');
  console.log(`✓ Unified Staff (nv) auto-verified bank transfer code ${code2} & pushed to Kitchen!`);

  // Check temporary closure, status priority and the public Botcake greeting.
  const reason = 'Quán nghỉ chiều nay, mở lại 09:30 ngày mai';
  const pauseMessage = 'Bếp đang chuẩn bị thêm nguyên liệu.';
  const patchStatus = (url, headers, changes) => api(url, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(changes),
  });
  const staffStatusUrl = '/api/staff/shop-status';
  const adminShopUrl = '/api/admin/shop';
  const closed = await patchStatus(staffStatusUrl, nvHeaders, {
    is_closed_temp: true,
    close_reason: reason,
    is_paused: true,
    pause_message: pauseMessage,
    is_overloaded: true,
    overload_minutes: 55,
  });
  assert.equal(closed.status, 200);
  const closedShop = await api('/api/public/shop');
  assert.equal(closedShop.data.shiftStatus.code, 'closed_temp');
  assert.equal(closedShop.data.shiftStatus.acceptingOrders, false);
  const staffStatus = await api(staffStatusUrl, { headers: nvHeaders });
  const transfers = await api('/api/staff/pending-transfers', { headers: nvHeaders });
  const dashboard = await api('/api/admin/dashboard', { headers: adminHeaders });
  for (const shop of [
    closed.data.shopStatus, closedShop.data.shop, staffStatus.data.shopStatus,
    transfers.data.shopStatus, dashboard.data.shop,
  ]) {
    assert.equal(shop.is_closed_temp, true);
    assert.equal(shop.close_reason, reason);
  }

  const tryOrder = () => api('/api/public/orders', {
    method: 'POST',
    body: JSON.stringify({
      customerName: 'Khách thử trạng thái quán',
      customerPhone: '0987111333',
      fulfillmentType: 'pickup',
      paymentMethod: 'vietqr',
      items: [{ itemId: myCayItem.id, qty: 1 }],
    }),
  });
  assert.deepEqual(await tryOrder(), {
    status: 400,
    data: { error: `Quán hiện đang nghỉ bán tạm thời: ${reason}` },
  });

  async function checkGreeting(status, canOrder, message) {
    const greeting = await api('/api/public/bot-greeting?shop=quan-nha-meo&psid=123456');
    assert.equal(greeting.status, 200);
    assert.equal(greeting.data.status, status);
    assert.equal(greeting.data.canOrder, canOrder);
    assert.equal(greeting.data.version, 'v2');
    assert.ok(greeting.data.greetingText.includes(message));
    const [card] = greeting.data.content.messages;
    assert.equal(card.type, 'text');
    assert.equal(card.text, greeting.data.greetingText);
    if (canOrder) {
      const [button] = card.buttons;
      assert.equal(button.type, 'url');
      assert.equal(button.title, '🍜 Đặt món ngay');
      assert.equal(new URL(button.url).searchParams.get('psid'), '123456');
    } else {
      assert.equal(card.buttons, undefined);
    }
  }
  await checkGreeting('closed', false, reason);

  const clearedReason = await patchStatus(adminShopUrl, adminHeaders, { close_reason: '' });
  assert.equal(clearedReason.data.shop.close_reason, '');
  assert.deepEqual(await tryOrder(), {
    status: 400,
    data: { error: 'Quán hiện đang nghỉ bán tạm thời.' },
  });
  const reopened = await patchStatus(adminShopUrl, adminHeaders, { is_closed_temp: false });
  assert.equal(reopened.data.shop.is_closed_temp, false);
  await checkGreeting('paused', false, pauseMessage);
  assert.deepEqual(await tryOrder(), { status: 400, data: { error: pauseMessage } });

  assert.equal((await patchStatus(staffStatusUrl, nvHeaders, { is_paused: false })).status, 200);
  await checkGreeting('busy', true, '55 phút');
  assert.equal((await tryOrder()).status, 201);
  assert.equal((await patchStatus(adminShopUrl, adminHeaders, { is_overloaded: false })).status, 200);
  await checkGreeting('open', true, 'Chào bạn đến với Bếp Ngon Demo');
  console.log('✓ Staff and admin closure, order blocking, status priority & Botcake v2 greeting passed!');

  // Verify storefront & unified staff portal routes all serve HTTP 200
  for (const pagePath of ['/', '/staff', '/kitchen', '/shipper', '/admin']) {
    const r = await fetch(BASE + pagePath);
    assert.equal(r.status, 200, `Expected 200 for ${pagePath}, got ${r.status}`);
  }
  console.log('✓ Storefront (/) & unified portal (/staff, /kitchen, /shipper, /admin) served HTTP 200!');
  console.log('\n🎉 ALL E2E TESTS PASSED!');
} finally {
  server.close();
  await closeDb();
  if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
}
