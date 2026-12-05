# 🐱 Quán Nhà Mèo — Hệ thống Đặt Món Mang Về & Giao Hàng (All-in-One 1 Service)

Web App đặt đồ ăn mang về & giao tận nơi được thiết kế riêng cho **Quán Nhà Mèo** (*Mỳ cay 7 cấp độ • Trà sữa • Trà chanh • Đồ ăn vặt — Số 027 B15-B8, Bình Minh, Lào Cai*), đóng gói trọn bộ **Frontend + Backend + SSE Real-time + SePay Webhook + Kho ảnh WebP** trong **1 service duy nhất** để đẩy thẳng lên **Render Free (512MB RAM)**.

---

## ⚡ Điểm mạnh kiến trúc
- **Siêu nhẹ RAM (~16 MiB trên Docker / ~60 MiB trên Node):** Không build step, chỉ đúng **1 package npm (`pg`)**, chạy mượt trên Render Free 512MB RAM.
- **Đóng gói 1 Service duy nhất:** Trang khách (`/`), Cổng nội bộ hợp nhất (`/staff`), API, SSE Real-time, SePay Webhook (`/api/webhooks/sepay`) và kho ảnh (`/media/:hash.webp`) cùng chạy trên 1 tiến trình Node.js 22.
- **Lưu ảnh tối ưu nhất:** Trình duyệt tự thu gọn & nén sang **WebP (~40–70 KB)** trước khi upload, server chống trùng lặp bằng mã băm SHA-256 và lưu trong bảng `media_assets` (không mất ảnh khi Render redeploy), phục vụ kèm cache `immutable` 1 năm + `304 Not Modified`.
- **Thanh toán tự động qua SePay:** Tạo mã VietQR động `qr.sepay.vn`, nhận Webhook `Authorization: Apikey <SEPAY_API_KEY>`, tự khớp đơn & đẩy thẳng xuống Bếp sau 2–5 giây.
- **Database kép tự động:**
  - Chạy Local / Docker: tự dùng **SQLite** (`./data/quannhameo.db`).
  - Chạy Production trên Render: dán biến `DATABASE_URL` (PostgreSQL miễn phí của **Neon.tech** hoặc **Supabase**) để lưu vĩnh viễn cả dữ liệu lẫn ảnh món ăn.

---

## 📱 Giao diện & Tài khoản mặc định

| Khu vực | Đường dẫn | Tài khoản | Chức năng chính |
| :--- | :--- | :--- | :--- |
| **Trang khách hàng** | `/` | *(Không cần đăng nhập)* | Menu 63 món + 4 topping, chọn cấp cay 0–7, đường/đá, Freeship B8/B9, VietQR SePay tự xác nhận, mở khóa COD cho khách quen, theo dõi đơn real-time (có bản tối ưu riêng cho điện thoại). |
| **Nhân viên ca làm** | `/staff` | `nv` / `nv123` | Bếp & Nhận đơn (xếp đúng thứ tự đặt hàng `#1, #2...`, nấu xong chuyển thẳng sang ship), Giao hàng & COD, Nhận diện CK theo mã, Hết món nhanh, Quá tải/Tạm nghỉ. |
| **Chủ quán (Admin)** | `/staff` | `admin` / `admin123` | Đơn hàng & Doanh thu (phân trang 50/trang), Đối soát COD, Thực đơn & Giá (upload ảnh tự nén WebP), Khách hàng & Blacklist, Tài khoản nhân viên, Cài đặt SePay + Test Webhook, Nhật ký thao tác (phân trang 50/trang). |

---

## 🚀 Chạy Local bằng Docker

```bash
docker compose up -d --build
```
Mở trình duyệt tại `http://localhost:3000` (Trang khách) và `http://localhost:3000/staff` (Cổng nội bộ).

Chạy kiểm thử tự động toàn bộ luồng nghiệp vụ:
```bash
npm run test:e2e
```

---

## ☁️ Đẩy lên Render chung 1 Service duy nhất (5 phút)

1. **Đẩy repo lên GitHub** (Private hoặc Public).
2. **Tạo PostgreSQL miễn phí vĩnh viễn** trên [Neon.tech](https://neon.tech) hoặc [Supabase](https://supabase.com) → Copy chuỗi `DATABASE_URL` *(nếu để trống, app vẫn chạy thử được bằng SQLite nhưng dữ liệu sẽ reset mỗi lần Render redeploy)*.
3. **Vào [Render.com](https://render.com) → New → Blueprint** (hoặc **New → Web Service** chọn **Docker**):
   - Chọn repo GitHub chứa mã nguồn này (Render tự nhận file `render.yaml` và `Dockerfile`).
   - Nhập biến môi trường `DATABASE_URL` (từ bước 2). Các biến `JWT_SECRET` và `SEPAY_API_KEY` được Render tự sinh ngẫu nhiên.
   - Bấm **Apply / Create Web Service** — chỉ cần **1 service duy nhất** là chạy đủ cả khách, nhân viên, admin, webhook và ảnh!
4. **Kết nối SePay (tự động xác nhận chuyển khoản):**
   - Đăng nhập `/staff` bằng `admin / admin123` → **Cài đặt & VietQR**.
   - Copy **Webhook URL** (`https://<ten-app>.onrender.com/api/webhooks/sepay`) và **SePay API Key** dán vào `my.sepay.vn → Webhooks` (kiểu xác thực `API Key`).
5. **Giữ Render Free không ngủ đông trong giờ bán hàng:**
   - Tạo lịch ping miễn phí trên [cron-job.org](https://cron-job.org): `GET https://<ten-app>.onrender.com/health` mỗi **10 phút** (09:00–22:00).
