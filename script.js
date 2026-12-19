/* =====================================================================
   CANDLE SHOP – EDIT EVERYTHING HERE (no need to touch index.html)
   ===================================================================== */

// ---------- SHOP INFO ----------
const SHOP_CONFIG = {
  shopName: "[SHOP NAME]",
  tagline: "Warm, cozy hand-poured candles for every room in your home.",
  aboutText: "Every candle is hand-poured in small batches with clean-burning soy wax.",
  pickupInfo: "Free. We'll message you when your order is ready.",
  shippingInfo: "We ship within the U.S. Orders usually go out in 2–3 business days.",
  contactEmail: "hello@yourshop.com",
  instagramHandle: "@yourshop",
};

// ---------- CANDLES ----------
// To add a candle: copy one block (from { to },), paste it below, and edit it.
// image: put your photo in the images/ folder and write its path, e.g. "images/my-candle.jpg"
// stripeUrl: paste the candle's Stripe Payment Link (starts with https://buy.stripe.com/)
// paypalUrl: paste the candle's PayPal link (e.g. https://www.paypal.com/ncp/payment/...)
// badge: small label on the photo, e.g. "Bestseller". Use "" for no badge.
const PRODUCTS = [
  {
    id: "amber-vanilla",
    name: "Amber & Vanilla",
    scentNotes: "Warm Vanilla • Golden Amber • Sandalwood",
    sizeBurnTime: "8 oz soy jar • ~45 hr burn",
    price: "$18",
    image: "images/amber-vanilla.svg",
    badge: "Bestseller",
    stripeUrl: "https://buy.stripe.com/REPLACE_WITH_AMBER_VANILLA_LINK",
    paypalUrl: "https://www.paypal.com/REPLACE_WITH_AMBER_VANILLA_LINK",
  },
  {
    id: "cedar-smoke",
    name: "Cedar Smoke",
    scentNotes: "Cedarwood • Smoked Wood • Soft Leather",
    sizeBurnTime: "8 oz soy jar • ~45 hr burn",
    price: "$18",
    image: "images/cedar-smoke.svg",
    badge: "",
    stripeUrl: "https://buy.stripe.com/REPLACE_WITH_CEDAR_SMOKE_LINK",
    paypalUrl: "https://www.paypal.com/REPLACE_WITH_CEDAR_SMOKE_LINK",
  },
  {
    id: "spiced-chai",
    name: "Spiced Chai",
    scentNotes: "Cinnamon • Cardamom • Black Tea • Clove",
    sizeBurnTime: "8 oz soy jar • ~45 hr burn",
    price: "$20",
    image: "images/spiced-chai.svg",
    badge: "New",
    stripeUrl: "https://buy.stripe.com/REPLACE_WITH_SPICED_CHAI_LINK",
    paypalUrl: "https://www.paypal.com/REPLACE_WITH_SPICED_CHAI_LINK",
  },
  {
    id: "lavender-mist",
    name: "Lavender Mist",
    scentNotes: "Lavender • Soft Sage • Clean Linen",
    sizeBurnTime: "8 oz soy jar • ~45 hr burn",
    price: "$18",
    image: "images/lavender-mist.svg",
    badge: "",
    stripeUrl: "https://buy.stripe.com/REPLACE_WITH_LAVENDER_MIST_LINK",
    paypalUrl: "https://www.paypal.com/REPLACE_WITH_LAVENDER_MIST_LINK",
  },
];

/* =====================================================================
   SITE CODE – you shouldn't need to edit below this line
   ===================================================================== */
(function () {
  "use strict";

  const $ = (sel, root) => (root || document).querySelector(sel);

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[c]);
  }

  // A link is a "placeholder" if it's empty, not https, or still has the REPLACE text.
  function isPlaceholder(url) {
    if (!url || typeof url !== "string") return true;
    const u = url.trim();
    if (!/^https:\/\//i.test(u)) return true;
    return /REPLACE|YOUR[-_ ]?LINK|EXAMPLE|PLACEHOLDER|\[|\]/i.test(u);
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

  // ---------- Product cards ----------
  function cardHTML(p) {
    const badge = p.badge ? '<span class="badge">' + esc(p.badge) + "</span>" : "";
    return (
      '<article class="card" data-id="' + esc(p.id) + '">' +
        '<div class="card-media">' +
          '<img src="' + esc(p.image) + '" alt="' + esc(p.name) + ' candle" width="600" height="600" loading="lazy" decoding="async">' +
          badge +
        "</div>" +
        '<div class="card-body">' +
          '<h3 class="card-title">' + esc(p.name) + "</h3>" +
          '<p class="card-notes">' + esc(p.scentNotes) + "</p>" +
          '<p class="card-size">' + esc(p.sizeBurnTime) + "</p>" +
          '<p class="card-price">' + esc(p.price) + "</p>" +
          '<div class="card-actions">' +
            '<a class="btn btn-primary btn-block buy-stripe" href="' + esc(p.stripeUrl || "#") + '" target="_blank" rel="noopener" aria-label="Buy ' + esc(p.name) + ' now">Buy Now</a>' +
            '<a class="btn btn-secondary btn-block buy-paypal" href="' + esc(p.paypalUrl || "#") + '" target="_blank" rel="noopener" aria-label="Pay with PayPal for ' + esc(p.name) + '">Pay with PayPal</a>' +
          "</div>" +
        "</div>" +
      "</article>"
    );
  }

  function renderProducts() {
    const grid = $("#product-grid");
    if (!grid) return;
    grid.innerHTML = PRODUCTS.map(cardHTML).join("");
  }

  // ---------- Placeholder notice modal ----------
  const modal = $("#notice-modal");
  let lastFocus = null;

  function showNotice(product, provider) {
    if (!modal) return;
    const isStripe = provider === "stripe";
    const field = isStripe ? "stripeUrl" : "paypalUrl";
    const providerName = isStripe ? "Stripe Payment Link" : "PayPal link";
    $("#notice-title").textContent = "Checkout coming soon";
    $("#notice-body").innerHTML =
      "<p><strong>" + esc(product.name) + "</strong> isn't set up for " + (isStripe ? "Buy Now" : "PayPal") + " yet.</p>" +
      "<p>Shop owner: open <code>script.js</code> and paste this candle's " + providerName +
      " into its <code>" + field + "</code> line.</p>";
    lastFocus = document.activeElement;
    modal.hidden = false;
    document.body.classList.add("modal-open");
    const btn = $(".btn", modal);
    if (btn) btn.focus();
  }

  function hideNotice() {
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    document.body.classList.remove("modal-open");
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function onGridClick(e) {
    const link = e.target.closest("a.buy-stripe, a.buy-paypal");
    if (!link) return;
    const card = link.closest(".card");
    const product = PRODUCTS.find((p) => String(p.id) === card.getAttribute("data-id"));
    if (!product) return;
    const provider = link.classList.contains("buy-stripe") ? "stripe" : "paypal";
    const url = provider === "stripe" ? product.stripeUrl : product.paypalUrl;
    if (isPlaceholder(url)) {
      e.preventDefault();
      showNotice(product, provider);
    }
    // Real links open normally in a new tab.
  }

  function setupModal() {
    if (!modal) return;
    modal.addEventListener("click", (e) => {
      if (e.target === modal || e.target.closest("[data-close]")) hideNotice();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") hideNotice();
    });
  }

  // ---------- Smooth scroll for in-page links ----------
  function setupSmoothScroll() {
    document.querySelectorAll('a[href^="#"]').forEach((a) => {
      a.addEventListener("click", (e) => {
        const id = a.getAttribute("href").slice(1);
        const target = id && document.getElementById(id);
        if (!target) return;
        e.preventDefault();
        const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
        if (history.replaceState) history.replaceState(null, "", "#" + id);
      });
    });
  }

  function init() {
    applyConfig();
    renderProducts();
    const grid = $("#product-grid");
    if (grid) grid.addEventListener("click", onGridClick);
    setupModal();
    setupSmoothScroll();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
