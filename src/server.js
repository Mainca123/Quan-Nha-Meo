import './env.js';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { initDb, getDbType, getDbSchema, queryAll, queryOne, execute, insertReturningId } from './db.js';
import { hashPassword, verifyPassword, signToken, verifyToken, isUsingWeakJwtSecret } from './auth.js';
import { registerShopSse, registerOrderSse, emitShopEvent, emitOrderEvent } from './sse.js';
import { saveMediaAsset, getActiveStorageDriver } from './media.js';
import {
  getMessengerVerifyToken,
  isMessengerConfigured,
  verifyMessengerSignature,
  sendOrderStatusNotification,
  buildMessengerOrderUrl,
  buildShopStatusGreeting,
  handleIncomingMessengerWebhook,
} from './messenger.js';
import { seedIfEmpty } from './seed.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');
const PORT = Number(process.env.PORT || 3000);
const PAYMENT_WEBHOOK_SECRET = process.env.SEPAY_API_KEY || process.env.PAYMENT_WEBHOOK_SECRET || 'quannhameo-sepay-key';

const LOGIN_ATTEMPTS = new Map();
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILS = 10;
const SESSION_COOKIE_NAME = 'qnm_session';

function createRateLimiter({ windowMs, max }) {
  const buckets = new Map();
  return function check(key) {
    const now = Date.now();
    let entry = buckets.get(key);
    if (!entry || now - entry.start > windowMs) {
      entry = { count: 1, start: now };
      buckets.set(key, entry);
      if (buckets.size > 2000) {
        for (const [k, v] of buckets) {
          if (now - v.start > windowMs) buckets.delete(k);
        }
      }
      return { blocked: false };
    }
    entry.count += 1;
    if (entry.count > max) {
      const retrySec = Math.max(1, Math.ceil((windowMs - (now - entry.start)) / 1000));
      return { blocked: true, retrySec };
    }
    return { blocked: false };
  };
}

const trustRateLimit = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 30 });
const orderRateLimit = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 12 });

function parseCookies(req) {
  const header = String(req.headers.cookie || '');
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try { out[k] = decodeURIComponent(v); } catch { out[k] = v; }
  }
  return out;
}

function isHttpsRequest(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https' || Boolean(req.socket?.encrypted);
}

function setSessionCookie(req, res, token) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    'Max-Age=604800',
  ];
  if (isHttpsRequest(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req, res) {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    'Max-Age=0',
  ];
  if (isHttpsRequest(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function getClientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.socket?.remoteAddress || 'unknown';
}

function checkLoginRateLimit(ip) {
  const now = Date.now();
  const entry = LOGIN_ATTEMPTS.get(ip);
  if (!entry || now - entry.firstAt > LOGIN_WINDOW_MS) {
    LOGIN_ATTEMPTS.delete(ip);
    return { blocked: false };
  }
  if (entry.fails >= LOGIN_MAX_FAILS) {
    const retrySec = Math.max(1, Math.ceil((LOGIN_WINDOW_MS - (now - entry.firstAt)) / 1000));
    return { blocked: true, retrySec };
  }
  return { blocked: false };
}

function recordLoginFailure(ip) {
  const now = Date.now();
  const entry = LOGIN_ATTEMPTS.get(ip);
  if (!entry || now - entry.firstAt > LOGIN_WINDOW_MS) {
    LOGIN_ATTEMPTS.set(ip, { fails: 1, firstAt: now });
  } else {
    entry.fails += 1;
  }
  if (LOGIN_ATTEMPTS.size > 2000) {
    for (const [k, v] of LOGIN_ATTEMPTS) {
      if (now - v.firstAt > LOGIN_WINDOW_MS) LOGIN_ATTEMPTS.delete(k);
    }
  }
}

function clearLoginFailure(ip) {
  LOGIN_ATTEMPTS.delete(ip);
}

function safeSecretEqual(a, b) {
  if (!a || !b) return false;
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function applySecurityHeaders(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  const origin = String(req.headers.origin || '').trim();
  const allowed = String(process.env.CORS_ORIGIN || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (origin && allowed.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  }
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

function normalizePhone(raw) {
  return String(raw || '').replace(/[^0-9]/g, '').slice(0, 15);
}

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 512 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      raw += chunk;
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function readBinaryBody(req, maxBytes = 614400) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Ảnh vượt quá 600KB sau nén. Vui lòng chọn ảnh nhỏ hơn.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function detectImageType(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { mime: 'image/webp', ext: 'webp' };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { mime: 'image/png', ext: 'png' };
  }
  return null;
}

function getVietnamTimeMinutes() {
  const now = new Date();
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
  const vn = new Date(utcMs + 7 * 3600000);
  return vn.getHours() * 60 + vn.getMinutes();
}

function parseHm(hm, fallback) {
  const m = String(hm || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallback;
  return Number(m[1]) * 60 + Number(m[2]);
}

function formatShopStatus(shop) {
  return {
    is_closed_temp: Boolean(Number(shop?.is_closed_temp)),
    close_reason: shop?.close_reason || '',
    is_overloaded: Boolean(Number(shop?.is_overloaded)),
    overload_minutes: Number(shop?.overload_minutes ?? 35),
    is_paused: Boolean(Number(shop?.is_paused)),
    pause_message: shop?.pause_message || '',
  };
}

function computeShiftStatus(shop) {
  if (Number(shop.is_closed_temp)) {
    return {
      isOpen: false,
      acceptingOrders: false,
      code: 'closed_temp',
      label: 'Quán hiện đang nghỉ bán tạm thời',
      nextShiftText: shop.close_reason || 'Hẹn gặp lại bạn khi quán mở bán nhé!',
    };
  }
  if (Number(shop.is_paused)) {
    return {
      isOpen: false,
      acceptingOrders: false,
      code: 'paused',
      label: 'Quán đang tạm ngưng nhận đơn',
      nextShiftText: shop.pause_message || 'Vui lòng quay lại sau ít phút hoặc gọi hotline quán.',
    };
  }
  const nowMin = getVietnamTimeMinutes();
  const mOpen = parseHm(shop.morning_open, 570);
  const mClose = parseHm(shop.morning_close, 840);
  const eOpen = parseHm(shop.evening_open, 990);
  const eClose = parseHm(shop.evening_close, 1290);

  if (nowMin >= mOpen && nowMin <= mClose) {
    return {
      isOpen: true,
      acceptingOrders: true,
      code: 'morning',
      label: `Đang mở ca sáng (${shop.morning_open} – ${shop.morning_close})`,
      nextShiftText: `Nghỉ trưa ${shop.morning_close} – ${shop.evening_open}`,
    };
  }
  if (nowMin >= eOpen && nowMin <= eClose) {
    return {
      isOpen: true,
      acceptingOrders: true,
      code: 'evening',
      label: `Đang mở ca tối (${shop.evening_open} – ${shop.evening_close})`,
      nextShiftText: `Nhận đơn đến ${shop.evening_close}`,
    };
  }
  if (nowMin > mClose && nowMin < eOpen) {
    return {
      isOpen: false,
      acceptingOrders: true, // Cho phép đặt trước ca tối
      code: 'midday_break',
      label: `Đang nghỉ trưa chuẩn bị đồ (${shop.morning_close} – ${shop.evening_open})`,
      nextShiftText: `Mở lại ca tối lúc ${shop.evening_open} (vẫn có thể đặt trước)`,
    };
  }
  return {
    isOpen: false,
    acceptingOrders: true, // Cho phép đặt trước / demo test bất kỳ giờ nào
    code: 'closed',
    label: `Ngoài giờ mở cửa (${shop.morning_open}–${shop.morning_close} & ${shop.evening_open}–${shop.evening_close})`,
    nextShiftText: `Mở lại ca sáng lúc ${shop.morning_open} (đặt thử demo vẫn hoạt động)`,
  };
}

function buildVietQrUrl(shop, amount, orderCode) {
  const bankId = encodeURIComponent(shop.bank_id || 'MB');
  const account = encodeURIComponent(shop.bank_account || '0900123456');
  const cleanCode = String(orderCode || '').trim();
  const transferText = /^SEVQR\b/i.test(cleanCode) ? cleanCode : `SEVQR ${cleanCode}`;
  const des = encodeURIComponent(transferText);
  return `https://qr.sepay.vn/img?acc=${account}&bank=${bankId}&amount=${Math.round(amount)}&des=${des}&template=compact`;
}

function formatOrder(row) {
  if (!row) return null;
  let items = [];
  try {
    items = JSON.parse(row.items_json || '[]');
  } catch {
    items = [];
  }
  return {
    ...row,
    id: Number(row.id),
    shop_id: Number(row.shop_id),
    subtotal: Number(row.subtotal),
    ship_fee: Number(row.ship_fee),
    total_amount: Number(row.total_amount),
    customer_marked_paid: Boolean(Number(row.customer_marked_paid)),
    items,
  };
}

function getBankInfo(shop) {
  return {
    bankId: shop.bank_id || 'MB',
    bankAccount: shop.bank_account || '0900123456',
    bankOwner: shop.bank_owner || 'BEP NGON DEMO',
  };
}

async function getShopBySlug(slug) {
  return queryOne('SELECT * FROM shops WHERE slug = ?', [slug || 'quan-nha-meo']);
}

function getRequestBaseUrl(req) {
  return `${isHttpsRequest(req) ? 'https' : 'http'}://${req.headers.host || 'quan-nha-meo.onrender.com'}`;
}

async function writeAudit(shopId, actor, action, targetType, targetId, detail = '') {
  await execute(
    `INSERT INTO audit_logs (shop_id, actor_id, actor_name, actor_role, action, target_type, target_id, detail)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      shopId,
      actor?.id || null,
      actor?.full_name || actor?.username || 'system',
      actor?.role || 'system',
      action,
      targetType,
      String(targetId || ''),
      detail,
    ]
  );
}

async function authenticateRequest(req, _urlObj, allowedRoles = null) {
  let token = '';
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    token = parseCookies(req)[SESSION_COOKIE_NAME] || '';
  }
  const payload = verifyToken(token);
  if (!payload) return null;
  const user = await queryOne('SELECT id, shop_id, username, full_name, phone, role, is_active FROM users WHERE id = ?', [payload.uid]);
  if (!user || !Number(user.is_active)) return null;
  if (allowedRoles && !allowedRoles.includes(user.role)) return { forbidden: true, user };
  return user;
}

function generateOrderCode(prefix = 'QNM') {
  const cleanPrefix = String(prefix || 'QNM').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'QNM';
  const num = Math.floor(1000 + Math.random() * 9000);
  const tail = String(Date.now()).slice(-2);
  return `${cleanPrefix}${num}${tail}`;
}

async function evaluateCustomerTrust(shop, phone) {
  const normalized = normalizePhone(phone);
  const customer = normalized
    ? await queryOne('SELECT * FROM customers WHERE shop_id = ? AND phone = ?', [shop.id, normalized])
    : null;
  const successfulOrders = customer ? Number(customer.successful_orders) : 0;
  const boomCount = customer ? Number(customer.boom_count) : 0;
  const isBlacklisted = customer ? Boolean(Number(customer.is_blacklisted)) : false;
  const codAllowedByHistory = !isBlacklisted && successfulOrders >= 1;
  return {
    phone: normalized,
    knownCustomer: Boolean(customer),
    customerName: customer?.name || '',
    fbName: customer?.fb_name || '',
    lastAddress: customer?.last_address || '',
    successfulOrders,
    boomCount,
    isBlacklisted,
    codAllowedByHistory,
    codMaxAmount: Number(shop.cod_max_amount || 150000),
    bankInfo: getBankInfo(shop),
  };
}

function serveStaticFile(req, res, pathname) {
  let filePath;
  if (pathname === '/' || pathname === '/index.html') {
    filePath = path.join(PUBLIC_DIR, 'index.html');
  } else if (pathname === '/privacy' || pathname === '/data-deletion') {
    filePath = path.join(PUBLIC_DIR, 'privacy.html');
  } else if (
    ['/staff', '/login', '/quanly', '/admin', '/kitchen', '/bep', '/shipper', '/ship'].includes(pathname)
  ) {
    filePath = path.join(PUBLIC_DIR, 'staff.html');
  } else {
    const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
    filePath = path.join(PUBLIC_DIR, safePath);
  }

  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not Found');
    }
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const etag = `W/"${stat.size}-${Math.floor(stat.mtimeMs)}"`;
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304);
      return res.end();
    }
    const isImage = ['.jpg', '.jpeg', '.png', '.webp', '.svg', '.ico'].includes(ext);
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stat.size,
      ETag: etag,
      'Cache-Control': isImage ? 'public, max-age=86400' : 'no-cache',
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

async function handleApi(req, res, urlObj) {
  const method = req.method;
  const pathname = urlObj.pathname;

  // Healthcheck (used by Render & UptimeRobot/Cron-job ping)
  if (method === 'GET' && pathname === '/health') {
    const mem = process.memoryUsage();
    return sendJson(res, 200, {
      ok: true,
      db: getDbType(),
      schema: getDbSchema(),
      storage: getActiveStorageDriver(),
      messenger: isMessengerConfigured(),
      ramMB: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
      heapMB: Math.round((mem.heapUsed / 1024 / 1024) * 10) / 10,
      uptimeSec: Math.round(process.uptime()),
    });
  }

  // ==================== AUTH ====================
  if (method === 'POST' && pathname === '/api/auth/login') {
    const ip = getClientIp(req);
    const limit = checkLoginRateLimit(ip);
    if (limit.blocked) {
      return sendJson(res, 429, { error: `Thử đăng nhập sai quá nhiều lần. Vui lòng thử lại sau ${Math.ceil(limit.retrySec / 60)} phút.` });
    }
    const body = await readJsonBody(req);
    const shop = await getShopBySlug(body.shopSlug || 'quan-nha-meo');
    if (!shop) return sendJson(res, 404, { error: 'Không tìm thấy quán' });
    const username = String(body.username || '').trim().toLowerCase();
    const password = String(body.password || '');
    const user = await queryOne(
      'SELECT * FROM users WHERE shop_id = ? AND LOWER(username) = ?',
      [shop.id, username]
    );
    if (!user || !verifyPassword(password, user.password_hash)) {
      recordLoginFailure(ip);
      return sendJson(res, 401, { error: 'Sai tên đăng nhập hoặc mật khẩu' });
    }
    if (!Number(user.is_active)) {
      return sendJson(res, 403, { error: 'Tài khoản đã bị khóa' });
    }
    clearLoginFailure(ip);
    const token = signToken({ uid: Number(user.id), shopId: Number(user.shop_id), role: user.role });
    setSessionCookie(req, res, token);
    return sendJson(res, 200, {
      token,
      user: {
        id: Number(user.id),
        shop_id: Number(user.shop_id),
        username: user.username,
        full_name: user.full_name,
        phone: user.phone,
        role: user.role,
      },
    });
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    clearSessionCookie(req, res);
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'GET' && pathname === '/api/auth/me') {
    const auth = await authenticateRequest(req, urlObj);
    if (!auth) return sendJson(res, 401, { error: 'Chưa đăng nhập' });
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ') && !parseCookies(req)[SESSION_COOKIE_NAME]) {
      setSessionCookie(req, res, authHeader.slice(7).trim());
    }
    return sendJson(res, 200, { user: auth });
  }

  // ==================== MEDIA ASSETS (CONTENT-ADDRESSED, IMMUTABLE CACHE) ====================
  const mediaMatch = pathname.match(/^\/media\/([a-f0-9]{16,32})\.(webp|jpg|jpeg|png)$/i);
  if (method === 'GET' && mediaMatch) {
    const mediaId = mediaMatch[1].toLowerCase();
    const etag = `"${mediaId}"`;
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, {
        ETag: etag,
        'Cache-Control': 'public, max-age=31536000, immutable',
      });
      return res.end();
    }
    const asset = await queryOne('SELECT mime_type, data FROM media_assets WHERE id = ?', [mediaId]);
    if (!asset || !asset.data) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not Found');
    }
    const buf = Buffer.isBuffer(asset.data) ? asset.data : Buffer.from(asset.data);
    res.writeHead(200, {
      'Content-Type': asset.mime_type || 'image/webp',
      'Content-Length': buf.length,
      'Cache-Control': 'public, max-age=31536000, immutable',
      ETag: etag,
      'X-Content-Type-Options': 'nosniff',
    });
    return res.end(buf);
  }

  // ==================== PUBLIC / CUSTOMER ====================
  if (method === 'GET' && pathname === '/api/public/stream') {
    const shop = await getShopBySlug(urlObj.searchParams.get('shop'));
    if (!shop) return sendJson(res, 404, { error: 'Không tìm thấy quán' });
    return registerShopSse(shop.id, 'public', res);
  }

  if (method === 'GET' && pathname === '/api/public/shop') {
    const shop = await getShopBySlug(urlObj.searchParams.get('shop'));
    if (!shop) return sendJson(res, 404, { error: 'Không tìm thấy quán' });
    const categories = await queryAll(
      'SELECT id, name, slug, sort_order FROM categories WHERE shop_id = ? ORDER BY sort_order ASC, id ASC',
      [shop.id]
    );
    const items = await queryAll(
      'SELECT id, category_id, name, price, description, image_url, option_type, is_available, sort_order FROM menu_items WHERE shop_id = ? AND is_deleted = 0 ORDER BY sort_order ASC, id ASC',
      [shop.id]
    );
    const toppings = await queryAll(
      'SELECT id, name, price, is_available FROM toppings WHERE shop_id = ? ORDER BY sort_order ASC, id ASC',
      [shop.id]
    );
    return sendJson(res, 200, {
      shop: {
        id: Number(shop.id),
        slug: shop.slug,
        name: shop.name,
        tagline: shop.tagline,
        address: shop.address,
        phone: shop.phone,
        email: shop.email,
        morning_open: shop.morning_open,
        morning_close: shop.morning_close,
        evening_open: shop.evening_open,
        evening_close: shop.evening_close,
        ...formatShopStatus(shop),
        cod_max_amount: Number(shop.cod_max_amount || 150000),
        default_ship_fee: Number(shop.default_ship_fee || 15000),
        free_ship_zones_note: shop.free_ship_zones_note,
        bankInfo: getBankInfo(shop),
      },
      categories,
      items: items.map((i) => ({ ...i, id: Number(i.id), category_id: Number(i.category_id), price: Number(i.price), is_available: Boolean(Number(i.is_available)) })),
      toppings: toppings.map((t) => ({ ...t, id: Number(t.id), price: Number(t.price), is_available: Boolean(Number(t.is_available)) })),
      shiftStatus: computeShiftStatus(shop),
    });
  }

  if (method === 'GET' && pathname === '/api/public/bot-greeting') {
    const shop = await getShopBySlug(urlObj.searchParams.get('shop'));
    if (!shop) return sendJson(res, 404, { error: 'Không tìm thấy quán' });
    const orderUrl = buildMessengerOrderUrl(getRequestBaseUrl(req), shop.slug, urlObj.searchParams.get('psid'));
    return sendJson(res, 200, buildShopStatusGreeting(shop, orderUrl));
  }

  if (method === 'GET' && pathname === '/api/public/trust') {
    const rl = trustRateLimit(getClientIp(req));
    if (rl.blocked) {
      return sendJson(res, 429, { error: 'Bạn thao tác kiểm tra quá nhanh. Vui lòng thử lại sau ít phút.' });
    }
    const shop = await getShopBySlug(urlObj.searchParams.get('shop'));
    if (!shop) return sendJson(res, 404, { error: 'Không tìm thấy quán' });
    const phone = urlObj.searchParams.get('phone') || '';
    const trust = await evaluateCustomerTrust(shop, phone);
    return sendJson(res, 200, trust);
  }

  if (method === 'GET' && pathname === '/api/public/orders-by-phone') {
    const rl = trustRateLimit(getClientIp(req));
    if (rl.blocked) {
      return sendJson(res, 429, { error: 'Bạn tra cứu quá nhanh. Vui lòng thử lại sau ít phút.' });
    }
    const shop = await getShopBySlug(urlObj.searchParams.get('shop'));
    if (!shop) return sendJson(res, 404, { error: 'Không tìm thấy quán' });
    const phone = normalizePhone(urlObj.searchParams.get('phone') || '');
    if (phone.length < 9) {
      return sendJson(res, 400, { error: 'Vui lòng nhập số điện thoại hợp lệ (tối thiểu 9 số).' });
    }
    const rows = await queryAll(
      `SELECT * FROM orders
       WHERE shop_id = ? AND customer_phone = ?
         AND order_status IN ('pending_payment', 'pending_confirm', 'cooking', 'ready', 'delivering')
       ORDER BY id DESC
       LIMIT 10`,
      [shop.id, phone]
    );
    const bankInfo = getBankInfo(shop);
    const orders = rows.map((row) => {
      const order = formatOrder(row);
      const vietqrUrl = order.payment_method === 'vietqr' && order.payment_status === 'waiting_transfer'
        ? buildVietQrUrl(shop, order.total_amount, order.order_code)
        : null;
      return { order, vietqrUrl, bankInfo };
    });
    return sendJson(res, 200, { orders, bankInfo });
  }

  if (method === 'POST' && pathname === '/api/public/orders') {
    const rl = orderRateLimit(getClientIp(req));
    if (rl.blocked) {
      return sendJson(res, 429, { error: 'Bạn đã gửi quá nhiều đơn trong thời gian ngắn. Vui lòng chờ vài phút rồi thử lại.' });
    }
    const body = await readJsonBody(req);
    const shop = await getShopBySlug(body.shopSlug || 'quan-nha-meo');
    if (!shop) return sendJson(res, 404, { error: 'Không tìm thấy quán' });
    if (Number(shop.is_closed_temp)) {
      return sendJson(res, 400, {
        error: 'Quán hiện đang nghỉ bán tạm thời' + (shop.close_reason ? ': ' + shop.close_reason : '.'),
      });
    }
    if (Number(shop.is_paused)) {
      return sendJson(res, 400, { error: shop.pause_message || 'Quán đang tạm ngưng nhận đơn.' });
    }

    const customerName = String(body.customerName || '').trim();
    const customerPhone = normalizePhone(body.customerPhone);
    const fbName = String(body.fbName || '').trim().slice(0, 100);
    const incomingPsid = String(body.fbPsid || '').trim().replace(/[^0-9A-Za-z_-]/g, '').slice(0, 64);
    const source = ['web', 'fb', 'qr'].includes(body.source) ? body.source : 'web';
    const fulfillmentType = body.fulfillmentType === 'pickup' ? 'pickup' : 'delivery';
    const shippingZone = ['b8', 'b9_dhtn', 'other'].includes(body.shippingZone) ? body.shippingZone : 'b8';
    const address = String(body.address || '').trim();
    const pickupTime = String(body.pickupTime || '').trim();
    const note = String(body.note || '').trim().slice(0, 300);

    if (!customerName) return sendJson(res, 400, { error: 'Vui lòng nhập tên người nhận' });
    if (customerPhone.length < 9) return sendJson(res, 400, { error: 'Số điện thoại không hợp lệ' });
    if (fulfillmentType === 'delivery' && !address) {
      return sendJson(res, 400, { error: 'Vui lòng nhập địa chỉ giao hàng' });
    }
    if (!Array.isArray(body.items) || body.items.length === 0) {
      return sendJson(res, 400, { error: 'Giỏ hàng đang trống' });
    }

    // Validate items & compute prices server-side (anti-tamper!)
    const allToppings = await queryAll('SELECT * FROM toppings WHERE shop_id = ?', [shop.id]);
    const toppingMap = new Map(allToppings.map((t) => [Number(t.id), t]));
    const parsedItems = [];
    let subtotal = 0;

    for (const reqItem of body.items) {
      const qty = Math.max(1, Math.min(50, Math.floor(Number(reqItem.qty) || 1)));
      const dbItem = await queryOne(
        'SELECT * FROM menu_items WHERE id = ? AND shop_id = ? AND is_deleted = 0',
        [Number(reqItem.itemId), shop.id]
      );
      if (!dbItem) return sendJson(res, 400, { error: 'Có món không tồn tại trong thực đơn' });
      if (!Number(dbItem.is_available)) {
        return sendJson(res, 400, { error: `Món "${dbItem.name}" vừa hết hàng, vui lòng bỏ khỏi giỏ.` });
      }

      const chosenToppings = [];
      let toppingUnitTotal = 0;
      if (Array.isArray(reqItem.toppingIds)) {
        for (const tid of reqItem.toppingIds) {
          const top = toppingMap.get(Number(tid));
          if (top && Number(top.is_available)) {
            chosenToppings.push({ id: Number(top.id), name: top.name, price: Number(top.price) });
            toppingUnitTotal += Number(top.price);
          }
        }
      }

      const unitPrice = Number(dbItem.price) + toppingUnitTotal;
      const lineTotal = unitPrice * qty;
      subtotal += lineTotal;

      parsedItems.push({
        itemId: Number(dbItem.id),
        name: dbItem.name,
        optionType: dbItem.option_type,
        basePrice: Number(dbItem.price),
        qty,
        spicyLevel: dbItem.option_type === 'noodle' ? Math.max(0, Math.min(7, Number(reqItem.spicyLevel ?? 0))) : null,
        separateBroth: dbItem.option_type === 'noodle' ? Boolean(reqItem.separateBroth) : false,
        sugarLevel: dbItem.option_type === 'drink' ? String(reqItem.sugarLevel || '100%') : '',
        iceLevel: dbItem.option_type === 'drink' ? String(reqItem.iceLevel || 'Bình thường') : '',
        toppings: chosenToppings,
        itemNote: String(reqItem.itemNote || '').trim().slice(0, 150),
        unitPrice,
        lineTotal,
      });
    }

    const shipFee =
      fulfillmentType === 'pickup' || shippingZone === 'b8' || shippingZone === 'b9_dhtn'
        ? 0
        : Number(shop.default_ship_fee || 15000);
    const totalAmount = subtotal + shipFee;

    // Anti-boom & COD policy check
    const trust = await evaluateCustomerTrust(shop, customerPhone);
    const codAllowedNow =
      !trust.isBlacklisted &&
      trust.codAllowedByHistory &&
      totalAmount <= Number(shop.cod_max_amount || 150000) &&
      (fulfillmentType === 'pickup' || shippingZone === 'b8' || shippingZone === 'b9_dhtn');

    let paymentMethod = body.paymentMethod === 'cod' ? 'cod' : 'vietqr';
    if (paymentMethod === 'cod' && !codAllowedNow) {
      return sendJson(res, 400, {
        error: trust.isBlacklisted
          ? 'Số điện thoại này cần thanh toán chuyển khoản VietQR trước khi quán chế biến.'
          : 'Đơn này cần thanh toán trước qua VietQR (áp dụng cho khách mới, đơn trên ' +
            Number(shop.cod_max_amount || 150000).toLocaleString('vi-VN') +
            'đ hoặc giao ngoài vùng freeship).',
      });
    }

    // Upsert customer record
    let customer = await queryOne('SELECT * FROM customers WHERE shop_id = ? AND phone = ?', [shop.id, customerPhone]);
    const effectivePsid = incomingPsid || String(customer?.fb_psid || '').trim();
    let customerId;
    if (!customer) {
      customerId = await insertReturningId(
        `INSERT INTO customers (shop_id, phone, name, fb_name, fb_psid, last_address) VALUES (?, ?, ?, ?, ?, ?)`,
        [shop.id, customerPhone, customerName, fbName, effectivePsid, address]
      );
    } else {
      customerId = Number(customer.id);
      await execute(
        `UPDATE customers SET name = ?, fb_name = CASE WHEN ? != '' THEN ? ELSE fb_name END,
         fb_psid = CASE WHEN ? != '' THEN ? ELSE fb_psid END,
         last_address = CASE WHEN ? != '' THEN ? ELSE last_address END, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [customerName, fbName, fbName, effectivePsid, effectivePsid, address, address, customerId]
      );
    }

    const orderCode = generateOrderCode(shop.sepay_prefix || 'QNM');
    // VietQR starts at pending_payment (NOT pushed to kitchen alarm until paid/confirmed)
    // Approved COD goes directly to pending_confirm (rings kitchen alarm immediately)
    const paymentStatus = paymentMethod === 'cod' ? 'unpaid_cod' : 'waiting_transfer';
    const orderStatus = paymentMethod === 'cod' ? 'pending_confirm' : 'pending_payment';

    const orderId = await insertReturningId(
      `INSERT INTO orders (
        shop_id, order_code, customer_id, customer_name, customer_phone, fb_name, fb_psid, source,
        fulfillment_type, shipping_zone, address, pickup_time, note,
        items_json, subtotal, ship_fee, total_amount,
        payment_method, payment_status, order_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        shop.id,
        orderCode,
        customerId,
        customerName,
        customerPhone,
        fbName,
        effectivePsid,
        source,
        fulfillmentType,
        shippingZone,
        address,
        pickupTime,
        note,
        JSON.stringify(parsedItems),
        subtotal,
        shipFee,
        totalAmount,
        paymentMethod,
        paymentStatus,
        orderStatus,
      ]
    );

    const created = formatOrder(await queryOne('SELECT * FROM orders WHERE id = ?', [orderId]));
    const vietqrUrl = paymentMethod === 'vietqr' ? buildVietQrUrl(shop, totalAmount, orderCode) : '';

    // Notify admin (all orders) and kitchen (only if order_status === pending_confirm)
    emitShopEvent(shop.id, 'new_order', { order: created });
    if (orderStatus === 'pending_confirm') {
      sendOrderStatusNotification(created, effectivePsid, shop.name).catch(() => {});
    }

    return sendJson(res, 201, {
      order: created,
      vietqrUrl,
      bankInfo: getBankInfo(shop),
    });
  }

  if (method === 'GET' && pathname === '/api/public/orders-status') {
    const raw = String(urlObj.searchParams.get('codes') || '');
    const codes = raw
      .split(',')
      .map((c) => c.trim().toUpperCase())
      .filter((c) => /^[A-Z0-9_-]{3,24}$/.test(c))
      .slice(0, 20);
    if (codes.length === 0) return sendJson(res, 200, { orders: [] });
    const placeholders = codes.map(() => '?').join(', ');
    const rows = await queryAll(
      `SELECT order_code, order_status, payment_status FROM orders WHERE order_code IN (${placeholders})`,
      codes
    );
    return sendJson(res, 200, { orders: rows });
  }

  // Order detail / cancel / mark-transferred / SSE stream / one-time QR download proxy
  const publicOrderMatch = pathname.match(/^\/api\/public\/orders\/([A-Za-z0-9_-]+)(\/(cancel|mark-transferred|stream|qr))?$/);
  if (publicOrderMatch) {
    const code = publicOrderMatch[1];
    const action = publicOrderMatch[3] || '';
    const orderRow = await queryOne('SELECT * FROM orders WHERE order_code = ?', [code]);
    if (!orderRow) return sendJson(res, 404, { error: 'Không tìm thấy đơn hàng' });
    const shop = await queryOne('SELECT * FROM shops WHERE id = ?', [orderRow.shop_id]);

    if (method === 'GET' && !action) {
      const formatted = formatOrder(orderRow);
      const isQrActive = formatted.payment_method === 'vietqr'
        && formatted.payment_status === 'waiting_transfer'
        && formatted.order_status === 'pending_payment';
      return sendJson(res, 200, {
        order: formatted,
        vietqrUrl: isQrActive ? buildVietQrUrl(shop, formatted.total_amount, formatted.order_code) : '',
        bankInfo: getBankInfo(shop),
      });
    }

    if (method === 'GET' && action === 'qr') {
      if (
        orderRow.payment_method !== 'vietqr'
        || orderRow.payment_status !== 'waiting_transfer'
        || orderRow.order_status !== 'pending_payment'
      ) {
        res.writeHead(410, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end('Mã QR đã hết hiệu lực hoặc đơn đã thanh toán.');
      }
      const qrUrl = buildVietQrUrl(shop, orderRow.total_amount, orderRow.order_code);
      const upstream = await fetch(qrUrl, { signal: AbortSignal.timeout(10000) });
      if (!upstream.ok) {
        return sendJson(res, 502, { error: 'Không tạo được ảnh mã QR. Vui lòng thử lại.' });
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      const isDownload = urlObj.searchParams.get('download') === '1';
      const headers = {
        'Content-Type': upstream.headers.get('content-type') || 'image/png',
        'Content-Length': buf.length,
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      };
      if (isDownload) {
        headers['Content-Disposition'] = 'attachment; filename="QR-ThanhToan-QuanNhaMeo.png"';
      }
      res.writeHead(200, headers);
      return res.end(buf);
    }

    if (method === 'GET' && action === 'stream') {
      return registerOrderSse(code, res);
    }

    if (method === 'POST' && action === 'mark-transferred') {
      if (orderRow.payment_status === 'waiting_transfer') {
        await execute('UPDATE orders SET customer_marked_paid = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [orderRow.id]);
        const updated = formatOrder(await queryOne('SELECT * FROM orders WHERE id = ?', [orderRow.id]));
        emitShopEvent(shop.id, 'order_updated', { order: updated });
        emitOrderEvent(code, 'order_updated', { order: updated });
        return sendJson(res, 200, { order: updated });
      }
      return sendJson(res, 200, { order: formatOrder(orderRow) });
    }

    if (method === 'POST' && action === 'cancel') {
      const body = await readJsonBody(req);
      const phone = normalizePhone(body.phone);
      if (phone && phone !== orderRow.customer_phone) {
        return sendJson(res, 403, { error: 'Số điện thoại không khớp đơn hàng' });
      }
      if (!['pending_payment', 'pending_confirm'].includes(orderRow.order_status)) {
        return sendJson(res, 400, {
          error: 'Bếp đã bắt đầu chế biến nên không thể tự hủy. Vui lòng gọi hotline quán: ' + (shop.phone || '0900123456'),
        });
      }
      const nextPayStatus = orderRow.payment_status === 'paid' ? 'refund_needed' : orderRow.payment_status;
      await execute(
        'UPDATE orders SET order_status = ?, payment_status = ?, cancel_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        ['cancelled', nextPayStatus, String(body.reason || 'Khách tự hủy').slice(0, 200), orderRow.id]
      );
      const updated = formatOrder(await queryOne('SELECT * FROM orders WHERE id = ?', [orderRow.id]));
      emitShopEvent(shop.id, 'order_updated', { order: updated });
      emitOrderEvent(code, 'order_updated', { order: updated });
      sendOrderStatusNotification(updated, orderRow.fb_psid, shop.name).catch(() => {});
      return sendJson(res, 200, { order: updated });
    }
  }

  // ==================== FACEBOOK MESSENGER BOT WEBHOOK ====================
  if (pathname === '/api/webhooks/messenger') {
    if (method === 'GET') {
      const mode = urlObj.searchParams.get('hub.mode');
      const token = urlObj.searchParams.get('hub.verify_token') || '';
      const challenge = urlObj.searchParams.get('hub.challenge') || '';
      if (mode === 'subscribe' && safeSecretEqual(token, getMessengerVerifyToken())) {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end(challenge);
      }
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Forbidden');
    }
    if (method === 'POST') {
      const rawBuf = await readBinaryBody(req, 512 * 1024);
      if (!verifyMessengerSignature(rawBuf, req.headers['x-hub-signature-256'])) {
        console.warn('[Messenger] Rejected webhook: invalid X-Hub-Signature-256 (check FB_APP_SECRET)');
        return sendJson(res, 403, { error: 'Invalid Messenger signature' });
      }
      let payload = {};
      try { payload = JSON.parse(rawBuf.toString('utf8') || '{}'); } catch {}
      console.log('[Messenger] Webhook received, entries:', Array.isArray(payload.entry) ? payload.entry.length : 0);
      const baseUrl = getRequestBaseUrl(req);
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('EVENT_RECEIVED');
      getShopBySlug(urlObj.searchParams.get('shop'))
        .then((shop) => handleIncomingMessengerWebhook(payload, baseUrl, shop))
        .catch((err) => console.error('[Messenger] Webhook processing error:', err.message));
      return;
    }
  }

  // ==================== SEPAY AUTOMATIC PAYMENT WEBHOOK ====================
  // Official SePay Webhook: POST /api/webhooks/sepay (alias: /api/webhooks/payment)
  // Header: Authorization: Apikey <SEPAY_API_KEY>
  if (method === 'POST' && (pathname === '/api/webhooks/sepay' || pathname === '/api/webhooks/payment')) {
    const authHeader = String(req.headers.authorization || '').trim();
    let incomingKey = '';
    const apiKeyMatch = authHeader.match(/^Apikey\s+(.+)$/i);
    if (apiKeyMatch) {
      incomingKey = apiKeyMatch[1].trim();
    } else if (req.headers['x-webhook-secret']) {
      incomingKey = String(req.headers['x-webhook-secret']).trim();
    } else if (urlObj.searchParams.get('secret')) {
      incomingKey = String(urlObj.searchParams.get('secret')).trim();
    }

    const body = await readJsonBody(req);
    const defaultShop = await getShopBySlug(urlObj.searchParams.get('shop') || 'quan-nha-meo');
    const validKeys = new Set(
      [
        PAYMENT_WEBHOOK_SECRET,
        process.env.SEPAY_API_KEY || '',
        process.env.PAYMENT_WEBHOOK_SECRET || '',
        defaultShop?.sepay_api_key || '',
      ].filter(Boolean)
    );

    // Also allow matching any shop's configured sepay_api_key in multi-tenant setups (constant-time)
    let authedShop = null;
    if (incomingKey && [...validKeys].some((k) => safeSecretEqual(incomingKey, k))) {
      authedShop = defaultShop;
    } else if (incomingKey) {
      authedShop = await queryOne('SELECT * FROM shops WHERE sepay_api_key = ?', [incomingKey]);
    }

    if (!authedShop) {
      return sendJson(res, 401, { success: false, error: 'Unauthorized SePay Apikey' });
    }

    const transferType = String(body.transferType || 'in').toLowerCase();
    if (transferType !== 'in') {
      return sendJson(res, 200, { success: true, ignored: 'not_incoming_transfer' });
    }

    const sepayId = body.id != null
      ? String(body.id)
      : String(body.referenceCode || `manual-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

    // Idempotency check: prevent duplicate webhook processing
    const existingTx = await queryOne('SELECT * FROM sepay_transactions WHERE sepay_id = ?', [sepayId]);
    if (existingTx) {
      return sendJson(res, 200, { success: true, duplicate: true, orderCode: existingTx.matched_order_code || '' });
    }

    const gateway = String(body.gateway || '');
    const transactionDate = String(body.transactionDate || '');
    const accountNumber = String(body.accountNumber || '');
    const subAccount = String(body.subAccount || '');
    const parsedCode = String(body.code || '').toUpperCase().trim();
    const content = String(body.content || '').trim();
    const description = String(body.description || '').trim();
    const amount = Math.round(Number(body.transferAmount ?? body.amount ?? 0));
    const referenceCode = String(body.referenceCode || sepayId);

    const prefix = String(authedShop.sepay_prefix || 'QNM').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'QNM';
    const codeRegex = new RegExp(`(${prefix}|QNM)\\d+`, 'i');
    const searchText = `${parsedCode} ${content} ${description}`.toUpperCase();
    const codeMatch = searchText.match(codeRegex);
    const extractedCode = codeMatch ? codeMatch[0].toUpperCase() : '';

    let orderRow = null;
    if (extractedCode) {
      orderRow = await queryOne('SELECT * FROM orders WHERE order_code = ?', [extractedCode]);
    }

    let txStatus = 'unmatched';
    let txNote = 'Không tìm thấy mã đơn khớp';

    if (orderRow) {
      if (orderRow.payment_status === 'paid') {
        txStatus = 'already_paid';
        txNote = 'Mã QR chỉ dùng 1 lần — đơn đã thanh toán trước đó';
      } else if (['cancelled', 'boom', 'completed'].includes(orderRow.order_status)) {
        txStatus = 'already_paid';
        txNote = `Mã QR đã hết hiệu lực (đơn ở trạng thái ${orderRow.order_status}) — kiểm tra hoàn tiền`;
      } else if (amount < Number(orderRow.total_amount)) {
        txStatus = 'underpaid';
        txNote = `Chuyển thiếu tiền: nhận ${amount}đ / cần ${orderRow.total_amount}đ`;
        await writeAudit(orderRow.shop_id, null, 'sepay_underpaid', 'order', orderRow.order_code, txNote);
      } else {
        txStatus = 'matched';
        txNote = `SePay xác nhận tự động ${amount}đ (${gateway || 'Bank'})`;
        const nextOrderStatus = orderRow.order_status === 'pending_payment' ? 'pending_confirm' : orderRow.order_status;
        await execute(
          'UPDATE orders SET payment_status = ?, order_status = ?, payment_ref = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          ['paid', nextOrderStatus, `sepay:${referenceCode}`, orderRow.id]
        );
        await writeAudit(orderRow.shop_id, null, 'sepay_webhook_paid', 'order', orderRow.order_code, txNote);
        const updated = formatOrder(await queryOne('SELECT * FROM orders WHERE id = ?', [orderRow.id]));
        emitShopEvent(orderRow.shop_id, 'new_order', { order: updated });
        emitOrderEvent(orderRow.order_code, 'order_updated', { order: updated });
        sendOrderStatusNotification(updated, orderRow.fb_psid, authedShop.name).catch(() => {});
      }
    }

    await execute(
      `INSERT INTO sepay_transactions (
        shop_id, sepay_id, gateway, transaction_date, account_number, sub_account,
        code, content, transfer_type, transfer_amount, reference_code,
        matched_order_id, matched_order_code, status, note, raw_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        orderRow?.shop_id || authedShop.id,
        sepayId,
        gateway,
        transactionDate,
        accountNumber,
        subAccount,
        extractedCode || parsedCode,
        content || description,
        transferType,
        amount,
        referenceCode,
        orderRow?.id || null,
        orderRow?.order_code || extractedCode,
        txStatus,
        txNote,
        JSON.stringify(body).slice(0, 2000),
      ]
    );

    return sendJson(res, 200, {
      success: true,
      status: txStatus,
      orderCode: orderRow?.order_code || extractedCode,
    });
  }

  // ==================== KITCHEN / STAFF ====================
  if (pathname.startsWith('/api/kitchen/')) {
    const user = await authenticateRequest(req, urlObj, ['staff', 'kitchen', 'shipper', 'admin']);
    if (!user) return sendJson(res, 401, { error: 'Chưa đăng nhập' });
    if (user.forbidden) return sendJson(res, 403, { error: 'Không có quyền truy cập khu vực Bếp' });

    if (method === 'GET' && pathname === '/api/kitchen/stream') {
      return registerShopSse(user.shop_id, 'kitchen', res);
    }

    if (method === 'GET' && pathname === '/api/kitchen/orders') {
      const rows = await queryAll(
        `SELECT * FROM orders
         WHERE shop_id = ? AND order_status IN ('pending_confirm', 'cooking', 'ready')
         ORDER BY created_at ASC, id ASC
         LIMIT 100`,
        [user.shop_id]
      );
      return sendJson(res, 200, { orders: rows.map(formatOrder) });
    }

    if (method === 'GET' && pathname === '/api/kitchen/menu') {
      const categories = await queryAll('SELECT * FROM categories WHERE shop_id = ? ORDER BY sort_order ASC', [user.shop_id]);
      const items = await queryAll('SELECT * FROM menu_items WHERE shop_id = ? AND is_deleted = 0 ORDER BY category_id ASC, sort_order ASC', [user.shop_id]);
      const toppings = await queryAll('SELECT * FROM toppings WHERE shop_id = ? ORDER BY sort_order ASC', [user.shop_id]);
      return sendJson(res, 200, {
        categories,
        items: items.map((i) => ({ ...i, id: Number(i.id), price: Number(i.price), is_available: Boolean(Number(i.is_available)) })),
        toppings: toppings.map((t) => ({ ...t, id: Number(t.id), price: Number(t.price), is_available: Boolean(Number(t.is_available)) })),
      });
    }

    const kitchenOrderStatusMatch = pathname.match(/^\/api\/kitchen\/orders\/(\d+)\/status$/);
    if (method === 'PATCH' && kitchenOrderStatusMatch) {
      const orderId = Number(kitchenOrderStatusMatch[1]);
      const body = await readJsonBody(req);
      const nextStatus = body.status;
      if (!['cooking', 'ready', 'delivering', 'completed'].includes(nextStatus)) {
        return sendJson(res, 400, { error: 'Trạng thái không hợp lệ cho bếp' });
      }
      const orderRow = await queryOne('SELECT * FROM orders WHERE id = ? AND shop_id = ?', [orderId, user.shop_id]);
      if (!orderRow) return sendJson(res, 404, { error: 'Không tìm thấy đơn' });
      if (orderRow.order_status === 'pending_payment') {
        return sendJson(res, 400, { error: 'Đơn chưa thanh toán VietQR, chưa được phép nấu!' });
      }

      if (nextStatus === 'delivering') {
        await execute(
          'UPDATE orders SET order_status = ?, shipper_id = ?, shipper_name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          ['delivering', user.id, user.full_name, orderId]
        );
      } else if (nextStatus === 'completed') {
        if (orderRow.fulfillment_type !== 'pickup') {
          return sendJson(res, 400, { error: 'Đơn giao hàng vui lòng bấm Hoàn thành tại mục Giao hàng' });
        }
        const nextPayStatus = orderRow.payment_method === 'cod' ? 'cod_settled' : orderRow.payment_status;
        await execute(
          'UPDATE orders SET order_status = ?, payment_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          ['completed', nextPayStatus, orderId]
        );
        if (orderRow.customer_id) {
          await execute('UPDATE customers SET successful_orders = successful_orders + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [orderRow.customer_id]);
        }
      } else {
        await execute('UPDATE orders SET order_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [nextStatus, orderId]);
      }

      await writeAudit(user.shop_id, user, `kitchen_${nextStatus}`, 'order', orderRow.order_code, nextStatus === 'delivering' ? 'Nấu xong — chuyển thẳng sang đi giao' : `Bếp chuyển sang ${nextStatus}`);
      const updated = formatOrder(await queryOne('SELECT * FROM orders WHERE id = ?', [orderId]));
      emitShopEvent(user.shop_id, 'order_updated', { order: updated });
      emitOrderEvent(orderRow.order_code, 'order_updated', { order: updated });
      sendOrderStatusNotification(updated, orderRow.fb_psid).catch(() => {});
      return sendJson(res, 200, { order: updated });
    }

    const kitchenAvailMatch = pathname.match(/^\/api\/kitchen\/items\/(\d+)\/availability$/);
    if (method === 'PATCH' && kitchenAvailMatch) {
      const itemId = Number(kitchenAvailMatch[1]);
      const body = await readJsonBody(req);
      const isAvailable = body.is_available ? 1 : 0;
      const item = await queryOne('SELECT * FROM menu_items WHERE id = ? AND shop_id = ?', [itemId, user.shop_id]);
      if (!item) return sendJson(res, 404, { error: 'Không tìm thấy món' });
      await execute('UPDATE menu_items SET is_available = ? WHERE id = ?', [isAvailable, itemId]);
      await writeAudit(user.shop_id, user, 'toggle_item_availability', 'menu_item', itemId, `${item.name}: ${isAvailable ? 'Có hàng' : 'Hết món'}`);
      emitShopEvent(user.shop_id, 'menu_updated', { itemId, is_available: Boolean(isAvailable) });
      return sendJson(res, 200, { ok: true, itemId, is_available: Boolean(isAvailable) });
    }
  }

  // ==================== SHIPPER ====================
  if (pathname.startsWith('/api/shipper/')) {
    const user = await authenticateRequest(req, urlObj, ['staff', 'shipper', 'kitchen', 'admin']);
    if (!user) return sendJson(res, 401, { error: 'Chưa đăng nhập' });
    if (user.forbidden) return sendJson(res, 403, { error: 'Không có quyền truy cập khu vực Giao hàng' });

    if (method === 'GET' && pathname === '/api/shipper/stream') {
      return registerShopSse(user.shop_id, 'shipper', res);
    }

    if (method === 'GET' && pathname === '/api/shipper/orders') {
      const readyRows = await queryAll(
        `SELECT * FROM orders WHERE shop_id = ? AND fulfillment_type = 'delivery' AND order_status = 'ready' ORDER BY created_at ASC, id ASC`,
        [user.shop_id]
      );
      const myDeliveringRows = await queryAll(
        `SELECT * FROM orders WHERE shop_id = ? AND order_status = 'delivering' AND (shipper_id = ? OR ? IN ('admin', 'staff')) ORDER BY created_at ASC, id ASC`,
        [user.shop_id, user.id, user.role]
      );
      const completedRows = await queryAll(
        `SELECT * FROM orders WHERE shop_id = ? AND order_status IN ('completed', 'boom') AND (shipper_id = ? OR ? IN ('admin', 'staff')) ORDER BY id DESC LIMIT 40`,
        [user.shop_id, user.id, user.role]
      );
      const cashRow = await queryOne(
        `SELECT COALESCE(SUM(total_amount), 0) AS total FROM orders WHERE shop_id = ? AND payment_status = 'cod_collected' AND (shipper_id = ? OR ? IN ('admin', 'staff'))`,
        [user.shop_id, user.id, user.role]
      );
      return sendJson(res, 200, {
        readyOrders: readyRows.map(formatOrder),
        myDeliveringOrders: myDeliveringRows.map(formatOrder),
        completedToday: completedRows.map(formatOrder),
        cashHoldingTotal: Number(cashRow?.total || 0),
      });
    }

    const shipActionMatch = pathname.match(/^\/api\/shipper\/orders\/(\d+)\/(claim|complete|boom)$/);
    if (method === 'POST' && shipActionMatch) {
      const orderId = Number(shipActionMatch[1]);
      const action = shipActionMatch[2];
      const orderRow = await queryOne('SELECT * FROM orders WHERE id = ? AND shop_id = ?', [orderId, user.shop_id]);
      if (!orderRow) return sendJson(res, 404, { error: 'Không tìm thấy đơn' });

      if (action === 'claim') {
        if (orderRow.order_status !== 'ready') {
          return sendJson(res, 400, { error: 'Đơn này chưa sẵn sàng hoặc đã có người nhận giao' });
        }
        await execute(
          'UPDATE orders SET order_status = ?, shipper_id = ?, shipper_name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          ['delivering', user.id, user.full_name, orderId]
        );
        await writeAudit(user.shop_id, user, 'shipper_claim', 'order', orderRow.order_code, `${user.full_name} nhận giao`);
      } else if (action === 'complete') {
        if (!['delivering', 'ready'].includes(orderRow.order_status)) {
          return sendJson(res, 400, { error: 'Đơn chưa ở trạng thái đi giao' });
        }
        const nextPayStatus = orderRow.payment_method === 'cod' ? 'cod_collected' : orderRow.payment_status;
        await execute(
          `UPDATE orders SET order_status = ?, payment_status = ?,
           shipper_id = COALESCE(shipper_id, ?), shipper_name = CASE WHEN shipper_name = '' THEN ? ELSE shipper_name END,
           updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          ['completed', nextPayStatus, user.id, user.full_name, orderId]
        );
        if (orderRow.customer_id) {
          await execute(
            'UPDATE customers SET successful_orders = successful_orders + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
            [orderRow.customer_id]
          );
        }
        await writeAudit(
          user.shop_id,
          user,
          'shipper_complete',
          'order',
          orderRow.order_code,
          orderRow.payment_method === 'cod' ? `Đã giao & thu hộ ${orderRow.total_amount}đ` : 'Đã giao (đơn đã chuyển khoản)'
        );
      } else if (action === 'boom') {
        const body = await readJsonBody(req);
        const reason = String(body.reason || '').trim();
        if (!reason) return sendJson(res, 400, { error: 'Vui lòng nhập lý do khách không nhận hàng' });
        await execute(
          'UPDATE orders SET order_status = ?, cancel_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          ['boom', reason.slice(0, 200), orderId]
        );
        if (orderRow.customer_id) {
          await execute(
            `UPDATE customers SET boom_count = boom_count + 1, is_blacklisted = 1,
             note = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
            [`Bom đơn ${orderRow.order_code}: ${reason.slice(0, 120)}`, orderRow.customer_id]
          );
        }
        await writeAudit(user.shop_id, user, 'shipper_report_boom', 'order', orderRow.order_code, `Khách ${orderRow.customer_phone} bom hàng: ${reason}`);
      }

      const updated = formatOrder(await queryOne('SELECT * FROM orders WHERE id = ?', [orderId]));
      emitShopEvent(user.shop_id, 'order_updated', { order: updated });
      emitOrderEvent(orderRow.order_code, 'order_updated', { order: updated });
      if (action === 'complete' || action === 'boom') {
        sendOrderStatusNotification(updated, orderRow.fb_psid).catch(() => {});
      }
      return sendJson(res, 200, { order: updated });
    }
  }

  // ==================== STAFF DAILY OPERATIONS (UNIFIED) ====================
  if (pathname.startsWith('/api/staff/')) {
    const user = await authenticateRequest(req, urlObj, ['staff', 'kitchen', 'shipper', 'admin']);
    if (!user) return sendJson(res, 401, { error: 'Chưa đăng nhập' });
    if (user.forbidden) return sendJson(res, 403, { error: 'Không có quyền truy cập khu vực Nhân viên' });

    if (method === 'GET' && pathname === '/api/staff/pending-transfers') {
      const rows = await queryAll(
        `SELECT * FROM orders WHERE shop_id = ? AND order_status = 'pending_payment' ORDER BY created_at ASC, id ASC LIMIT 50`,
        [user.shop_id]
      );
      const shop = await queryOne('SELECT * FROM shops WHERE id = ?', [user.shop_id]);
      return sendJson(res, 200, {
        orders: rows.map(formatOrder),
        shopStatus: formatShopStatus(shop),
      });
    }

    if (method === 'POST' && pathname === '/api/staff/verify-transfer') {
      const body = await readJsonBody(req);
      let orderRow = null;
      const rawText = String(body.rawText || body.orderCode || '').toUpperCase().trim();
      const parsedAmount = Number(body.amount || 0);

      if (body.orderId) {
        orderRow = await queryOne('SELECT * FROM orders WHERE id = ? AND shop_id = ?', [Number(body.orderId), user.shop_id]);
      } else if (rawText) {
        const match = rawText.match(/QNM\d+/);
        if (!match) {
          return sendJson(res, 400, { error: 'Không tìm thấy mã đơn hợp lệ (dạng QNMxxxxxx) trong nội dung vừa dán.' });
        }
        orderRow = await queryOne('SELECT * FROM orders WHERE order_code = ? AND shop_id = ?', [match[0], user.shop_id]);
      }

      if (!orderRow) return sendJson(res, 404, { error: 'Không tìm thấy đơn hàng khớp với mã chuyển khoản này.' });
      if (orderRow.payment_status === 'paid') {
        return sendJson(res, 200, { alreadyPaid: true, order: formatOrder(orderRow) });
      }
      if (parsedAmount > 0 && parsedAmount < Number(orderRow.total_amount)) {
        return sendJson(res, 400, {
          error: `Số tiền nhận (${parsedAmount.toLocaleString('vi-VN')}đ) nhỏ hơn tổng đơn (${Number(orderRow.total_amount).toLocaleString('vi-VN')}đ).`,
        });
      }

      const nextStatus = orderRow.order_status === 'pending_payment' ? 'pending_confirm' : orderRow.order_status;
      await execute(
        'UPDATE orders SET payment_status = ?, order_status = ?, payment_ref = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        ['paid', nextStatus, rawText ? `code_match_${user.username}` : `staff_confirm_${user.username}`, orderRow.id]
      );
      await writeAudit(
        user.shop_id,
        user,
        'staff_verify_transfer',
        'order',
        orderRow.order_code,
        `Nhận diện mã & xác nhận CK ${orderRow.total_amount}đ (đẩy xuống bếp)`
      );
      const updated = formatOrder(await queryOne('SELECT * FROM orders WHERE id = ?', [orderRow.id]));
      emitShopEvent(user.shop_id, 'new_order', { order: updated });
      emitOrderEvent(orderRow.order_code, 'order_updated', { order: updated });
      sendOrderStatusNotification(updated, orderRow.fb_psid).catch(() => {});
      return sendJson(res, 200, { ok: true, order: updated });
    }

    if (method === 'GET' && pathname === '/api/staff/shop-status') {
      const shop = await queryOne('SELECT * FROM shops WHERE id = ?', [user.shop_id]);
      return sendJson(res, 200, { shopStatus: formatShopStatus(shop) });
    }

    if (method === 'PATCH' && pathname === '/api/staff/shop-status') {
      const body = await readJsonBody(req);
      const sets = [];
      const params = [];
      if (body.is_overloaded !== undefined) { sets.push('is_overloaded = ?'); params.push(body.is_overloaded ? 1 : 0); }
      if (body.overload_minutes !== undefined) { sets.push('overload_minutes = ?'); params.push(Math.max(0, Number(body.overload_minutes) || 0)); }
      if (body.is_paused !== undefined) { sets.push('is_paused = ?'); params.push(body.is_paused ? 1 : 0); }
      if (body.pause_message !== undefined) { sets.push('pause_message = ?'); params.push(String(body.pause_message || '').slice(0, 200)); }
      if (body.is_closed_temp !== undefined) {
        sets.push('is_closed_temp = ?');
        params.push(Number(body.is_closed_temp) ? 1 : 0);
      }
      if (body.close_reason !== undefined) {
        sets.push('close_reason = ?');
        params.push(String(body.close_reason ?? '').trim().slice(0, 200));
      }
      if (sets.length > 0) {
        params.push(user.shop_id);
        await execute(`UPDATE shops SET ${sets.join(', ')} WHERE id = ?`, params);
        await writeAudit(user.shop_id, user, 'staff_shop_status', 'shop', user.shop_id, JSON.stringify(body).slice(0, 180));
      }
      const shop = await queryOne('SELECT * FROM shops WHERE id = ?', [user.shop_id]);
      const shopStatus = formatShopStatus(shop);
      emitShopEvent(user.shop_id, 'shop_updated', { shop: shopStatus });
      return sendJson(res, 200, { shopStatus });
    }
  }

  // ==================== ADMIN ====================
  if (pathname.startsWith('/api/admin/')) {
    const user = await authenticateRequest(req, urlObj, ['admin']);
    if (!user) return sendJson(res, 401, { error: 'Chưa đăng nhập' });
    if (user.forbidden) return sendJson(res, 403, { error: 'Chỉ Chủ quán (Admin) mới có quyền truy cập' });

    if (method === 'GET' && pathname === '/api/admin/stream') {
      return registerShopSse(user.shop_id, 'admin', res);
    }

    if (method === 'GET' && pathname === '/api/admin/dashboard') {
      const shop = await queryOne('SELECT * FROM shops WHERE id = ?', [user.shop_id]);
      const ordersRows = await queryAll(
        'SELECT * FROM orders WHERE shop_id = ? ORDER BY id DESC LIMIT 500',
        [user.shop_id]
      );
      const orders = ordersRows.map(formatOrder);

      let revenueTotal = 0;
      let paidTransferTotal = 0;
      let codCollectedTotal = 0;
      let codSettledTotal = 0;
      let pendingTransferCount = 0;
      let activeOrdersCount = 0;
      let boomCount = 0;

      for (const o of orders) {
        if (!['cancelled', 'boom', 'pending_payment'].includes(o.order_status)) {
          revenueTotal += o.total_amount;
        }
        if (o.payment_status === 'paid') paidTransferTotal += o.total_amount;
        if (o.payment_status === 'cod_collected') codCollectedTotal += o.total_amount;
        if (o.payment_status === 'cod_settled') codSettledTotal += o.total_amount;
        if (o.order_status === 'pending_payment') pendingTransferCount++;
        if (['pending_confirm', 'cooking', 'ready', 'delivering'].includes(o.order_status)) activeOrdersCount++;
        if (o.order_status === 'boom') boomCount++;
      }

      const codByShipper = await queryAll(
        `SELECT o.shipper_id, COALESCE(u.full_name, o.shipper_name, 'Không rõ') AS shipper_name,
                COUNT(*) AS order_count, COALESCE(SUM(o.total_amount), 0) AS cash_holding
         FROM orders o
         LEFT JOIN users u ON u.id = o.shipper_id
         WHERE o.shop_id = ? AND o.payment_status = 'cod_collected'
         GROUP BY o.shipper_id, u.full_name, o.shipper_name`,
        [user.shop_id]
      );

      const recentAuditLogs = await queryAll(
        'SELECT * FROM audit_logs WHERE shop_id = ? ORDER BY id DESC LIMIT 50',
        [user.shop_id]
      );

      const recentSepayTransactions = await queryAll(
        'SELECT id, sepay_id, gateway, transaction_date, account_number, code, content, transfer_amount, reference_code, matched_order_code, status, note, created_at FROM sepay_transactions WHERE shop_id = ? ORDER BY id DESC LIMIT 30',
        [user.shop_id]
      );

      return sendJson(res, 200, {
        statsToday: {
          totalOrders: orders.length,
          activeOrdersCount,
          pendingTransferCount,
          boomCount,
          revenueTotal,
          paidTransferTotal,
          codCollectedTotal,
          codSettledTotal,
        },
        orders,
        codByShipper: codByShipper.map((r) => ({
          shipper_id: Number(r.shipper_id),
          shipper_name: r.shipper_name,
          order_count: Number(r.order_count),
          cash_holding: Number(r.cash_holding),
        })),
        shop: { ...shop, ...formatShopStatus(shop) },
        recentAuditLogs,
        recentSepayTransactions,
      });
    }

    if (method === 'GET' && pathname === '/api/admin/audit-logs') {
      const limit = Math.min(100, Math.max(1, Number(urlObj.searchParams.get('limit')) || 50));
      const requestedPage = Math.max(1, Number(urlObj.searchParams.get('page')) || 1);
      const countRow = await queryOne('SELECT COUNT(*) AS cnt FROM audit_logs WHERE shop_id = ?', [user.shop_id]);
      const total = Number(countRow?.cnt || 0);
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const page = Math.min(requestedPage, totalPages);
      const offset = (page - 1) * limit;
      const logs = await queryAll(
        'SELECT * FROM audit_logs WHERE shop_id = ? ORDER BY id DESC LIMIT ? OFFSET ?',
        [user.shop_id, limit, offset]
      );
      return sendJson(res, 200, { logs, total, page, limit, totalPages });
    }

    if (method === 'PATCH' && pathname === '/api/admin/shop') {
      const body = await readJsonBody(req);
      const allowedFields = [
        'name', 'tagline', 'address', 'phone',
        'morning_open', 'morning_close', 'evening_open', 'evening_close',
        'is_overloaded', 'overload_minutes', 'is_paused', 'pause_message',
        'is_closed_temp', 'close_reason',
        'bank_id', 'bank_account', 'bank_owner', 'sepay_api_key', 'sepay_prefix',
        'cod_max_amount', 'default_ship_fee', 'free_ship_zones_note',
      ];
      const sets = [];
      const params = [];
      for (const f of allowedFields) {
        if (body[f] !== undefined) {
          sets.push(`${f} = ?`);
          if (f === 'is_overloaded' || f === 'is_paused') {
            params.push(body[f] ? 1 : 0);
          } else if (f === 'is_closed_temp') {
            params.push(Number(body[f]) ? 1 : 0);
          } else if (f === 'close_reason') {
            params.push(String(body[f] ?? '').trim().slice(0, 200));
          } else if (f === 'overload_minutes' || f === 'cod_max_amount' || f === 'default_ship_fee') {
            params.push(Number(body[f]) || 0);
          } else {
            params.push(String(body[f]));
          }
        }
      }
      if (sets.length > 0) {
        params.push(user.shop_id);
        await execute(`UPDATE shops SET ${sets.join(', ')} WHERE id = ?`, params);
        await writeAudit(user.shop_id, user, 'update_shop_settings', 'shop', user.shop_id, JSON.stringify(body).slice(0, 200));
      }
      const shop = await queryOne('SELECT * FROM shops WHERE id = ?', [user.shop_id]);
      const shopStatus = formatShopStatus(shop);
      emitShopEvent(user.shop_id, 'shop_updated', { shop: shopStatus });
      return sendJson(res, 200, { shop: { ...shop, ...shopStatus } });
    }

    const adminOrderAction = pathname.match(/^\/api\/admin\/orders\/(\d+)\/(confirm-payment|cancel|mark-refunded)$/);
    if (method === 'POST' && adminOrderAction) {
      const orderId = Number(adminOrderAction[1]);
      const action = adminOrderAction[2];
      const orderRow = await queryOne('SELECT * FROM orders WHERE id = ? AND shop_id = ?', [orderId, user.shop_id]);
      if (!orderRow) return sendJson(res, 404, { error: 'Không tìm thấy đơn' });

      if (action === 'confirm-payment') {
        const nextStatus = orderRow.order_status === 'pending_payment' ? 'pending_confirm' : orderRow.order_status;
        await execute(
          'UPDATE orders SET payment_status = ?, order_status = ?, payment_ref = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          ['paid', nextStatus, `manual_by_${user.username}`, orderId]
        );
        await writeAudit(user.shop_id, user, 'confirm_payment', 'order', orderRow.order_code, `Xác nhận đã nhận CK ${orderRow.total_amount}đ`);
        const updated = formatOrder(await queryOne('SELECT * FROM orders WHERE id = ?', [orderId]));
        emitShopEvent(user.shop_id, 'new_order', { order: updated });
        emitOrderEvent(orderRow.order_code, 'order_updated', { order: updated });
        sendOrderStatusNotification(updated, orderRow.fb_psid).catch(() => {});
        return sendJson(res, 200, { order: updated });
      }

      if (action === 'cancel') {
        const body = await readJsonBody(req);
        const reason = String(body.reason || 'Quán hủy đơn').trim();
        const nextPayStatus = orderRow.payment_status === 'paid' ? 'refund_needed' : orderRow.payment_status;
        await execute(
          'UPDATE orders SET order_status = ?, payment_status = ?, cancel_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          ['cancelled', nextPayStatus, reason.slice(0, 200), orderId]
        );
        await writeAudit(user.shop_id, user, 'admin_cancel_order', 'order', orderRow.order_code, reason);
        const updated = formatOrder(await queryOne('SELECT * FROM orders WHERE id = ?', [orderId]));
        emitShopEvent(user.shop_id, 'order_updated', { order: updated });
        emitOrderEvent(orderRow.order_code, 'order_updated', { order: updated });
        sendOrderStatusNotification(updated, orderRow.fb_psid).catch(() => {});
        return sendJson(res, 200, { order: updated });
      }

      if (action === 'mark-refunded') {
        await execute('UPDATE orders SET payment_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', ['refunded', orderId]);
        await writeAudit(user.shop_id, user, 'mark_refunded', 'order', orderRow.order_code, `Đã hoàn ${orderRow.total_amount}đ`);
        const updated = formatOrder(await queryOne('SELECT * FROM orders WHERE id = ?', [orderId]));
        emitShopEvent(user.shop_id, 'order_updated', { order: updated });
        emitOrderEvent(orderRow.order_code, 'order_updated', { order: updated });
        return sendJson(res, 200, { order: updated });
      }
    }

    if (method === 'POST' && pathname === '/api/admin/sepay/simulate') {
      const body = await readJsonBody(req);
      const orderId = Number(body.orderId);
      const orderRow = orderId
        ? await queryOne('SELECT * FROM orders WHERE id = ? AND shop_id = ?', [orderId, user.shop_id])
        : await queryOne("SELECT * FROM orders WHERE shop_id = ? AND order_status = 'pending_payment' ORDER BY id DESC LIMIT 1", [user.shop_id]);
      if (!orderRow) {
        return sendJson(res, 404, { error: 'Hiện không có đơn nào đang ở trạng thái Chờ chuyển khoản để test SePay.' });
      }
      const shop = await queryOne('SELECT * FROM shops WHERE id = ?', [user.shop_id]);
      const simId = `SIM${Date.now()}`;
      const simRef = `FT${String(Date.now()).slice(-8)}`;
      const amount = Number(orderRow.total_amount);

      await execute(
        'UPDATE orders SET payment_status = ?, order_status = ?, payment_ref = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        ['paid', 'pending_confirm', `sepay:${simRef}`, orderRow.id]
      );
      await execute(
        `INSERT INTO sepay_transactions (
          shop_id, sepay_id, gateway, transaction_date, account_number, code, content,
          transfer_type, transfer_amount, reference_code, matched_order_id, matched_order_code, status, note, raw_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'in', ?, ?, ?, ?, 'matched', ?, ?)`,
        [
          user.shop_id,
          simId,
          shop.bank_id || 'MB',
          new Date().toISOString().replace('T', ' ').slice(0, 19),
          shop.bank_account || '',
          orderRow.order_code,
          `TEST SEPAY ${orderRow.order_code}`,
          amount,
          simRef,
          orderRow.id,
          orderRow.order_code,
          `Giả lập SePay Webhook bởi ${user.username}`,
          JSON.stringify({ simulated: true, orderCode: orderRow.order_code, transferAmount: amount }),
        ]
      );
      await writeAudit(user.shop_id, user, 'sepay_simulate_paid', 'order', orderRow.order_code, `Giả lập SePay nhận ${amount}đ`);
      const updated = formatOrder(await queryOne('SELECT * FROM orders WHERE id = ?', [orderRow.id]));
      emitShopEvent(user.shop_id, 'new_order', { order: updated });
      emitOrderEvent(orderRow.order_code, 'order_updated', { order: updated });
      sendOrderStatusNotification(updated, orderRow.fb_psid, shop.name).catch(() => {});
      return sendJson(res, 200, { success: true, order: updated, referenceCode: simRef });
    }

    if (method === 'POST' && pathname === '/api/admin/cod-settle') {
      const body = await readJsonBody(req);
      const shipperId = Number(body.shipperId);
      if (!shipperId) return sendJson(res, 400, { error: 'Thiếu shipperId' });
      const sumRow = await queryOne(
        `SELECT COUNT(*) AS cnt, COALESCE(SUM(total_amount), 0) AS total FROM orders WHERE shop_id = ? AND shipper_id = ? AND payment_status = 'cod_collected'`,
        [user.shop_id, shipperId]
      );
      await execute(
        `UPDATE orders SET payment_status = 'cod_settled', updated_at = CURRENT_TIMESTAMP WHERE shop_id = ? AND shipper_id = ? AND payment_status = 'cod_collected'`,
        [user.shop_id, shipperId]
      );
      await writeAudit(user.shop_id, user, 'cod_settle', 'shipper', shipperId, `Đối soát ${sumRow?.cnt || 0} đơn — Thu về ${sumRow?.total || 0}đ`);
      return sendJson(res, 200, { ok: true, settledCount: Number(sumRow?.cnt || 0), settledAmount: Number(sumRow?.total || 0) });
    }

    // Users CRUD
    if (method === 'GET' && pathname === '/api/admin/users') {
      const users = await queryAll(
        'SELECT id, username, full_name, phone, role, is_active, created_at FROM users WHERE shop_id = ? ORDER BY id ASC',
        [user.shop_id]
      );
      return sendJson(res, 200, { users: users.map((u) => ({ ...u, id: Number(u.id), is_active: Boolean(Number(u.is_active)) })) });
    }

    if (method === 'POST' && pathname === '/api/admin/users') {
      const body = await readJsonBody(req);
      const username = String(body.username || '').trim().toLowerCase();
      const password = String(body.password || '');
      const fullName = String(body.full_name || '').trim();
      const phone = normalizePhone(body.phone);
      const role = ['staff', 'kitchen', 'shipper', 'admin'].includes(body.role) ? body.role : 'staff';
      if (!username || username.length < 3) return sendJson(res, 400, { error: 'Tên đăng nhập tối thiểu 3 ký tự' });
      if (password.length < 4) return sendJson(res, 400, { error: 'Mật khẩu tối thiểu 4 ký tự' });
      if (!fullName) return sendJson(res, 400, { error: 'Vui lòng nhập họ tên' });

      const existing = await queryOne('SELECT id FROM users WHERE shop_id = ? AND LOWER(username) = ?', [user.shop_id, username]);
      if (existing) return sendJson(res, 409, { error: 'Tên đăng nhập đã tồn tại' });

      const newId = await insertReturningId(
        'INSERT INTO users (shop_id, username, password_hash, full_name, phone, role) VALUES (?, ?, ?, ?, ?, ?)',
        [user.shop_id, username, hashPassword(password), fullName, phone, role]
      );
      await writeAudit(user.shop_id, user, 'create_user', 'user', newId, `Tạo tài khoản ${username} (${role})`);
      const created = await queryOne('SELECT id, username, full_name, phone, role, is_active, created_at FROM users WHERE id = ?', [newId]);
      return sendJson(res, 201, { user: { ...created, id: Number(created.id), is_active: Boolean(Number(created.is_active)) } });
    }

    const adminUserMatch = pathname.match(/^\/api\/admin\/users\/(\d+)$/);
    if (method === 'PATCH' && adminUserMatch) {
      const targetId = Number(adminUserMatch[1]);
      const target = await queryOne('SELECT * FROM users WHERE id = ? AND shop_id = ?', [targetId, user.shop_id]);
      if (!target) return sendJson(res, 404, { error: 'Không tìm thấy tài khoản' });
      const body = await readJsonBody(req);
      const sets = [];
      const params = [];
      if (body.full_name !== undefined) { sets.push('full_name = ?'); params.push(String(body.full_name).trim()); }
      if (body.phone !== undefined) { sets.push('phone = ?'); params.push(normalizePhone(body.phone)); }
      if (body.role !== undefined && ['staff', 'kitchen', 'shipper', 'admin'].includes(body.role)) { sets.push('role = ?'); params.push(body.role); }
      if (body.is_active !== undefined) {
        if (targetId === user.id && !body.is_active) {
          return sendJson(res, 400, { error: 'Không thể tự khóa tài khoản Admin đang đăng nhập' });
        }
        sets.push('is_active = ?');
        params.push(body.is_active ? 1 : 0);
      }
      if (body.password && String(body.password).length >= 4) {
        sets.push('password_hash = ?');
        params.push(hashPassword(body.password));
      }
      if (sets.length > 0) {
        params.push(targetId);
        await execute(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, params);
        await writeAudit(user.shop_id, user, 'update_user', 'user', targetId, `Cập nhật tài khoản ${target.username}`);
      }
      const updated = await queryOne('SELECT id, username, full_name, phone, role, is_active, created_at FROM users WHERE id = ?', [targetId]);
      return sendJson(res, 200, { user: { ...updated, id: Number(updated.id), is_active: Boolean(Number(updated.is_active)) } });
    }

    // Menu CRUD
    if (method === 'GET' && pathname === '/api/admin/menu') {
      const categories = await queryAll('SELECT * FROM categories WHERE shop_id = ? ORDER BY sort_order ASC', [user.shop_id]);
      const items = await queryAll('SELECT * FROM menu_items WHERE shop_id = ? AND is_deleted = 0 ORDER BY category_id ASC, sort_order ASC', [user.shop_id]);
      const toppings = await queryAll('SELECT * FROM toppings WHERE shop_id = ? ORDER BY sort_order ASC', [user.shop_id]);
      return sendJson(res, 200, {
        categories,
        items: items.map((i) => ({ ...i, id: Number(i.id), category_id: Number(i.category_id), price: Number(i.price), is_available: Boolean(Number(i.is_available)) })),
        toppings: toppings.map((t) => ({ ...t, id: Number(t.id), price: Number(t.price), is_available: Boolean(Number(t.is_available)) })),
      });
    }

    // Media upload (Client-compressed WebP/JPEG/PNG -> Cloudinary if configured, else SHA-256 deduplicated in DB)
    if (method === 'POST' && pathname === '/api/admin/media') {
      const buf = await readBinaryBody(req, 614400);
      const detected = detectImageType(buf);
      if (!detected) {
        return sendJson(res, 400, { error: 'Chỉ hỗ trợ ảnh WebP, JPG hoặc PNG hợp lệ.' });
      }
      const saved = await saveMediaAsset(user.shop_id, buf, detected);
      return sendJson(res, saved.deduplicated ? 200 : 201, saved);
    }

    if (method === 'POST' && pathname === '/api/admin/items') {
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim();
      const price = Math.max(0, Math.round(Number(body.price) || 0));
      const categoryId = Number(body.category_id);
      const optionType = ['noodle', 'drink', 'snack', 'special'].includes(body.option_type) ? body.option_type : 'snack';
      if (!name || !categoryId) return sendJson(res, 400, { error: 'Thiếu tên món hoặc danh mục' });
      const newId = await insertReturningId(
        'INSERT INTO menu_items (shop_id, category_id, name, price, description, image_url, option_type) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [user.shop_id, categoryId, name, price, String(body.description || ''), String(body.image_url || ''), optionType]
      );
      await writeAudit(user.shop_id, user, 'create_item', 'menu_item', newId, `${name} (${price}đ)`);
      emitShopEvent(user.shop_id, 'menu_updated', { itemId: newId });
      const created = await queryOne('SELECT * FROM menu_items WHERE id = ?', [newId]);
      return sendJson(res, 201, { item: { ...created, id: Number(created.id), price: Number(created.price), is_available: Boolean(Number(created.is_available)) } });
    }

    const adminItemMatch = pathname.match(/^\/api\/admin\/items\/(\d+)$/);
    if (adminItemMatch && (method === 'PATCH' || method === 'DELETE')) {
      const itemId = Number(adminItemMatch[1]);
      const item = await queryOne('SELECT * FROM menu_items WHERE id = ? AND shop_id = ?', [itemId, user.shop_id]);
      if (!item) return sendJson(res, 404, { error: 'Không tìm thấy món' });
      if (method === 'DELETE') {
        await execute('UPDATE menu_items SET is_deleted = 1 WHERE id = ?', [itemId]);
        await writeAudit(user.shop_id, user, 'delete_item', 'menu_item', itemId, item.name);
        emitShopEvent(user.shop_id, 'menu_updated', { itemId });
        return sendJson(res, 200, { ok: true });
      }
      const body = await readJsonBody(req);
      const sets = [];
      const params = [];
      if (body.name !== undefined) { sets.push('name = ?'); params.push(String(body.name).trim()); }
      if (body.price !== undefined) { sets.push('price = ?'); params.push(Math.max(0, Math.round(Number(body.price) || 0))); }
      if (body.category_id !== undefined) { sets.push('category_id = ?'); params.push(Number(body.category_id)); }
      if (body.description !== undefined) { sets.push('description = ?'); params.push(String(body.description)); }
      if (body.image_url !== undefined) { sets.push('image_url = ?'); params.push(String(body.image_url)); }
      if (body.option_type !== undefined) { sets.push('option_type = ?'); params.push(String(body.option_type)); }
      if (body.is_available !== undefined) { sets.push('is_available = ?'); params.push(body.is_available ? 1 : 0); }
      if (sets.length > 0) {
        params.push(itemId);
        await execute(`UPDATE menu_items SET ${sets.join(', ')} WHERE id = ?`, params);
        await writeAudit(user.shop_id, user, 'update_item', 'menu_item', itemId, item.name);
        emitShopEvent(user.shop_id, 'menu_updated', { itemId });
      }
      const updated = await queryOne('SELECT * FROM menu_items WHERE id = ?', [itemId]);
      return sendJson(res, 200, { item: { ...updated, id: Number(updated.id), price: Number(updated.price), is_available: Boolean(Number(updated.is_available)) } });
    }

    const adminToppingMatch = pathname.match(/^\/api\/admin\/toppings\/(\d+)$/);
    if (method === 'PATCH' && adminToppingMatch) {
      const topId = Number(adminToppingMatch[1]);
      const body = await readJsonBody(req);
      const sets = [];
      const params = [];
      if (body.name !== undefined && String(body.name).trim()) { sets.push('name = ?'); params.push(String(body.name).trim()); }
      if (body.price !== undefined) { sets.push('price = ?'); params.push(Math.max(0, Math.round(Number(body.price) || 0))); }
      if (body.is_available !== undefined) { sets.push('is_available = ?'); params.push(body.is_available ? 1 : 0); }
      if (sets.length > 0) {
        params.push(topId, user.shop_id);
        await execute(`UPDATE toppings SET ${sets.join(', ')} WHERE id = ? AND shop_id = ?`, params);
        emitShopEvent(user.shop_id, 'menu_updated', { toppingId: topId });
      }
      return sendJson(res, 200, { ok: true });
    }

    // Customers & Blacklist
    if (method === 'GET' && pathname === '/api/admin/customers') {
      const customers = await queryAll(
        'SELECT * FROM customers WHERE shop_id = ? ORDER BY is_blacklisted DESC, boom_count DESC, successful_orders DESC, id DESC LIMIT 500',
        [user.shop_id]
      );
      return sendJson(res, 200, {
        customers: customers.map((c) => ({
          ...c,
          id: Number(c.id),
          successful_orders: Number(c.successful_orders),
          boom_count: Number(c.boom_count),
          is_blacklisted: Boolean(Number(c.is_blacklisted)),
        })),
      });
    }

    const adminCustomerMatch = pathname.match(/^\/api\/admin\/customers\/(\d+)$/);
    if (method === 'PATCH' && adminCustomerMatch) {
      const cid = Number(adminCustomerMatch[1]);
      const customer = await queryOne('SELECT * FROM customers WHERE id = ? AND shop_id = ?', [cid, user.shop_id]);
      if (!customer) return sendJson(res, 404, { error: 'Không tìm thấy khách hàng' });
      const body = await readJsonBody(req);
      const isBlacklisted = body.is_blacklisted ? 1 : 0;
      const note = body.note !== undefined ? String(body.note).slice(0, 200) : customer.note;
      await execute('UPDATE customers SET is_blacklisted = ?, note = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [isBlacklisted, note, cid]);
      await writeAudit(
        user.shop_id,
        user,
        isBlacklisted ? 'blacklist_customer' : 'unblacklist_customer',
        'customer',
        customer.phone,
        note || (isBlacklisted ? 'Đưa vào danh sách đen' : 'Gỡ khỏi danh sách đen')
      );
      const updated = await queryOne('SELECT * FROM customers WHERE id = ?', [cid]);
      return sendJson(res, 200, {
        customer: { ...updated, id: Number(updated.id), is_blacklisted: Boolean(Number(updated.is_blacklisted)) },
      });
    }
  }

  return sendJson(res, 404, { error: 'API endpoint not found' });
}

export async function startServer(port = PORT) {
  await initDb();
  await seedIfEmpty();

  const server = http.createServer(async (req, res) => {
    try {
      applySecurityHeaders(req, res);
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        return res.end();
      }
      const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (urlObj.pathname.startsWith('/api/') || urlObj.pathname.startsWith('/media/') || urlObj.pathname === '/health') {
        await handleApi(req, res, urlObj);
      } else {
        serveStaticFile(req, res, urlObj.pathname);
      }
    } catch (err) {
      console.error('[Server Error]', err?.message || err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: err.message || 'Lỗi máy chủ nội bộ' });
      }
    }
  });

  await new Promise((resolve) => server.listen(port, resolve));
  const mem = Math.round((process.memoryUsage().rss / 1024 / 1024) * 10) / 10;
  if (process.env.NODE_ENV === 'production' && isUsingWeakJwtSecret()) {
    console.warn('[SECURITY WARNING] JWT_SECRET đang dùng giá trị mặc định/yếu. Hãy đặt chuỗi bí mật ngẫu nhiên >= 32 ký tự!');
  }
  console.log(`[Bếp Ngon Demo] Server running on http://localhost:${port} | DB: ${getDbType()} (${getDbSchema()}) | Storage: ${getActiveStorageDriver()} | RAM: ${mem} MB`);
  return server;
}

const isDirect = process.argv[1] && process.argv[1].endsWith('server.js');
if (isDirect) {
  startServer();
}
