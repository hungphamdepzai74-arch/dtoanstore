let activeTab = "users";
let dashboard = null;

async function request(path, options) {
  const response = await fetch(path, options);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || "Lỗi máy chủ.");
  return payload;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) =>
    ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", "\"":"&quot;", "'":"&#39;" }[char]));
}

function formatMoney(value) {
  return Number(value || 0).toLocaleString("vi-VN") + "đ";
}

async function loadDashboard() {
  dashboard = await request("/api/admin/dashboard");
  renderTab();
}

function renderTab() {
  const titles = {
    users:"Người dùng",
    topups:"Yêu cầu nạp tiền",
    products:"Sản phẩm",
    orders:"Đơn hàng",
    chats:"Hỗ trợ chat",
    settings:"Cài đặt thanh toán"
  };
  document.querySelector("#adminTitle").textContent = titles[activeTab];
  const data = document.querySelector("#adminData");
  if (activeTab === "users") {
    data.innerHTML = `<div class="admin-table">` +
      dashboard.users.map((user) =>
        `<article><code>${escapeHtml(user.email)}</code><b>${escapeHtml(user.name)}</b>` +
        `<span>Số dư: ${formatMoney(user.balance)}</span>` +
        `<span>Trạng thái: ${user.verified ? "Đã xác thực" : "Chưa xác thực"}</span>` +
        `<small>IP: ${escapeHtml(user.lastIp || "Chưa có")}</small></article>`
      ).join("") + `</div>`;
  }
  if (activeTab === "topups") {
    data.innerHTML = `<div class="admin-table">` +
      dashboard.topups.map((topup) => {
        const user = dashboard.users.find((item) => item.id === topup.userId);
        return `<article><b>${escapeHtml(user?.email || topup.userId)}</b>` +
          `<span>${topup.method === "card" ? "Thẻ cào" : "Bank"} · ${formatMoney(topup.amount)}</span>` +
          `<span>Trạng thái: ${topup.status}</span>` +
          `<small>${escapeHtml(topup.telco || topup.bankName || "")} ${escapeHtml(topup.serialLast4 ? "****" + topup.serialLast4 : topup.note || "")}</small>` +
          (topup.status === "pending"
            ? `<button data-approve="${escapeHtml(topup.id)}">DUYỆT</button><button data-reject="${escapeHtml(topup.id)}">TỪ CHỐI</button>`
            : "")
          + `</article>`;
      }).join("") + `</div>`;
    data.querySelectorAll("[data-approve]").forEach((button) => {
      button.onclick = () => approveTopup(button.dataset.approve, "approve");
    });
    data.querySelectorAll("[data-reject]").forEach((button) => {
      button.onclick = () => approveTopup(button.dataset.reject, "reject");
    });
  }
  if (activeTab === "products") {
    data.innerHTML =
      `<form id="productForm" class="product-form">` +
      `<input id="productId" placeholder="ID sản phẩm (ví dụ dtoanfakelag-v4-2)">` +
      `<input id="productName" placeholder="Tên sản phẩm" value="DtoanFakeLagV4.2">` +
      `<input id="productDescription" placeholder="Mô tả">` +
      `<input id="productPrice" type="number" min="0" value="99000">` +
      `<input id="productDownload" placeholder="Link tải app">` +
      `<button>LƯU SẢN PHẨM</button></form>` +
      `<div class="admin-table">` + dashboard.products.map((product) =>
        `<article><b>${escapeHtml(product.name)}</b><span>${formatMoney(product.price)}</span><small>${escapeHtml(product.description)}</small></article>`
      ).join("") + `</div>`;
    document.querySelector("#productForm").onsubmit = saveProduct;
  }
  if (activeTab === "orders") {
    data.innerHTML = `<div class="admin-table">` +
      dashboard.orders.map((order) => {
        const user = dashboard.users.find((item) => item.id === order.userId);
        return `<article><b>${escapeHtml(order.productName)}</b>` +
          `<span>${escapeHtml(user?.email || order.userId)} · ${formatMoney(order.amount)}</span>` +
          `<small>${escapeHtml(order.status)}</small></article>`;
      }).join("") + `</div>`;
  }
  if (activeTab === "chats") {
    data.innerHTML = `<div class="chat-admin">` +
      dashboard.users.map((user) =>
        `<article><b>${escapeHtml(user.name)}</b><small>${escapeHtml(user.email)}</small>` +
        `<div class="chat-thread">` +
        dashboard.chats.filter((message) => message.userId === user.id).map((message) =>
          `<p class="${message.from}">${escapeHtml(message.text)}</p>`
        ).join("") +
        `</div><form data-chat-user="${escapeHtml(user.id)}"><input placeholder="Trả lời người dùng"><button>GỬI</button></form></article>`
      ).join("") + `</div>`;
    data.querySelectorAll("[data-chat-user]").forEach((form) => {
      form.onsubmit = async (event) => {
        event.preventDefault();
        await request("/api/admin/chats/reply", {
          method:"POST",
          headers:{ "Content-Type":"application/json" },
          body:JSON.stringify({
            userId: form.dataset.chatUser,
            text: form.querySelector("input").value
          })
        });
        await loadDashboard();
      };
    });
  }
  if (activeTab === "settings") {
    const settings = dashboard.settings || {};
    data.innerHTML =
      `<form id="settingsForm" class="product-form">` +
      `<input id="bankName" placeholder="Tên ngân hàng" value="${escapeHtml(settings.bankName || "")}">` +
      `<input id="bankAccount" placeholder="Số tài khoản" value="${escapeHtml(settings.bankAccount || "")}">` +
      `<input id="bankOwner" placeholder="Chủ tài khoản" value="${escapeHtml(settings.bankOwner || "")}">` +
      `<input id="cardGate" placeholder="Cổng thẻ cào / API" value="${escapeHtml(settings.cardGate || "")}">` +
      `<button>LƯU CÀI ĐẶT THANH TOÁN</button></form>`;
    document.querySelector("#settingsForm").onsubmit = saveSettings;
  }
}

async function saveSettings(event) {
  event.preventDefault();
  await request("/api/admin/settings/save", {
    method:"POST",
    headers:{ "Content-Type":"application/json" },
    body:JSON.stringify({
      bankName:document.querySelector("#bankName").value,
      bankAccount:document.querySelector("#bankAccount").value,
      bankOwner:document.querySelector("#bankOwner").value,
      cardGate:document.querySelector("#cardGate").value
    })
  });
  await loadDashboard();
}

async function approveTopup(id, action) {
  await request(`/api/admin/topups/${action}`, {
    method:"POST",
    headers:{ "Content-Type":"application/json" },
    body:JSON.stringify({ id })
  });
  await loadDashboard();
}

async function saveProduct(event) {
  event.preventDefault();
  await request("/api/admin/products/save", {
    method:"POST",
    headers:{ "Content-Type":"application/json" },
    body:JSON.stringify({
      id:document.querySelector("#productId").value,
      name:document.querySelector("#productName").value,
      description:document.querySelector("#productDescription").value,
      price:Number(document.querySelector("#productPrice").value),
      downloadUrl:document.querySelector("#productDownload").value,
      active:true
    })
  });
  await loadDashboard();
}

document.querySelector("#adminLoginBtn").onclick = async () => {
  const status = document.querySelector("#adminLoginStatus");
  try {
    await request("/api/admin/login", {
      method:"POST",
      headers:{ "Content-Type":"application/json" },
      body:JSON.stringify({
        username:document.querySelector("#adminUser").value,
        password:document.querySelector("#adminPass").value
      })
    });
    document.querySelector("#adminLogin").hidden = true;
    document.querySelector("#adminDashboard").hidden = false;
    await loadDashboard();
  } catch (error) {
    status.textContent = error.message;
  }
};

document.querySelectorAll("[data-admin-tab]").forEach((button) => {
  button.onclick = () => {
    document.querySelectorAll("[data-admin-tab]").forEach((item) => item.classList.remove("active"));
    button.classList.add("active");
    activeTab = button.dataset.adminTab;
    renderTab();
  };
});

document.querySelector("#adminRefresh").onclick = loadDashboard;
