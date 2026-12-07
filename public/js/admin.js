import {
  apiFetch,
  confirmAction,
  createAutoRefresher,
  escapeHtml,
  formatTime,
  formatVnd,
  getAuthToken,
  renderOrderItemDetails,
  renderOrderStatusBadge,
  renderPaymentStatusBadge,
  renderPayBanner,
  SHIPPING_ZONE_LABELS,
  showToast,
} from '/js/common.js?v=12';

const SIDEBAR_HTML = `
  <div class="sb-group sb-group--primary">
  <div class="sb-group-label">Quản lý bán hàng</div>
  <button type="button" class="sb-item active" data-sec="orders">
    <span class="sb-item-left">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>
      <span>Đơn hàng &amp; Doanh thu</span>
    </span>
    <span class="badge badge-danger hidden">0</span>
  </button>
  <button type="button" class="sb-item" data-sec="cod">
    <span class="sb-item-left">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="12" x="2" y="6" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 12h.01M18 12h.01"/></svg>
      <span>Đối soát COD</span>
    </span>
    <span class="badge badge-warning hidden">0đ</span>
  </button>
  <button type="button" class="sb-item" data-sec="menu">
    <span class="sb-item-left">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></svg>
      <span>Thực đơn &amp; Giá</span>
    </span>
  </button>
  <button type="button" class="sb-item" data-sec="customers">
    <span class="sb-item-left">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"/><path d="m9 12 2 2 4-4"/></svg>
      <span>Khách &amp; Chống bom</span>
    </span>
  </button>

  </div>

  <div class="sb-group sb-group--system">
  <div class="sb-group-label">Hệ thống &amp; Cài đặt</div>
  <button type="button" class="sb-item" data-sec="users">
    <span class="sb-item-left">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
      <span>Tài khoản nhân viên</span>
    </span>
  </button>
  <button type="button" class="sb-item" data-sec="settings">
    <span class="sb-item-left">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>
      <span>Cài đặt &amp; VietQR</span>
    </span>
  </button>
  <button type="button" class="sb-item" data-sec="audit">
    <span class="sb-item-left">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" x2="8" y1="13" y2="13"/><line x1="16" x2="8" y1="17" y2="17"/></svg>
      <span>Nhật ký thao tác</span>
    </span>
  </button>
  </div>
`;

const WORKSPACE_HTML = `
  <!-- 1. ĐƠN HÀNG & DOANH THU -->
  <section id="sec-orders" class="adm-sec">
    <div class="ws-head">
      <p class="ws-head-sub">Theo dõi toàn bộ đơn hàng, duyệt chuyển khoản và xử lý hủy/hoàn tiền.</p>
    </div>

    <div id="kpiGrid" class="kpi-strip"></div>

    <div class="toolbar">
      <div class="tabs" id="orderFilterTabs">
        <button type="button" class="tab-btn active" data-order-filter="all">Tất cả</button>
        <button type="button" class="tab-btn" data-order-filter="pending_payment">Chờ duyệt CK <span id="pendingCkCount" class="badge badge-danger hidden">0</span></button>
        <button type="button" class="tab-btn" data-order-filter="active">Đang xử lý</button>
        <button type="button" class="tab-btn" data-order-filter="completed">Hoàn thành</button>
        <button type="button" class="tab-btn" data-order-filter="cancelled">Hủy / Bom</button>
      </div>
      <input id="orderSearch" class="input" type="search" placeholder="🔍 Tìm mã đơn, SĐT, tên..." />
    </div>
    <div id="ordersList"></div>
  </section>

  <!-- 2. ĐỐI SOÁT COD -->
  <section id="sec-cod" class="adm-sec hidden">
    <div class="ws-head">
      <p class="ws-head-sub">Chốt tiền mặt nhân viên đã thu hộ của khách cuối mỗi ca làm.</p>
    </div>
    <div id="codKpiGrid" class="kpi-strip"></div>
    <div class="card">
      <h2 class="section-title">Tiền mặt đang giữ chưa nộp quỹ</h2>
      <div id="codByShipper"></div>
    </div>
  </section>

  <!-- 3. THỰC ĐƠN & GIÁ -->
  <section id="sec-menu" class="adm-sec hidden">
    <div class="ws-head">
      <p class="ws-head-sub">Chỉnh sửa giá, thêm món mới, ẩn món hoặc cập nhật topping.</p>
      <button type="button" class="btn btn-primary btn-sm" data-open-modal="addItemModal">＋ Thêm món mới</button>
    </div>
    <div class="toolbar">
      <div class="tabs" id="menuSubTabs">
        <button type="button" class="tab-btn active" data-menu-sub="items">Món ăn (<span id="menuItemCount">0</span>)</button>
        <button type="button" class="tab-btn" data-menu-sub="toppings">Topping (<span id="menuToppingCount">0</span>)</button>
      </div>
      <div class="flex gap-2" style="flex-wrap:wrap">
        <select id="menuCatFilter" class="select" style="width:auto;min-width:155px;padding:7px 10px;font-size:13.5px">
          <option value="all">Tất cả danh mục</option>
        </select>
        <input id="itemSearch" class="input" type="search" placeholder="🔍 Tìm món..." />
      </div>
    </div>
    <div id="menuItemsWrap" class="card"><div id="adminItemsList"></div></div>
    <div id="menuToppingsWrap" class="card hidden"><div id="toppingsList"></div></div>
  </section>

  <!-- 4. KHÁCH HÀNG & CHỐNG BOM -->
  <section id="sec-customers" class="adm-sec hidden">
    <div class="ws-head">
      <p class="ws-head-sub">Theo dõi uy tín theo SĐT, tự mở khóa COD cho khách quen và chặn COD tài khoản bom hàng.</p>
    </div>
    <div class="toolbar">
      <div class="tabs" id="custFilterTabs">
        <button type="button" class="tab-btn active" data-cust-filter="all">Tất cả</button>
        <button type="button" class="tab-btn" data-cust-filter="trusted">Khách quen COD</button>
        <button type="button" class="tab-btn" data-cust-filter="blacklisted">Blacklist</button>
      </div>
      <input id="custSearch" class="input" type="search" placeholder="🔍 Tìm SĐT, tên, nick FB..." />
    </div>
    <div class="card"><div id="customersList"></div></div>
  </section>

  <!-- 5. TÀI KHOẢN NHÂN VIÊN -->
  <section id="sec-users" class="adm-sec hidden">
    <div class="ws-head">
      <p class="ws-head-sub">Tạo tài khoản Nhân viên dùng chung làm việc hàng ngày (Bếp + Giao hàng + Nhận diện CK).</p>
      <button type="button" class="btn btn-primary btn-sm" data-open-modal="addUserModal">＋ Tạo tài khoản</button>
    </div>
    <div class="card"><div id="usersList"></div></div>
  </section>

  <!-- 6. CÀI ĐẶT QUÁN & SEPAY -->
  <section id="sec-settings" class="adm-sec hidden">
    <div class="ws-head">
      <p class="ws-head-sub">Cấu hình thanh toán tự động qua SePay, thông tin quán, giờ mở cửa 2 ca và hạn mức COD.</p>
    </div>

    <div class="card mb-3" style="border-color:#f2cba8;background:linear-gradient(135deg,#fffdf9,#fff7ee)">
      <div class="flex items-center justify-between gap-2 mb-2" style="flex-wrap:wrap">
        <div>
          <strong style="font-size:16px">⚡ Kết nối Thanh toán Tự Động SePay</strong>
          <div class="muted text-xs mt-2">Dán Webhook URL &amp; API Key này vào trang quản trị <strong>my.sepay.vn → Webhooks</strong> (kiểu xác thực <code>API Key</code>). Khách quét QR xong đơn tự nhảy xuống Bếp sau 2–5 giây.</div>
        </div>
        <button type="button" id="btnSimulateSepay" class="btn btn-success btn-sm">🧪 Test Webhook SePay (đơn chờ CK)</button>
      </div>
      <div class="settings-grid mt-2">
        <div class="field" style="margin-bottom:6px">
          <label>Webhook URL (POST)</label>
          <div class="flex gap-2">
            <input class="input" id="sepayWebhookUrl" readonly />
            <button type="button" class="btn btn-outline btn-sm" id="btnCopySepayUrl">📋 Copy</button>
          </div>
        </div>
        <div class="field" style="margin-bottom:6px">
          <label>Header xác thực SePay gửi về</label>
          <div class="flex gap-2" style="flex-wrap:wrap">
            <input class="input" id="sepayAuthPreview" style="flex:1;min-width:180px" readonly />
            <button type="button" class="btn btn-outline btn-sm" id="btnCopySepayKey">📋 Copy Key</button>
            <button type="button" class="btn btn-outline btn-sm" id="btnGenSepayKey">🎲 Tạo ngẫu nhiên</button>
          </div>
        </div>
      </div>
    </div>

    <div class="card mb-3">
      <form id="settingsForm">
        <div class="settings-grid">
          <div class="field"><label for="shopName">Tên quán</label><input class="input" id="shopName" name="name"></div>
          <div class="field"><label for="shopTagline">Mô tả ngắn</label><input class="input" id="shopTagline" name="tagline"></div>
          <div class="field"><label for="shopPhone">Số điện thoại quán</label><input class="input" id="shopPhone" name="phone" inputmode="tel"></div>
          <div class="field"><label for="shopAddress">Địa chỉ quán</label><input class="input" id="shopAddress" name="address"></div>
          <div class="field"><label for="morningOpen">Ca sáng mở</label><input class="input" id="morningOpen" name="morning_open" type="time"></div>
          <div class="field"><label for="morningClose">Ca sáng đóng</label><input class="input" id="morningClose" name="morning_close" type="time"></div>
          <div class="field"><label for="eveningOpen">Ca tối mở</label><input class="input" id="eveningOpen" name="evening_open" type="time"></div>
          <div class="field"><label for="eveningClose">Ca tối đóng</label><input class="input" id="eveningClose" name="evening_close" type="time"></div>
          <div class="field">
            <label for="bankId">Ngân hàng nhận tiền (chuẩn SePay / VietQR)</label>
            <select class="select" id="bankId" name="bank_id">
              <option value="ICB">VietinBank (ICB)</option>
              <option value="MB">MB Bank — Quân Đội (MB)</option>
              <option value="VCB">Vietcombank (VCB)</option>
              <option value="BIDV">BIDV — Đầu tư &amp; Phát triển (BIDV)</option>
              <option value="VBA">Agribank (VBA)</option>
              <option value="TCB">Techcombank (TCB)</option>
              <option value="ACB">ACB — Á Châu (ACB)</option>
              <option value="VPB">VPBank (VPB)</option>
              <option value="TPB">TPBank (TPB)</option>
              <option value="STB">Sacombank (STB)</option>
              <option value="HDB">HDBank (HDB)</option>
              <option value="VIB">VIB — Quốc Tế (VIB)</option>
              <option value="MSB">MSB — Hàng Hải (MSB)</option>
              <option value="OCB">OCB — Phương Đông (OCB)</option>
              <option value="SHB">SHB — Sài Gòn - Hà Nội (SHB)</option>
              <option value="LPB">LPBank — Lộc Phát (LPB)</option>
              <option value="EIB">Eximbank (EIB)</option>
              <option value="SEAB">SeABank (SEAB)</option>
              <option value="NAB">Nam A Bank (NAB)</option>
              <option value="KLB">KienlongBank (KLB)</option>
              <option value="VCCB">BVBank — Bản Việt (VCCB)</option>
              <option value="CAKE">CAKE by VPBank (CAKE)</option>
              <option value="UBANK">Ubank by VPBank (UBANK)</option>
              <option value="BAB">Bac A Bank (BAB)</option>
              <option value="ABB">ABBank (ABB)</option>
              <option value="VAB">VietABank (VAB)</option>
              <option value="VIETBANK">VietBank (VIETBANK)</option>
              <option value="NCB">NCB — Quốc Dân (NCB)</option>
              <option value="PGB">PGBank (PGB)</option>
              <option value="SHBVN">Shinhan Bank (SHBVN)</option>
              <option value="WVN">Woori Bank (WVN)</option>
            </select>
          </div>
          <div class="field"><label for="bankAccount">Số tài khoản nhận tiền (đã gắn SePay)</label><input class="input" id="bankAccount" name="bank_account" inputmode="numeric"></div>
          <div class="field"><label for="bankOwner">Tên chủ tài khoản</label><input class="input" id="bankOwner" name="bank_owner"></div>
          <div class="field">
            <label for="sepayApiKey">SePay API Key (khớp với cài đặt trên SePay)</label>
            <div class="flex gap-2">
              <input class="input" id="sepayApiKey" name="sepay_api_key">
              <button type="button" class="btn btn-outline btn-sm" id="btnGenSepayKeyInline" title="Tạo khóa ngẫu nhiên an toàn">🎲 Ngẫu nhiên</button>
            </div>
          </div>
          <div class="field"><label for="sepayPrefix">Tiền tố mã đơn hàng (mặc định QNM)</label><input class="input" id="sepayPrefix" name="sepay_prefix" maxlength="6"></div>
          <div class="field"><label for="codMaxAmount">Giới hạn COD (đ)</label><input class="input" id="codMaxAmount" name="cod_max_amount" type="number" min="0"></div>
          <div class="field"><label for="defaultShipFee">Phí giao mặc định (đ)</label><input class="input" id="defaultShipFee" name="default_ship_fee" type="number" min="0"></div>
          <div class="field"><label for="freeShipNote">Ghi chú khu vực freeship</label><textarea class="textarea" id="freeShipNote" name="free_ship_zones_note" rows="2"></textarea></div>
        </div>
        <button class="btn btn-primary" type="submit">💾 Lưu cài đặt quán &amp; SePay</button>
      </form>
    </div>

    <div class="card">
      <h2 class="section-title">Lịch sử giao dịch SePay Webhook gần đây</h2>
      <div id="sepayTxLogs"></div>
    </div>
  </section>

  <!-- 7. NHẬT KÝ THAO TÁC (AUDIT LOG) -->
  <section id="sec-audit" class="adm-sec hidden">
    <div class="ws-head">
      <p class="ws-head-sub">Ghi lại mọi thao tác duyệt thanh toán, hủy đơn, đối soát tiền mặt và đổi giá để chống gian lận.</p>
    </div>
    <div class="card"><div id="auditLogs"></div></div>
  </section>

  <!-- MODALS -->
  <dialog id="orderDetailModal" class="portal-dialog" aria-labelledby="detailOrderTitle">
      <div class="modal-head">
        <h2 id="detailOrderTitle">Chi tiết đơn hàng</h2>
        <button type="button" class="portal-close" aria-label="Đóng cửa sổ" data-close-modal="orderDetailModal">×</button>
      </div>
      <div id="detailOrderBody"></div>
  </dialog>

  <dialog id="addUserModal" class="portal-dialog" aria-labelledby="addUserTitle">
      <div class="modal-head">
        <h2 id="addUserTitle">Tạo tài khoản mới</h2>
        <button type="button" class="portal-close" aria-label="Đóng cửa sổ" data-close-modal="addUserModal">×</button>
      </div>
      <form id="userForm">
        <div class="settings-grid">
          <div class="field"><label for="newUsername">Tên đăng nhập *</label><input class="input" id="newUsername" name="username" minlength="3" required></div>
          <div class="field"><label for="newPassword">Mật khẩu (≥4 ký tự) *</label><input class="input" id="newPassword" name="password" type="password" minlength="4" required></div>
          <div class="field"><label for="newFullName">Họ và tên *</label><input class="input" id="newFullName" name="full_name" required></div>
          <div class="field"><label for="newPhone">Số điện thoại</label><input class="input" id="newPhone" name="phone" inputmode="tel"></div>
          <div class="field">
            <label for="newRole">Vai trò</label>
            <select class="select" id="newRole" name="role">
              <option value="staff">Nhân viên (Làm hàng ngày: Bếp + Ship + CK)</option>
              <option value="admin">Chủ quán (Admin chỉnh sửa hệ thống)</option>
            </select>
          </div>
        </div>
        <button class="btn btn-primary btn-block" type="submit">Tạo tài khoản</button>
      </form>
  </dialog>

  <dialog id="addItemModal" class="portal-dialog" aria-labelledby="addItemTitle">
      <div class="modal-head">
        <h2 id="addItemTitle">Thêm món mới</h2>
        <button type="button" class="portal-close" aria-label="Đóng cửa sổ" data-close-modal="addItemModal">×</button>
      </div>
      <form id="itemForm">
        <div class="settings-grid">
          <div class="field"><label for="itemCategory">Danh mục *</label><select class="select" id="itemCategory" name="category_id" required></select></div>
          <div class="field"><label for="itemName">Tên món *</label><input class="input" id="itemName" name="name" required></div>
          <div class="field"><label for="itemPrice">Giá (đ) *</label><input class="input" id="itemPrice" name="price" type="number" min="0" step="500" required></div>
          <div class="field"><label for="itemOptionType">Loại tùy chọn</label><select class="select" id="itemOptionType" name="option_type"><option value="noodle">Mỳ cay</option><option value="drink">Đồ uống</option><option value="snack">Đồ ăn vặt</option><option value="special">Món đặc biệt</option></select></div>
        </div>
        <div class="field">
          <label>Ảnh món ăn</label>
          <div class="img-picker">
            <img id="itemImagePreview" class="img-picker-preview" src="/images/hero-banner.jpg" alt="Xem trước ảnh món" title="Bấm để chọn ảnh mới" />
            <div class="img-picker-controls">
              <div class="flex gap-2" style="flex-wrap:wrap">
                <button type="button" id="btnUploadItemImage" class="btn btn-primary btn-sm">📷 Tải ảnh lên</button>
                <input type="file" id="itemImageFile" accept="image/*" hidden />
                <button type="button" id="btnToggleImageUrl" class="btn btn-outline btn-sm">🔗 Dán link</button>
              </div>
              <div id="itemImageStatus" class="muted text-xs mt-2">Tự động nén nhẹ WebP khi tải lên.</div>
            </div>
          </div>
          <div class="img-preset-label">Hoặc chọn nhanh ảnh mẫu</div>
          <div id="itemPresetStrip" class="img-preset-grid"></div>
          <div id="itemImageUrlWrap" class="hidden mt-2">
            <input class="input" id="itemImage" name="image_url" placeholder="Dán link ảnh https://... hoặc /media/...">
          </div>
        </div>
        <div class="field"><label for="itemDescription">Mô tả ngắn</label><textarea class="textarea" id="itemDescription" name="description" rows="2"></textarea></div>
        <button id="itemFormSubmit" class="btn btn-primary btn-block" type="submit">Lưu món mới</button>
      </form>
  </dialog>

  <dialog id="editToppingModal" class="portal-dialog" aria-labelledby="editToppingTitle">
      <div class="modal-head">
        <h2 id="editToppingTitle">Sửa topping</h2>
        <button type="button" class="portal-close" aria-label="Đóng cửa sổ" data-close-modal="editToppingModal">×</button>
      </div>
      <form id="toppingForm">
        <div class="settings-grid">
          <div class="field"><label for="toppingName">Tên topping *</label><input class="input" id="toppingName" name="name" required></div>
          <div class="field"><label for="toppingPrice">Giá (đ) *</label><input class="input" id="toppingPrice" name="price" type="number" min="0" step="500" required></div>
        </div>
        <button class="btn btn-primary btn-block" type="submit">Lưu thay đổi</button>
      </form>
  </dialog>
`;

const SEC_TITLES = {
  orders: 'Đơn hàng & Doanh thu',
  cod: 'Đối soát COD',
  menu: 'Thực đơn & Giá',
  customers: 'Khách & Chống bom',
  users: 'Tài khoản nhân viên',
  settings: 'Cài đặt & VietQR',
  audit: 'Nhật ký thao tác',
};
const MOBILE_LABELS = { orders: 'Đơn hàng', cod: 'COD', menu: 'Thực đơn', customers: 'Khách' };
const OPTION_LABELS = { noodle: 'Mỳ cay', drink: 'Đồ uống', snack: 'Đồ ăn vặt', special: 'Đặc biệt' };
const ROLE_LABELS = { staff: 'Nhân viên', kitchen: 'Nhân viên (Bếp)', shipper: 'Nhân viên (Ship)', admin: 'Admin' };
const SOURCE_LABELS = { web: 'Web', fb: 'Facebook', qr: 'QR' };
const PRESET_IMAGES = [
  { label: 'Mỳ hải sản', url: '/images/my-cay-hai-san.jpg' },
  { label: 'Mỳ bò', url: '/images/my-cay-bo.jpg' },
  { label: 'Đồ chiên', url: '/images/combo-chien.jpg' },
  { label: 'Trà sữa', url: '/images/tra-sua-tcdd.jpg' },
  { label: 'Trà trái cây', url: '/images/tra-dao-cam-sa.jpg' },
  { label: 'Sữa chua', url: '/images/sua-chua-lac.jpg' },
  { label: 'Kim chi/Lẩu', url: '/images/kimchi-lau.jpg' },
  { label: 'Mặc định', url: '' },
];

function formatKb(bytes) {
  if (!bytes) return '0 KB';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

async function compressImageFile(file, maxEdge = 800, quality = 0.8) {
  let bitmap = null;
  let imgEl = null;
  let objectUrl = null;
  try {
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(file);
    } else {
      objectUrl = URL.createObjectURL(file);
      imgEl = await new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error('Không đọc được tệp ảnh.'));
        im.src = objectUrl;
      });
    }
    const src = bitmap || imgEl;
    const origW = src.width || 1;
    const origH = src.height || 1;
    const scale = Math.min(1, maxEdge / Math.max(origW, origH));
    const width = Math.max(1, Math.round(origW * scale));
    const height = Math.max(1, Math.round(origH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx2d = canvas.getContext('2d');
    ctx2d.imageSmoothingEnabled = true;
    ctx2d.imageSmoothingQuality = 'high';
    ctx2d.drawImage(src, 0, 0, width, height);

    const toBlob = (type, q) => new Promise((resolve) => canvas.toBlob(resolve, type, q));
    let blob = await toBlob('image/webp', quality);
    if (!blob || blob.type !== 'image/webp') blob = await toBlob('image/jpeg', quality);
    if (blob && blob.size > 350 * 1024) {
      const smaller = await toBlob(blob.type, 0.68);
      if (smaller && smaller.size < blob.size) blob = smaller;
    }
    if (!blob) throw new Error('Trình duyệt không nén được ảnh.');
    return { blob, mimeType: blob.type || 'image/webp', width, height };
  } finally {
    bitmap?.close?.();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

let activeCleanup = null;

export async function mount(root, ctx) {
  unmount();
  ctx.sidebarNav.innerHTML = SIDEBAR_HTML;
  root.innerHTML = WORKSPACE_HTML;

  const $ = (s) => root.querySelector(s);
  const roleKey = ctx.roleKey || 'staff';
  const esc = (v) => escapeHtml(v);

  const PAGE_SIZE = 50;
  let auditReqSeq = 0;

  const state = {
    user: ctx.user,
    dashboard: null,
    users: [],
    categories: [],
    items: [],
    toppings: [],
    customers: [],
    auditLogs: [],
    auditTotal: 0,
    auditPage: 1,
    auditTotalPages: 1,
    ordersPage: 1,
    menuPage: 1,
    custPage: 1,
    activeSec: 'orders',
    orderFilter: 'all',
    orderSearch: '',
    menuSubTab: 'items',
    menuCatFilter: 'all',
    itemSearch: '',
    custFilter: 'all',
    custSearch: '',
    stream: null,
    settingsDirty: false,
    settingsRevision: 0,
    detailOrder: null,
    editingItemId: null,
    editingToppingId: null,
    pendingActions: new Set(),
    disposed: false,
  };

  function renderPagination({ page, totalPages, total, kind }) {
    if (!total) return '';
    const start = (page - 1) * PAGE_SIZE + 1;
    const end = Math.min(total, page * PAGE_SIZE);
    const pages = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (page > 3) pages.push('…');
      for (let i = Math.max(2, page - 1); i <= Math.min(totalPages - 1, page + 1); i++) pages.push(i);
      if (page < totalPages - 2) pages.push('…');
      pages.push(totalPages);
    }
    return `<div class="pagination-bar">
      <div class="pagination-info">Hiển thị <strong>${start}–${end}</strong> / <strong>${total}</strong> mục · Trang <strong>${page}/${totalPages}</strong> (${PAGE_SIZE}/trang)</div>
      <div class="pagination-btns">
        <button type="button" class="btn btn-outline btn-sm" data-page-kind="${esc(kind)}" data-page="${page - 1}"${page <= 1 ? ' disabled' : ''}>← Trước</button>
        ${pages.map((p) => (p === '…'
          ? '<span class="pagination-ellipsis">…</span>'
          : `<button type="button" class="btn btn-sm ${p === page ? 'btn-primary' : 'btn-outline'}" data-page-kind="${esc(kind)}" data-page="${p}">${p}</button>`)).join('')}
        <button type="button" class="btn btn-outline btn-sm" data-page-kind="${esc(kind)}" data-page="${page + 1}"${page >= totalPages ? ' disabled' : ''}>Sau →</button>
      </div>
    </div>`;
  }

  async function refreshAuditLogs(targetPage = state.auditPage) {
    const seq = ++auditReqSeq;
    const reqPage = Math.max(1, Number(targetPage) || 1);
    const data = await apiFetch(`/api/admin/audit-logs?page=${reqPage}&limit=${PAGE_SIZE}`, { signal: ctx.signal }, roleKey);
    if (state.disposed || seq !== auditReqSeq) return;
    state.auditLogs = Array.isArray(data.logs) ? data.logs : [];
    state.auditTotal = Number(data.total || 0);
    state.auditPage = Number(data.page || 1);
    state.auditTotalPages = Number(data.totalPages || 1);
    renderAuditLogs();
  }

  const openModal = (id) => $('#' + id)?.showModal();
  const closeModal = (id) => $('#' + id)?.close();

  function handleError(error) {
    if (state.disposed) return;
    if (error?.status === 401) ctx.onAuthExpired?.();
    else showToast(error?.message || 'Không tải được dữ liệu quản trị.', 'error');
  }

  const refreshDashboard = ctx.createRefresh('/api/admin/dashboard', (data) => {
    state.dashboard = data;
    renderDashboard();
    ctx.notifyNewWork(data.orders || []);
  }, (data) => {
    ctx.setShopStatus(data.shop);
    ctx.reportSync();
  });
  const refreshUsers = ctx.createRefresh('/api/admin/users', (data) => {
    state.users = Array.isArray(data.users) ? data.users : [];
    renderUsers();
  });
  const refreshMenu = ctx.createRefresh('/api/admin/menu', (data) => {
    state.categories = Array.isArray(data.categories) ? data.categories : [];
    state.items = Array.isArray(data.items) ? data.items : [];
    state.toppings = Array.isArray(data.toppings) ? data.toppings : [];
    renderMenu();
  });
  const refreshCustomers = ctx.createRefresh('/api/admin/customers', (data) => {
    state.customers = Array.isArray(data.customers) ? data.customers : [];
    renderCustomers();
  });
  const sectionRefresh = { menu: refreshMenu, users: refreshUsers, customers: refreshCustomers, audit: () => refreshAuditLogs(state.auditPage) };
  ctx.onShopRefresh(refreshDashboard);

  async function autoRefresh() {
    const requests = [refreshDashboard()];
    const refreshSection = sectionRefresh[state.activeSec];
    if (refreshSection) requests.push(refreshSection());
    await Promise.all(requests).catch(ctx.onBackgroundError);
  }

  function renderDashboard() {
    const d = state.dashboard || {};
    const stats = d.statsToday || {};
    const codRows = Array.isArray(d.codByShipper) ? d.codByShipper : [];
    const shop = d.shop || {};
    const codHolding = codRows.reduce((s, r) => s + Number(r.cash_holding || 0), 0);
    const attention = Number(stats.activeOrdersCount || 0) + Number(stats.pendingTransferCount || 0);

    ctx.setNavBadge('orders', attention);
    ctx.setNavBadge('cod', codRows.reduce((count, row) => count + Number(row.order_count || 0), 0), formatVnd(codHolding));

    const pck = $('#pendingCkCount');
    pck.textContent = String(stats.pendingTransferCount || 0);
    pck.classList.toggle('hidden', !stats.pendingTransferCount);

    $('#kpiGrid').innerHTML = [
      ['Doanh thu', formatVnd(stats.revenueTotal), `${stats.totalOrders || 0} đơn`],
      ['Đã chuyển khoản', formatVnd(stats.paidTransferTotal), `${stats.pendingTransferCount || 0} chờ duyệt`],
      ['COD chưa nộp', formatVnd(codHolding), `${codRows.length} nhân viên giữ`],
      ['Đang làm / Bom', `${stats.activeOrdersCount || 0} / ${stats.boomCount || 0}`, 'Đang xử lý / Bom'],
    ].map(([l, v, s]) => `<div class="kpi-mini"><div class="kpi-label">${esc(l)}</div><div class="kpi-value">${esc(v)}</div><div class="kpi-sub">${esc(s)}</div></div>`).join('');

    $('#codKpiGrid').innerHTML = [
      ['Tổng doanh thu', formatVnd(stats.revenueTotal), 'Đơn hợp lệ'],
      ['Đã CK ngân hàng', formatVnd(stats.paidTransferTotal), 'Đã về tài khoản'],
      ['COD đã nộp quỹ', formatVnd(stats.codSettledTotal), 'Đã đối soát xong'],
      ['COD đang giữ', formatVnd(codHolding), 'Cần thu cuối ca'],
    ].map(([l, v, s]) => `<div class="kpi-mini"><div class="kpi-label">${esc(l)}</div><div class="kpi-value">${esc(v)}</div><div class="kpi-sub">${esc(s)}</div></div>`).join('');

    $('#codByShipper').innerHTML = codRows.length
      ? codRows.map((row) => `<div class="list-row">
          <div><strong>${esc(row.shipper_name || 'Nhân viên')}</strong><div class="muted text-xs mt-2">${esc(row.order_count || 0)} đơn COD chưa nộp</div></div>
          <div class="cod-row-actions flex items-center gap-2">
            <strong style="font-size:18px;color:var(--danger)">${formatVnd(row.cash_holding)}</strong>
            ${row.shipper_id ? `<button class="btn btn-success btn-sm" type="button" data-action="settle-cod" data-id="${esc(row.shipper_id)}">✅ Xác nhận đã nộp quỹ</button>` : ''}
          </div>
        </div>`).join('')
      : '<p class="muted text-sm">Hiện không có tiền mặt COD nào chờ đối soát.</p>';

    renderOrders();
    if ($('#orderDetailModal').open && state.detailOrder) showOrderDetail(state.detailOrder.id);
    renderSettings(shop);
    renderSepayTransactions(Array.isArray(d.recentSepayTransactions) ? d.recentSepayTransactions : []);
    if (!state.auditTotal && Array.isArray(d.recentAuditLogs) && d.recentAuditLogs.length) {
      state.auditLogs = d.recentAuditLogs;
      state.auditTotal = d.recentAuditLogs.length;
      state.auditTotalPages = 1;
      renderAuditLogs();
    }
  }

  function orderMatches(o) {
    if (state.orderFilter === 'pending_payment' && o.order_status !== 'pending_payment') return false;
    if (state.orderFilter === 'active' && !['pending_confirm', 'cooking', 'ready', 'delivering'].includes(o.order_status)) return false;
    if (state.orderFilter === 'completed' && o.order_status !== 'completed') return false;
    if (state.orderFilter === 'cancelled' && !['cancelled', 'boom'].includes(o.order_status)) return false;
    const q = state.orderSearch.trim().toLowerCase();
    if (q) {
      const hay = `${o.order_code} ${o.customer_name} ${o.customer_phone} ${o.fb_name || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  function renderOrders() {
    const filtered = (state.dashboard?.orders || []).filter(orderMatches);
    const ordered = ['active', 'pending_payment'].includes(state.orderFilter)
      ? [...filtered].sort((a, b) => (Date.parse(a.created_at || '') || 0) - (Date.parse(b.created_at || '') || 0) || Number(a.id) - Number(b.id))
      : filtered;
    const total = ordered.length;
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    if (state.ordersPage > totalPages) state.ordersPage = totalPages;
    const startIdx = (state.ordersPage - 1) * PAGE_SIZE;
    const orders = ordered.slice(startIdx, startIdx + PAGE_SIZE);
    const showSeq = ['active', 'pending_payment'].includes(state.orderFilter);
    $('#ordersList').innerHTML = orders.length
      ? orders.map((o, i) => {
          const marked = o.customer_marked_paid === true || Number(o.customer_marked_paid) === 1;
          const waitingPay = o.order_status === 'pending_payment';
          const cls = waitingPay ? (marked ? ' customer-paid' : ' needs-payment') : '';
          const summary = (o.items || []).map((it) => `${it.qty}× ${it.name}${it.optionType === 'noodle' && it.spicyLevel != null ? ` (C${it.spicyLevel})` : ''}`).join(', ');
          const payPill = o.payment_status === 'paid'
            ? `<span class="badge badge-success">✅ ĐÃ CK · ${formatVnd(o.total_amount)}</span>`
            : o.payment_method === 'cod'
              ? `<span class="badge badge-danger">💵 COD · ${formatVnd(o.total_amount)}</span>`
              : `<span class="badge badge-warning">⏳ Chờ CK · ${formatVnd(o.total_amount)}</span>`;
          return `<article class="order-row-card${cls}">
            <div class="order-row-top">
              <div class="flex items-center gap-2" style="flex-wrap:wrap">
                ${showSeq ? `<span class="order-seq">#${startIdx + i + 1}</span>` : ''}
                <strong style="font-size:15px">${esc(o.order_code)}</strong>
                <span class="text-xs muted">${esc(formatTime(o.created_at))}</span>
                ${renderOrderStatusBadge(o.order_status)}
                ${payPill}
                ${marked && waitingPay ? '<span class="badge badge-danger">🔔 Khách báo đã CK</span>' : ''}
              </div>
              <span class="text-xs muted">${o.fulfillment_type === 'pickup' ? '🏪 Tự lấy' : '🛵 Giao tận nơi'} · ${esc(SOURCE_LABELS[o.source] || 'Web')}</span>
            </div>
            <div class="order-row-main">
              <div>
                <strong class="text-sm">${esc(o.customer_name)}</strong> · <a class="text-sm" href="tel:${esc(o.customer_phone)}">${esc(o.customer_phone)}</a>
                ${o.fb_name ? `<span class="badge badge-info" style="margin-left:4px">FB: ${esc(o.fb_name)}</span>` : ''}
              </div>
              <div class="order-summary-items">${esc(summary || 'Không có món')}</div>
              <div class="order-row-actions">
                ${waitingPay ? `<button type="button" class="btn btn-success btn-sm" data-action="confirm-payment" data-id="${esc(o.id)}">✅ Duyệt CK</button>` : ''}
                ${o.payment_status === 'refund_needed' ? `<button type="button" class="btn btn-warning btn-sm" data-action="mark-refunded" data-id="${esc(o.id)}">💸 Đã hoàn</button>` : ''}
                <button type="button" class="btn btn-outline btn-sm" data-action="view-order" data-id="${esc(o.id)}">Chi tiết</button>
                ${!['cancelled', 'completed', 'boom'].includes(o.order_status) ? `<button type="button" class="btn btn-outline btn-sm" data-action="cancel-order" data-id="${esc(o.id)}" style="color:var(--danger)">Hủy</button>` : ''}
              </div>
            </div>
          </article>`;
        }).join('') + renderPagination({ page: state.ordersPage, totalPages, total, kind: 'orders' })
      : '<div class="card muted text-sm">Không có đơn hàng nào trong mục này.</div>';
  }

  function showOrderDetail(orderId) {
    const order = (state.dashboard?.orders || []).find((o) => Number(o.id) === Number(orderId));
    if (!order) return;
    const dialog = $('#orderDetailModal');
    if (dialog.open && JSON.stringify(order) === JSON.stringify(state.detailOrder)) return;
    state.detailOrder = order;
    $('#detailOrderTitle').textContent = `Đơn ${order.order_code}`;
    const waitingPay = order.order_status === 'pending_payment';
    $('#detailOrderBody').innerHTML = `
      <div class="flex gap-2 mb-2" style="flex-wrap:wrap">
        ${renderOrderStatusBadge(order.order_status)} ${order.order_status === 'pending_payment' && order.payment_status === 'waiting_transfer' ? '' : renderPaymentStatusBadge(order.payment_status)}
        <span class="badge badge-muted">${esc(formatTime(order.created_at))}</span>
      </div>
      <div class="mb-3">${renderPayBanner(order)}</div>
      <div class="text-sm mb-3" style="display:grid;gap:4px">
        <div><strong>Khách:</strong> ${esc(order.customer_name)} · <a href="tel:${esc(order.customer_phone)}">${esc(order.customer_phone)}</a>${order.fb_name ? ` (FB: ${esc(order.fb_name)})` : ''}</div>
        <div><strong>Nhận món:</strong> ${order.fulfillment_type === 'pickup' ? `🏪 Tự lấy (${esc(order.pickup_time || 'Khi xong')})` : `🛵 ${esc(SHIPPING_ZONE_LABELS[order.shipping_zone] || '')} — ${esc(order.address)}`}</div>
        ${order.note ? `<div class="alert alert-warning mt-2"><strong>Ghi chú:</strong> ${esc(order.note)}</div>` : ''}
        ${order.cancel_reason ? `<div class="alert alert-danger mt-2"><strong>Lý do hủy/bom:</strong> ${esc(order.cancel_reason)}</div>` : ''}
      </div>
      <div style="border-top:1px solid var(--border);padding-top:10px">
        ${(order.items || []).map((i) => `<div style="padding:7px 0;border-bottom:1px solid var(--border)">
          <div class="flex justify-between"><strong>${i.qty}× ${esc(i.name)}</strong><strong>${formatVnd(i.lineTotal)}</strong></div>
          <div class="flex gap-2 mt-2" style="flex-wrap:wrap">${renderOrderItemDetails(i)}</div>
        </div>`).join('')}
        <div class="flex justify-between fw-800 mt-3" style="font-size:16px;color:var(--primary)">
          <span>Tổng cộng ${order.ship_fee ? `(gồm ship ${formatVnd(order.ship_fee)})` : '(Freeship)'}</span>
          <span>${formatVnd(order.total_amount)}</span>
        </div>
      </div>
      <div class="flex gap-2 mt-3" style="flex-wrap:wrap">
        ${waitingPay ? `<button type="button" class="btn btn-success" data-action="confirm-payment" data-id="${esc(order.id)}">✅ Duyệt CK &amp; Đẩy bếp</button>` : ''}
        ${order.payment_status === 'refund_needed' ? `<button type="button" class="btn btn-warning" data-action="mark-refunded" data-id="${esc(order.id)}">💸 Đánh dấu đã hoàn tiền</button>` : ''}
        ${!['cancelled', 'completed', 'boom'].includes(order.order_status) ? `<button type="button" class="btn btn-outline" data-action="cancel-order" data-id="${esc(order.id)}" style="color:var(--danger);border-color:var(--danger)">Hủy đơn</button>` : ''}
      </div>
    `;
    if (!dialog.open) openModal('orderDetailModal');
  }

  function renderSettings(shop = {}) {
    const webhookUrl = `${window.location.origin}/api/webhooks/sepay`;
    const urlEl = $('#sepayWebhookUrl');
    if (urlEl) urlEl.value = webhookUrl;
    const authEl = $('#sepayAuthPreview');
    if (authEl) authEl.value = `Apikey ${shop.sepay_api_key || 'quannhameo-sepay-key'}`;
    if (state.settingsDirty) return;
    const map = {
      name: 'shopName', tagline: 'shopTagline', phone: 'shopPhone', address: 'shopAddress',
      morning_open: 'morningOpen', morning_close: 'morningClose', evening_open: 'eveningOpen',
      evening_close: 'eveningClose', bank_id: 'bankId', bank_account: 'bankAccount',
      bank_owner: 'bankOwner', sepay_api_key: 'sepayApiKey', sepay_prefix: 'sepayPrefix',
      cod_max_amount: 'codMaxAmount', default_ship_fee: 'defaultShipFee',
      free_ship_zones_note: 'freeShipNote',
    };
    for (const [k, id] of Object.entries(map)) {
      const el = $('#' + id);
      if (!el) continue;
      if (k === 'bank_id') {
        const raw = String(shop[k] || 'MB').trim().toUpperCase();
        const alias = { VIETTIN: 'ICB', VIETIN: 'ICB', VIETINBANK: 'ICB', AGRIBANK: 'VBA', MBBANK: 'MB', TECHCOMBANK: 'TCB', VIETCOMBANK: 'VCB', SACOMBANK: 'STB' }[raw] || raw;
        if (![...el.options].some((o) => o.value === alias)) {
          const opt = document.createElement('option');
          opt.value = alias;
          opt.textContent = alias;
          el.appendChild(opt);
        }
        el.value = alias;
      } else {
        el.value = shop[k] ?? '';
      }
    }
  }

  function renderSepayTransactions(txs = []) {
    const el = $('#sepayTxLogs');
    if (!el) return;
    const badgeMap = {
      matched: '<span class="badge badge-success">Khớp đơn</span>',
      underpaid: '<span class="badge badge-danger">Chuyển thiếu</span>',
      already_paid: '<span class="badge badge-info">Đã trả trước</span>',
      unmatched: '<span class="badge badge-muted">Chưa khớp</span>',
    };
    el.innerHTML = txs.length
      ? `<div class="table-wrap"><table class="audit-table"><thead><tr><th>Thời gian</th><th>Ngân hàng / Mã GD</th><th>Mã đơn</th><th>Số tiền</th><th>Trạng thái</th><th>Ghi chú</th></tr></thead><tbody>${txs.map((t) =>
          `<tr><td>${esc(t.transaction_date || formatTime(t.created_at))}</td><td><strong>${esc(t.gateway || 'Bank')}</strong><br><span class="muted text-xs">${esc(t.reference_code || t.sepay_id)}</span></td><td><strong>${esc(t.matched_order_code || t.code || '—')}</strong></td><td><strong>${formatVnd(t.transfer_amount)}</strong></td><td>${badgeMap[t.status] || esc(t.status)}</td><td class="text-xs">${esc(t.note || t.content || '')}</td></tr>`
        ).join('')}</tbody></table></div>`
      : '<p class="muted text-sm">Chưa có giao dịch SePay Webhook nào được ghi nhận.</p>';
  }

  function renderAuditLogs() {
    const logs = state.auditLogs || [];
    $('#auditLogs').innerHTML = logs.length
      ? `<div class="table-wrap"><table class="audit-table"><thead><tr><th>Thời gian</th><th>Người thao tác</th><th>Hành động</th><th>Đối tượng</th><th>Chi tiết</th></tr></thead><tbody>${logs.map((l) =>
          `<tr><td data-label="Thời gian"><span>${esc(formatTime(l.created_at))}</span></td>
            <td data-label="Người thao tác"><span><strong>${esc(l.actor_name || '')}</strong><br><span class="muted text-xs">${esc(l.actor_role || '')}</span></span></td>
            <td data-label="Hành động"><span>${esc(l.action || '')}</span></td>
            <td data-label="Đối tượng"><span>${esc(l.target_type || '')} · ${esc(l.target_id || '')}</span></td>
            <td data-label="Chi tiết"><span>${esc(l.detail || '')}</span></td></tr>`
        ).join('')}</tbody></table></div>${renderPagination({ page: state.auditPage, totalPages: state.auditTotalPages, total: state.auditTotal, kind: 'audit' })}`
      : '<p class="muted text-sm">Chưa có nhật ký thao tác.</p>';
  }

  function renderUsers() {
    $('#usersList').innerHTML = state.users.length
      ? state.users.map((u) => {
          const disableSelf = Number(u.id) === Number(state.user?.id);
          return `<div class="list-row">
            <div>
              <strong>${esc(u.full_name || u.username)}</strong>
              <span class="badge ${u.role === 'admin' ? 'badge-warning' : 'badge-info'}">${esc(ROLE_LABELS[u.role] || u.role)}</span>
              <span class="badge ${u.is_active ? 'badge-success' : 'badge-danger'}">${u.is_active ? 'Hoạt động' : 'Đã khóa'}</span>
              <div class="muted text-xs mt-2">@${esc(u.username)} · ${esc(u.phone || 'Chưa có SĐT')}</div>
            </div>
            <div class="flex gap-2" style="flex-wrap:wrap">
              <button class="btn btn-outline btn-sm" type="button" data-action="toggle-user" data-id="${esc(u.id)}" data-active="${u.is_active ? 'false' : 'true'}"${disableSelf ? ' disabled' : ''}>${u.is_active ? '🔒 Khóa' : '🔓 Mở khóa'}</button>
              <button class="btn btn-outline btn-sm" type="button" data-action="reset-password" data-id="${esc(u.id)}">Đổi mật khẩu</button>
            </div>
          </div>`;
        }).join('')
      : '<p class="muted text-sm">Chưa có tài khoản.</p>';
  }

  function categoryName(id) {
    return state.categories.find((c) => String(c.id) === String(id))?.name || 'Khác';
  }

  function syncItemImagePreview(url) {
    const clean = String(url || '').trim();
    const preview = $('#itemImagePreview');
    if (preview) preview.src = clean || '/images/hero-banner.jpg';
    $('#itemPresetStrip')?.querySelectorAll('[data-preset-url]').forEach((btn) => {
      btn.classList.toggle('is-selected', btn.dataset.presetUrl === clean);
    });
  }

  function renderPresetStrip() {
    const strip = $('#itemPresetStrip');
    if (!strip || strip.childElementCount) return;
    strip.innerHTML = PRESET_IMAGES.map((p) =>
      `<button type="button" class="img-preset-btn" data-preset-url="${esc(p.url)}" title="${esc(p.label)}">
        <img src="${esc(p.url || '/images/hero-banner.jpg')}" alt="${esc(p.label)}" loading="lazy" />
        <span>${esc(p.label)}</span>
      </button>`
    ).join('');
  }

  function openItemEditor(item = null) {
    const formEl = $('#itemForm');
    const catSel = $('#itemCategory');
    renderPresetStrip();
    if (state.categories.length && !catSel.options.length) {
      catSel.innerHTML = state.categories.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
    }
    $('#itemImageUrlWrap').classList.add('hidden');
    $('#itemImageStatus').textContent = 'Tự động nén nhẹ WebP khi tải lên.';
    if (item) {
      state.editingItemId = Number(item.id);
      $('#addItemTitle').textContent = 'Sửa món';
      $('#itemFormSubmit').textContent = 'Lưu thay đổi';
      catSel.value = String(item.category_id || '');
      $('#itemName').value = item.name || '';
      $('#itemPrice').value = Number(item.price) || 0;
      $('#itemOptionType').value = item.option_type || 'snack';
      $('#itemImage').value = item.image_url || '';
      $('#itemDescription').value = item.description || '';
      syncItemImagePreview(item.image_url || '');
    } else {
      state.editingItemId = null;
      formEl.reset();
      $('#addItemTitle').textContent = 'Thêm món mới';
      $('#itemFormSubmit').textContent = 'Lưu món mới';
      syncItemImagePreview('');
    }
    openModal('addItemModal');
  }

  function openToppingEditor(topping) {
    if (!topping) return;
    state.editingToppingId = Number(topping.id);
    $('#toppingName').value = topping.name || '';
    $('#toppingPrice').value = Number(topping.price) || 0;
    openModal('editToppingModal');
  }

  function renderMenu() {
    $('#menuItemCount').textContent = String(state.items.length);
    $('#menuToppingCount').textContent = String(state.toppings.length);

    const catSel = $('#itemCategory');
    const prevCat = catSel.value;
    catSel.innerHTML = state.categories.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
    if (state.categories.some((category) => String(category.id) === prevCat)) catSel.value = prevCat;

    const fSel = $('#menuCatFilter');
    const prevF = fSel.value || state.menuCatFilter;
    fSel.innerHTML = `<option value="all">Tất cả danh mục</option>` + state.categories.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
    fSel.value = prevF;

    const q = state.itemSearch.trim().toLocaleLowerCase('vi');
    const allItems = state.items.filter((i) => {
      if (state.menuCatFilter !== 'all' && String(i.category_id) !== String(state.menuCatFilter)) return false;
      if (q && !String(i.name || '').toLocaleLowerCase('vi').includes(q)) return false;
      return true;
    });
    const menuTotal = allItems.length;
    const menuTotalPages = Math.max(1, Math.ceil(menuTotal / PAGE_SIZE));
    if (state.menuPage > menuTotalPages) state.menuPage = menuTotalPages;
    const items = allItems.slice((state.menuPage - 1) * PAGE_SIZE, state.menuPage * PAGE_SIZE);

    $('#adminItemsList').innerHTML = items.length
      ? items.map((item) => `<div class="list-row">
          <div class="flex items-center gap-3" style="min-width:0">
            <img class="menu-thumb-sm" src="${esc(item.image_url || '/images/hero-banner.jpg')}" alt="" loading="lazy" />
            <div style="min-width:0">
              <strong>${esc(item.name)}</strong>
              <div class="muted text-xs">${esc(categoryName(item.category_id))} · ${esc(OPTION_LABELS[item.option_type] || '')} · <strong style="color:var(--primary)">${formatVnd(item.price)}</strong></div>
            </div>
          </div>
          <div class="flex gap-2" style="flex-wrap:wrap">
            <button class="btn btn-sm ${item.is_available ? 'btn-success' : 'btn-danger'}" type="button" data-action="toggle-item" data-id="${esc(item.id)}" data-available="${item.is_available ? 'false' : 'true'}">${item.is_available ? 'Còn hàng' : 'Hết hàng'}</button>
            <button class="btn btn-outline btn-sm" type="button" data-action="edit-item" data-id="${esc(item.id)}">Sửa</button>
            <button class="btn btn-outline btn-sm" type="button" data-action="delete-item" data-id="${esc(item.id)}" style="color:var(--danger)">Xóa</button>
          </div>
        </div>`).join('') + renderPagination({ page: state.menuPage, totalPages: menuTotalPages, total: menuTotal, kind: 'menu' })
      : '<p class="muted text-sm">Không tìm thấy món.</p>';

    $('#toppingsList').innerHTML = state.toppings.length
      ? state.toppings.map((t) => `<div class="list-row">
          <div>
            <strong>${esc(t.name)}</strong>
            <div class="muted text-xs">Topping thêm · <strong style="color:var(--primary)">${formatVnd(t.price)}</strong></div>
          </div>
          <div class="flex gap-2" style="flex-wrap:wrap">
            <button class="btn btn-sm ${t.is_available ? 'btn-success' : 'btn-danger'}" type="button" data-action="toggle-topping" data-id="${esc(t.id)}" data-available="${t.is_available ? 'false' : 'true'}">${t.is_available ? 'Còn hàng' : 'Hết hàng'}</button>
            <button class="btn btn-outline btn-sm" type="button" data-action="edit-topping" data-id="${esc(t.id)}">Sửa</button>
          </div>
        </div>`).join('')
      : '<p class="muted text-sm">Chưa có topping.</p>';
  }

  function renderCustomers() {
    const q = state.custSearch.trim().toLowerCase();
    const allCusts = state.customers.filter((c) => {
      if (state.custFilter === 'blacklisted' && !c.is_blacklisted) return false;
      if (state.custFilter === 'trusted' && (c.is_blacklisted || Number(c.successful_orders) < 1)) return false;
      if (q && !`${c.name || ''} ${c.phone || ''} ${c.fb_name || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const custTotal = allCusts.length;
    const custTotalPages = Math.max(1, Math.ceil(custTotal / PAGE_SIZE));
    if (state.custPage > custTotalPages) state.custPage = custTotalPages;
    const list = allCusts.slice((state.custPage - 1) * PAGE_SIZE, state.custPage * PAGE_SIZE);
    $('#customersList').innerHTML = list.length
      ? list.map((c) => {
          const st = c.is_blacklisted
            ? { label: 'BLACKLIST', cls: 'badge-danger' }
            : Number(c.successful_orders) > 0
              ? { label: 'Khách quen COD', cls: 'badge-success' }
              : { label: 'Khách mới', cls: 'badge-muted' };
          return `<div class="list-row">
            <div>
              <strong>${esc(c.name || 'Khách hàng')}</strong> <span class="badge ${st.cls}">${st.label}</span>
              <div class="muted text-xs mt-2">SĐT: <strong>${esc(c.phone)}</strong> · FB: ${esc(c.fb_name || '—')} · Thành công: ${esc(c.successful_orders || 0)} · Bom: ${esc(c.boom_count || 0)}</div>
              ${c.note ? `<div class="muted text-xs">Ghi chú: ${esc(c.note)}</div>` : ''}
            </div>
            <button class="btn btn-sm ${c.is_blacklisted ? 'btn-success' : 'btn-danger'}" type="button" data-action="toggle-blacklist" data-id="${esc(c.id)}" data-blacklisted="${c.is_blacklisted ? 'false' : 'true'}">${c.is_blacklisted ? '✅ Gỡ Blacklist' : '🚫 Đưa vào Blacklist'}</button>
          </div>`;
        }).join('') + renderPagination({ page: state.custPage, totalPages: custTotalPages, total: custTotal, kind: 'customers' })
      : '<p class="muted text-sm">Không có khách hàng phù hợp.</p>';
  }

  function switchSec(sec) {
    state.activeSec = sec;
    root.querySelectorAll('.adm-sec').forEach((section) => section.classList.toggle('hidden', section.id !== 'sec-' + sec));
    ctx.selectSection(sec, SEC_TITLES[sec]);
    sectionRefresh[sec]?.().catch(ctx.onBackgroundError);
  }

  ctx.mountNavigation(MOBILE_LABELS, switchSec);
  switchSec('orders');

  function connectRealtime() {
    if (!getAuthToken(roleKey) || state.disposed) return;
    state.stream = new EventSource('/api/admin/stream');
    state.stream.addEventListener('open', () => {
      ctx.setRealtime(true);
      autoRefresh();
    }, { signal: ctx.signal });
    for (const event of ['new_order', 'order_updated', 'shop_updated']) {
      state.stream.addEventListener(event, () => refreshDashboard().catch(ctx.onBackgroundError), { signal: ctx.signal });
    }
    state.stream.addEventListener('menu_updated', () => refreshMenu().catch(ctx.onBackgroundError), { signal: ctx.signal });
    state.stream.addEventListener('error', () => ctx.setRealtime(false), { signal: ctx.signal });
  }

  root.querySelectorAll('[data-open-modal]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.openModal === 'addItemModal') openItemEditor(null);
    else openModal(b.dataset.openModal);
  }));
  root.querySelectorAll('[data-close-modal]').forEach((b) => b.addEventListener('click', () => closeModal(b.dataset.closeModal)));

  $('#orderFilterTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-order-filter]');
    if (!btn) return;
    state.orderFilter = btn.dataset.orderFilter;
    state.ordersPage = 1;
    $('#orderFilterTabs').querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
    renderOrders();
  });
  $('#orderSearch').addEventListener('input', (e) => { state.orderSearch = e.target.value; state.ordersPage = 1; renderOrders(); });

  $('#menuSubTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-menu-sub]');
    if (!btn) return;
    state.menuSubTab = btn.dataset.menuSub;
    $('#menuSubTabs').querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
    $('#menuItemsWrap').classList.toggle('hidden', state.menuSubTab !== 'items');
    $('#menuToppingsWrap').classList.toggle('hidden', state.menuSubTab !== 'toppings');
  });
  $('#menuCatFilter').addEventListener('change', (e) => { state.menuCatFilter = e.target.value; state.menuPage = 1; renderMenu(); });
  $('#itemSearch').addEventListener('input', (e) => { state.itemSearch = e.target.value; state.menuPage = 1; renderMenu(); });

  $('#custFilterTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cust-filter]');
    if (!btn) return;
    state.custFilter = btn.dataset.custFilter;
    state.custPage = 1;
    $('#custFilterTabs').querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
    renderCustomers();
  });
  $('#custSearch').addEventListener('input', (e) => { state.custSearch = e.target.value; state.custPage = 1; renderCustomers(); });

  root.addEventListener('click', async (event) => {
    const pageBtn = event.target.closest('[data-page-kind]');
    if (pageBtn && !pageBtn.disabled) {
      const kind = pageBtn.dataset.pageKind;
      const nextPage = Math.max(1, Number(pageBtn.dataset.page) || 1);
      if (kind === 'audit') {
        state.auditPage = nextPage;
        await refreshAuditLogs(nextPage).catch(handleError);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (kind === 'orders') {
        state.ordersPage = nextPage;
        renderOrders();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (kind === 'menu') {
        state.menuPage = nextPage;
        renderMenu();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (kind === 'customers') {
        state.custPage = nextPage;
        renderCustomers();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    const btn = event.target.closest('[data-action]');
    if (!btn || btn.disabled) return;
    const action = btn.dataset.action;
    const id = Number(btn.dataset.id);
    if (!Number.isInteger(id) || id < 1) return;

    if (action === 'view-order') { showOrderDetail(id); return; }
    if (action === 'edit-item') {
      const targetItem = state.items.find((i) => Number(i.id) === id);
      if (targetItem) openItemEditor(targetItem);
      return;
    }
    if (action === 'edit-topping') {
      const targetTop = state.toppings.find((t) => Number(t.id) === id);
      if (targetTop) openToppingEditor(targetTop);
      return;
    }
    const container = btn.closest('.order-row-card, #orderDetailModal, .list-row');
    const resource = container?.closest('#ordersList, #orderDetailModal') ? 'orders' : state.activeSec;
    const kind = btn.closest('#toppingsList') ? 'topping' : resource;
    const key = kind + '-' + id;
    if (state.pendingActions.has(key)) return;
    state.pendingActions.add(key);
    try {
      await runAction(action, id, btn);
    } finally {
      state.pendingActions.delete(key);
    }
  }, { signal: ctx.signal });

  async function runAction(action, id, btn) {

    if (action === 'confirm-payment' || action === 'cancel-order' || action === 'mark-refunded') {
      let body = {};
      const ord = (state.dashboard?.orders || []).find((o) => Number(o.id) === id);
      const code = ord?.order_code || `#${id}`;
      if (action === 'cancel-order') {
        const reason = window.prompt(`Nhập lý do hủy đơn ${code}:`);
        if (reason === null) return;
        if (!reason.trim()) return showToast('Vui lòng nhập lý do hủy đơn.', 'error');
        body = { reason: reason.trim() };
      } else {
        const ok = await confirmAction({
          title: action === 'confirm-payment' ? 'Xác nhận duyệt chuyển khoản' : 'Xác nhận đã hoàn tiền',
          message: action === 'confirm-payment'
            ? `Xác nhận đã nhận tiền cho đơn ${code} và đẩy thẳng xuống Bếp?`
            : `Đánh dấu đã hoàn tiền lại cho khách của đơn ${code}?`,
          confirmText: 'Xác nhận',
        });
        if (!ok) return;
      }
      const ep = { 'confirm-payment': 'confirm-payment', 'cancel-order': 'cancel', 'mark-refunded': 'mark-refunded' }[action];
      btn.disabled = true;
      try {
        await apiFetch(`/api/admin/orders/${id}/${ep}`, { method: 'POST', body: JSON.stringify(body) }, roleKey);
        showToast(action === 'confirm-payment' ? 'Đã xác nhận CK & đẩy xuống Bếp!' : action === 'mark-refunded' ? 'Đã đánh dấu hoàn tiền.' : 'Đã hủy đơn.', 'success');
        if (state.disposed) return;
        closeModal('orderDetailModal');
        await refreshDashboard();
      } catch (err) { handleError(err); }
      finally { btn.disabled = false; }
      return;
    }

    if (action === 'settle-cod') {
      const ok = await confirmAction({
        title: 'Xác nhận đã nộp quỹ COD',
        message: 'Xác nhận nhân viên đã bàn giao đủ toàn bộ tiền mặt COD đang giữ về quỹ quán?',
        confirmText: 'Đã nhận đủ tiền',
      });
      if (!ok) return;
      btn.disabled = true;
      try {
        const r = await apiFetch('/api/admin/cod-settle', { method: 'POST', body: JSON.stringify({ shipperId: id }) }, roleKey);
        showToast(`Đã đối soát ${r.settledCount || 0} đơn · ${formatVnd(r.settledAmount)}.`, 'success');
        await refreshDashboard();
      } catch (err) { handleError(err); }
      finally { btn.disabled = false; }
      return;
    }

    if (action === 'toggle-user' || action === 'reset-password') {
      let body;
      const targetUser = state.users.find((u) => Number(u.id) === id);
      const uname = targetUser?.full_name || targetUser?.username || `#${id}`;
      if (action === 'toggle-user') {
        const nextActive = btn.dataset.active === 'true';
        const ok = await confirmAction({
          title: nextActive ? 'Mở khóa tài khoản?' : 'Khóa tài khoản?',
          message: nextActive ? `Cho phép "${uname}" đăng nhập trở lại?` : `Khóa tài khoản "${uname}" ngay lập tức?`,
          confirmText: nextActive ? 'Mở khóa' : 'Khóa ngay',
          danger: !nextActive,
        });
        if (!ok) return;
        body = { is_active: nextActive };
      } else {
        const pw = window.prompt(`Nhập mật khẩu mới cho "${uname}" (tối thiểu 4 ký tự):`);
        if (pw === null) return;
        if (pw.length < 4) return showToast('Mật khẩu cần ít nhất 4 ký tự.', 'error');
        body = { password: pw };
      }
      btn.disabled = true;
      try {
        await apiFetch(`/api/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, roleKey);
        showToast('Đã cập nhật tài khoản.', 'success');
        await refreshUsers();
      } catch (err) { handleError(err); }
      finally { btn.disabled = false; }
      return;
    }

    if (action === 'toggle-item' || action === 'delete-item') {
      const targetItem = state.items.find((i) => Number(i.id) === id);
      const itemName = targetItem?.name || 'món này';
      if (action === 'toggle-item') {
        const avail = btn.dataset.available === 'true';
        const ok = await confirmAction({
          title: avail ? 'Bật bán lại món?' : 'Báo hết hàng?',
          message: avail ? `Bật bán lại "${itemName}" trên trang khách hàng ngay lập tức?` : `Đánh dấu "${itemName}" là HẾT HÀNG ngay lập tức trên trang khách hàng?`,
          confirmText: avail ? 'Còn hàng' : 'Hết hàng',
          danger: !avail,
        });
        if (!ok) return;
      } else {
        const ok = await confirmAction({
          title: 'Xác nhận xóa món',
          message: `Xóa "${itemName}" khỏi thực đơn khách hàng?`,
          confirmText: 'Xóa món',
          danger: true,
        });
        if (!ok) return;
      }
      btn.disabled = true;
      try {
        if (action === 'toggle-item') {
          await apiFetch(`/api/admin/items/${id}`, { method: 'PATCH', body: JSON.stringify({ is_available: btn.dataset.available === 'true' }) }, roleKey);
          showToast('Đã cập nhật trạng thái hàng.', 'success');
        } else {
          await apiFetch(`/api/admin/items/${id}`, { method: 'DELETE' }, roleKey);
          showToast('Đã xóa món khỏi thực đơn.', 'success');
        }
        await refreshMenu();
      } catch (err) { handleError(err); }
      finally { btn.disabled = false; }
      return;
    }

    if (action === 'toggle-topping') {
      const top = state.toppings.find((t) => Number(t.id) === id);
      const topName = top?.name || 'topping này';
      const avail = btn.dataset.available === 'true';
      const ok = await confirmAction({
        title: avail ? 'Bật lại topping?' : 'Báo hết topping?',
        message: `Cập nhật trạng thái "${topName}" thành ${avail ? 'Còn hàng' : 'Hết hàng'} ngay lập tức trên trang khách?`,
        confirmText: avail ? 'Còn hàng' : 'Hết hàng',
        danger: !avail,
      });
      if (!ok) return;
      btn.disabled = true;
      try {
        await apiFetch(`/api/admin/toppings/${id}`, { method: 'PATCH', body: JSON.stringify({ is_available: avail }) }, roleKey);
        showToast('Đã cập nhật trạng thái topping.', 'success');
        await refreshMenu();
      } catch (err) { handleError(err); }
      finally { btn.disabled = false; }
      return;
    }

    if (action === 'toggle-blacklist') {
      const cust = state.customers.find((c) => Number(c.id) === id);
      const next = btn.dataset.blacklisted === 'true';
      const ok = await confirmAction({
        title: next ? 'Đưa vào Blacklist?' : 'Gỡ khỏi Blacklist?',
        message: next
          ? `Khóa quyền chọn COD đối với SĐT ${cust?.phone || ''}?`
          : `Gỡ SĐT ${cust?.phone || ''} khỏi danh sách đen?`,
        confirmText: next ? 'Đưa vào Blacklist' : 'Gỡ Blacklist',
        danger: next,
      });
      if (!ok) return;
      btn.disabled = true;
      try {
        await apiFetch(`/api/admin/customers/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ is_blacklisted: next, note: cust?.note || '' }),
        }, roleKey);
        showToast(next ? 'Đã đưa vào Blacklist.' : 'Đã gỡ khỏi Blacklist.', 'success');
        await refreshCustomers();
      } catch (err) { handleError(err); }
      finally { btn.disabled = false; }
    }
  }

  $('#userForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const formEl = e.currentTarget;
    const form = new FormData(formEl);
    const btn = formEl.querySelector('button[type="submit"]');
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      await apiFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          username: String(form.get('username') || '').trim(),
          password: String(form.get('password') || ''),
          full_name: String(form.get('full_name') || '').trim(),
          phone: String(form.get('phone') || '').trim(),
          role: String(form.get('role') || 'staff'),
        }),
      }, roleKey);
      if (state.disposed) return;
      formEl.reset();
      closeModal('addUserModal');
      showToast('Đã tạo tài khoản thành công.', 'success');
      await refreshUsers();
    } catch (err) { handleError(err); }
    finally { btn.disabled = false; }
  });

  $('#btnUploadItemImage').addEventListener('click', () => $('#itemImageFile').click());
  $('#itemImagePreview').addEventListener('click', () => $('#itemImageFile').click());
  $('#btnToggleImageUrl').addEventListener('click', () => {
    const wrap = $('#itemImageUrlWrap');
    const willShow = wrap.classList.contains('hidden');
    wrap.classList.toggle('hidden', !willShow);
    if (willShow) $('#itemImage').focus();
  });
  $('#itemImage').addEventListener('input', (e) => syncItemImagePreview(e.target.value));
  $('#itemPresetStrip').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-preset-url]');
    if (!btn) return;
    $('#itemImage').value = btn.dataset.presetUrl;
    syncItemImagePreview(btn.dataset.presetUrl);
    $('#itemImageStatus').textContent = btn.dataset.presetUrl ? `Đã chọn ảnh mẫu: ${btn.title}.` : 'Đã chọn ảnh mặc định.';
  });
  $('#itemImageFile').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const statusEl = $('#itemImageStatus');
    const uploadBtn = $('#btnUploadItemImage');
    uploadBtn.disabled = true;
    statusEl.textContent = 'Đang nén ảnh sang WebP...';
    try {
      const { blob, mimeType, width, height } = await compressImageFile(file, 800, 0.8);
      statusEl.textContent = `Đang tải lên (${formatKb(blob.size)})...`;
      const token = getAuthToken(roleKey);
      const res = await fetch('/api/admin/media', {
        method: 'POST',
        headers: {
          'Content-Type': mimeType,
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: blob,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Tải ảnh thất bại.');
      $('#itemImage').value = data.url;
      syncItemImagePreview(data.url);
      const savedPct = file.size > 0 ? Math.max(0, Math.round((1 - blob.size / file.size) * 100)) : 0;
      const extLabel = mimeType.includes('webp') ? 'WebP' : 'JPG';
      statusEl.textContent = `✅ Đã lưu ${formatKb(file.size)} → ${formatKb(data.size)} (${extLabel} ${width}×${height}${savedPct > 0 ? `, giảm ${savedPct}%` : ''}${data.deduplicated ? ', dùng lại ảnh trùng' : ''}).`;
      showToast('Đã tối ưu & tải ảnh lên thành công!', 'success');
    } catch (err) {
      statusEl.textContent = `⚠️ ${err.message || 'Không tải được ảnh.'}`;
      showToast(err.message || 'Không tải được ảnh.', 'error');
    } finally {
      uploadBtn.disabled = false;
    }
  });

  $('#itemForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const formEl = e.currentTarget;
    const form = new FormData(formEl);
    const btn = formEl.querySelector('button[type="submit"]');
    if (btn.disabled) return;
    const payload = {
      category_id: Number(form.get('category_id')),
      name: String(form.get('name') || '').trim(),
      price: Number(form.get('price')),
      option_type: String(form.get('option_type') || 'snack'),
      description: String(form.get('description') || '').trim(),
      image_url: String(form.get('image_url') || '').trim(),
    };
    if (!payload.name || !Number.isFinite(payload.price) || payload.price < 0) {
      showToast('Vui lòng nhập tên món và giá hợp lệ.', 'error');
      return;
    }
    const isEdit = Number.isInteger(state.editingItemId) && state.editingItemId > 0;
    const ok = await confirmAction({
      title: isEdit ? 'Xác nhận sửa món' : 'Xác nhận thêm món mới',
      message: isEdit
        ? `Lưu thay đổi cho "${payload.name}" (${formatVnd(payload.price)}) và cập nhật ngay lên trang khách?`
        : `Thêm "${payload.name}" (${formatVnd(payload.price)}) vào thực đơn quán?`,
      confirmText: isEdit ? 'Lưu thay đổi' : 'Thêm món',
    });
    if (!ok) return;
    btn.disabled = true;
    try {
      if (isEdit) {
        await apiFetch(`/api/admin/items/${state.editingItemId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }, roleKey);
      } else {
        await apiFetch('/api/admin/items', {
          method: 'POST',
          body: JSON.stringify(payload),
        }, roleKey);
      }
      if (state.disposed) return;
      state.editingItemId = null;
      formEl.reset();
      closeModal('addItemModal');
      showToast(isEdit ? 'Đã cập nhật món thành công.' : 'Đã thêm món mới.', 'success');
      await refreshMenu();
    } catch (err) { handleError(err); }
    finally { btn.disabled = false; }
  });

  $('#toppingForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const formEl = e.currentTarget;
    const form = new FormData(formEl);
    const btn = formEl.querySelector('button[type="submit"]');
    if (btn.disabled || !state.editingToppingId) return;
    const name = String(form.get('name') || '').trim();
    const price = Number(form.get('price'));
    if (!name || !Number.isFinite(price) || price < 0) {
      showToast('Vui lòng nhập tên và giá topping hợp lệ.', 'error');
      return;
    }
    const ok = await confirmAction({
      title: 'Xác nhận sửa topping',
      message: `Lưu thay đổi cho "${name}" (${formatVnd(price)}) ngay lập tức?`,
      confirmText: 'Lưu thay đổi',
    });
    if (!ok) return;
    btn.disabled = true;
    try {
      await apiFetch(`/api/admin/toppings/${state.editingToppingId}`, {
        method: 'PATCH',
        body: JSON.stringify({ name, price }),
      }, roleKey);
      if (state.disposed) return;
      state.editingToppingId = null;
      closeModal('editToppingModal');
      showToast('Đã cập nhật topping.', 'success');
      await refreshMenu();
    } catch (err) { handleError(err); }
    finally { btn.disabled = false; }
  });

  function generateStrongSepayKey() {
    const bytes = new Uint8Array(18);
    crypto.getRandomValues(bytes);
    return 'qnm_' + [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  async function handleGenerateSepayKey(btn) {
    const nextKey = generateStrongSepayKey();
    const ok = await confirmAction({
      title: 'Tạo SePay API Key ngẫu nhiên mới?',
      message: 'Hệ thống sẽ tạo khóa bí mật ngẫu nhiên và lưu ngay. Bạn nhớ dán khóa mới này vào my.sepay.vn → Webhooks để tiếp tục tự động nhận tiền nhé!',
      confirmText: 'Tạo & Lưu ngay',
    });
    if (!ok) return;
    btn.disabled = true;
    try {
      const patch = { sepay_api_key: nextKey };
      const bId = $('#bankId')?.value?.trim();
      const bAcc = $('#bankAccount')?.value?.trim();
      const bOwn = $('#bankOwner')?.value?.trim();
      if (bId) patch.bank_id = bId;
      if (bAcc) patch.bank_account = bAcc;
      if (bOwn) patch.bank_owner = bOwn;
      await apiFetch('/api/admin/shop', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }, roleKey);
      if (state.disposed) return;
      $('#sepayApiKey').value = nextKey;
      $('#sepayAuthPreview').value = `Apikey ${nextKey}`;
      try { await navigator.clipboard.writeText(nextKey); } catch {}
      showToast('Đã tạo & lưu SePay API Key mới (đã tự copy)!', 'success');
      await refreshDashboard();
    } catch (err) { handleError(err); }
    finally { btn.disabled = false; }
  }

  $('#btnCopySepayUrl').addEventListener('click', async () => {
    const val = $('#sepayWebhookUrl').value;
    try { await navigator.clipboard.writeText(val); showToast('Đã sao chép Webhook URL SePay!', 'success'); } catch { showToast(val); }
  });
  $('#btnCopySepayKey').addEventListener('click', async () => {
    const val = $('#sepayApiKey').value || state.dashboard?.shop?.sepay_api_key || '';
    try { await navigator.clipboard.writeText(val); showToast('Đã sao chép SePay API Key!', 'success'); } catch { showToast(val); }
  });
  $('#btnGenSepayKey').addEventListener('click', (e) => handleGenerateSepayKey(e.currentTarget));
  $('#btnGenSepayKeyInline').addEventListener('click', (e) => handleGenerateSepayKey(e.currentTarget));
  $('#sepayApiKey').addEventListener('input', (e) => {
    $('#sepayAuthPreview').value = `Apikey ${e.target.value.trim() || 'chua-dat-key'}`;
  });
  $('#btnSimulateSepay').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const ok = await confirmAction({
      title: 'Test Webhook SePay',
      message: 'Giả lập SePay gửi tín hiệu đã nhận tiền cho đơn đang chờ chuyển khoản mới nhất và đẩy xuống Bếp?',
      confirmText: 'Chạy test ngay',
    });
    if (!ok) return;
    btn.disabled = true;
    try {
      const res = await apiFetch('/api/admin/sepay/simulate', { method: 'POST', body: '{}' }, roleKey);
      showToast(`SePay đã tự động xác nhận đơn ${res.order.order_code} (${formatVnd(res.order.total_amount)}) & đẩy xuống Bếp!`, 'success');
      await refreshDashboard();
    } catch (err) { handleError(err); }
    finally { btn.disabled = false; }
  });

  const markSettingsDirty = () => {
    state.settingsDirty = true;
    state.settingsRevision += 1;
  };
  $('#settingsForm').addEventListener('input', markSettingsDirty);
  $('#settingsForm').addEventListener('change', markSettingsDirty);
  $('#settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const formEl = e.currentTarget;
    const btn = formEl.querySelector('button[type="submit"]');
    if (btn.disabled) return;
    const ok = await confirmAction({
      title: 'Lưu cài đặt quán & SePay?',
      message: 'Áp dụng các thông tin quán, giờ mở cửa và cấu hình SePay mới ngay lập tức?',
      confirmText: 'Lưu thay đổi',
    });
    if (!ok) return;
    const form = new FormData(formEl);
    const body = {};
    for (const key of [
      'name', 'tagline', 'address', 'phone', 'morning_open', 'morning_close',
      'evening_open', 'evening_close', 'bank_id', 'bank_account', 'bank_owner',
      'sepay_api_key', 'sepay_prefix', 'free_ship_zones_note',
    ]) body[key] = String(form.get(key) || '').trim();
    body.cod_max_amount = Math.max(0, Number(form.get('cod_max_amount')) || 0);
    body.default_ship_fee = Math.max(0, Number(form.get('default_ship_fee')) || 0);
    const revision = state.settingsRevision;
    btn.disabled = true;
    try {
      await apiFetch('/api/admin/shop', { method: 'PATCH', body: JSON.stringify(body) }, roleKey);
      if (state.disposed) return;
      state.settingsDirty = revision !== state.settingsRevision;
      showToast('Đã lưu cài đặt quán.', 'success');
      await refreshDashboard();
    } catch (err) { handleError(err); }
    finally { btn.disabled = false; }
  });

  const stopAutoRefresh = createAutoRefresher(autoRefresh, 15000);
  activeCleanup = () => {
    stopAutoRefresh();
    state.disposed = true;
    if (state.stream) state.stream.close();
    state.stream = null;
  };

  connectRealtime();
  await autoRefresh();
}

export function unmount() {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
}
