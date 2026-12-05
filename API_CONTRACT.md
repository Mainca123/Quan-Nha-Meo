# API Contract — Quán Nhà Mèo (Multi-tenant Ultra-Light F&B)

Tất cả endpoint hỗ trợ multi-tenant qua query `?shop=quan-nha-meo` (mặc định `quan-nha-meo`).

## Auth
- `POST /api/auth/login`
  - Body: `{ username, password, shopSlug? }`
  - Response: `{ token, user: { id, shop_id, username, full_name, role, phone } }`
  - Roles: `'admin' | 'kitchen' | 'shipper'`
  - Header cho API cần đăng nhập: `Authorization: Bearer <token>`
  - SSE stream dùng query `?token=<token>` (vì `EventSource` không gửi custom header).
- `GET /api/auth/me` -> `{ user }`

### Tài khoản demo seed sẵn
- Admin (Chủ quán): `admin` / `admin123`
- Nhân viên Bếp: `bep` / `bep123`
- Giao hàng (Shipper): `ship` / `ship123`

## Public / Customer APIs
- `GET /health` -> `{ ok: true, db: 'sqlite'|'postgres', ramMB, uptimeSec }`
- `GET /api/public/shop?shop=quan-nha-meo`
  - Response: `{ shop, categories, items, toppings, shiftStatus: { isOpen, label, nextShiftText } }`
  - `shop` có `is_closed_temp` (boolean) và `close_reason` (chuỗi). Khi nghỉ bán, `shiftStatus.code` là `closed_temp` và `shiftStatus.acceptingOrders` là `false`.
- `GET /api/public/stream?shop=quan-nha-meo` gửi sự kiện `shop_updated` với các trường trạng thái trong `shop`.
- `GET /api/public/bot-greeting?shop=quan-nha-meo&psid=...` trả về `{ status, canOrder, greetingText, version: 'v2', content: { messages } }` cho Botcake.
  - Thứ tự ưu tiên là `closed` → `paused` → `busy` → `open`. Lời chào có nút đặt món ở trạng thái `busy` và `open`. Tham số `psid` được đưa vào liên kết đặt món khi có giá trị.
- `GET /api/public/trust?phone=098...&shop=quan-nha-meo`
  - Kiểm tra uy tín SĐT để quyết định quyền COD:
  - Response: `{ phone, knownCustomer, successfulOrders, boomCount, isBlacklisted, codAllowedByHistory, codMaxAmount, bankInfo }`
- `POST /api/public/orders`
  - Body:
    ```json
    {
      "shopSlug": "quan-nha-meo",
      "customerName": "Minh Anh",
      "customerPhone": "0981234567",
      "fbName": "Minh Anh (FB)",
      "source": "web | fb | qr",
      "fulfillmentType": "delivery | pickup",
      "shippingZone": "b8 | b9_dhtn | other",
      "address": "KTX Phân hiệu ĐH Thái Nguyên",
      "pickupTime": "15 phút nữa",
      "note": "Cho thêm tương ớt",
      "paymentMethod": "vietqr | cod",
      "items": [
        {
          "itemId": 1,
          "qty": 2,
          "spicyLevel": 2,
          "separateBroth": true,
          "sugarLevel": "70%",
          "iceLevel": "Ít đá",
          "toppingIds": [1, 2],
          "itemNote": "Không hành"
        }
      ]
    }
    ```
  - Server tự tính giá, kiểm tra chống bom hàng (nếu bị ép VietQR sẽ trả 400 hoặc tự xác thực), tạo mã đơn `QNM...`, tạo `vietqrUrl`.
  - Response `201`: `{ order, vietqrUrl, bankInfo }`
  - Response `400` khi quán nghỉ bán tạm thời, với `error` là `Quán hiện đang nghỉ bán tạm thời.` hoặc kèm lý do sau dấu hai chấm.
- `GET /api/public/orders/:code` -> `{ order, vietqrUrl, bankInfo }`
- `POST /api/public/orders/:code/cancel` -> Khách tự hủy đơn (CHỈ cho phép khi `order_status === 'pending_confirm'` hoặc `'pending_payment'`). Body: `{ phone, reason? }`.
- `POST /api/public/orders/:code/mark-transferred` -> Khách bấm "Tôi đã chuyển khoản" (đổi `customer_marked_paid = 1`, báo hiệu lên màn hình Admin/Bếp để duyệt nhanh nếu chưa dùng webhook tự động).
- `GET /api/public/orders/:code/stream` -> SSE real-time cập nhật trạng thái 1 đơn cụ thể (`event: order_updated`).

## Payment Webhook (Tự động duyệt VietQR qua SePay / PayOS)
- `POST /api/webhooks/payment`
  - Header `x-webhook-secret` (hoặc query `?secret=`)
  - Body: `{ content, transferAmount, referenceCode? }` (tìm mã đơn `QNM\d+` trong `content`, kiểm tra `transferAmount >= total_amount`, tự động chuyển `payment_status = 'paid'`, `order_status = 'pending_confirm'` và bắn SSE xuống Bếp!).

## Kitchen / Staff APIs (Role: `kitchen` hoặc `admin`)
- `GET /api/kitchen/orders` -> `{ orders }` (chỉ trả các đơn đang hoạt động hôm nay + đơn đã thanh toán hoặc COD hợp lệ; kèm `payment_status`, `order_status`, `items` parsed).
- `GET /api/kitchen/stream?token=...` -> SSE real-time (`event: new_order`, `event: order_updated`, `event: menu_updated`, `event: shop_updated`).
- `PATCH /api/kitchen/orders/:id/status`
  - Body: `{ status: 'cooking' | 'ready' }` (Nhân viên bếp KHÔNG được xóa đơn hoặc sửa giá!).
- `PATCH /api/kitchen/items/:id/availability`
  - Body: `{ is_available: boolean }` (1-click báo hết món / có lại).
- `GET /api/kitchen/menu` -> `{ categories, items, toppings }`

## Staff APIs

Các API trạng thái quán yêu cầu đăng nhập với vai trò `staff`, `kitchen`, `shipper` hoặc `admin`.

- `GET /api/staff/pending-transfers` trả về `{ orders, shopStatus }`.
- `GET /api/staff/shop-status` trả về `{ shopStatus }`, gồm `is_closed_temp`, `close_reason` và các trường tạm ngưng, quá tải.
- `PATCH /api/staff/shop-status` nhận các trường trạng thái cần cập nhật, phát `shop_updated` và trả về `{ shopStatus }`. Lý do nghỉ bán tối đa 200 ký tự.

## Shipper APIs (Role: `shipper` hoặc `admin`)
- `GET /api/shipper/orders` -> `{ readyOrders, myDeliveringOrders, completedToday, cashHoldingTotal }`
- `GET /api/shipper/stream?token=...` -> SSE real-time (`event: new_order`, `event: order_updated`).
- `POST /api/shipper/orders/:id/claim` -> Nhận giao đơn (`ready` -> `delivering`, gán `shipper_id`).
- `POST /api/shipper/orders/:id/complete` -> Giao thành công (`delivering` -> `completed`; nếu COD thì `payment_status = 'cod_collected'`, tăng `successful_orders` cho khách!).
- `POST /api/shipper/orders/:id/boom` -> Báo khách bom hàng (`delivering` -> `boom`, `reason` bắt buộc; tự động tăng `boom_count` và đưa SĐT vào `is_blacklisted = 1` + ghi Audit Log!).

## Admin APIs (Role: `admin`)
- `GET /api/admin/dashboard` -> `{ statsToday, orders, codByShipper, shop, recentAuditLogs }`
- `PATCH /api/admin/shop` cập nhật cài đặt quán, phát `shop_updated` và trả về `{ shop }`. Các trường được cập nhật gồm `is_closed_temp`, `close_reason`, `is_overloaded`, `overload_minutes`, `is_paused`, `pause_message`, `bank_id`, `bank_account`, `bank_owner`, `cod_max_amount`, `morning_open`, `morning_close`, `evening_open`, `evening_close`, `free_ship_zones_note`, `default_ship_fee`. Lý do nghỉ bán tối đa 200 ký tự.
- `POST /api/admin/orders/:id/confirm-payment` -> Admin xác nhận đã nhận tiền chuyển khoản (`payment_status = 'paid'`, nếu đang `pending_payment` -> `pending_confirm` để đẩy ngay xuống Bếp!).
- `POST /api/admin/orders/:id/cancel` -> Admin hủy đơn (kèm `reason`, đánh dấu `refund_needed` nếu đã thanh toán).
- `POST /api/admin/orders/:id/mark-refunded` -> Đánh dấu đã hoàn tiền cho khách.
- `POST /api/admin/cod-settle` -> Body: `{ shipperId }` -> Đánh dấu toàn bộ đơn `cod_collected` của shipper đó thành `cod_settled` (Đã nộp quỹ) + ghi Audit Log.
- **Users (Tạo tài khoản nhân viên & giao hàng):**
  - `GET /api/admin/users` -> `{ users }`
  - `POST /api/admin/users` -> Body: `{ username, password, full_name, phone, role: 'kitchen' | 'shipper' }`
  - `PATCH /api/admin/users/:id` -> Body: `{ is_active?, full_name?, phone?, password?, role? }`
- **Menu Management:**
  - `GET /api/admin/menu` -> `{ categories, items, toppings }`
  - `POST /api/admin/items` -> Tạo món mới `{ category_id, name, price, description, image_url, option_type }` (`option_type`: `'noodle' | 'drink' | 'snack' | 'special'`)
  - `PATCH /api/admin/items/:id` -> Sửa món / giá / `is_available` / ảnh / `option_type`
  - `DELETE /api/admin/items/:id` -> Ẩn/xóa mềm món
  - `PATCH /api/admin/toppings/:id` -> Sửa giá hoặc `is_available` của topping
- **Customers & Blacklist:**
  - `GET /api/admin/customers` -> `{ customers }`
  - `PATCH /api/admin/customers/:id` -> Body: `{ is_blacklisted, note? }`

## Trạng thái chuẩn (Enums)
- `order_status`:
  - `pending_payment`: Chờ khách chuyển khoản VietQR (CHƯA đẩy xuống bếp nấu!)
  - `pending_confirm`: Đơn hợp lệ đang chờ Bếp nhận (kêu chuông!)
  - `cooking`: Bếp đang nấu
  - `ready`: Nấu xong — Chờ shipper lấy / Chờ khách tự ghé lấy
  - `delivering`: Shipper đang giao
  - `completed`: Hoàn thành
  - `cancelled`: Đã hủy
  - `boom`: Khách bom hàng / không nhận
- `payment_status`:
  - `unpaid_cod`: Chưa thanh toán (Thu hộ COD)
  - `waiting_transfer`: Chờ chuyển khoản VietQR
  - `paid`: Đã thanh toán (Chuyển khoản)
  - `cod_collected`: Shipper đã thu tiền mặt
  - `cod_settled`: Shipper đã nộp quỹ về quán
  - `refund_needed`: Cần hoàn tiền lại cho khách
  - `refunded`: Đã hoàn tiền
