const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { URL } = require("node:url");

let nodemailer = null;
try {
  nodemailer = require("nodemailer");
} catch {}

const {
  PUBLIC_URL = "https://dtoanstore.site",
  PORT = "3000",
  SESSION_SECRET,
  ADMIN_USER,
  ADMIN_PASS,
  SMTP_HOST,
  SMTP_PORT = "587",
  SMTP_USER,
  SMTP_PASS,
  SMTP_FROM,
  NODE_ENV = "development"
} = process.env;

const secureCookie = NODE_ENV === "production";

if (!SESSION_SECRET || !ADMIN_USER || !ADMIN_PASS) {
  console.error("Missing SESSION_SECRET, ADMIN_USER or ADMIN_PASS.");
  process.exit(1);
}

const root = __dirname;
const publicDir = path.join(root, "public");
const dataFile = path.join(root, "store.json");
const userSessions = new Map();
const adminSessions = new Map();

function initialData() {
  return {
    settings: {
      bankName: "",
      bankAccount: "",
      bankOwner: "",
      cardGate: ""
    },
    users: [],
    otps: [],
    products: [
      {
        id: "dtoanfakelag-v4-2",
        name: "DtoanFakeLagV4.2",
        description: "Phần mềm quản lý key và truy cập ứng dụng Dtoan.",
        price: 99000,
        active: true,
        downloadUrl: ""
      }
    ],
    topups: [],
    orders: [],
    chats: []
  };
}

function loadData() {
  try {
    return JSON.parse(fs.readFileSync(dataFile, "utf8"));
  } catch {
    const data = initialData();
    fs.writeFileSync(dataFile, JSON.stringify(data, null, 2));
    return data;
  }
}

function saveData() {
  fs.writeFileSync(dataFile, JSON.stringify(db, null, 2));
}

let db = loadData();

function randomId(bytes = 18) {
  return crypto.randomBytes(bytes).toString("hex");
}

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return { salt, hash };
}

function verifyPassword(password, stored) {
  if (!stored?.salt || !stored?.hash) return false;
  const hash = crypto.scryptSync(password, stored.salt, 64).toString("hex");
  return crypto.timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(stored.hash, "hex"));
}

function passwordStrength(password) {
  let score = 0;
  if (password.length >= 8) score++;
  if (password.length >= 12) score++;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
  if (/\d/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password)) score++;
  return score <= 2 ? "Yếu" : score <= 4 ? "Trung bình" : "Mạnh";
}

function secureCompare(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function parseCookies(header = "") {
  const result = {};
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index >= 0)
      result[part.slice(0, index).trim()] =
        decodeURIComponent(part.slice(index + 1).trim());
  }
  return result;
}

function json(response, status, payload) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy":
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains"
  });
  response.end(JSON.stringify(payload));
}

async function readJson(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 65536) throw new Error("Payload too large");
  }
  return body ? JSON.parse(body) : {};
}

function getClientIp(request) {
  return String(request.headers["x-forwarded-for"] || "")
    .split(",")[0].trim() || request.socket.remoteAddress || "unknown";
}

function userFromRequest(request) {
  const token = parseCookies(request.headers.cookie).dtoan_user;
  const session = userSessions.get(token);
  if (!session || session.expiresAt < Date.now()) return null;
  return db.users.find((user) => user.id === session.userId) || null;
}

function adminFromRequest(request) {
  const token = parseCookies(request.headers.cookie).dtoan_store_admin;
  const session = adminSessions.get(token);
  if (!session || session.expiresAt < Date.now()) return null;
  return session;
}

async function sendOtp(email, code) {
  if (!nodemailer || !SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
    throw new Error("SMTP chưa được cấu hình.");
  }
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT),
    secure: Number(SMTP_PORT) === 465,
    auth: { user: SMTP_USER, pass: SMTP_PASS }
  });
  await transport.sendMail({
    from: SMTP_FROM || SMTP_USER,
    to: email,
    subject: "Ma xac thuc DtoanStore",
    text: `Ma OTP cua ban la: ${code}\nMa co hieu luc 10 phut.`,
    html: `<h2>DtoanStore</h2><p>Mã xác thực của bạn:</p><h1>${code}</h1><p>Hiệu lực 10 phút.</p>`
  });
}

function cleanUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    verified: user.verified,
    balance: user.balance,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
    lastIp: user.lastIp
  };
}

async function handleApi(request, response, url) {
  if (request.method === "POST" && url.pathname === "/api/auth/register-request") {
    const body = await readJson(request);
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (name.length < 2) return json(response, 400, { error: "Tên quá ngắn." });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return json(response, 400, { error: "Email không hợp lệ." });
    if (password.length < 8)
      return json(response, 400, { error: "Mật khẩu tối thiểu 8 ký tự." });
    if (db.users.find((user) => user.email === email))
      return json(response, 409, { error: "Email đã được đăng ký." });
    const otp = String(crypto.randomInt(100000, 1000000));
    db.otps.push({
      id: randomId(),
      email,
      name,
      password: hashPassword(password),
      codeHash: crypto.createHash("sha256").update(otp).digest("hex"),
      expiresAt: Date.now() + 10 * 60 * 1000
    });
    db.otps = db.otps.filter((entry) => entry.expiresAt > Date.now());
    saveData();
    try {
      await sendOtp(email, otp);
    } catch (error) {
      return json(response, 503, { error: error.message });
    }
    return json(response, 200, { sent: true });
  }

  if (request.method === "POST" && url.pathname === "/api/auth/register-verify") {
    const body = await readJson(request);
    const email = String(body.email || "").trim().toLowerCase();
    const code = String(body.code || "").trim();
    const entry = db.otps.find((otp) =>
      otp.email === email &&
      otp.expiresAt > Date.now() &&
      otp.codeHash === crypto.createHash("sha256").update(code).digest("hex"));
    if (!entry) return json(response, 400, { error: "OTP không hợp lệ hoặc đã hết hạn." });
    const user = {
      id: randomId(),
      name: entry.name,
      email,
      password: entry.password,
      verified: true,
      balance: 0,
      createdAt: new Date().toISOString(),
      lastLoginAt: null,
      lastIp: null
    };
    db.users.push(user);
    db.otps = db.otps.filter((otp) => otp.id !== entry.id);
    saveData();
    return json(response, 201, { user: cleanUser(user) });
  }

  if (request.method === "POST" && url.pathname === "/api/auth/login") {
    const body = await readJson(request);
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const user = db.users.find((item) => item.email === email);
    if (!user || !verifyPassword(password, user.password))
      return json(response, 401, { error: "Sai email hoặc mật khẩu." });
    const token = randomId();
    user.lastLoginAt = new Date().toISOString();
    user.lastIp = getClientIp(request);
    saveData();
    userSessions.set(token, { userId: user.id, expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000 });
    response.writeHead(200, {
      "Set-Cookie": `dtoan_user=${token}; HttpOnly; SameSite=Strict; Path=/${secureCookie ? "; Secure" : ""}`,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    });
    response.end(JSON.stringify({ user: cleanUser(user) }));
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/logout") {
    const token = parseCookies(request.headers.cookie).dtoan_user;
    userSessions.delete(token);
    response.writeHead(200, {
      "Set-Cookie": `dtoan_user=; HttpOnly; Max-Age=0; Path=/${secureCookie ? "; Secure" : ""}`,
      "Content-Type": "application/json; charset=utf-8"
    });
    response.end(JSON.stringify({ ok: true }));
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/me") {
    const user = userFromRequest(request);
    return user
      ? json(response, 200, { user: cleanUser(user) })
      : json(response, 401, { error: "Chưa đăng nhập." });
  }

  if (request.method === "GET" && url.pathname === "/api/products") {
    return json(response, 200, {
      products: db.products.filter((product) => product.active)
    });
  }

  if (request.method === "GET" && url.pathname === "/api/store-settings") {
    return json(response, 200, { settings: db.settings || {} });
  }

  if (request.method === "POST" && url.pathname === "/api/topup/card") {
    const user = userFromRequest(request);
    if (!user) return json(response, 401, { error: "Chưa đăng nhập." });
    const body = await readJson(request);
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount < 10000)
      return json(response, 400, { error: "Số tiền nạp không hợp lệ." });
    db.topups.push({
      id: randomId(),
      userId: user.id,
      method: "card",
      telco: String(body.telco || "").trim(),
      serialLast4: String(body.serial || "").trim().slice(-4),
      pinHash: crypto.createHash("sha256")
        .update(String(body.pin || "").trim()).digest("hex"),
      amount,
      status: "pending",
      createdAt: new Date().toISOString(),
      ip: getClientIp(request)
    });
    saveData();
    return json(response, 201, { pending: true });
  }

  if (request.method === "POST" && url.pathname === "/api/topup/bank") {
    const user = userFromRequest(request);
    if (!user) return json(response, 401, { error: "Chưa đăng nhập." });
    const body = await readJson(request);
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount < 10000)
      return json(response, 400, { error: "Số tiền nạp không hợp lệ." });
    db.topups.push({
      id: randomId(),
      userId: user.id,
      method: "bank",
      amount,
      note: String(body.note || "").trim(),
      bankName: String(body.bankName || "").trim(),
      status: "pending",
      createdAt: new Date().toISOString(),
      ip: getClientIp(request)
    });
    saveData();
    return json(response, 201, { pending: true });
  }

  if (request.method === "POST" && url.pathname === "/api/orders/create") {
    const user = userFromRequest(request);
    if (!user) return json(response, 401, { error: "Chưa đăng nhập." });
    const body = await readJson(request);
    const product = db.products.find((item) =>
      item.id === body.productId && item.active);
    if (!product) return json(response, 404, { error: "Sản phẩm không tồn tại." });
    if (user.balance < product.price)
      return json(response, 400, { error: "Số dư không đủ." });
    user.balance -= product.price;
    db.orders.push({
      id: randomId(),
      userId: user.id,
      productId: product.id,
      productName: product.name,
      amount: product.price,
      status: "completed",
      createdAt: new Date().toISOString()
    });
    saveData();
    return json(response, 201, { order: db.orders[db.orders.length - 1] });
  }

  if (request.method === "GET" && url.pathname === "/api/chats") {
    const user = userFromRequest(request);
    if (!user) return json(response, 401, { error: "Chưa đăng nhập." });
    return json(response, 200, {
      messages: db.chats.filter((message) => message.userId === user.id)
    });
  }

  if (request.method === "POST" && url.pathname === "/api/chats") {
    const user = userFromRequest(request);
    if (!user) return json(response, 401, { error: "Chưa đăng nhập." });
    const body = await readJson(request);
    const text = String(body.text || "").trim();
    if (!text) return json(response, 400, { error: "Nội dung trống." });
    db.chats.push({
      id: randomId(),
      userId: user.id,
      from: "user",
      text: text.slice(0, 2000),
      createdAt: new Date().toISOString()
    });
    saveData();
    return json(response, 201, { ok: true });
  }

  if (request.method === "POST" && url.pathname === "/api/admin/login") {
    const body = await readJson(request);
    if (!secureCompare(body.username, ADMIN_USER) ||
        !secureCompare(body.password, ADMIN_PASS))
      return json(response, 401, { error: "Sai tài khoản hoặc mật khẩu." });
    const token = randomId();
    adminSessions.set(token, { expiresAt: Date.now() + 8 * 60 * 60 * 1000 });
    response.writeHead(200, {
      "Set-Cookie": `dtoan_store_admin=${token}; HttpOnly; SameSite=Strict; Path=/${secureCookie ? "; Secure" : ""}`,
      "Content-Type": "application/json; charset=utf-8"
    });
    response.end(JSON.stringify({ ok: true }));
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/admin/dashboard") {
    if (!adminFromRequest(request)) return json(response, 401, { error: "Chưa đăng nhập." });
    return json(response, 200, {
      users: db.users.map(cleanUser),
      products: db.products,
      topups: db.topups,
      orders: db.orders,
      chats: db.chats,
      settings: db.settings || {}
    });
  }

  if (request.method === "POST" && url.pathname === "/api/admin/topups/approve") {
    if (!adminFromRequest(request)) return json(response, 401, { error: "Chưa đăng nhập." });
    const body = await readJson(request);
    const topup = db.topups.find((item) => item.id === body.id);
    if (!topup) return json(response, 404, { error: "Giao dịch không tồn tại." });
    const user = db.users.find((item) => item.id === topup.userId);
    if (topup.status === "pending" && user) {
      topup.status = "approved";
      topup.approvedAt = new Date().toISOString();
      user.balance += topup.amount;
      saveData();
    }
    return json(response, 200, { topup });
  }

  if (request.method === "POST" && url.pathname === "/api/admin/topups/reject") {
    if (!adminFromRequest(request)) return json(response, 401, { error: "Chưa đăng nhập." });
    const body = await readJson(request);
    const topup = db.topups.find((item) => item.id === body.id);
    if (!topup) return json(response, 404, { error: "Giao dịch không tồn tại." });
    topup.status = "rejected";
    topup.rejectedAt = new Date().toISOString();
    saveData();
    return json(response, 200, { topup });
  }

  if (request.method === "POST" && url.pathname === "/api/admin/settings/save") {
    if (!adminFromRequest(request)) return json(response, 401, { error: "Chưa đăng nhập." });
    const body = await readJson(request);
    db.settings = {
      bankName: String(body.bankName || "").trim(),
      bankAccount: String(body.bankAccount || "").trim(),
      bankOwner: String(body.bankOwner || "").trim(),
      cardGate: String(body.cardGate || "").trim()
    };
    saveData();
    return json(response, 200, { settings: db.settings });
  }

  if (request.method === "POST" && url.pathname === "/api/admin/products/save") {
    if (!adminFromRequest(request)) return json(response, 401, { error: "Chưa đăng nhập." });
    const body = await readJson(request);
    const id = String(body.id || "").trim();
    const existing = db.products.find((item) => item.id === id);
    const product = {
      id: id || `product-${randomId(6)}`,
      name: String(body.name || "").trim(),
      description: String(body.description || "").trim(),
      price: Number(body.price),
      active: body.active !== false,
      downloadUrl: String(body.downloadUrl || "").trim()
    };
    if (!product.name || !Number.isFinite(product.price) || product.price < 0)
      return json(response, 400, { error: "Thông tin sản phẩm không hợp lệ." });
    if (existing) Object.assign(existing, product);
    else db.products.push(product);
    saveData();
    return json(response, 200, { product });
  }

  if (request.method === "POST" && url.pathname === "/api/admin/chats/reply") {
    if (!adminFromRequest(request)) return json(response, 401, { error: "Chưa đăng nhập." });
    const body = await readJson(request);
    const text = String(body.text || "").trim();
    if (!body.userId || !text)
      return json(response, 400, { error: "Thiếu người nhận hoặc nội dung." });
    db.chats.push({
      id: randomId(),
      userId: body.userId,
      from: "admin",
      text: text.slice(0, 2000),
      createdAt: new Date().toISOString()
    });
    saveData();
    return json(response, 201, { ok: true });
  }

  return json(response, 404, { error: "API không tồn tại." });
}

function serveStatic(request, response, url) {
  let file = url.pathname === "/" ? "index.html" :
    url.pathname === "/admin" ? "admin.html" :
      url.pathname.slice(1);
  file = path.normalize(file).replace(/^(\.\.(\/|\\|$))+/, "");
  const absolute = path.join(publicDir, file);
  if (!absolute.startsWith(publicDir))
    return json(response, 403, { error: "Forbidden" });
  fs.readFile(absolute, (error, data) => {
    if (error) return json(response, 404, { error: "Không tìm thấy." });
    const ext = path.extname(absolute);
    const types = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".png": "image/png",
      ".ico": "image/x-icon"
    };
    response.writeHead(200, {
      "Content-Type": types[ext] || "application/octet-stream",
      "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY"
    });
    response.end(data);
  });
}

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${request.headers.host}`);
    if (url.pathname.startsWith("/api/"))
      await handleApi(request, response, url);
    else
      serveStatic(request, response, url);
  } catch (error) {
    console.error(error);
    json(response, 500, { error: "Lỗi máy chủ." });
  }
});

server.listen(Number(PORT), () => {
  console.log(`DtoanStore listening on port ${PORT}`);
});
