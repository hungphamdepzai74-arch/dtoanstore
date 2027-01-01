let me = null;
let topupMethod = "card";
let otpEmail = "";

async function request(path, options) {
  if (location.hostname.endsWith(".github.io")) {
    if (path === "/api/products") {
      return {
        products: [{
          id:"dtoanfakelag-v4-2",
          name:"DtoanFakeLagV4.2",
          description:"Phần mềm quản lý key và truy cập ứng dụng Dtoan.",
          price:99000,
          active:true,
          downloadUrl:""
        }]
      };
    }
    if (path === "/api/store-settings") {
      return { settings: { bankName:"Chưa cấu hình", bankAccount:"Chưa có", bankOwner:"Chưa có" } };
    }
    if (path === "/api/me") throw new Error("Chưa đăng nhập.");
    throw new Error("Trang GitHub Pages đang ở chế độ demo. Chức năng tài khoản cần backend.");
  }
  const response = await fetch(path, options);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || "Lỗi máy chủ.");
  return payload;
}

async function loadProducts() {
  const result = await request("/api/products");
  const list = document.querySelector("#productList");
  list.innerHTML = result.products.map((product) => `
    <article class="product">
      <span class="eyebrow">ĐTAN STORE</span>
      <h3>${escapeHtml(product.name)}</h3>
      <p>${escapeHtml(product.description)}</p>
      <strong>${Number(product.price).toLocaleString("vi-VN")}đ</strong>
      <button data-buy="${escapeHtml(product.id)}">MUA BẰNG SỐ DƯ</button>
    </article>
  `).join("");
  list.querySelectorAll("[data-buy]").forEach((button) => {
    button.onclick = () => buy(button.dataset.buy);
  });
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) =>
    ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", "\"":"&quot;", "'":"&#39;" }[char]));
}

async function buy(productId) {
  if (!me) {
    document.querySelector("#authModal").hidden = false;
    return;
  }
  try {
    await request("/api/orders/create", {
      method: "POST",
      headers: { "Content-Type":"application/json" },
      body: JSON.stringify({ productId })
    });
    alert("Mua thành công.");
  } catch (error) {
    alert(error.message);
  }
}

async function meRequest() {
  try {
    me = (await request("/api/me")).user;
  } catch {
    me = null;
  }
  const button = document.querySelector("#openAuth");
  button.textContent = me ? me.name.toUpperCase() : "ĐĂNG NHẬP";
}

document.querySelector("#openAuth").onclick = () => {
  document.querySelector("#authModal").hidden = false;
};

document.querySelectorAll("[data-close]").forEach((button) => {
  button.onclick = () => document.querySelector("#authModal").hidden = true;
});

document.querySelectorAll("[data-auth]").forEach((button) => {
  button.onclick = () => {
    document.querySelectorAll("[data-auth]").forEach((item) => item.classList.remove("active"));
    button.classList.add("active");
    const register = button.dataset.auth === "register";
    document.querySelector("#loginForm").hidden = register;
    document.querySelector("#registerForm").hidden = !register;
    document.querySelector("#otpForm").hidden = true;
  };
});

document.querySelector("#loginForm").onsubmit = async (event) => {
  event.preventDefault();
  const status = document.querySelector("#authStatus");
  try {
    const result = await request("/api/auth/login", {
      method:"POST",
      headers:{ "Content-Type":"application/json" },
      body:JSON.stringify({
        email:document.querySelector("#loginEmail").value,
        password:document.querySelector("#loginPassword").value
      })
    });
    me = result.user;
    document.querySelector("#authModal").hidden = true;
    document.querySelector("#openAuth").textContent = me.name.toUpperCase();
  } catch (error) {
    status.textContent = error.message;
  }
};

document.querySelector("#registerPassword").oninput = (event) => {
  const value = event.target.value;
  let score = 0;
  if (value.length >= 8) score++;
  if (value.length >= 12) score++;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score++;
  if (/\d/.test(value)) score++;
  if (/[^A-Za-z0-9]/.test(value)) score++;
  const strength = score <= 2 ? ["Yếu","#ef4444",25] : score <= 4 ? ["Trung bình","#f59e0b",60] : ["Mạnh","#22c55e",100];
  document.querySelector("#strength i").style.width = `${strength[2]}%`;
  document.querySelector("#strength i").style.background = strength[1];
  document.querySelector("#strength span").textContent = strength[0];
};

document.querySelector("#registerForm").onsubmit = async (event) => {
  event.preventDefault();
  const status = document.querySelector("#authStatus");
  otpEmail = document.querySelector("#registerEmail").value.trim();
  try {
    await request("/api/auth/register-request", {
      method:"POST",
      headers:{ "Content-Type":"application/json" },
      body:JSON.stringify({
        name:document.querySelector("#registerName").value,
        email:otpEmail,
        password:document.querySelector("#registerPassword").value
      })
    });
    document.querySelector("#registerForm").hidden = true;
    document.querySelector("#otpForm").hidden = false;
    status.textContent = "Mã OTP đã được gửi đến email.";
  } catch (error) {
    status.textContent = error.message;
  }
};

document.querySelector("#otpForm").onsubmit = async (event) => {
  event.preventDefault();
  const status = document.querySelector("#authStatus");
  try {
    await request("/api/auth/register-verify", {
      method:"POST",
      headers:{ "Content-Type":"application/json" },
      body:JSON.stringify({
        email:otpEmail,
        code:document.querySelector("#otpCode").value
      })
    });
    status.textContent = "Tạo tài khoản thành công. Hãy đăng nhập.";
    document.querySelector("#otpForm").hidden = true;
  } catch (error) {
    status.textContent = error.message;
  }
};

document.querySelectorAll("[data-tab]").forEach((button) => {
  button.onclick = () => {
    document.querySelectorAll("[data-tab]").forEach((item) => item.classList.remove("active"));
    button.classList.add("active");
    topupMethod = button.dataset.tab;
    const card = topupMethod === "card";
    document.querySelector("#topupTelco").hidden = !card;
    document.querySelector("#topupSerial").hidden = !card;
    document.querySelector("#topupPin").hidden = !card;
    document.querySelector("#topupNote").hidden = card;
  };
});

document.querySelector("#topupForm").onsubmit = async (event) => {
  event.preventDefault();
  if (!me) {
    document.querySelector("#authModal").hidden = false;
    return;
  }
  const amount = Number(document.querySelector("#topupAmount").value);
  try {
    if (topupMethod === "card") {
      await request("/api/topup/card", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount,
          telco: document.querySelector("#topupTelco").value,
          serial: document.querySelector("#topupSerial").value,
          pin: document.querySelector("#topupPin").value
        })
      });
    } else {
      await request("/api/topup/bank", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount,
          note: document.querySelector("#topupNote").value
        })
      });
    }
    alert("Đã gửi yêu cầu nạp tiền. Admin sẽ duyệt.");
  } catch (error) {
    alert(error.message);
  }
};

document.querySelector("#chatToggle").onclick = () => {
  document.querySelector(".chat-panel").hidden =
    !document.querySelector(".chat-panel").hidden;
  if (!me) {
    document.querySelector("#authModal").hidden = false;
  } else {
    loadChat();
  }
};

document.querySelector("#chatClose").onclick = () => {
  document.querySelector(".chat-panel").hidden = true;
};

async function loadChat() {
  if (!me) return;
  try {
    const result = await request("/api/chats");
    document.querySelector("#chatMessages").innerHTML =
      result.messages.map((message) =>
        `<div class="chat-message">${escapeHtml(message.text)}</div>`
      ).join("");
  } catch {}
}

document.querySelector("#chatForm").onsubmit = async (event) => {
  event.preventDefault();
  if (!me) {
    document.querySelector("#authModal").hidden = false;
    return;
  }
  const input = document.querySelector("#chatText");
  try {
    await request("/api/chats", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: input.value })
    });
    input.value = "";
    await loadChat();
  } catch (error) {
    alert(error.message);
  }
};

setInterval(loadChat, 5000);
meRequest();
loadProducts();

function localUsers() {
  try {
    return JSON.parse(localStorage.getItem("dtoanstore_demo_users") || "[]");
  } catch {
    return [];
  }
}

function saveLocalUsers(users) {
  localStorage.setItem("dtoanstore_demo_users", JSON.stringify(users));
}

function gateStrength(password) {
  let score = 0;
  if (password.length >= 8) score++;
  if (password.length >= 12) score++;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
  if (/\d/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password)) score++;
  return score <= 2 ? ["Yếu","#ef4444",25] : score <= 4 ? ["Trung bình","#f59e0b",60] : ["Mạnh","#22c55e",100];
}

function openGate() {
  document.querySelector("#authGate").classList.remove("hidden");
}

function closeGate(user) {
  if (user) localStorage.setItem("dtoanstore_demo_session", JSON.stringify(user));
  document.querySelector("#authGate").classList.add("hidden");
  me = user || me;
  if (me) document.querySelector("#openAuth").textContent = me.name.toUpperCase();
}

document.querySelectorAll("[data-gate-tab]").forEach((button) => {
  button.onclick = () => {
    document.querySelectorAll("[data-gate-tab]").forEach((item) => item.classList.remove("active"));
    button.classList.add("active");
    const register = button.dataset.gateTab === "register";
    document.querySelector("#gateLoginForm").hidden = register;
    document.querySelector("#gateRegisterForm").hidden = !register;
  };
});

document.querySelector("#gateRegisterPassword").oninput = (event) => {
  const [label, color, width] = gateStrength(event.target.value);
  const strength = document.querySelector("#gateStrength");
  strength.querySelector("i").style.width = `${width}%`;
  strength.querySelector("i").style.background = color;
  strength.querySelector("span").textContent = label;
};

document.querySelector("#gateRegisterForm").onsubmit = (event) => {
  event.preventDefault();
  const name = document.querySelector("#gateName").value.trim();
  const email = document.querySelector("#gateRegisterEmail").value.trim().toLowerCase();
  const password = document.querySelector("#gateRegisterPassword").value;
  const status = document.querySelector("#gateStatus");
  if (name.length < 2) {
    status.textContent = "Tên hiển thị quá ngắn.";
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    status.textContent = "Email không hợp lệ.";
    return;
  }
  if (password.length < 8) {
    status.textContent = "Mật khẩu tối thiểu 8 ký tự.";
    return;
  }
  const users = localUsers();
  if (users.some((user) => user.email === email)) {
    status.textContent = "Email đã được đăng ký.";
    return;
  }
  const user = { id: crypto.randomUUID(), name, email, password, verified:true, balance:0 };
  users.push(user);
  saveLocalUsers(users);
  status.textContent = "Đăng ký thành công.";
  closeGate({ id:user.id, name:user.name, email:user.email, verified:true, balance:0 });
};

document.querySelector("#gateLoginForm").onsubmit = (event) => {
  event.preventDefault();
  const email = document.querySelector("#gateEmail").value.trim().toLowerCase();
  const password = document.querySelector("#gatePassword").value;
  const status = document.querySelector("#gateStatus");
  const user = localUsers().find((item) => item.email === email && item.password === password);
  if (!user) {
    status.textContent = "Sai email hoặc mật khẩu.";
    return;
  }
  closeGate({ id:user.id, name:user.name, email:user.email, verified:true, balance:user.balance || 0 });
};

const savedSession = (() => {
  try {
    return JSON.parse(localStorage.getItem("dtoanstore_demo_session") || "null");
  } catch {
    return null;
  }
})();

if (savedSession) {
  closeGate(savedSession);
} else {
  openGate();
}
async function loadStoreSettings() {
  try {
    const result = await request("/api/store-settings");
    const settings = result.settings || {};
    document.querySelector("#paymentInfo").innerHTML =
      `<small>${escapeHtml(settings.bankName || "Ngân hàng: Chưa cấu hình")}</small>` +
      `<small>${escapeHtml(settings.bankAccount || "Số tài khoản: Chưa có")}</small>` +
      `<small>${escapeHtml(settings.bankOwner || "Chủ tài khoản: Chưa có")}</small>`;
  } catch {}
}
loadStoreSettings();
