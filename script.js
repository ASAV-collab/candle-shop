/* =====================================================================
   GLOWCANDLE – EDIT SHOP INFO & STARTER CANDLES HERE
   ===================================================================== */
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  setDoc,
  addDoc,
  query,
  where,
  onSnapshot,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";
import {
  FIREBASE_CONFIG,
  DEFAULT_PRODUCTS,
  esc,
  parsePriceCents,
  formatMoney,
  formatMoneyExact,
  buildStripeCheckoutUrl,
  statusClass,
  formatDate,
  friendlyAuthError,
} from "./firebase-config.js";

// ---------- SHOP INFO ----------
const SHOP_CONFIG = {
  shopName: "GlowCandle",
  tagline: "Warm, cozy hand-poured candles for every room in your home.",
  aboutText: "Every candle is hand-poured in small batches with clean-burning soy wax.",
  pickupInfo: "Free. We'll message you when your order is ready.",
  shippingInfo: "We ship within the U.S. Orders usually go out in 2–3 business days.",
  contactEmail: "hello@yourshop.com",
  instagramHandle: "@yourshop",
};

// Starter candles (overlaid automatically with live updates from Firestore)
const PRODUCTS = DEFAULT_PRODUCTS.map((p) => ({ ...p }));

/* =====================================================================
   STOREFRONT ENGINE – Firebase Auth + Firestore Cart & Orders
   ===================================================================== */
const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getFirestore(app);

const $ = (sel, root) => (root || document).querySelector(sel);
const CART_STORAGE_KEY = "glowcandle_cart_v1";

let catalog = PRODUCTS.map((p) => ({ ...p }));
let cart = loadLocalCart();
let fulfillment = "pickup";
let currentUser = null;
let currentProfile = null;
let pendingCheckout = false;
let ordersUnsub = null;
let toastTimer = null;

function loadLocalCart() {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    const arr = JSON.parse(raw || "[]");
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((item) => item && item.id && Number(item.quantity) > 0)
      .map((item) => ({ id: String(item.id), quantity: Math.min(20, Math.max(1, Math.floor(Number(item.quantity)))) }));
  } catch {
    return [];
  }
}

function saveLocalCart() {
  try {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
  } catch {
    // Ignore storage quota errors
  }
}

async function syncCartToCloud() {
  saveLocalCart();
  if (!currentUser) return;
  try {
    await setDoc(
      doc(db, "users", currentUser.uid),
      {
        uid: currentUser.uid,
        email: currentUser.email || "",
        name: (currentProfile && currentProfile.name) || currentUser.displayName || "",
        cart: cart.map((c) => ({ id: c.id, quantity: c.quantity })),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    console.warn("Cart cloud sync error:", err);
  }
}

function mergeCarts(localArr, remoteArr) {
  const map = new Map();
  for (const item of remoteArr || []) {
    if (item && item.id && item.quantity > 0) {
      map.set(String(item.id), Math.min(20, Math.floor(Number(item.quantity))));
    }
  }
  for (const item of localArr || []) {
    if (item && item.id && item.quantity > 0) {
      const prev = map.get(String(item.id)) || 0;
      map.set(String(item.id), Math.min(20, prev + Math.floor(Number(item.quantity))));
    }
  }
  return Array.from(map.entries()).map(([id, quantity]) => ({ id, quantity }));
}

function getProductById(id) {
  return catalog.find((p) => String(p.id) === String(id)) || null;
}

function isSoldOut(p) {
  if (!p) return true;
  if (p.active === false) return true;
  if (typeof p.stock === "number" && p.stock <= 0) return true;
  return false;
}

function getCartDetails() {
  const items = [];
  let subtotalCents = 0;
  let totalCount = 0;
  for (const entry of cart) {
    const p = getProductById(entry.id);
    if (!p) continue;
    const unitCents = typeof p.priceCents === "number" ? p.priceCents : parsePriceCents(p.price);
    const qty = Math.max(1, entry.quantity);
    const lineCents = unitCents * qty;
    subtotalCents += lineCents;
    totalCount += qty;
    items.push({
      id: p.id,
      name: p.name,
      image: p.image || "images/amber-vanilla.svg",
      stripeUrl: p.stripeUrl || "",
      priceCents: unitCents,
      quantity: qty,
      lineCents,
    });
  }
  return { items, subtotalCents, totalCount };
}

// ---------- Shop info ----------
function applyConfig() {
  document.querySelectorAll("[data-config]").forEach((el) => {
    const key = el.getAttribute("data-config");
    if (SHOP_CONFIG[key]) el.textContent = SHOP_CONFIG[key];
  });
  if (SHOP_CONFIG.shopName) document.title = SHOP_CONFIG.shopName + " · Hand-Poured Candles";

  const email = $("#contact-email");
  if (email && SHOP_CONFIG.contactEmail) {
    email.textContent = SHOP_CONFIG.contactEmail;
    email.href = "mailto:" + SHOP_CONFIG.contactEmail;
  }
  const ig = $("#contact-instagram");
  if (ig && SHOP_CONFIG.instagramHandle) {
    const handle = SHOP_CONFIG.instagramHandle.replace(/^@/, "");
    ig.textContent = "@" + handle;
    ig.href = "https://instagram.com/" + encodeURIComponent(handle);
  }
  const year = $("#year");
  if (year) year.textContent = String(new Date().getFullYear());
}

// ---------- Product grid ----------
function cardHTML(p) {
  const soldOut = isSoldOut(p);
  const priceCents = typeof p.priceCents === "number" ? p.priceCents : parsePriceCents(p.price);
  const priceLabel = formatMoney(priceCents);
  const promoBadge = p.badge ? '<span class="badge">' + esc(p.badge) + "</span>" : "<span></span>";
  let stockBadge = "";
  if (soldOut) {
    stockBadge = '<span class="badge badge-soldout">Sold Out</span>';
  } else if (typeof p.stock === "number" && p.stock > 0 && p.stock <= 5) {
    stockBadge = '<span class="badge badge-stock">Only ' + esc(p.stock) + " left</span>";
  }

  return (
    '<article class="card' + (soldOut ? " card-soldout" : "") + '" data-id="' + esc(p.id) + '">' +
      '<div class="card-media">' +
        '<img src="' + esc(p.image || "images/amber-vanilla.svg") + '" alt="' + esc(p.name) + ' candle" width="600" height="600" loading="lazy" decoding="async">' +
        '<div class="badge-stack">' + promoBadge + stockBadge + "</div>" +
      "</div>" +
      '<div class="card-body">' +
        '<h3 class="card-title">' + esc(p.name) + "</h3>" +
        '<p class="card-notes">' + esc(p.scentNotes) + "</p>" +
        '<p class="card-size">' + esc(p.sizeBurnTime || "8 oz soy jar • ~45 hr burn") + "</p>" +
        '<p class="card-price">' + esc(priceLabel) + "</p>" +
        '<div class="card-actions">' +
          '<button class="btn btn-primary btn-block add-to-cart" type="button"' + (soldOut ? " disabled" : "") + '>' +
            (soldOut ? "Sold Out" : "Add to Cart") +
          "</button>" +
          (soldOut ? "" : '<button class="btn btn-outline btn-block btn-quick quick-buy" type="button">Quick Buy</button>') +
        "</div>" +
      "</div>" +
    "</article>"
  );
}

function renderProducts() {
  const grid = $("#product-grid");
  if (!grid) return;
  const sorted = [...catalog].sort((a, b) => (a.sortOrder || 99) - (b.sortOrder || 99));
  grid.innerHTML = sorted.map(cardHTML).join("");
}

function subscribeProducts() {
  onSnapshot(
    collection(db, "products"),
    (snap) => {
      const merged = new Map();
      for (const p of PRODUCTS) merged.set(p.id, { ...p });
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const base = merged.get(docSnap.id) || {
          id: docSnap.id,
          image: "images/amber-vanilla.svg",
          sizeBurnTime: "8 oz soy jar • ~45 hr burn",
          badge: "",
          active: true,
          stock: 10,
          sortOrder: 50,
        };
        const priceCents =
          typeof d.priceCents === "number"
            ? d.priceCents
            : d.price != null
              ? parsePriceCents(d.price)
              : base.priceCents;
        merged.set(docSnap.id, {
          ...base,
          ...d,
          id: docSnap.id,
          priceCents,
          price: formatMoney(priceCents),
        });
      });
      catalog = Array.from(merged.values());
      renderProducts();
      renderCart();
    },
    (err) => {
      console.warn("Products live sync fallback:", err);
    }
  );
}

// ---------- Cart ----------
function addToCart(productId, qty = 1, openDrawerAfter = false) {
  const p = getProductById(productId);
  if (!p || isSoldOut(p)) return;
  const existing = cart.find((c) => c.id === productId);
  if (existing) {
    existing.quantity = Math.min(20, existing.quantity + qty);
  } else {
    cart.push({ id: productId, quantity: Math.min(20, qty) });
  }
  renderCart();
  syncCartToCloud();
  if (openDrawerAfter) {
    openCartDrawer();
  } else {
    showToast("Added " + p.name + " to cart");
  }
}

function updateCartQty(productId, delta) {
  const idx = cart.findIndex((c) => c.id === productId);
  if (idx === -1) return;
  const next = cart[idx].quantity + delta;
  if (next <= 0) cart.splice(idx, 1);
  else cart[idx].quantity = Math.min(20, next);
  renderCart();
  syncCartToCloud();
}

function removeFromCart(productId) {
  cart = cart.filter((c) => c.id !== productId);
  renderCart();
  syncCartToCloud();
}

function renderCart() {
  const { items, subtotalCents, totalCount } = getCartDetails();
  const badge = $("#cart-badge");
  if (badge) badge.textContent = String(totalCount);

  const itemsEl = $("#cart-items");
  const emptyEl = $("#cart-empty");
  const panelEl = $("#cart-checkout-panel");
  const subtotalEl = $("#cart-subtotal");
  const hintEl = $("#cart-auth-hint");
  const checkoutBtn = $("#cart-checkout-btn");

  if (!itemsEl || !emptyEl || !panelEl) return;

  if (items.length === 0) {
    itemsEl.innerHTML = "";
    emptyEl.hidden = false;
    panelEl.hidden = true;
    return;
  }

  emptyEl.hidden = true;
  panelEl.hidden = false;
  subtotalEl.textContent = formatMoneyExact(subtotalCents);

  itemsEl.innerHTML = items
    .map(
      (item) =>
        '<div class="cart-item" data-id="' + esc(item.id) + '">' +
          '<img class="cart-item-img" src="' + esc(item.image) + '" alt="' + esc(item.name) + '">' +
          '<div>' +
            '<div class="cart-item-top">' +
              '<p class="cart-item-name">' + esc(item.name) + "</p>" +
              '<span class="cart-item-price">' + esc(formatMoneyExact(item.lineCents)) + "</span>" +
            "</div>" +
            '<p class="cart-item-unit">' + esc(formatMoney(item.priceCents)) + " each</p>" +
            '<div class="cart-item-controls">' +
              '<div class="qty-box">' +
                '<button class="qty-btn" type="button" data-qty-delta="-1" aria-label="Decrease quantity">&minus;</button>' +
                '<span class="qty-val">' + esc(item.quantity) + "</span>" +
                '<button class="qty-btn" type="button" data-qty-delta="1" aria-label="Increase quantity">+</button>' +
              "</div>" +
              '<button class="remove-btn" type="button" data-remove>Remove</button>' +
            "</div>" +
          "</div>" +
        "</div>"
    )
    .join("");

  if (currentUser) {
    const label = (currentProfile && currentProfile.name) || currentUser.displayName || currentUser.email;
    hintEl.textContent = "Ordering as " + label + ". Your order will appear in My Orders.";
    checkoutBtn.textContent = "Place Order & Pay (" + formatMoneyExact(subtotalCents) + ")";
  } else {
    hintEl.textContent = "Sign in or create a quick account on the next step so you can track your order.";
    checkoutBtn.textContent = "Sign In to Checkout (" + formatMoneyExact(subtotalCents) + ")";
  }
}

function openCartDrawer() {
  $("#cart-active-view").hidden = false;
  $("#cart-confirm-view").hidden = true;
  $("#cart-error").hidden = true;
  renderCart();
  $("#cart-backdrop").hidden = false;
  $("#cart-drawer").hidden = false;
  document.body.classList.add("modal-open");
}

function closeCartDrawer() {
  $("#cart-backdrop").hidden = true;
  $("#cart-drawer").hidden = true;
  if ($("#account-modal").hidden) {
    document.body.classList.remove("modal-open");
  }
}

function showToast(text) {
  const toast = $("#toast");
  const textEl = $("#toast-text");
  if (!toast || !textEl) return;
  textEl.textContent = text;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 3200);
}

// ---------- Place Order ----------
function generateOrderNumber() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return "GC-" + code;
}

async function handleCheckoutClick() {
  const errEl = $("#cart-error");
  errEl.hidden = true;

  const { items, subtotalCents, totalCount } = getCartDetails();
  if (items.length === 0) return;

  if (!currentUser) {
    pendingCheckout = true;
    closeCartDrawer();
    openAccountModal("signup", "Sign in or create an account to place your order and track its status.");
    return;
  }

  const btn = $("#cart-checkout-btn");
  btn.disabled = true;
  btn.textContent = "Placing Order...";

  try {
    const orderNumber = generateOrderNumber();
    const note = ($("#order-note").value || "").trim();
    const customerName =
      (currentProfile && currentProfile.name) ||
      currentUser.displayName ||
      (currentUser.email ? currentUser.email.split("@")[0] : "Customer");

    const orderDoc = {
      orderNumber,
      uid: currentUser.uid,
      customerName,
      customerEmail: currentUser.email || "",
      items: items.map((i) => ({
        id: i.id,
        name: i.name,
        priceCents: i.priceCents,
        quantity: i.quantity,
        lineCents: i.lineCents,
        image: i.image,
        stripeUrl: i.stripeUrl,
      })),
      itemCount: totalCount,
      subtotalCents,
      fulfillment,
      note,
      status: "Pending Payment",
      createdAt: serverTimestamp(),
      createdAtIso: new Date().toISOString(),
    };

    await addDoc(collection(db, "orders"), orderDoc);

    // Clear cart & update user doc
    cart = [];
    $("#order-note").value = "";
    saveLocalCart();
    await setDoc(
      doc(db, "users", currentUser.uid),
      {
        uid: currentUser.uid,
        name: customerName,
        email: currentUser.email || "",
        cart: [],
        lastOrderAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    renderCart();
    showOrderConfirmation(orderDoc);
  } catch (err) {
    console.error("Order placement failed:", err);
    errEl.textContent = "Could not place order: " + (err.message || "Please try again.");
    errEl.hidden = false;
  } finally {
    btn.disabled = false;
    renderCart();
  }
}

function showOrderConfirmation(order) {
  $("#cart-active-view").hidden = true;
  $("#cart-confirm-view").hidden = false;
  $("#confirm-order-number").textContent = order.orderNumber;

  const listHtml = order.items
    .map((i) => "<li>" + esc(i.quantity) + "&times; " + esc(i.name) + " (" + esc(formatMoneyExact(i.lineCents)) + ")</li>")
    .join("");
  const fulfillmentLabel = order.fulfillment === "shipping" ? "US Shipping" : "Local Pickup (Free)";

  $("#confirm-summary").innerHTML =
    "<ul>" + listHtml + "</ul>" +
    "<p style='margin:0'><strong>Fulfillment:</strong> " + esc(fulfillmentLabel) + "</p>" +
    (order.note ? "<p style='margin:4px 0 0'><strong>Note:</strong> " + esc(order.note) + "</p>" : "") +
    "<p style='margin:6px 0 0;font-size:16px'><strong>Total: " + esc(formatMoneyExact(order.subtotalCents)) + "</strong></p>";

  const stripeInfo = buildStripeCheckoutUrl(order);
  const stripeBtn = $("#confirm-stripe-btn");
  stripeBtn.href = stripeInfo.url;
  stripeBtn.textContent = "Pay " + formatMoneyExact(order.subtotalCents) + " with Stripe";

  const callout = $("#confirm-callout");
  if (stripeInfo.isMultiItem) {
    callout.hidden = false;
    callout.innerHTML =
      "<strong>Multi-item order:</strong> Enter <strong>" + esc(formatMoneyExact(order.subtotalCents)) +
      "</strong> on the Stripe checkout page for Order <strong>" + esc(order.orderNumber) + "</strong>.";
  } else if (stripeInfo.singleQty > 1) {
    callout.hidden = false;
    callout.innerHTML =
      "Set quantity to <strong>" + esc(stripeInfo.singleQty) + "</strong> on the Stripe checkout page for your " +
      esc(formatMoneyExact(order.subtotalCents)) + " total.";
  } else {
    callout.hidden = true;
  }
}

// ---------- Customer Account & My Orders ----------
function setAuthTab(tabName) {
  document.querySelectorAll(".auth-tab").forEach((btn) => {
    const active = btn.getAttribute("data-auth-tab") === tabName;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });
  $("#signin-form").hidden = tabName !== "signin";
  $("#signup-form").hidden = tabName !== "signup";
  $("#signin-error").hidden = true;
  $("#signup-error").hidden = true;
}

function openAccountModal(defaultTab = "signin", contextMsg = "") {
  const modal = $("#account-modal");
  const msgEl = $("#auth-context-msg");
  if (msgEl) {
    msgEl.textContent =
      contextMsg || "Sign in or create an account to save your cart and track your candle orders.";
  }
  setAuthTab(defaultTab);
  updateAccountModalView();
  modal.hidden = false;
  document.body.classList.add("modal-open");
}

function closeAccountModal() {
  $("#account-modal").hidden = true;
  if ($("#cart-drawer").hidden) {
    document.body.classList.remove("modal-open");
  }
}

function updateNavAccount() {
  const label = $("#nav-account-label");
  if (!label) return;
  if (!currentUser) {
    label.textContent = "Sign In";
    return;
  }
  const fullName = (currentProfile && currentProfile.name) || currentUser.displayName || "";
  const first = fullName.trim().split(/\s+/)[0];
  label.textContent = first ? "Hi, " + first : "My Orders";
}

function updateAccountModalView() {
  const authView = $("#auth-view");
  const profileView = $("#profile-view");
  if (!currentUser) {
    authView.hidden = false;
    profileView.hidden = true;
    return;
  }
  authView.hidden = true;
  profileView.hidden = false;
  $("#profile-name").textContent =
    (currentProfile && currentProfile.name) || currentUser.displayName || "My Account";
  $("#profile-email").textContent = currentUser.email || "";
}

function subscribeMyOrders(uid) {
  if (ordersUnsub) {
    ordersUnsub();
    ordersUnsub = null;
  }
  const listEl = $("#my-orders-list");
  if (!listEl) return;
  listEl.innerHTML = '<p class="muted">Loading your orders...</p>';

  const q = query(collection(db, "orders"), where("uid", "==", uid));
  ordersUnsub = onSnapshot(
    q,
    (snap) => {
      const orders = [];
      snap.forEach((d) => orders.push({ id: d.id, ...d.data() }));
      orders.sort((a, b) => {
        const ta = a.createdAt && a.createdAt.seconds ? a.createdAt.seconds : Date.parse(a.createdAtIso || 0) / 1000;
        const tb = b.createdAt && b.createdAt.seconds ? b.createdAt.seconds : Date.parse(b.createdAtIso || 0) / 1000;
        return (tb || 0) - (ta || 0);
      });

      if (orders.length === 0) {
        listEl.innerHTML = '<p class="muted">No orders yet. Add a candle to your cart to place your first order!</p>';
        return;
      }

      listEl.innerHTML = orders
        .map((o) => {
          const itemsHtml = (o.items || [])
            .map((i) => "<li>" + esc(i.quantity) + "&times; " + esc(i.name) + " (" + esc(formatMoneyExact(i.lineCents || i.priceCents * i.quantity)) + ")</li>")
            .join("");
          const fulfill = o.fulfillment === "shipping" ? "US Shipping" : "Local Pickup";
          const stripeInfo = buildStripeCheckoutUrl(o);
          const payLink =
            o.status === "Pending Payment"
              ? '<a class="btn btn-primary btn-sm" href="' + esc(stripeInfo.url) + '" target="_blank" rel="noopener">Pay ' + esc(formatMoneyExact(o.subtotalCents)) + "</a>"
              : "";
          return (
            '<article class="order-card">' +
              '<div class="order-card-top">' +
                '<span class="order-num">' + esc(o.orderNumber || o.id.slice(0, 8)) + "</span>" +
                '<span class="status-pill ' + esc(statusClass(o.status)) + '">' + esc(o.status || "Pending Payment") + "</span>" +
              "</div>" +
              '<div class="order-date">' + esc(formatDate(o.createdAt || o.createdAtIso)) + "</div>" +
              '<ul class="order-items-ul">' + itemsHtml + "</ul>" +
              (o.note ? '<p style="margin:0 0 8px;font-size:13px;color:var(--ink-soft)">Note: ' + esc(o.note) + "</p>" : "") +
              '<div class="order-card-foot">' +
                '<div><span class="fulfillment-tag">' + esc(fulfill) + '</span> &nbsp;<strong>' + esc(formatMoneyExact(o.subtotalCents)) + "</strong></div>" +
                payLink +
              "</div>" +
            "</article>"
          );
        })
        .join("");
    },
    (err) => {
      console.error("My Orders snapshot error:", err);
      listEl.innerHTML = '<p class="form-error">Could not load orders right now.</p>';
    }
  );
}

async function handleSignIn(e) {
  e.preventDefault();
  const errEl = $("#signin-error");
  errEl.hidden = true;
  const email = $("#signin-email").value.trim();
  const password = $("#signin-password").value;
  if (!email || !password) {
    errEl.textContent = "Please enter your email and password.";
    errEl.hidden = false;
    return;
  }
  const btn = $("#signin-submit-btn");
  btn.disabled = true;
  btn.textContent = "Signing in...";
  try {
    await signInWithEmailAndPassword(auth, email, password);
    $("#signin-form").reset();
  } catch (err) {
    errEl.textContent = friendlyAuthError(err);
    errEl.hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = "Sign In";
  }
}

async function handleSignUp(e) {
  e.preventDefault();
  const errEl = $("#signup-error");
  errEl.hidden = true;
  const name = $("#signup-name").value.trim();
  const email = $("#signup-email").value.trim();
  const password = $("#signup-password").value;
  if (!name) {
    errEl.textContent = "Please enter your name.";
    errEl.hidden = false;
    return;
  }
  if (!email || !password) {
    errEl.textContent = "Please enter your email and password.";
    errEl.hidden = false;
    return;
  }
  if (password.length < 6) {
    errEl.textContent = "Password must be at least 6 characters.";
    errEl.hidden = false;
    return;
  }
  const btn = $("#signup-submit-btn");
  btn.disabled = true;
  btn.textContent = "Creating account...";
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(cred.user, { displayName: name });
    currentProfile = { uid: cred.user.uid, name, email };
    await setDoc(
      doc(db, "users", cred.user.uid),
      {
        uid: cred.user.uid,
        name,
        email,
        cart: cart.map((c) => ({ id: c.id, quantity: c.quantity })),
        createdAt: serverTimestamp(),
        createdAtIso: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    $("#signup-form").reset();
    updateNavAccount();
    updateAccountModalView();
  } catch (err) {
    errEl.textContent = friendlyAuthError(err);
    errEl.hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = "Create Account";
  }
}

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  if (!user) {
    currentProfile = null;
    if (ordersUnsub) {
      ordersUnsub();
      ordersUnsub = null;
    }
    updateNavAccount();
    updateAccountModalView();
    renderCart();
    return;
  }

  try {
    const userRef = doc(db, "users", user.uid);
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const data = snap.data();
      currentProfile = data;
      // Merge any guest cart items into their account cart
      const merged = mergeCarts(cart, data.cart || []);
      cart = merged;
      saveLocalCart();
      await setDoc(
        userRef,
        {
          uid: user.uid,
          email: user.email || data.email || "",
          name: data.name || user.displayName || "",
          cart: merged,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } else {
      const name = (currentProfile && currentProfile.name) || user.displayName || (user.email ? user.email.split("@")[0] : "Customer");
      currentProfile = { uid: user.uid, name, email: user.email || "" };
      await setDoc(
        userRef,
        {
          uid: user.uid,
          name,
          email: user.email || "",
          cart: cart.map((c) => ({ id: c.id, quantity: c.quantity })),
          createdAt: serverTimestamp(),
          createdAtIso: new Date().toISOString(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  } catch (err) {
    console.warn("User profile sync warning:", err);
  }

  updateNavAccount();
  updateAccountModalView();
  renderCart();
  subscribeMyOrders(user.uid);

  if (pendingCheckout) {
    pendingCheckout = false;
    closeAccountModal();
    openCartDrawer();
  }
});

// ---------- Event Listeners ----------
function bindEvents() {
  $("#nav-cart-btn").addEventListener("click", openCartDrawer);
  $("#nav-account-btn").addEventListener("click", () => openAccountModal("signin"));
  $("#cart-close-btn").addEventListener("click", closeCartDrawer);
  $("#cart-backdrop").addEventListener("click", closeCartDrawer);
  $("#cart-browse-btn").addEventListener("click", () => {
    closeCartDrawer();
    const target = $("#candles");
    if (target) target.scrollIntoView({ behavior: "smooth" });
  });

  $("#account-close-btn").addEventListener("click", closeAccountModal);
  $("#account-modal").addEventListener("click", (e) => {
    if (e.target === $("#account-modal")) closeAccountModal();
  });

  $("#toast-cart-btn").addEventListener("click", () => {
    $("#toast").hidden = true;
    openCartDrawer();
  });

  $("#product-grid").addEventListener("click", (e) => {
    const addBtn = e.target.closest(".add-to-cart");
    const quickBtn = e.target.closest(".quick-buy");
    const card = e.target.closest(".card");
    if (!card) return;
    const id = card.getAttribute("data-id");
    if (addBtn) {
      addToCart(id, 1, false);
      const orig = addBtn.textContent;
      addBtn.textContent = "Added ✓";
      setTimeout(() => {
        if (!addBtn.disabled) addBtn.textContent = orig;
      }, 900);
    } else if (quickBtn) {
      addToCart(id, 1, true);
    }
  });

  $("#cart-items").addEventListener("click", (e) => {
    const row = e.target.closest(".cart-item");
    if (!row) return;
    const id = row.getAttribute("data-id");
    const qtyBtn = e.target.closest("[data-qty-delta]");
    if (qtyBtn) {
      updateCartQty(id, Number(qtyBtn.getAttribute("data-qty-delta")));
      return;
    }
    if (e.target.closest("[data-remove]")) {
      removeFromCart(id);
    }
  });

  document.querySelectorAll("[data-fulfillment]").forEach((btn) => {
    btn.addEventListener("click", () => {
      fulfillment = btn.getAttribute("data-fulfillment");
      document.querySelectorAll("[data-fulfillment]").forEach((b) => {
        const active = b === btn;
        b.classList.toggle("active", active);
        b.setAttribute("aria-pressed", active ? "true" : "false");
      });
    });
  });

  $("#cart-checkout-btn").addEventListener("click", handleCheckoutClick);
  $("#confirm-orders-btn").addEventListener("click", () => {
    closeCartDrawer();
    openAccountModal("signin");
  });

  document.querySelectorAll(".auth-tab").forEach((btn) => {
    btn.addEventListener("click", () => setAuthTab(btn.getAttribute("data-auth-tab")));
  });

  $("#signin-form").addEventListener("submit", handleSignIn);
  $("#signup-form").addEventListener("submit", handleSignUp);
  $("#signout-btn").addEventListener("click", async () => {
    await signOut(auth);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeAccountModal();
      closeCartDrawer();
    }
  });

  document.querySelectorAll('a[href^="#"]').forEach((a) => {
    a.addEventListener("click", (e) => {
      const id = a.getAttribute("href").slice(1);
      const target = id && document.getElementById(id);
      if (!target) return;
      e.preventDefault();
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });
}

applyConfig();
renderProducts();
renderCart();
bindEvents();
subscribeProducts();
