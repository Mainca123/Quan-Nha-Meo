import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import './env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

let dbType = 'sqlite';
let dbSchema = 'quannhameo';
let sqliteDb = null;
let pgPool = null;

function sanitizeSchemaName(raw) {
  const cleaned = String(raw || '').trim();
  return /^[a-z_][a-z0-9_]{0,62}$/i.test(cleaned) ? cleaned : 'quannhameo';
}

function toPgSql(sql) {
  let idx = 0;
  return sql.replace(/\?/g, () => `$${++idx}`);
}

export function getDbType() {
  return dbType;
}

export function getDbSchema() {
  return dbType === 'postgres' ? dbSchema : 'main';
}

export async function initDb() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (databaseUrl) {
    const { Pool } = await import('pg');
    const parsed = new URL(databaseUrl);
    const urlSchema = parsed.searchParams.get('schema');
    // Default to isolated 'quannhameo' schema so we never collide with other projects sharing the same Postgres DB
    dbSchema = sanitizeSchemaName(process.env.DB_SCHEMA || (urlSchema && urlSchema !== 'quanlyduan' ? urlSchema : 'quannhameo'));
    parsed.searchParams.delete('schema');
    parsed.searchParams.delete('sslmode');
    const useSsl = !parsed.hostname.includes('localhost') && !parsed.hostname.includes('127.0.0.1');
    const bootstrapPool = new Pool({
      connectionString: parsed.toString(),
      max: 2,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 10000,
      ssl: useSsl ? { rejectUnauthorized: false } : false,
    });
    await bootstrapPool.query(`CREATE SCHEMA IF NOT EXISTS "${dbSchema}"`);
    await bootstrapPool.end();

    pgPool = new Pool({
      connectionString: parsed.toString(),
      max: 5,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
      ssl: useSsl ? { rejectUnauthorized: false } : false,
      options: `-c search_path=${dbSchema},public`,
    });
    await pgPool.query('SELECT 1');
    dbType = 'postgres';
  } else {
    const { DatabaseSync } = await import('node:sqlite');
    const dataDir = path.join(ROOT_DIR, 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    const dbPath = process.env.SQLITE_PATH || path.join(dataDir, 'quannhameo.db');
    sqliteDb = new DatabaseSync(dbPath);
    sqliteDb.exec('PRAGMA journal_mode = WAL;');
    sqliteDb.exec('PRAGMA foreign_keys = ON;');
    sqliteDb.exec('PRAGMA busy_timeout = 5000;');
    dbType = 'sqlite';
  }

  await createSchema();
}

export async function queryAll(sql, params = []) {
  if (dbType === 'postgres') {
    const res = await pgPool.query(toPgSql(sql), params);
    return res.rows;
  }
  return sqliteDb.prepare(sql).all(...params);
}

export async function queryOne(sql, params = []) {
  const rows = await queryAll(sql, params);
  return rows[0] || null;
}

export async function execute(sql, params = []) {
  if (dbType === 'postgres') {
    const res = await pgPool.query(toPgSql(sql), params);
    return { changes: res.rowCount || 0 };
  }
  const info = sqliteDb.prepare(sql).run(...params);
  return { changes: info.changes || 0, lastInsertRowid: Number(info.lastInsertRowid || 0) };
}

export async function insertReturningId(sql, params = []) {
  if (dbType === 'postgres') {
    const pgSql = toPgSql(sql) + ' RETURNING id';
    const res = await pgPool.query(pgSql, params);
    return Number(res.rows[0].id);
  }
  const info = sqliteDb.prepare(sql).run(...params);
  return Number(info.lastInsertRowid);
}

export async function closeDb() {
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
  if (sqliteDb) {
    sqliteDb.close();
    sqliteDb = null;
  }
}

async function createSchema() {
  const idCol = dbType === 'postgres' ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
  const tsDefault = dbType === 'postgres' ? 'TIMESTAMPTZ DEFAULT NOW()' : "TEXT DEFAULT (datetime('now'))";
  const blobCol = dbType === 'postgres' ? 'BYTEA' : 'BLOB';

  const statements = [
    `CREATE TABLE IF NOT EXISTS shops (
      id ${idCol},
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      tagline TEXT DEFAULT '',
      address TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      morning_open TEXT DEFAULT '09:30',
      morning_close TEXT DEFAULT '14:00',
      evening_open TEXT DEFAULT '16:30',
      evening_close TEXT DEFAULT '21:30',
      is_overloaded INTEGER DEFAULT 0,
      overload_minutes INTEGER DEFAULT 40,
      is_paused INTEGER DEFAULT 0,
      pause_message TEXT DEFAULT '',
      bank_id TEXT DEFAULT 'MB',
      bank_account TEXT DEFAULT '0985850612',
      bank_owner TEXT DEFAULT 'QUAN NHA MEO',
      sepay_api_key TEXT DEFAULT 'quannhameo-sepay-key',
      sepay_prefix TEXT DEFAULT 'QNM',
      cod_max_amount INTEGER DEFAULT 150000,
      default_ship_fee INTEGER DEFAULT 15000,
      free_ship_zones_note TEXT DEFAULT 'Freeship khu vực B8, đầu B9 & cổng Phân hiệu ĐH Thái Nguyên',
      created_at ${tsDefault}
    )`,

    `CREATE TABLE IF NOT EXISTS users (
      id ${idCol},
      shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
      username TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      phone TEXT DEFAULT '',
      role TEXT NOT NULL,
      is_active INTEGER DEFAULT 1,
      created_at ${tsDefault},
      UNIQUE(shop_id, username)
    )`,

    `CREATE TABLE IF NOT EXISTS categories (
      id ${idCol},
      shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      slug TEXT NOT NULL,
      sort_order INTEGER DEFAULT 0,
      UNIQUE(shop_id, slug)
    )`,

    `CREATE TABLE IF NOT EXISTS menu_items (
      id ${idCol},
      shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      price INTEGER NOT NULL,
      description TEXT DEFAULT '',
      image_url TEXT DEFAULT '',
      option_type TEXT DEFAULT 'snack',
      is_available INTEGER DEFAULT 1,
      is_deleted INTEGER DEFAULT 0,
      sort_order INTEGER DEFAULT 0
    )`,

    `CREATE TABLE IF NOT EXISTS toppings (
      id ${idCol},
      shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      price INTEGER NOT NULL,
      is_available INTEGER DEFAULT 1,
      sort_order INTEGER DEFAULT 0
    )`,

    `CREATE TABLE IF NOT EXISTS customers (
      id ${idCol},
      shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
      phone TEXT NOT NULL,
      name TEXT DEFAULT '',
      fb_name TEXT DEFAULT '',
      last_address TEXT DEFAULT '',
      successful_orders INTEGER DEFAULT 0,
      boom_count INTEGER DEFAULT 0,
      is_blacklisted INTEGER DEFAULT 0,
      note TEXT DEFAULT '',
      created_at ${tsDefault},
      updated_at ${tsDefault},
      UNIQUE(shop_id, phone)
    )`,

    `CREATE TABLE IF NOT EXISTS orders (
      id ${idCol},
      shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
      order_code TEXT UNIQUE NOT NULL,
      customer_id INTEGER REFERENCES customers(id),
      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      fb_name TEXT DEFAULT '',
      source TEXT DEFAULT 'web',
      fulfillment_type TEXT DEFAULT 'delivery',
      shipping_zone TEXT DEFAULT 'b8',
      address TEXT DEFAULT '',
      pickup_time TEXT DEFAULT '',
      note TEXT DEFAULT '',
      items_json TEXT NOT NULL,
      subtotal INTEGER NOT NULL,
      ship_fee INTEGER DEFAULT 0,
      total_amount INTEGER NOT NULL,
      payment_method TEXT NOT NULL,
      payment_status TEXT NOT NULL,
      customer_marked_paid INTEGER DEFAULT 0,
      order_status TEXT NOT NULL,
      shipper_id INTEGER REFERENCES users(id),
      shipper_name TEXT DEFAULT '',
      cancel_reason TEXT DEFAULT '',
      payment_ref TEXT DEFAULT '',
      created_at ${tsDefault},
      updated_at ${tsDefault}
    )`,

    `CREATE TABLE IF NOT EXISTS audit_logs (
      id ${idCol},
      shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
      actor_id INTEGER,
      actor_name TEXT DEFAULT 'system',
      actor_role TEXT DEFAULT 'system',
      action TEXT NOT NULL,
      target_type TEXT DEFAULT '',
      target_id TEXT DEFAULT '',
      detail TEXT DEFAULT '',
      created_at ${tsDefault}
    )`,

    `CREATE TABLE IF NOT EXISTS sepay_transactions (
      id ${idCol},
      shop_id INTEGER REFERENCES shops(id) ON DELETE CASCADE,
      sepay_id TEXT UNIQUE NOT NULL,
      gateway TEXT DEFAULT '',
      transaction_date TEXT DEFAULT '',
      account_number TEXT DEFAULT '',
      sub_account TEXT DEFAULT '',
      code TEXT DEFAULT '',
      content TEXT DEFAULT '',
      transfer_type TEXT DEFAULT 'in',
      transfer_amount INTEGER DEFAULT 0,
      reference_code TEXT DEFAULT '',
      matched_order_id INTEGER REFERENCES orders(id),
      matched_order_code TEXT DEFAULT '',
      status TEXT DEFAULT 'ignored',
      note TEXT DEFAULT '',
      raw_json TEXT DEFAULT '',
      created_at ${tsDefault}
    )`,

    `CREATE TABLE IF NOT EXISTS media_assets (
      id TEXT PRIMARY KEY,
      shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      data ${blobCol} NOT NULL,
      created_at ${tsDefault}
    )`,

    `CREATE INDEX IF NOT EXISTS idx_orders_shop_created ON orders(shop_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_orders_code ON orders(order_code)`,
    `CREATE INDEX IF NOT EXISTS idx_customers_shop_phone ON customers(shop_id, phone)`,
    `CREATE INDEX IF NOT EXISTS idx_menu_items_shop ON menu_items(shop_id, is_deleted)`,
    `CREATE INDEX IF NOT EXISTS idx_sepay_tx_shop ON sepay_transactions(shop_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_media_assets_shop ON media_assets(shop_id, created_at)`
  ];

  for (const stmt of statements) {
    await execute(stmt);
  }

  // Safe idempotent migrations for existing SQLite / PostgreSQL databases
  const migrations = [
    `ALTER TABLE shops ADD COLUMN sepay_api_key TEXT DEFAULT 'quannhameo-sepay-key'`,
    `ALTER TABLE shops ADD COLUMN sepay_prefix TEXT DEFAULT 'QNM'`,
    `ALTER TABLE shops ADD COLUMN is_closed_temp INTEGER DEFAULT 0`,
    `ALTER TABLE shops ADD COLUMN close_reason TEXT DEFAULT ''`,
    `ALTER TABLE customers ADD COLUMN fb_psid TEXT DEFAULT ''`,
    `ALTER TABLE orders ADD COLUMN fb_psid TEXT DEFAULT ''`,
  ];
  for (const m of migrations) {
    try {
      await execute(m);
    } catch (err) {
      if (err.code !== '42701' && !err.message.startsWith('duplicate column name:')) throw err;
    }
  }
}
