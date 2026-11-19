/* =========================================
   HOME PAGE
   - Signed-in users go straight to their dashboard.
   - Everyone else sees the welcome + read-only shop.
   Requires: supabase-js CDN, then js/config.js
========================================= */
(function () {
  "use strict";

  const supabaseClient = window.pieceByPCSupabase;
  const grid = document.getElementById("homeGrid");
  const search = document.getElementById("homeSearch");
  let products = [];
  let activeCategory = "All";

  /* CART: same localStorage key and item shape as userMenu.js, so the cart
     carries over untouched once the visitor logs in. */
  const CART_KEY = "pieceByPCCart";
  let cart = [];
  try {
    const saved = JSON.parse(localStorage.getItem(CART_KEY) || "[]");
    cart = Array.isArray(saved) ? saved : [];
  } catch (e) { cart = []; }

  function saveCart() {
    try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch (e) {}
  }

  function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
    })[c]);
  }

  function price(amount) {
    return Number(amount || 0).toLocaleString("en-PH", {
      minimumFractionDigits: 2, maximumFractionDigits: 2
    });
  }

  /* Already signed in? Skip the landing page. */
  async function redirectIfSignedIn() {
    try {
      const { data: { user } } = await supabaseClient.auth.getUser();
      if (!user) return;

      const { data: profile } = await supabaseClient
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();

      window.location.replace(
        profile?.role === "admin" ? "admin.html" : "userMenu.html"
      );
    } catch (error) {
      console.error("Session check failed:", error);
    }
  }

  const cartOverlay = document.getElementById("cartOverlay");
  const cartItems = document.getElementById("cartItems");
  const cartFoot = document.getElementById("cartFoot");

  function renderCart() {
    const count = cart.reduce((n, i) => n + Number(i.quantity || 1), 0);
    const total = cart.reduce(
      (n, i) => n + Number(i.price || 0) * Number(i.quantity || 1), 0);

    document.getElementById("cartBadge").textContent = count;
    document.getElementById("cartTotal").textContent = price(total);
    cartFoot.hidden = cart.length === 0;

    if (!cart.length) {
      cartItems.innerHTML = '<p class="cart-empty">Your cart is empty.</p>';
      return;
    }

    cartItems.innerHTML = cart.map(item => `
      <div class="cart-row" data-id="${esc(item.id)}">
        <div class="cart-row-info">
          <strong>${esc(item.name)}</strong>
          <small>₱${price(item.price)}</small>
        </div>
        <div class="cart-qty">
          <button type="button" data-act="dec" aria-label="Decrease quantity">−</button>
          <span>${Number(item.quantity || 1)}</span>
          <button type="button" data-act="inc" aria-label="Increase quantity">+</button>
        </div>
        <button type="button" class="cart-remove" data-act="remove"
                aria-label="Remove ${esc(item.name)}">✕</button>
      </div>`).join("");
  }

  function stockFor(id) {
    const p = products.find(x => String(x.id) === String(id));
    return p ? Number(p.stock ?? 0) : Infinity;
  }

  function addToCart(product) {
    const id = String(product.id ?? product.name);
    const existing = cart.find(i => String(i.id) === id);
    const limit = Number(product.stock ?? Infinity);

    if (existing) {
      if (Number(existing.quantity || 1) >= limit) return false;
      existing.quantity = Number(existing.quantity || 1) + 1;
    } else {
      cart.push({ id, name: product.name, price: Number(product.price), quantity: 1 });
    }
    saveCart();
    renderCart();
    return true;
  }

  cartItems.addEventListener("click", event => {
    const button = event.target.closest("button[data-act]");
    if (!button) return;

    const id = button.closest(".cart-row").dataset.id;
    const item = cart.find(i => String(i.id) === id);
    if (!item) return;

    if (button.dataset.act === "inc" &&
        Number(item.quantity || 1) < stockFor(id)) {
      item.quantity = Number(item.quantity || 1) + 1;
    } else if (button.dataset.act === "dec") {
      item.quantity = Number(item.quantity || 1) - 1;
    } else if (button.dataset.act === "remove") {
      item.quantity = 0;
    }

    cart = cart.filter(i => Number(i.quantity) > 0);
    saveCart();
    renderCart();
  });

  function openCart() {
    cartOverlay.hidden = false;
    document.getElementById("cartClose").focus();
  }
  function closeCart() { cartOverlay.hidden = true; }

  document.getElementById("cartOpen").addEventListener("click", openCart);
  document.getElementById("cartClose").addEventListener("click", closeCart);
  cartOverlay.addEventListener("click", e => {
    if (e.target === cartOverlay) closeCart();
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") closeCart();
  });

  function render(list) {
    if (!list.length) {
      grid.innerHTML = '<div class="home-message">No products found.</div>';
      return;
    }

    grid.innerHTML = list.map(p => {
      const inStock = Number(p.stock ?? 0) > 0;
      return `
        <article class="home-card">
          <div class="home-img">
            ${p.image_url
              ? `<img src="${esc(p.image_url)}" alt="${esc(p.name)}" loading="lazy"
                      onerror="this.remove()">`
              : "<span>No product image</span>"}
          </div>
          <div class="home-category">${esc(window.pbpcCategoryOf(p))}</div>
          <h3>${esc(p.name)}</h3>
          <p class="home-desc">${esc(p.description || "No description available.")}</p>
          <div class="home-price">₱${price(p.price)}</div>
          <div class="home-stock">${inStock ? "In stock" : "Out of stock"}</div>
          <button type="button" class="home-cta add-btn"
                  data-id="${esc(p.id)}" ${inStock ? "" : "disabled"}>
            ${inStock ? "ADD TO CART" : "OUT OF STOCK"}
          </button>
        </article>`;
    }).join("");
  }

  grid.addEventListener("click", event => {
    const button = event.target.closest(".add-btn");
    if (!button) return;

    const product = products.find(p => String(p.id) === button.dataset.id);
    if (!product) return;

    const added = addToCart(product);
    button.textContent = added ? "ADDED ✓" : "MAX IN CART";
    setTimeout(() => { button.textContent = "ADD TO CART"; }, 1200);
  });

  async function loadProducts() {
    grid.innerHTML = '<div class="home-message">Loading products...</div>';

    try {
      const { data, error } = await supabaseClient
        .from("products")
        .select("id, name, description, price, image_url, stock, is_available, category")
        .eq("is_available", true)
        .order("id", { ascending: true });

      if (error) throw error;

      products = data || [];
      if (!products.length) {
        grid.innerHTML = '<div class="home-message">No products available yet. Check back soon.</div>';
        return;
      }
      applyFilters();
    } catch (error) {
      console.error("Product loading error:", error);
      grid.innerHTML = `
        <div class="home-message">
          Products couldn't be loaded right now.<br>
          <button class="retry-btn" id="homeRetry" type="button">TRY AGAIN</button>
        </div>`;
      document.getElementById("homeRetry")?.addEventListener("click", loadProducts);
    }
  }

  /* Search text and the part-type chip work together. */
  function applyFilters() {
    const term = search.value.toLowerCase().trim();

    if (activeCategory !== "All" &&
        !products.some(p => window.pbpcCategoryOf(p) === activeCategory)) {
      activeCategory = "All";
    }

    window.pbpcRenderChips(
      document.getElementById("homeChips"),
      products,
      activeCategory,
      name => { activeCategory = name; applyFilters(); }
    );

    render(products.filter(p =>
      (activeCategory === "All" || window.pbpcCategoryOf(p) === activeCategory) &&
      (String(p.name || "").toLowerCase().includes(term) ||
       String(p.description || "").toLowerCase().includes(term))
    ));
  }

  search.addEventListener("input", applyFilters);

  renderCart();
  redirectIfSignedIn();
  loadProducts();
})();
