import crypto from 'node:crypto';
import { queryOne, execute } from './db.js';

export function getCloudinaryConfig() {
  const driver = String(process.env.STORAGE_DRIVER || '').trim().toLowerCase();
  if (driver === 'db' || driver === 'sqlite' || driver === 'postgres') return null;

  let cloudName = String(process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  let apiKey = String(process.env.CLOUDINARY_API_KEY || '').trim();
  let apiSecret = String(process.env.CLOUDINARY_API_SECRET || '').trim();

  const rawUrl = String(process.env.CLOUDINARY_URL || '').trim();
  if ((!cloudName || !apiKey || !apiSecret) && rawUrl.startsWith('cloudinary://')) {
    try {
      const parsed = new URL(rawUrl);
      apiKey = apiKey || decodeURIComponent(parsed.username || '');
      apiSecret = apiSecret || decodeURIComponent(parsed.password || '');
      cloudName = cloudName || parsed.hostname || '';
    } catch {
      // Ignore malformed CLOUDINARY_URL
    }
  }

  if (!cloudName || !apiKey || !apiSecret) return null;
  return { cloudName, apiKey, apiSecret };
}

export function getActiveStorageDriver() {
  return getCloudinaryConfig() ? 'cloudinary' : 'db';
}

async function uploadToCloudinary(buf, detected, hashId, cfg) {
  const timestamp = Math.floor(Date.now() / 1000);
  const folder = 'quannhameo';
  const signBase = `folder=${folder}&public_id=${hashId}&timestamp=${timestamp}${cfg.apiSecret}`;
  const signature = crypto.createHash('sha1').update(signBase).digest('hex');

  const form = new FormData();
  form.append('file', new Blob([buf], { type: detected.mime }), `${hashId}.${detected.ext}`);
  form.append('api_key', cfg.apiKey);
  form.append('timestamp', String(timestamp));
  form.append('folder', folder);
  form.append('public_id', hashId);
  form.append('signature', signature);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/image/upload`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.secure_url) {
    throw new Error(data?.error?.message || `Cloudinary HTTP ${res.status}`);
  }
  return {
    url: data.secure_url,
    size: Number(data.bytes || buf.length),
    mimeType: detected.mime,
    storage: 'cloudinary',
    deduplicated: Boolean(data.existing),
  };
}

export async function saveMediaAsset(shopId, buf, detected) {
  const id = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 20);
  const cloudCfg = getCloudinaryConfig();

  if (cloudCfg) {
    try {
      return await uploadToCloudinary(buf, detected, id, cloudCfg);
    } catch (err) {
      console.error('[Media] Cloudinary upload failed, falling back to DB:', err.message);
    }
  }

  const url = `/media/${id}.${detected.ext}`;
  const existing = await queryOne('SELECT id, mime_type, size_bytes FROM media_assets WHERE id = ?', [id]);
  if (existing) {
    return {
      url,
      size: Number(existing.size_bytes),
      mimeType: existing.mime_type,
      storage: 'db',
      deduplicated: true,
    };
  }
  await execute(
    'INSERT INTO media_assets (id, shop_id, mime_type, size_bytes, data) VALUES (?, ?, ?, ?, ?)',
    [id, shopId, detected.mime, buf.length, buf]
  );
  return {
    url,
    size: buf.length,
    mimeType: detected.mime,
    storage: 'db',
    deduplicated: false,
  };
}
