import crypto from 'node:crypto';
import './env.js';

const GRAPH_VERSION = 'v21.0';
const DEFAULT_PUBLIC_BASE_URL = 'https://quan-nha-meo.onrender.com';

function getPageAccessToken() {
  return String(process.env.FB_PAGE_ACCESS_TOKEN || '').trim();
}

function getBotcakeConfig() {
  const token = String(process.env.BOTCAKE_ACCESS_TOKEN || '').trim();
  const pageId = String(process.env.BOTCAKE_PAGE_ID || '').trim();
  if (!token || !pageId) return null;
  return { token, pageId };
}

export function getMessengerVerifyToken() {
  return String(process.env.FB_VERIFY_TOKEN || 'qnm_messenger_verify_2026').trim();
}

export function isMessengerConfigured() {
  return Boolean(getBotcakeConfig() || getPageAccessToken());
}

export function verifyMessengerSignature(rawBuf, signatureHeader) {
  const appSecret = String(process.env.FB_APP_SECRET || '').trim();
  if (!appSecret) return true; // Optional if not set during initial dev test
  const header = String(signatureHeader || '').trim();
  if (!header.startsWith('sha256=')) return false;
  const receivedHex = header.slice(7).trim();
  const expectedHex = crypto.createHmac('sha256', appSecret).update(rawBuf).digest('hex');
  const a = Buffer.from(receivedHex, 'utf8');
  const b = Buffer.from(expectedHex, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function formatVndSimple(amount) {
  return `${Math.round(Number(amount || 0)).toLocaleString('vi-VN')}đ`;
}

async function callSendApi(payload) {
  const token = getPageAccessToken();
  if (!token) return { ok: false, skipped: true };
  try {
    const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/me/messages?access_token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error('[Messenger] Send API error:', res.status, data?.error?.message || 'Unknown');
      return { ok: false, error: data?.error?.message || `HTTP ${res.status}` };
    }
    return { ok: true, messageId: data.message_id || '' };
  } catch (err) {
    console.error('[Messenger] Network error:', err?.message || err);
    return { ok: false, error: err?.message || 'Network error' };
  }
}

async function callBotcakeSendContent(psid, data, useTag = true) {
  const cfg = getBotcakeConfig();
  if (!cfg) return { ok: false, skipped: true };
  const url = `https://botcake.io/api/public_api/v1/pages/${encodeURIComponent(cfg.pageId)}/flows/send_content`;
  const payload = {
    psid: String(psid),
    data,
    messaging_type: useTag ? 'MESSAGE_TAG' : 'RESPONSE',
    ...(useTag ? { tag: 'POST_PURCHASE_UPDATE' } : {}),
  };
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'access-token': cfg.token,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.success === false) {
      console.error('[Botcake] Send API error:', res.status, data?.message || data?.error_message || JSON.stringify(data).slice(0, 180));
      return { ok: false, error: data?.message || `HTTP ${res.status}` };
    }
    console.log('[Botcake] Sent message OK');
    return { ok: true };
  } catch (err) {
    console.error('[Botcake] Network error:', err?.message || err);
    return { ok: false, error: err?.message || 'Network error' };
  }
}

export async function sendOrderStatusNotification(order, psid, shopName = 'Bếp Ngon Demo') {
  const recipientId = String(psid || '').trim();
  if (!recipientId || !isMessengerConfigured() || !order) return;

  const items = Array.isArray(order.items) ? order.items : [];
  const itemsSummary = items.map((i) => `${i.qty}× ${i.name}`).join(', ') || 'Đơn hàng của bạn';
  const totalText = formatVndSimple(order.total_amount);
  const isCod = order.payment_method === 'cod' && !['paid', 'cod_settled'].includes(order.payment_status);

  let text = '';
  switch (order.order_status) {
    case 'pending_confirm':
      text = `✅ ${shopName} đã nhận đơn của bạn (${totalText})!\n🍜 Món: ${itemsSummary}\nBếp đang tiếp nhận và chuẩn bị chế biến ngay nhé.`;
      break;
    case 'cooking':
      text = `🔥 Bếp ${shopName} đang nấu đơn của bạn rồi nhé!\n🍜 Món: ${itemsSummary}`;
      break;
    case 'ready':
      text = `🍜 Món của bạn đã nấu xong nóng hổi! Mời bạn ghé ${shopName} nhận đồ nhé.`;
      break;
    case 'delivering':
      text = `🛵 Đơn hàng của bạn đã nấu xong và đang trên đường giao đến bạn!\n${isCod ? `💵 Vui lòng chuẩn bị số tiền: ${totalText} khi nhận hàng nhé!` : `✅ Đã thanh toán chuyển khoản (${totalText}) — Không cần trả thêm.`}`;
      break;
    case 'completed':
      text = `🎉 Đơn hàng đã hoàn thành! Cảm ơn bạn đã ủng hộ ${shopName} ❤️`;
      break;
    case 'cancelled':
      text = `❌ Đơn hàng của bạn đã bị hủy${order.cancel_reason ? ` (${order.cancel_reason})` : ''}. Nếu cần hỗ trợ vui lòng nhắn tin hoặc gọi trực tiếp cho quán nhé.`;
      break;
    case 'boom':
      text = `⚠️ Quán chưa liên hệ giao được đơn cho bạn${order.cancel_reason ? ` (${order.cancel_reason})` : ''}. Vui lòng nhắn lại cho quán nếu cần hỗ trợ.`;
      break;
    default:
      return;
  }

  // Prefer Botcake Public API when configured (works for 100% of real customers without Meta Business Verification)
  if (getBotcakeConfig()) {
    const data = { version: 'v2', content: { messages: [{ type: 'text', text }] } };
    const bcRes = await callBotcakeSendContent(recipientId, data);
    if (!bcRes.ok && !bcRes.skipped) {
      await callBotcakeSendContent(recipientId, data, false);
    }
    return;
  }

  // Fallback to direct Meta Graph API
  const res = await callSendApi({
    recipient: { id: recipientId },
    messaging_type: 'MESSAGE_TAG',
    tag: 'POST_PURCHASE_UPDATE',
    message: { text },
  });
  if (!res.ok && !res.skipped) {
    await callSendApi({
      recipient: { id: recipientId },
      messaging_type: 'RESPONSE',
      message: { text },
    });
  }
}

export function buildMessengerOrderUrl(publicBaseUrl, shopSlug, psid) {
  const baseUrl = (process.env.PUBLIC_BASE_URL?.trim() || publicBaseUrl || DEFAULT_PUBLIC_BASE_URL).replace(/\/+$/, '');
  const url = new URL(`${baseUrl}/`);
  url.searchParams.set('src', 'fb');
  if (shopSlug && shopSlug !== 'quan-nha-meo') url.searchParams.set('shop', shopSlug);
  if (psid) url.searchParams.set('psid', psid);
  return url.href;
}

export function buildShopStatusGreeting(shop, orderUrl) {
  const name = shop.name || 'Bếp Ngon Demo';
  let status = 'open';
  let greetingText = `Chào bạn đến với ${name} 🍜\nBạn có thể đặt món và nhận cập nhật đơn hàng ngay tại đây nhé!`;

  if (Number(shop.is_closed_temp)) {
    status = 'closed';
    greetingText = `🔴 ${name} đang nghỉ bán tạm thời.\n${shop.close_reason || 'Hẹn gặp lại bạn khi quán mở bán nhé!'}`;
  } else if (Number(shop.is_paused)) {
    status = 'paused';
    greetingText = `⏸️ ${name} đang tạm ngưng nhận đơn.\n${shop.pause_message || 'Bạn quay lại sau ít phút nhé!'}`;
  } else if (Number(shop.is_overloaded)) {
    status = 'busy';
    greetingText = `🔥 ${name} đang đông khách. Thời gian chờ dự kiến khoảng ${Number(shop.overload_minutes ?? 35)} phút. Bạn vẫn có thể đặt món trước nhé!`;
  }

  const canOrder = status === 'open' || status === 'busy';
  const message = { type: 'text', text: greetingText };
  if (canOrder) message.buttons = [{ type: 'url', title: '🍜 Đặt món ngay', url: orderUrl }];
  return { status, canOrder, greetingText, version: 'v2', content: { messages: [message] } };
}

export async function handleIncomingMessengerWebhook(body, publicBaseUrl, shop) {
  if (!shop || body?.object !== 'page' || !Array.isArray(body.entry)) return;

  for (const entry of body.entry) {
    const events = Array.isArray(entry?.messaging) ? entry.messaging : [];
    for (const ev of events) {
      const senderId = ev?.sender?.id;
      if (!senderId) continue;
      if (ev?.message?.is_echo) continue;
      if (!ev?.message && !ev?.postback) continue;

      const orderUrl = buildMessengerOrderUrl(publicBaseUrl, shop.slug, senderId);
      const { greetingText, version, content } = buildShopStatusGreeting(shop, orderUrl);
      const button = content.messages[0].buttons?.[0];
      const response = { recipient: { id: senderId }, messaging_type: 'RESPONSE' };
      const message = button ? {
        attachment: {
          type: 'template',
          payload: {
            template_type: 'button',
            text: greetingText,
            buttons: [{ type: 'web_url', url: button.url, title: button.title }],
          },
        },
      } : { text: greetingText };

      let result = await callSendApi({ ...response, message });
      if (button && !result.ok && !result.skipped) {
        result = await callSendApi({ ...response, message: { text: `${greetingText}\n${orderUrl}` } });
      }
      if (!result.ok) await callBotcakeSendContent(senderId, { version, content }, false);
    }
  }
}
