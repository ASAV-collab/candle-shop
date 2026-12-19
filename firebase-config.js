/* =====================================================================
   GLOWCANDLE – FIREBASE & SHARED HELPERS
   ===================================================================== */

export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyDqqFm8Zg_rGJJmviQ2z0d68nuIesSBN38",
  authDomain: "glowcandle-shop-live.firebaseapp.com",
  projectId: "glowcandle-shop-live",
  storageBucket: "glowcandle-shop-live.firebasestorage.app",
  messagingSenderId: "387171902605",
  appId: "1:387171902605:web:51ab7fe6c6211f9f7beec4",
};

// Live Stripe Payment Link for multi-item cart orders (custom amount)
export const MULTI_ITEM_STRIPE_URL = "https://buy.stripe.com/14A28q5gA606b8T85beME04";

export const ORDER_STATUSES = [
  "Pending Payment",
  "Paid",
  "Making",
  "Ready / Shipped",
  "Completed",
];

// Starter catalog (overlaid with live Firestore products/{id} updates)
export const DEFAULT_PRODUCTS = [
  {
    id: "amber-vanilla",
    name: "Amber & Vanilla",
    scentNotes: "Warm Vanilla • Golden Amber • Sandalwood",
    sizeBurnTime: "8 oz soy jar • ~45 hr burn",
    priceCents: 1800,
    price: "$18",
    image: "images/amber-vanilla.svg",
    badge: "Bestseller",
    stripeUrl: "https://buy.stripe.com/8x23cu38s88eb8T4SZeME00",
    stock: 15,
    active: true,
    sortOrder: 1,
  },
  {
    id: "cedar-smoke",
    name: "Cedar Smoke",
    scentNotes: "Cedarwood • Smoked Wood • Soft Leather",
    sizeBurnTime: "8 oz soy jar • ~45 hr burn",
    priceCents: 1800,
    price: "$18",
    image: "images/cedar-smoke.svg",
    badge: "",
    stripeUrl: "https://buy.stripe.com/eVq9AS5gA4W2gtd3OVeME01",
    stock: 15,
    active: true,
    sortOrder: 2,
  },
  {
    id: "spiced-chai",
    name: "Spiced Chai",
    scentNotes: "Cinnamon • Cardamom • Black Tea • Clove",
    sizeBurnTime: "8 oz soy jar • ~45 hr burn",
    priceCents: 2000,
    price: "$20",
    image: "images/spiced-chai.svg",
    badge: "New",
    stripeUrl: "https://buy.stripe.com/9B6eVc24o4W2el51GNeME02",
    stock: 15,
    active: true,
    sortOrder: 3,
  },
  {
    id: "lavender-mist",
    name: "Lavender Mist",
    scentNotes: "Lavender • Soft Sage • Clean Linen",
    sizeBurnTime: "8 oz soy jar • ~45 hr burn",
    priceCents: 1800,
    price: "$18",
    image: "images/lavender-mist.svg",
    badge: "",
    stripeUrl: "https://buy.stripe.com/7sY14m6kE3RYfp9717eME03",
    stock: 15,
    active: true,
    sortOrder: 4,
  },
];

export function esc(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[c]);
}

export function parsePriceCents(val) {
  if (typeof val === "number" && Number.isFinite(val)) {
    return Math.round(val);
  }
  const cleaned = String(val || "").replace(/[^0-9.]/g, "");
  const num = parseFloat(cleaned);
  return Number.isFinite(num) ? Math.round(num * 100) : 0;
}

export function formatMoney(cents) {
  const n = (Number(cents) || 0) / 100;
  return n % 1 === 0 ? "$" + n.toFixed(0) : "$" + n.toFixed(2);
}

export function formatMoneyExact(cents) {
  const n = (Number(cents) || 0) / 100;
  return "$" + n.toFixed(2);
}

// ---------- Candle sizes (Small / Medium / Large) ----------
// Medium (8 oz) is the base price stored on each product (priceCents).
// Small and Large default to base - $4 and base + $6 unless the product
// document sets optional sizePricesCents.{small,large} overrides.
export const SIZES = [
  { key: "small", label: "Small", oz: 4, burnHours: 25, deltaCents: -400 },
  { key: "medium", label: "Medium", oz: 8, burnHours: 45, deltaCents: 0 },
  { key: "large", label: "Large", oz: 12, burnHours: 65, deltaCents: 600 },
];
export const DEFAULT_SIZE = "medium";

export function normalizeSizeKey(key) {
  const k = String(key || "").toLowerCase().trim();
  return SIZES.some((s) => s.key === k) ? k : DEFAULT_SIZE;
}

export function getSize(key) {
  const k = normalizeSizeKey(key);
  return SIZES.find((s) => s.key === k);
}

export function sizeLabel(key) {
  const s = getSize(key);
  return s.label + " \u00b7 " + s.oz + " oz";
}

export function sizeBurnText(key) {
  const s = getSize(key);
  return s.oz + " oz soy jar \u2022 ~" + s.burnHours + " hr burn";
}

export function basePriceCents(p) {
  if (!p) return 0;
  if (typeof p.priceCents === "number") return p.priceCents;
  return parsePriceCents(p.price);
}

export function sizePriceCents(p, key) {
  const s = getSize(key);
  const base = basePriceCents(p);
  const overrides = (p && p.sizePricesCents) || {};
  const ov = overrides[s.key];
  if (s.key !== "medium" && typeof ov === "number" && Number.isFinite(ov) && ov > 0) {
    return Math.round(ov);
  }
  if (s.key === "medium") return base;
  return Math.max(100, base + s.deltaCents);
}

export function cartLineKey(productId, sizeKey) {
  return String(productId) + "__" + normalizeSizeKey(sizeKey);
}

export function isValidStripeUrl(url) {
  if (!url || typeof url !== "string") return false;
  const u = url.trim();
  if (!/^https:\/\//i.test(u)) return false;
  return !/REPLACE|YOUR[-_ ]?LINK|EXAMPLE|PLACEHOLDER|\[|\]/i.test(u);
}

export function buildStripeCheckoutUrl(order) {
  // Use a candle's own Payment Link only for a single Medium (8 oz) line whose
  // unit price still matches that link's price. Small / Large sizes, changed
  // prices, and multi-line carts go to the custom-amount multi-item link.
  const items = Array.isArray(order.items) ? order.items : [];
  let isSingleType = false;
  if (items.length === 1 && isValidStripeUrl(items[0].stripeUrl)) {
    const it = items[0];
    const sizeKey = normalizeSizeKey(it.sizeKey || (it.sizeOz === 4 ? "small" : it.sizeOz === 12 ? "large" : "medium"));
    const unit = typeof it.unitPriceCents === "number" ? it.unitPriceCents : it.priceCents;
    const def = DEFAULT_PRODUCTS.find((p) => String(p.id) === String(it.id));
    // Starter candles: their Payment Link price is the original Medium price.
    // Manager-added candles: their Payment Link matches the saved Medium price.
    const linkPriceOk = def ? unit === def.priceCents : true;
    isSingleType = sizeKey === "medium" && linkPriceOk;
  }
  const baseUrl = isSingleType ? items[0].stripeUrl.trim() : MULTI_ITEM_STRIPE_URL;
  const singleQty = isSingleType ? (items[0].quantity || 1) : 1;
  try {
    const u = new URL(baseUrl);
    if (order.customerEmail) u.searchParams.set("prefilled_email", order.customerEmail);
    if (order.orderNumber) u.searchParams.set("client_reference_id", order.orderNumber);
    return { url: u.toString(), isMultiItem: !isSingleType, singleQty };
  } catch {
    return { url: baseUrl, isMultiItem: !isSingleType, singleQty };
  }
}

export function statusClass(status) {
  const s = String(status || "").toLowerCase();
  if (s.includes("pending")) return "status-pending";
  if (s === "paid") return "status-paid";
  if (s === "making") return "status-making";
  if (s.includes("ready") || s.includes("shipped")) return "status-ready";
  if (s === "completed") return "status-completed";
  return "status-pending";
}

export function formatDate(ts) {
  if (!ts) return "Just now";
  let d = null;
  if (typeof ts === "string") d = new Date(ts);
  else if (typeof ts.toDate === "function") d = ts.toDate();
  else if (ts.seconds) d = new Date(ts.seconds * 1000);
  if (!d || Number.isNaN(d.getTime())) return "Just now";
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function friendlyAuthError(err) {
  const code = (err && err.code) || "";
  if (code.includes("email-already-in-use")) return "An account with that email already exists. Try signing in instead.";
  if (code.includes("invalid-email")) return "Please enter a valid email address.";
  if (code.includes("weak-password")) return "Password must be at least 6 characters.";
  if (code.includes("invalid-credential") || code.includes("wrong-password") || code.includes("user-not-found")) {
    return "Incorrect email or password. Please try again.";
  }
  if (code.includes("too-many-requests")) return "Too many attempts. Please wait a minute and try again.";
  if (code.includes("network-request-failed")) return "Network error. Please check your connection and try again.";
  return (err && err.message) || "Something went wrong. Please try again.";
}
