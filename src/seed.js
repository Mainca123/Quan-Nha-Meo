import { initDb, queryOne, insertReturningId, execute, closeDb } from './db.js';
import { hashPassword } from './auth.js';

const MENU_DATA = [
  {
    name: 'Mỳ Cay 7 Cấp Độ',
    slug: 'my-cay',
    optionType: 'noodle',
    items: [
      { name: 'Mỳ cay xúc xích', price: 35000, desc: 'Mỳ Hàn Quốc, xúc xích, kim chi tự làm, nấm kim châm, ngô, rau cải' },
      { name: 'Mỳ cay sụn', price: 45000, desc: 'Sụn heo giòn sần sật, kim chi, nấm kim châm, súp lơ, rau cải' },
      { name: 'Mỳ cay bò sụn', price: 45000, desc: 'Thịt bò mềm kết hợp sụn giòn, kim chi, nấm kim châm, rau' },
      { name: 'Mỳ cay bò', price: 50000, desc: 'Thịt bò Mỹ đầy đặn, kim chi tự trộn, nấm kim châm, bắp ngọt, rau' },
      { name: 'Mỳ cay bò xúc xích', price: 50000, desc: 'Bò mềm + xúc xích, viên thả lẩu, kim chi, nấm, rau cải' },
      { name: 'Mỳ cay hải sản', price: 55000, desc: 'Tôm tươi, mực khoanh, viên hải sản, kim chi, nấm kim châm, rau' },
      { name: 'Mỳ cay thập cẩm', price: 55000, desc: 'Full topping: bò, tôm, mực, xúc xích, viên thả lẩu, kim chi, rau' },
    ],
  },
  {
    name: 'Đồ Ăn Vặt',
    slug: 'do-an-vat',
    optionType: 'snack',
    items: [
      { name: 'Xúc xích chiên', price: 10000, desc: 'Xúc xích chiên giòn nóng hổi' },
      { name: 'Khoai tây chiên', price: 25000, desc: 'Khoai tây chiên vàng giòn, kèm tương ớt & tương cà' },
      { name: 'Khoai lang kén', price: 25000, desc: 'Khoai lang kén chiên giòn thơm bùi' },
      { name: 'Đùi gà chiên', price: 30000, desc: 'Đùi gà rán giòn rụm bên ngoài, mềm ngọt bên trong' },
      { name: 'Cánh gà chiên', price: 30000, desc: 'Cánh gà chiên giòn thơm phức' },
      { name: 'Kimbap chiên', price: 30000, desc: 'Cơm cuộn kimbap chiên xù giòn tan' },
      { name: 'Nem chua rán', price: 30000, desc: 'Nem chua rán Hà Nội nóng giòn, chấm tương ớt' },
      { name: 'Phô mai que', price: 30000, desc: 'Phô mai que kéo sợi béo ngậy' },
      { name: 'Khoai tây lắc phô mai', price: 30000, desc: 'Khoai tây chiên lắc bột phô mai đậm đà' },
      { name: 'Bánh gà', price: 35000, desc: 'Bánh gà chiên xù thơm ngon (Món mới)' },
      { name: 'Combo chiên (4 món)', price: 60000, desc: 'Khoai tây chiên, nem chua rán, xúc xích, phô mai que — siêu hời cho nhóm bạn' },
    ],
  },
  {
    name: 'Trà Truyền Thống',
    slug: 'tra-truyen-thong',
    optionType: 'drink',
    items: [
      { name: 'Trà chanh', price: 10000, desc: 'Trà chanh thanh mát giải nhiệt' },
      { name: 'Trà quất', price: 10000, desc: 'Trà quất thơm dịu, chua ngọt vừa miệng' },
      { name: 'Trà nhài', price: 10000, desc: 'Trà nhài thanh mát thơm hương hoa nhài' },
      { name: 'Trà ô long', price: 10000, desc: 'Trà ô long đậm vị trà, hậu ngọt' },
      { name: 'Hồng trà', price: 10000, desc: 'Hồng trà nguyên chất mát lạnh' },
      { name: 'Trà đào', price: 20000, desc: 'Trà đào thơm ngọt kèm miếng đào giòn' },
      { name: 'Trà dâu', price: 20000, desc: 'Trà dâu tây chua ngọt tươi mát' },
      { name: 'Trà chanh leo', price: 20000, desc: 'Trà chanh leo tươi mát lạnh' },
      { name: 'Trà ô long việt quất', price: 20000, desc: 'Ô long thanh kết hợp mứt việt quất thơm lừng' },
      { name: 'Trà chanh đào', price: 25000, desc: 'Trà chanh kết hợp hương đào tươi mát' },
      { name: 'Trà chanh bạc hà', price: 25000, desc: 'Trà chanh bạc hà mát lạnh sảng khoái' },
      { name: 'Trà đào cam sả', price: 30000, desc: 'Đào giòn, cam tươi và sả thơm — best seller giải nhiệt' },
    ],
  },
  {
    name: 'Sữa Tươi',
    slug: 'sua-tuoi',
    optionType: 'drink',
    items: [
      { name: 'Sữa tươi TCĐĐ', price: 25000, desc: 'Sữa tươi trân châu đường đen béo thơm' },
      { name: 'Matcha TCĐĐ', price: 25000, desc: 'Sữa tươi matcha trân châu đường đen' },
      { name: 'Socola TCĐĐ', price: 25000, desc: 'Sữa tươi socola trân châu đường đen' },
      { name: 'Cacao latte', price: 25000, desc: 'Cacao đậm vị kết hợp sữa tươi mịn béo' },
      { name: 'Matcha latte', price: 25000, desc: 'Matcha Nhật Bản phân tầng cùng sữa tươi béo ngậy' },
    ],
  },
  {
    name: 'Sữa Tươi Lắc',
    slug: 'sua-tuoi-lac',
    optionType: 'drink',
    items: [
      { name: 'Tắc lắc sữa', price: 15000, desc: 'Quất tươi lắc sữa chua ngọt lạ miệng' },
      { name: 'Tắc lắc sữa bạc hà', price: 20000, desc: 'Tắc lắc sữa kết hợp bạc hà mát lạnh' },
      { name: 'Sữa lắc vị dâu', price: 25000, desc: 'Sữa tươi lắc mứt dâu ngọt thơm' },
      { name: 'Sữa lắc vị đào', price: 25000, desc: 'Sữa tươi lắc vị đào dịu nhẹ' },
      { name: 'Sữa lắc vị xoài', price: 25000, desc: 'Sữa tươi lắc xoài chín thơm béo' },
      { name: 'Sữa lắc việt quất', price: 25000, desc: 'Sữa tươi lắc việt quất chua ngọt hài hòa' },
    ],
  },
  {
    name: 'Trà Sữa',
    slug: 'tra-sua',
    optionType: 'drink',
    items: [
      { name: 'Trà sữa TCĐĐ', price: 25000, desc: 'Trà sữa truyền thống kèm trân châu đường đen dẻo thơm' },
      { name: 'Trà sữa socola', price: 25000, desc: 'Trà sữa vị socola đậm đà' },
      { name: 'Trà sữa matcha', price: 25000, desc: 'Trà sữa matcha thơm béo' },
      { name: 'Trà sữa dâu', price: 25000, desc: 'Trà sữa hương dâu ngọt dịu' },
      { name: 'Trà sữa đào', price: 25000, desc: 'Trà sữa vị đào thơm nhẹ' },
      { name: 'Trà sữa xoài', price: 25000, desc: 'Trà sữa vị xoài nhiệt đới' },
      { name: 'Trà sữa khoai môn', price: 25000, desc: 'Trà sữa khoai môn bùi béo thơm nức' },
      { name: 'Trà sữa việt quất', price: 25000, desc: 'Trà sữa việt quất chua ngọt dễ uống' },
      { name: 'Trà sữa chanh leo', price: 25000, desc: 'Trà sữa chanh leo thơm mát lạ miệng' },
      { name: 'Trà sữa bạc hà', price: 25000, desc: 'Trà sữa bạc hà the mát' },
      { name: 'Hồng trà sữa', price: 25000, desc: 'Hồng trà sữa đậm vị trà, ít ngấy' },
      { name: 'Ô long sữa', price: 25000, desc: 'Trà ô long sữa thơm hậu ngọt' },
      { name: 'Trà nhài sữa', price: 25000, desc: 'Trà nhài sữa thanh nhẹ thoang thoảng hoa nhài' },
      { name: 'Trà sữa socola bạc hà', price: 30000, desc: 'Socola đậm vị quyện bạc hà mát lạnh' },
      { name: 'Trà sữa matcha bạc hà', price: 30000, desc: 'Matcha béo thơm kết hợp bạc hà the mát' },
    ],
  },
  {
    name: 'Sữa Chua Lắc',
    slug: 'sua-chua-lac',
    optionType: 'drink',
    items: [
      { name: 'Sữa chua đánh đá', price: 20000, desc: 'Sữa chua đánh đá mát lạnh giải ngấy sau khi ăn mỳ cay' },
      { name: 'Sữa chua lắc đào', price: 25000, desc: 'Sữa chua lắc mứt đào thơm ngọt' },
      { name: 'Sữa chua lắc xoài', price: 25000, desc: 'Sữa chua lắc xoài chua ngọt mát lành' },
      { name: 'Sữa chua lắc dâu', price: 25000, desc: 'Sữa chua lắc dâu tây tươi mát' },
      { name: 'Sữa chua lắc việt quất', price: 25000, desc: 'Sữa chua lắc việt quất đậm vị' },
    ],
  },
  {
    name: 'Món Đặc Biệt',
    slug: 'dac-biet',
    optionType: 'special',
    items: [
      { name: 'Kimchi handmade (1kg)', price: 60000, desc: 'Kimchi cải thảo quán tự muối giòn ngon, ăn kèm mỳ hoặc cơm cực đỉnh' },
      { name: 'Lẩu chua cay đặc biệt (Set nhỏ)', price: 99000, desc: 'Set lẩu chua cay cho 1-2 người (đặt trước 20 phút)' },
    ],
  },
];

const TOPPINGS = [
  { name: 'Trân châu trắng', price: 5000 },
  { name: 'Trân châu đen', price: 5000 },
  { name: 'Nha đam', price: 5000 },
  { name: 'Thạch con cá', price: 5000 },
];

const DEFAULT_IMAGES_BY_SLUG = {
  'my-cay': '/images/my-cay-bo.jpg',
  'do-an-vat': '/images/combo-chien.jpg',
  'tra-truyen-thong': '/images/tra-dao-cam-sa.jpg',
  'sua-tuoi': '/images/tra-sua-tcdd.jpg',
  'sua-tuoi-lac': '/images/sua-chua-lac.jpg',
  'tra-sua': '/images/tra-sua-tcdd.jpg',
  'sua-chua-lac': '/images/sua-chua-lac.jpg',
  'dac-biet': '/images/kimchi-lau.jpg',
};

function resolveItemImage(catSlug, itemName) {
  const lower = String(itemName || '').toLowerCase();
  if (catSlug === 'my-cay') {
    if (lower.includes('hải sản') || lower.includes('thập cẩm')) return '/images/my-cay-hai-san.jpg';
    return '/images/my-cay-bo.jpg';
  }
  return DEFAULT_IMAGES_BY_SLUG[catSlug] || '/images/hero-banner.jpg';
}

export async function seedIfEmpty() {
  let shop = await queryOne('SELECT * FROM shops WHERE slug = ?', ['quan-nha-meo']);
  if (shop) {
    // Backfill appetizing food images for already-seeded items that still have empty or .png image_url
    const cats = await (await import('./db.js')).queryAll('SELECT id, slug FROM categories WHERE shop_id = ?', [shop.id]);
    const catSlugById = new Map(cats.map((c) => [Number(c.id), c.slug]));
    const emptyItems = await (await import('./db.js')).queryAll(
      "SELECT id, category_id, name FROM menu_items WHERE shop_id = ? AND (image_url IS NULL OR image_url = '' OR image_url LIKE '/images/%.png')",
      [shop.id]
    );
    for (const item of emptyItems) {
      const img = resolveItemImage(catSlugById.get(Number(item.category_id)), item.name);
      await execute('UPDATE menu_items SET image_url = ? WHERE id = ?', [img, item.id]);
    }
    // Ensure unified daily staff account 'nv' exists on already-seeded DBs
    const nvUser = await queryOne("SELECT id FROM users WHERE shop_id = ? AND LOWER(username) = 'nv'", [shop.id]);
    if (!nvUser) {
      await execute(
        'INSERT INTO users (shop_id, username, password_hash, full_name, phone, role) VALUES (?, ?, ?, ?, ?, ?)',
        [shop.id, 'nv', hashPassword('nv123'), 'Nhân viên Demo', '0900123456', 'staff']
      );
    }
    // One-time migration from Quán Nhà Mèo branding to generic Demo branding
    if (shop.name === 'Quán Nhà Mèo') {
      await execute(
        `UPDATE shops
         SET name = ?, tagline = ?, address = ?, phone = ?, email = ?, free_ship_zones_note = ?,
             bank_owner = CASE WHEN bank_owner = 'QUAN NHA MEO' THEN 'BEP NGON DEMO' ELSE bank_owner END,
             bank_account = CASE WHEN bank_account = '0985850612' THEN '0900123456' ELSE bank_account END
         WHERE id = ?`,
        [
          'Bếp Ngon Demo',
          'Mỳ cay 7 cấp độ • Trà sữa • Trà trái cây • Đồ ăn vặt',
          '123 Đường Trung Tâm · Giao nhanh 15–25 phút (Bản Demo)',
          '0900123456',
          'demo@bepngon.vn',
          'Freeship bán kính 3km quanh quán',
          shop.id,
        ]
      );
      await execute(
        "UPDATE categories SET name = 'Món Đặc Biệt' WHERE shop_id = ? AND name = 'Đặc Biệt Nhà Mèo'",
        [shop.id]
      );
      await execute(
        "UPDATE menu_items SET name = 'Lẩu chua cay đặc biệt (Set nhỏ)' WHERE shop_id = ? AND name = 'Lẩu chua cay Nhà Mèo (Set nhỏ)'",
        [shop.id]
      );
      await execute("UPDATE users SET full_name = 'Chủ Quán Demo', phone = CASE WHEN phone = '0985850612' THEN '0900123456' ELSE phone END WHERE shop_id = ? AND full_name = 'Chủ Quán Nhà Mèo'", [shop.id]);
      await execute("UPDATE users SET full_name = 'Nhân viên Demo', phone = CASE WHEN phone = '0985850612' THEN '0900123456' ELSE phone END WHERE shop_id = ? AND full_name = 'Nhân viên Quán Nhà Mèo'", [shop.id]);
      await execute("UPDATE users SET full_name = 'Bếp Demo', phone = CASE WHEN phone = '0985850612' THEN '0900123456' ELSE phone END WHERE shop_id = ? AND full_name = 'Bếp Nhà Mèo'", [shop.id]);
      await execute("UPDATE users SET full_name = 'Shipper Demo', phone = CASE WHEN phone = '0985850612' THEN '0900123456' ELSE phone END WHERE shop_id = ? AND full_name = 'Shipper Nhà Mèo'", [shop.id]);
      shop = await queryOne('SELECT * FROM shops WHERE id = ?', [shop.id]);
    }
    return shop;
  }

  const shopId = await insertReturningId(
    `INSERT INTO shops (
      slug, name, tagline, address, phone, email,
      morning_open, morning_close, evening_open, evening_close,
      is_overloaded, overload_minutes, is_paused, pause_message,
      bank_id, bank_account, bank_owner, cod_max_amount, default_ship_fee, free_ship_zones_note
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      'quan-nha-meo',
      'Bếp Ngon Demo',
      'Mỳ cay 7 cấp độ • Trà sữa • Trà trái cây • Đồ ăn vặt',
      '123 Đường Trung Tâm · Giao nhanh 15–25 phút (Bản Demo)',
      '0900123456',
      'demo@bepngon.vn',
      '09:30',
      '14:00',
      '16:30',
      '21:30',
      0,
      35,
      0,
      '',
      'MB',
      '0900123456',
      'BEP NGON DEMO',
      150000,
      15000,
      'Freeship bán kính 3km quanh quán',
    ]
  );

  // Seed default accounts (Admin + unified Staff account + legacy aliases for E2E compatibility)
  const users = [
    { username: 'admin', password: 'admin123', full_name: 'Chủ Quán Demo', phone: '0900123456', role: 'admin' },
    { username: 'nv', password: 'nv123', full_name: 'Nhân viên Demo', phone: '0900123456', role: 'staff' },
    { username: 'bep', password: 'bep123', full_name: 'Bếp Demo', phone: '0900123456', role: 'kitchen' },
    { username: 'ship', password: 'ship123', full_name: 'Shipper Demo', phone: '0900123456', role: 'shipper' },
  ];
  for (const u of users) {
    await execute(
      'INSERT INTO users (shop_id, username, password_hash, full_name, phone, role) VALUES (?, ?, ?, ?, ?, ?)',
      [shopId, u.username, hashPassword(u.password), u.full_name, u.phone, u.role]
    );
  }

  // Seed categories & menu items
  let catOrder = 1;
  for (const cat of MENU_DATA) {
    const catId = await insertReturningId(
      'INSERT INTO categories (shop_id, name, slug, sort_order) VALUES (?, ?, ?, ?)',
      [shopId, cat.name, cat.slug, catOrder++]
    );
    let itemOrder = 1;
    for (const item of cat.items) {
      const imgUrl = resolveItemImage(cat.slug, item.name);
      await execute(
        'INSERT INTO menu_items (shop_id, category_id, name, price, description, image_url, option_type, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [shopId, catId, item.name, item.price, item.desc || '', imgUrl, cat.optionType, itemOrder++]
      );
    }
  }

  // Seed toppings
  let topOrder = 1;
  for (const t of TOPPINGS) {
    await execute(
      'INSERT INTO toppings (shop_id, name, price, sort_order) VALUES (?, ?, ?, ?)',
      [shopId, t.name, t.price, topOrder++]
    );
  }

  // Seed 2 demo customers for immediate anti-boom & COD testing
  await execute(
    `INSERT INTO customers (shop_id, phone, name, fb_name, last_address, successful_orders, boom_count, is_blacklisted, note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [shopId, '0912345678', 'Minh Anh (Khách quen)', 'Minh Anh', 'Số 45 Đường Trung Tâm, Khu A', 3, 0, 0, 'Khách quen ăn mỳ cay cấp 2, mở khóa COD']
  );
  await execute(
    `INSERT INTO customers (shop_id, phone, name, fb_name, last_address, successful_orders, boom_count, is_blacklisted, note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [shopId, '0999888777', 'Tài khoản test Bom Hàng', '', 'Khu vực trung tâm', 0, 2, 1, 'Từng đặt không nghe máy 2 lần — Bắt buộc VietQR 100%']
  );

  shop = await queryOne('SELECT * FROM shops WHERE id = ?', [shopId]);
  return shop;
}

// Allow running directly: node src/seed.js
const isDirect = process.argv[1] && process.argv[1].endsWith('seed.js');
if (isDirect) {
  await initDb();
  const shop = await seedIfEmpty();
  console.log('Seeded shop:', shop.name, `(${shop.slug})`);
  await closeDb();
}
