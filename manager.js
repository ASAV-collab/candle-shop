/* =====================================================================
   GLOWCANDLE – OWNER MANAGER DASHBOARD
   ===================================================================== */
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  getDocs,
  setDoc,
  updateDoc,
  query,
  limit,
  onSnapshot,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";
import {
  FIREBASE_CONFIG,
  DEFAULT_PRODUCTS,
  ORDER_STATUSES,
  esc,
  parsePriceCents,
  formatMoney,
  formatMoneyExact,
  statusClass,
  formatDate,
  friendlyAuthError,
  sizeLabel,
  sizePriceCents,
} from "./firebase-config.js?v=7";

const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getFirestore(app);

const $ = (sel, root) => (root || document).querySelector(sel);

let ordersData = [];
let usersData = [];
let productsData = [];
let statusFilter = "All";
let accountSearch = "";
let unsubs = [];
let toastTimer = null;

function showToast(msg) {
  const el = $("#mgr-toast");
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

function clearSubscriptions() {
  for (const fn of unsubs) {
    try { fn(); } catch {}
  }
  unsubs = [];
}

function setGateState(mode, emailText = "", errText = "") {
  $("#auth-gate").hidden = mode === "dashboard";
  $("#dashboard").hidden = mode !== "dashboard";
  $("#gate-forms").hidden = mode !== "forms";
  $("#gate-denied").hidden = mode !== "denied";
  $("#gate-loading").hidden = mode !== "loading";
  if (mode === "denied") {
    const base = emailText ? "Signed in as: " + emailText : "";
    $("#denied-email").textContent = errText ? (base ? base + " (" + errText + ")" : errText) : base;
  }
}

function setMainTab(tabName) {
  document.querySelectorAll(".tab-btn").forEach((b) => {
    const active = b.getAttribute("data-tab") === tabName;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", active ? "true" : "false");
  });
  $("#panel-orders").hidden = tabName !== "orders";
  $("#panel-accounts").hidden = tabName !== "accounts";
  $("#panel-products").hidden = tabName !== "products";
}

// ---------- Verify Admin via Firestore Security Rules ----------
async function verifyAndLoadDashboard(user) {
  clearSubscriptions();
  setGateState("loading");

  try {
    await user.getIdToken(true);
    // Only an admin can list /users (enforced server-side by firestore.rules)
    await getDocs(query(collection(db, "users"), limit(1)));
  } catch (err) {
    const code = (err && (err.code || err.message)) ? String(err.code || err.message) : "unknown";
    console.warn("Admin access check rejected:", code, err);
    setGateState("denied", user.email || "", code);
    return;
  }

  $("#owner-email-pill").textContent = user.email || "";
  setGateState("dashboard");
  startLiveSubscriptions();
}

function startLiveSubscriptions() {
  clearSubscriptions();

  // 1. Orders
  const uOrders = onSnapshot(
    collection(db, "orders"),
    (snap) => {
      const list = [];
      snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
      list.sort((a, b) => {
        const ta = a.createdAt && a.createdAt.seconds ? a.createdAt.seconds : Date.parse(a.createdAtIso || 0) / 1000;
        const tb = b.createdAt && b.createdAt.seconds ? b.createdAt.seconds : Date.parse(b.createdAtIso || 0) / 1000;
        return (tb || 0) - (ta || 0);
      });
      ordersData = list;
      renderStats();
      renderOrders();
      renderAccounts();
    },
    (err) => console.error("Orders admin snapshot error:", err)
  );

  // 2. Users (Customer Accounts)
  const uUsers = onSnapshot(
    collection(db, "users"),
    (snap) => {
      const list = [];
      snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
      list.sort((a, b) => {
        const ta = a.createdAt && a.createdAt.seconds ? a.createdAt.seconds : Date.parse(a.createdAtIso || 0) / 1000;
        const tb = b.createdAt && b.createdAt.seconds ? b.createdAt.seconds : Date.parse(b.createdAtIso || 0) / 1000;
        return (tb || 0) - (ta || 0);
      });
      usersData = list;
      renderStats();
      renderAccounts();
    },
    (err) => console.error("Users admin snapshot error:", err)
  );

  // 3. Products
  const uProducts = onSnapshot(
    collection(db, "products"),
    (snap) => {
      const merged = new Map();
      for (const p of DEFAULT_PRODUCTS) merged.set(p.id, { ...p });
      snap.forEach((d) => {
        const data = d.data();
        const base = merged.get(d.id) || {
          id: d.id,
          image: "images/amber-vanilla.svg",
          sizeBurnTime: "8 oz soy jar • ~45 hr burn",
          badge: "",
          active: true,
          stock: 10,
          sortOrder: 50,
        };
        const priceCents =
          typeof data.priceCents === "number"
            ? data.priceCents
            : data.price != null
              ? parsePriceCents(data.price)
              : base.priceCents;
        merged.set(d.id, { ...base, ...data, id: d.id, priceCents, price: formatMoney(priceCents) });
      });
      productsData = Array.from(merged.values()).sort((a, b) => (a.sortOrder || 99) - (b.sortOrder || 99));
      renderProductsAdmin();
    },
    (err) => console.error("Products admin snapshot error:", err)
  );

  unsubs.push(uOrders, uUsers, uProducts);
}

// ---------- Render Stats ----------
function renderStats() {
  const totalOrders = ordersData.length;
  const pendingOrders = ordersData.filter((o) =>
    ["Pending Payment", "Paid", "Making"].includes(o.status || "Pending Payment")
  ).length;
  const revenueCents = ordersData.reduce((sum, o) => sum + (Number(o.subtotalCents) || 0), 0);

  $("#stat-orders").textContent = String(totalOrders);
  $("#stat-pending").textContent = String(pendingOrders);
  $("#stat-revenue").textContent = formatMoney(revenueCents);
  $("#stat-accounts").textContent = String(usersData.length);
}

// Size label for saved order items (older orders without a size were 8 oz Medium).
function orderItemSizeLabel(i) {
  if (i && i.size) return String(i.size);
  if (i && i.sizeOz) return sizeLabel(i.sizeOz === 4 ? "small" : i.sizeOz === 12 ? "large" : "medium");
  return sizeLabel(i && i.sizeKey ? i.sizeKey : "medium");
}

function dollarsInput(cents) {
  return ((Number(cents) || 0) / 100).toFixed(2).replace(/\.00$/, "");
}

function sizePricesSummary(p) {
  return (
    "4 oz " + formatMoney(sizePriceCents(p, "small")) +
    " &middot; 8 oz " + formatMoney(sizePriceCents(p, "medium")) +
    " &middot; 12 oz " + formatMoney(sizePriceCents(p, "large"))
  );
}

// Read optional Small/Large override inputs. Blank = auto (Medium - $4 / + $6).
function readSizeOverrides(fd) {
  const out = {};
  for (const key of ["small", "large"]) {
    const raw = String(fd.get("price_" + key) || "").trim();
    if (!raw) continue;
    const v = parseFloat(raw);
    if (Number.isFinite(v) && v > 0) out[key] = Math.round(v * 100);
  }
  return out;
}

// ---------- Render Orders ----------
function renderOrders() {
  const listEl = $("#mgr-orders-list");
  if (!listEl) return;
  const filtered =
    statusFilter === "All"
      ? ordersData
      : ordersData.filter((o) => (o.status || "Pending Payment") === statusFilter);

  if (filtered.length === 0) {
    listEl.innerHTML =
      '<div class="mgr-card"><p class="muted" style="margin:0">No orders match this filter yet.</p></div>';
    return;
  }

  listEl.innerHTML = filtered
    .map((o) => {
      const itemsHtml = (o.items || [])
        .map(
          (i) =>
            "<li>" +
            esc(i.quantity) +
            "&times; " +
            esc(i.name) +
            " &ndash; " +
            esc(orderItemSizeLabel(i)) +
            " &mdash; " +
            esc(formatMoneyExact(i.lineCents || i.priceCents * i.quantity)) +
            "</li>"
        )
        .join("");
      const fulfill = "US Shipping";
      const currentStatus = o.status || "Pending Payment";
      const optionsHtml = ORDER_STATUSES.map(
        (st) => '<option value="' + esc(st) + '"' + (st === currentStatus ? " selected" : "") + ">" + esc(st) + "</option>"
      ).join("");

      return (
        '<article class="mgr-card" data-order-id="' + esc(o.id) + '">' +
          '<div class="mgr-card-top">' +
            '<div><span class="order-id">' + esc(o.orderNumber || o.id.slice(0, 8)) + '</span> &middot; <strong>' + esc(formatMoneyExact(o.subtotalCents)) + "</strong></div>" +
            '<span class="status-pill ' + esc(statusClass(currentStatus)) + '">' + esc(currentStatus) + "</span>" +
          "</div>" +
          '<p class="order-meta">' +
            "<strong>" + esc(o.customerName || "Customer") + "</strong> (" + esc(o.customerEmail || "no email") + ") &middot; " +
            esc(fulfill) + " &middot; " + esc(formatDate(o.createdAt || o.createdAtIso)) +
          "</p>" +
          '<ul class="order-items">' + itemsHtml + "</ul>" +
          (o.note ? '<div class="order-note-box"><strong>Note:</strong> ' + esc(o.note) + "</div>" : "") +
          '<div class="mgr-card-foot">' +
            '<span class="muted" style="font-size:13px">' + esc(o.itemCount || 0) + " item(s)</span>" +
            '<div class="status-select-wrap">' +
              '<label class="muted" style="font-size:13px;font-weight:700" for="st-' + esc(o.id) + '">Status:</label>' +
              '<select id="st-' + esc(o.id) + '" class="select status-select" data-order-status="' + esc(o.id) + '">' + optionsHtml + "</select>" +
            "</div>" +
          "</div>" +
        "</article>"
      );
    })
    .join("");
}

// ---------- Render Accounts ----------
function renderAccounts() {
  const listEl = $("#mgr-accounts-list");
  const countEl = $("#account-count-label");
  if (!listEl) return;

  const q = accountSearch.trim().toLowerCase();
  const filtered = usersData.filter((u) => {
    if (!q) return true;
    const name = String(u.name || "").toLowerCase();
    const email = String(u.email || "").toLowerCase();
    return name.includes(q) || email.includes(q);
  });

  if (countEl) {
    countEl.textContent = filtered.length + " of " + usersData.length + " account(s)";
  }

  if (filtered.length === 0) {
    listEl.innerHTML =
      '<div class="mgr-card"><p class="muted" style="margin:0">No customer accounts found.</p></div>';
    return;
  }

  listEl.innerHTML = filtered
    .map((u) => {
      const uid = u.uid || u.id;
      const userOrders = ordersData.filter((o) => o.uid === uid);
      const totalSpentCents = userOrders.reduce((sum, o) => sum + (Number(o.subtotalCents) || 0), 0);
      const cartArr = Array.isArray(u.cart) ? u.cart : [];
      const cartItemsCount = cartArr.reduce((sum, c) => sum + (Number(c.quantity) || 0), 0);

      return (
        '<article class="mgr-card">' +
          '<div class="mgr-card-top">' +
            '<div><span class="order-id">' + esc(u.name || "Unnamed Customer") + "</span></div>" +
            '<span class="muted" style="font-size:12.5px">Joined ' + esc(formatDate(u.createdAt || u.createdAtIso)) + "</span>" +
          "</div>" +
          '<p class="order-meta" style="margin-bottom:0">' + esc(u.email || "No email") + "</p>" +
          '<div class="acct-metrics">' +
            '<span class="metric-chip">Orders: <strong>' + esc(userOrders.length) + "</strong></span>" +
            '<span class="metric-chip">Total Spent: <strong>' + esc(formatMoneyExact(totalSpentCents)) + "</strong></span>" +
            '<span class="metric-chip">In Cart: <strong>' + esc(cartItemsCount) + "</strong></span>" +
          "</div>" +
        "</article>"
      );
    })
    .join("");
}

// ---------- Render Products Admin ----------
function renderProductsAdmin() {
  const listEl = $("#mgr-products-list");
  if (!listEl) return;

  listEl.innerHTML = productsData
    .map((p) => {
      const dollars = dollarsInput(p.priceCents);
      const active = p.active !== false;
      const ovRaw = p.sizePricesCents || {};
      const ov = {
        small: typeof ovRaw.small === "number" && ovRaw.small > 0 ? dollarsInput(ovRaw.small) : "",
        large: typeof ovRaw.large === "number" && ovRaw.large > 0 ? dollarsInput(ovRaw.large) : "",
      };
      return (
        '<form class="prod-admin-card" data-prod-form="' + esc(p.id) + '">' +
          '<div class="prod-admin-head">' +
            '<h3 class="prod-admin-title">' + esc(p.name) + "</h3>" +
            '<label class="switch-label">' +
              '<input type="checkbox" name="active"' + (active ? " checked" : "") + "> " +
              (active ? "Active" : "Sold Out") +
            "</label>" +
          "</div>" +
          '<div class="form-grid">' +
            '<div class="field-group">' +
              '<label class="field-label">Name</label>' +
              '<input class="input" name="name" type="text" required value="' + esc(p.name) + '">' +
            "</div>" +
            '<div class="field-group">' +
              '<label class="field-label">8 oz Price ($)</label>' +
              '<input class="input" name="price" type="number" step="0.01" min="1" required value="' + esc(dollars) + '">' +
            "</div>" +
            '<div class="field-group">' +
              '<label class="field-label">4 oz Price ($) <span class="muted">(blank = auto)</span></label>' +
              '<input class="input" name="price_small" type="number" step="0.01" min="1" placeholder="' + esc(dollarsInput(sizePriceCents({ priceCents: p.priceCents }, "small"))) + '" value="' + esc(ov.small) + '">' +
            "</div>" +
            '<div class="field-group">' +
              '<label class="field-label">12 oz Price ($) <span class="muted">(blank = auto)</span></label>' +
              '<input class="input" name="price_large" type="number" step="0.01" min="1" placeholder="' + esc(dollarsInput(sizePriceCents({ priceCents: p.priceCents }, "large"))) + '" value="' + esc(ov.large) + '">' +
            "</div>" +
            '<div class="field-group">' +
              '<label class="field-label">Stock Count</label>' +
              '<input class="input" name="stock" type="number" min="0" required value="' + esc(p.stock == null ? 15 : p.stock) + '">' +
            "</div>" +
            '<div class="field-group">' +
              '<label class="field-label">Badge</label>' +
              '<input class="input" name="badge" type="text" value="' + esc(p.badge || "") + '">' +
            "</div>" +
            '<div class="field-group form-span-2">' +
              '<label class="field-label">Scent Notes</label>' +
              '<input class="input" name="scentNotes" type="text" required value="' + esc(p.scentNotes || "") + '">' +
            "</div>" +
            '<div class="field-group form-span-2">' +
              '<label class="field-label">Stripe Payment Link</label>' +
              '<input class="input" name="stripeUrl" type="url" value="' + esc(p.stripeUrl || "") + '">' +
            "</div>" +
          "</div>" +
          '<p class="muted size-summary" style="margin:10px 0 0;font-size:13px">Sizes on shop: ' + sizePricesSummary(p) + "</p>" +
          '<div class="editor-actions">' +
            '<button class="btn btn-primary btn-sm" type="submit">Save Changes</button>' +
          "</div>" +
        "</form>"
      );
    })
    .join("");
}

// ---------- Auth & Form Handlers ----------
onAuthStateChanged(auth, (user) => {
  if (!user) {
    clearSubscriptions();
    setGateState("forms");
    return;
  }
  verifyAndLoadDashboard(user);
});

$("#mgr-signin-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errEl = $("#mgr-signin-error");
  errEl.hidden = true;
  const email = $("#mgr-signin-email").value.trim();
  const password = $("#mgr-signin-password").value;
  if (!email || !password) {
    errEl.textContent = "Please enter your email and password.";
    errEl.hidden = false;
    return;
  }
  const btn = $("#mgr-signin-btn");
  btn.disabled = true;
  btn.textContent = "Signing in...";
  try {
    await signInWithEmailAndPassword(auth, email, password);
    $("#mgr-signin-form").reset();
  } catch (err) {
    errEl.textContent = friendlyAuthError(err);
    errEl.hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = "Sign In to Manager";
  }
});

if ($("#mgr-setup-form")) {
  $("#mgr-setup-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = $("#mgr-setup-error");
    errEl.hidden = true;
    const email = $("#mgr-setup-email").value.trim();
    const password = $("#mgr-setup-password").value;
    if (!email || !password) {
      errEl.textContent = "Please enter your owner email and a password.";
      errEl.hidden = false;
      return;
    }
    if (password.length < 6) {
      errEl.textContent = "Password must be at least 6 characters.";
      errEl.hidden = false;
      return;
    }
    const btn = $("#mgr-setup-btn");
    btn.disabled = true;
    btn.textContent = "Setting up...";
    try {
      await createUserWithEmailAndPassword(auth, email, password);
      $("#mgr-setup-form").reset();
    } catch (err) {
      errEl.textContent = friendlyAuthError(err);
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = "Create Owner Login";
    }
  });
}

document.querySelectorAll("[data-gate-tab]").forEach((btn) => {
  btn.addEventListener("click", () => setGateTab(btn.getAttribute("data-gate-tab")));
});

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => setMainTab(btn.getAttribute("data-tab")));
});

$("#mgr-signout-btn").addEventListener("click", () => signOut(auth));
$("#denied-signout-btn").addEventListener("click", () => signOut(auth));

$("#order-filters").addEventListener("click", (e) => {
  const pill = e.target.closest(".filter-pill");
  if (!pill) return;
  statusFilter = pill.getAttribute("data-status");
  document.querySelectorAll("#order-filters .filter-pill").forEach((b) => {
    b.classList.toggle("active", b === pill);
  });
  renderOrders();
});

$("#mgr-orders-list").addEventListener("change", async (e) => {
  const sel = e.target.closest("[data-order-status]");
  if (!sel) return;
  const orderId = sel.getAttribute("data-order-status");
  const nextStatus = sel.value;
  sel.disabled = true;
  try {
    await updateDoc(doc(db, "orders", orderId), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    showToast("Order updated to " + nextStatus);
  } catch (err) {
    console.error("Status update error:", err);
    showToast("Failed to update order status");
  } finally {
    sel.disabled = false;
  }
});

$("#account-search").addEventListener("input", (e) => {
  accountSearch = e.target.value || "";
  renderAccounts();
});

$("#add-product-toggle-btn").addEventListener("click", () => {
  $("#new-product-form").hidden = !$("#new-product-form").hidden;
});
$("#new-product-cancel").addEventListener("click", () => {
  $("#new-product-form").hidden = true;
  $("#new-product-form").reset();
});

$("#new-product-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errEl = $("#new-product-error");
  errEl.hidden = true;
  const name = $("#new-name").value.trim();
  const priceDollars = parseFloat($("#new-price").value);
  const stock = Math.max(0, parseInt($("#new-stock").value, 10) || 0);
  const scentNotes = $("#new-notes").value.trim();
  const sizeBurnTime = $("#new-size").value.trim() || "8 oz soy jar • ~45 hr burn";
  const image = $("#new-image").value.trim() || "images/amber-vanilla.svg";
  const badge = $("#new-badge").value.trim();
  const stripeUrl = $("#new-stripe").value.trim();

  if (!name || !Number.isFinite(priceDollars) || priceDollars <= 0) {
    errEl.textContent = "Please enter a candle name and valid price.";
    errEl.hidden = false;
    return;
  }

  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) +
    "-" +
    Date.now().toString(36).slice(-4);
  const priceCents = Math.round(priceDollars * 100);

  const btn = $("#new-product-submit");
  btn.disabled = true;
  try {
    await setDoc(doc(db, "products", slug), {
      id: slug,
      name,
      scentNotes,
      sizeBurnTime,
      priceCents,
      price: formatMoney(priceCents),
      stock,
      badge,
      image,
      stripeUrl,
      active: stock > 0,
      sortOrder: productsData.length + 1,
      updatedAt: serverTimestamp(),
    });
    $("#new-product-form").reset();
    $("#new-product-form").hidden = true;
    showToast("Added " + name + " to live shop");
  } catch (err) {
    errEl.textContent = err.message || "Could not save candle.";
    errEl.hidden = false;
  } finally {
    btn.disabled = false;
  }
});

$("#mgr-products-list").addEventListener("submit", async (e) => {
  const form = e.target.closest("[data-prod-form]");
  if (!form) return;
  e.preventDefault();
  const id = form.getAttribute("data-prod-form");
  const existing = productsData.find((p) => p.id === id) || {};
  const fd = new FormData(form);
  const name = String(fd.get("name") || "").trim();
  const priceDollars = parseFloat(String(fd.get("price") || "0"));
  const stock = Math.max(0, parseInt(String(fd.get("stock") || "0"), 10) || 0);
  const badge = String(fd.get("badge") || "").trim();
  const scentNotes = String(fd.get("scentNotes") || "").trim();
  const stripeUrl = String(fd.get("stripeUrl") || "").trim();
  const sizePricesCents = readSizeOverrides(fd);
  const active = form.querySelector('input[name="active"]').checked;
  const priceCents = Math.round(priceDollars * 100);

  const btn = form.querySelector('button[type="submit"]');
  btn.disabled = true;
  btn.textContent = "Saving...";
  try {
    await setDoc(
      doc(db, "products", id),
      {
        id,
        name,
        scentNotes,
        sizeBurnTime: existing.sizeBurnTime || "8 oz soy jar • ~45 hr burn",
        image: existing.image || "images/amber-vanilla.svg",
        priceCents,
        price: formatMoney(priceCents),
        stock,
        badge,
        stripeUrl,
        sizePricesCents,
        active,
        sortOrder: existing.sortOrder || 10,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    showToast("Saved " + name);
  } catch (err) {
    console.error("Save product error:", err);
    showToast("Could not save changes");
  } finally {
    btn.disabled = false;
    btn.textContent = "Save Changes";
  }
});
