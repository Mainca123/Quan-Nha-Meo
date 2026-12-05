import crypto from 'node:crypto';
import './env.js';

const GRAPH_VERSION = 'v21.0';

function getPageAccessToken() {
  return String(process.env.FB_PAGE_ACCESS_TOKEN || '').trim();
}

export function getMessengerVerifyToken() {
  return String(process.env.FB_VERIFY_TOKEN || 'qnm_messenger_verify_2026').trim();
}

export function isMessengerConfigured() {
  return Boolean(getPageAccessToken());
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

export async function sendOrderStatusNotification(order, psid, shopName = 'Quán Nhà Mèo') {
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
      text = `🛵 Đơn hàng của bạn đã nấu xong và đang trên đường giao đến bạn!\n${isCod ? `💵 Tiền thu hộ (COD): ${totalText}` : `✅ Đã thanh toán chuyển khoản (${totalText}) — Không cần trả thêm.`}`;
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

  // Try official POST_PURCHASE_UPDATE tag first (works even outside 24h window); fallback to RESPONSE inside 24h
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

export async function handleIncomingMessengerWebhook(body, publicBaseUrl) {
  if (!body || body.object !== 'page' || !Array.isArray(body.entry)) return;
  const baseUrl = String(process.env.PUBLIC_BASE_URL || publicBaseUrl || 'https://quan-nha-meo.onrender.com').replace(/\/+$/, '');

  for (const entry of body.entry) {
    const events = Array.isArray(entry?.messaging) ? entry.messaging : [];
    for (const ev of events) {
      const senderId = ev?.sender?.id;
      if (!senderId) continue;
      if (ev?.message?.is_echo) continue;
      if (!ev?.message && !ev?.postback) continue;

      const orderUrl = `${baseUrl}/?src=fb&psid=${encodeURIComponent(senderId)}`;
      const btnRes = await callSendApi({
        recipient: { id: senderId },
        messaging_type: 'RESPONSE',
        message: {
          attachment: {
            type: 'template',
            payload: {
              template_type: 'button',
              text: 'Chào bạn đến với Quán Nhà Mèo 🐱🍜\nBấm nút bên dưới để đặt món nhanh — Bot sẽ tự động nhắn báo từng bước (đã nhận đơn → đang nấu → đang giao) ngay tại đây nhé!',
              buttons: [
                {
                  type: 'web_url',
                  url: orderUrl,
                  title: '🍜 Đặt món ngay',
                },
              ],
            },
          },
        },
      });
      if (!btnRes.ok && !btnRes.skipped) {
        await callSendApi({
          recipient: { id: senderId },
          messaging_type: 'RESPONSE',
          message: {
            text: `Chào bạn đến với Quán Nhà Mèo 🐱🍜\nĐặt món trực tiếp tại đây để nhận thông báo trạng thái đơn tự động:\n${orderUrl}`,
          },
        });
      }
    }
  }
}
