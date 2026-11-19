/* =========================================
   ADMIN PANEL
   Uses the shared Supabase client (js/config.js)
   and the shared theme (js/theme.js).
========================================= */
(function () {
  "use strict";

  const supabaseClient = window.pieceByPCSupabase;

  const STATUSES = ["Pending", "Processing", "Completed", "Cancelled"];
  const LOW_STOCK = 5;

  const state = {
    products: [],
    orders: [],
    items: [],
    profiles: [],
    editingProductId: null
  };

  const $ = id => document.getElementById(id);

  /* =========================================
     HELPERS
  ========================================= */

  function formatPrice(amount) {
    return Number(amount || 0).toLocaleString("en-PH", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
    })[c]);
  }

  function formatDate(value) {
    return new Date(value).toLocaleString("en-PH", {
      dateStyle: "medium", timeStyle: "short"
    });
  }

  function orderNumber(order) { return "PPC-" + order.id; }

  function statusBadge(status) {
    const s = status || "Pending";
    const cls = s === "Completed" ? "ok" : s === "Cancelled" ? "bad" : "warn";
    return `<span class="badge ${cls}">${escapeHTML(s.toUpperCase())}</span>`;
  }

  let toastTimer;
  function toast(message, isError) {
    const el = $("toast");
    el.textContent = message;
    el.classList.toggle("error", !!isError);
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 3000);
  }

  function customerOf(userId) {
    return state.profiles.find(p => p.id === userId) || null;
  }

  function customerLabel(userId) {
    const p = customerOf(userId);
    return p ? (p.full_name || p.email || "Unknown") : "Unknown";
  }

  // Cancelled orders never count toward revenue or sales stats.
  function countedOrders() {
    return state.orders.filter(o => o.status !== "Cancelled");
  }

  /* =========================================
     ACCESS GUARD (admins only)
  ========================================= */

  async function requireAdmin() {
    const { data: { user }, error } = await supabaseClient.auth.getUser();

    if (error || !user) {
      window.location.replace("login.html");
      return null;
    }

    const { data: profile, error: profileError } = await supabaseClient
      .from("profiles")
      .select("full_name, email, role")
      .eq("id", user.id)
      .single();

    if (profileError || !profile || profile.role !== "admin") {
      window.location.replace("userMenu.html");
      return null;
    }

    $("userName").textContent = profile.full_name || "Admin";
    $("userEmail").textContent = profile.email || user.email || "";
    $("userAvatar").textContent =
      (profile.full_name || profile.email || "A").trim().charAt(0).toUpperCase();

    return user;
  }

  /* =========================================
     LOAD DATA
  ========================================= */

  async function loadAll() {
    const [products, orders, items, profiles] = await Promise.all([
      supabaseClient.from("products").select("*").order("id", { ascending: true }),
      supabaseClient.from("orders").select("*").order("created_at", { ascending: false }),
      supabaseClient.from("order_items").select("*"),
      supabaseClient.from("profiles").select("id, full_name, email, role")
    ]);

    const failed = [products, orders, items, profiles].find(r => r.error);
    if (failed) throw failed.error;

    state.products = products.data || [];
    state.orders = orders.data || [];
    state.items = items.data || [];
    state.profiles = profiles.data || [];

    renderAll();
  }

  function renderAll() {
    renderDashboard();
    renderProducts();
    renderOrders();
    renderCustomers();
  }

  /* =========================================
     NAVIGATION
  ========================================= */

  document.querySelectorAll(".nav-link[data-page]").forEach(link => {
    link.addEventListener("click", event => {
      event.preventDefault();
      const page = link.dataset.page;

      document.querySelectorAll(".nav-link").forEach(l =>
        l.classList.toggle("active", l === link));
      document.querySelectorAll(".page-section").forEach(s =>
        s.classList.toggle("active", s.id === "page-" + page));
    });
  });

  document.querySelectorAll("[data-close]").forEach(btn =>
    btn.addEventListener("click", () => closeModal(btn.dataset.close)));

  document.querySelectorAll(".checkout-modal").forEach(modal =>
    modal.addEventListener("click", e => {
      if (e.target === modal) closeModal(modal.id);
    }));

  document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      document.querySelectorAll(".checkout-modal.show")
        .forEach(m => closeModal(m.id));
    }
  });

  function openModal(id) { $(id).classList.add("show"); }
  function closeModal(id) { $(id).classList.remove("show"); }

  /* =========================================
     DASHBOARD
  ========================================= */

  function renderDashboard() {
    const counted = countedOrders();
    const revenue = counted.reduce((s, o) => s + Number(o.total_amount || 0), 0);
    const pending = state.orders.filter(o => (o.status || "Pending") === "Pending").length;
    const customers = state.profiles.filter(p => p.role !== "admin").length;
    const lowStock = state.products.filter(p => Number(p.stock) <= LOW_STOCK);

    $("statGrid").innerHTML = `
      <div class="stat-card">
        <div class="stat-label">TOTAL REVENUE</div>
        <div class="stat-value">₱${formatPrice(revenue)}</div>
        <div class="stat-note">Excludes cancelled orders</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">TOTAL ORDERS</div>
        <div class="stat-value">${state.orders.length}</div>
        <div class="stat-note">${pending} pending</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">CUSTOMERS</div>
        <div class="stat-value">${customers}</div>
        <div class="stat-note">Registered accounts</div>
      </div>
      <div class="stat-card ${lowStock.length ? "warn" : ""}">
        <div class="stat-label">LOW STOCK</div>
        <div class="stat-value">${lowStock.length}</div>
        <div class="stat-note">${LOW_STOCK} units or fewer</div>
      </div>`;

    renderSalesChart(counted);
    renderTopProducts();
    renderRecentOrders();
    renderLowStock(lowStock);
  }

  function renderSalesChart(counted) {
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      days.push({ date: d, total: 0 });
    }

    counted.forEach(order => {
      const created = new Date(order.created_at);
      created.setHours(0, 0, 0, 0);
      const day = days.find(d => d.date.getTime() === created.getTime());
      if (day) day.total += Number(order.total_amount || 0);
    });

    const max = Math.max(...days.map(d => d.total), 1);
    const hasSales = days.some(d => d.total > 0);

    $("salesChart").innerHTML = days.map(d => `
      <div class="bar-col" title="₱${formatPrice(d.total)}">
        <div class="bar-value">${d.total > 0 ? "₱" + Math.round(d.total).toLocaleString("en-PH") : ""}</div>
        <div class="bar" style="height:${Math.round((d.total / max) * 120)}px"></div>
        <div class="bar-label">${d.date.toLocaleDateString("en-PH", { weekday: "short" })}</div>
      </div>`).join("") +
      (hasSales ? "" : '<div class="table-empty" style="position:absolute;left:0;right:0;text-align:center;">No sales in the last 7 days.</div>');
  }

  function renderTopProducts() {
    const validIds = new Set(countedOrders().map(o => String(o.id)));
    const totals = {};

    state.items.forEach(item => {
      if (!validIds.has(String(item.order_id))) return;
      totals[item.product_name] =
        (totals[item.product_name] || 0) + Number(item.quantity || 0);
    });

    const top = Object.entries(totals).sort((a, b) => b[1] - a[1]).slice(0, 5);

    $("topProducts").innerHTML = top.length
      ? top.map(([name, qty]) => `
          <div class="mini-row"><span>${escapeHTML(name)}</span><strong>${qty} sold</strong></div>`).join("")
      : '<div class="table-empty">No sales yet.</div>';
  }

  function renderRecentOrders() {
    const recent = state.orders.slice(0, 5);

    $("recentOrders").innerHTML = recent.length
      ? recent.map(o => `
          <div class="mini-row">
            <span>${escapeHTML(orderNumber(o))} · <span class="muted">${escapeHTML(customerLabel(o.user_id))}</span></span>
            <span>${statusBadge(o.status)} &nbsp; <strong>₱${formatPrice(o.total_amount)}</strong></span>
          </div>`).join("")
      : '<div class="table-empty">No orders yet.</div>';
  }

  function renderLowStock(list) {
    $("lowStock").innerHTML = list.length
      ? list.map(p => `
          <div class="mini-row">
            <span>${escapeHTML(p.name)}</span>
            <span class="badge ${Number(p.stock) === 0 ? "bad" : "warn"}">
              ${Number(p.stock) === 0 ? "OUT OF STOCK" : p.stock + " LEFT"}
            </span>
          </div>`).join("")
      : '<div class="table-empty">All products are well stocked.</div>';
  }

  /* =========================================
     PRODUCTS
  ========================================= */

  function renderProducts() {
    const q = $("productSearch").value.trim().toLowerCase();
    const filter = $("productFilter").value;
    const categoryFilter = $("categoryFilter").value;

    const list = state.products.filter(p => {
      const matches = !q ||
        String(p.name || "").toLowerCase().includes(q) ||
        String(p.id).toLowerCase().includes(q);

      const passes =
        filter === "all" ||
        (filter === "available" && p.is_available) ||
        (filter === "hidden" && !p.is_available) ||
        (filter === "low" && Number(p.stock) <= LOW_STOCK);

      const inCategory =
        categoryFilter === "all" || window.pbpcCategoryOf(p) === categoryFilter;

      return matches && passes && inCategory;
    });

    $("productRows").innerHTML = list.length
      ? list.map(p => {
          const stock = Number(p.stock || 0);
          const stockCls = stock === 0 ? "bad" : stock <= LOW_STOCK ? "warn" : "";
          return `
          <tr>
            <td>
              <div class="cell-product">
                <div class="thumb">${p.image_url
                  ? `<img src="${escapeHTML(p.image_url)}" alt="" loading="lazy">`
                  : "N/A"}</div>
                <div>
                  <strong>${escapeHTML(p.name)}</strong>
                  <small>Item #${escapeHTML(p.id)} · ${escapeHTML(window.pbpcCategoryOf(p))}</small>
                </div>
              </div>
            </td>
            <td class="num">₱${formatPrice(p.price)}</td>
            <td class="num">${stockCls
              ? `<span class="badge ${stockCls}">${stock}</span>` : stock}</td>
            <td>
              <label class="switch">
                <input type="checkbox" data-toggle-product="${escapeHTML(p.id)}"
                  ${p.is_available ? "checked" : ""}>
                <span class="switch-track"></span>
              </label>
            </td>
            <td>
              <div class="actions">
                <button class="btn ghost small" data-edit-product="${escapeHTML(p.id)}">EDIT</button>
                <button class="btn danger small" data-delete-product="${escapeHTML(p.id)}">DELETE</button>
              </div>
            </td>
          </tr>`;
        }).join("")
      : '<tr><td colspan="5" class="table-empty">No products found.</td></tr>';
  }

  $("productSearch").addEventListener("input", renderProducts);
  $("productFilter").addEventListener("change", renderProducts);
  $("categoryFilter").addEventListener("change", renderProducts);

  // Fill both category drop-downs from the shared list.
  window.PBPC_CATEGORIES.forEach(name => {
    $("categoryFilter").add(new Option(name, name));
    $("pCategory").add(new Option(name, name));
  });

  function findProduct(id) {
    return state.products.find(p => String(p.id) === String(id));
  }

  function openProductForm(product) {
    state.editingProductId = product ? product.id : null;

    $("productModalTitle").textContent = product ? "Edit Product." : "Add Product.";
    $("pName").value = product?.name || "";
    $("pCategory").value = product ? window.pbpcCategoryOf(product) : "";
    $("pDescription").value = product?.description || "";
    $("pPrice").value = product?.price ?? "";
    $("pStock").value = product?.stock ?? "";
    $("pImage").value = product?.image_url || "";
    $("pAvailable").checked = product ? !!product.is_available : true;
    $("productMessage").textContent = "";

    openModal("productModal");
    $("pName").focus();
  }

  $("addProductBtn").addEventListener("click", () => openProductForm(null));

  $("productForm").addEventListener("submit", async event => {
    event.preventDefault();

    const payload = {
      name: $("pName").value.trim(),
      category: $("pCategory").value,
      description: $("pDescription").value.trim(),
      price: Number($("pPrice").value),
      stock: parseInt($("pStock").value, 10),
      image_url: $("pImage").value.trim() || null,
      is_available: $("pAvailable").checked
    };

    const message = $("productMessage");

    if (!payload.name) { message.textContent = "Product name is required."; return; }
    if (!window.PBPC_CATEGORIES.includes(payload.category)) {
      message.textContent = "Choose a category."; return;
    }
    if (!Number.isFinite(payload.price) || payload.price < 0) {
      message.textContent = "Enter a valid price."; return;
    }
    if (!Number.isInteger(payload.stock) || payload.stock < 0) {
      message.textContent = "Stock must be 0 or more."; return;
    }

    const saveBtn = $("productSave");
    saveBtn.disabled = true;
    message.textContent = "Saving...";

    const query = state.editingProductId == null
      ? supabaseClient.from("products").insert(payload).select("id")
      : supabaseClient.from("products").update(payload).eq("id", state.editingProductId).select("id");

    const { data: saved, error } = await query;
    saveBtn.disabled = false;

    if (error || !saved?.length) {
      message.textContent = error?.message || "Not allowed: nothing was saved.";
      return;
    }

    closeModal("productModal");
    toast(state.editingProductId == null ? "Product added." : "Product updated.");
    await refresh();
  });

  $("productRows").addEventListener("click", async event => {
    const edit = event.target.closest("[data-edit-product]");
    const del = event.target.closest("[data-delete-product]");

    if (edit) {
      const product = findProduct(edit.dataset.editProduct);
      if (product) openProductForm(product);
    }

    if (del) {
      const product = findProduct(del.dataset.deleteProduct);
      if (!product) return;
      if (!confirm(`Delete "${product.name}"? This cannot be undone.`)) return;

      const { data: removed, error } = await supabaseClient
        .from("products").delete().eq("id", product.id).select("id");

      if (error || !removed?.length) {
        toast("Could not delete. If it has past orders, hide it instead.", true);
        return;
      }

      toast("Product deleted.");
      await refresh();
    }
  });

  $("productRows").addEventListener("change", async event => {
    const toggle = event.target.closest("[data-toggle-product]");
    if (!toggle) return;

    const { data: changed, error } = await supabaseClient
      .from("products")
      .update({ is_available: toggle.checked })
      .eq("id", toggle.dataset.toggleProduct)
      .select("id");

    // RLS can block a write without an error; no rows back means nothing changed.
    if (error || !changed?.length) {
      toggle.checked = !toggle.checked;
      toast(error?.message || "Not allowed: nothing was changed.", true);
      return;
    }

    toast(toggle.checked ? "Product is now visible." : "Product hidden.");
    await refresh();
  });

  /* =========================================
     ORDERS
  ========================================= */

  function filteredOrders() {
    const q = $("orderSearch").value.trim().toLowerCase();
    const filter = $("orderFilter").value;

    return state.orders.filter(o => {
      const matches = !q ||
        orderNumber(o).toLowerCase().includes(q) ||
        customerLabel(o.user_id).toLowerCase().includes(q) ||
        String(customerOf(o.user_id)?.email || "").toLowerCase().includes(q);

      return matches && (filter === "all" || (o.status || "Pending") === filter);
    });
  }

  function renderOrders() {
    const list = filteredOrders();

    $("orderRows").innerHTML = list.length
      ? list.map(o => `
        <tr>
          <td><strong>${escapeHTML(orderNumber(o))}</strong></td>
          <td>${escapeHTML(customerLabel(o.user_id))}</td>
          <td>${escapeHTML(formatDate(o.created_at))}</td>
          <td class="num">₱${formatPrice(o.total_amount)}</td>
          <td>
            <select class="select" data-order-status="${escapeHTML(o.id)}">
              ${STATUSES.map(s =>
                `<option ${s === (o.status || "Pending") ? "selected" : ""}>${s}</option>`).join("")}
            </select>
          </td>
          <td>
            <div class="actions">
              <button class="btn ghost small" data-view-order="${escapeHTML(o.id)}">VIEW</button>
            </div>
          </td>
        </tr>`).join("")
      : '<tr><td colspan="6" class="table-empty">No orders found.</td></tr>';
  }

  $("orderSearch").addEventListener("input", renderOrders);
  $("orderFilter").addEventListener("change", renderOrders);

  $("orderRows").addEventListener("change", async event => {
    const select = event.target.closest("[data-order-status]");
    if (!select) return;

    const order = state.orders.find(o => String(o.id) === select.dataset.orderStatus);
    if (!order) return;

    const previous = order.status || "Pending";
    const next = select.value;

    const { data: changed, error } = await supabaseClient
      .from("orders").update({ status: next }).eq("id", order.id).select("id");

    if (error || !changed?.length) {
      select.value = previous;
      toast(error?.message || "Not allowed: nothing was changed.", true);
      return;
    }

    toast(`${orderNumber(order)} marked ${next}.`);
    await refresh();
  });

  $("orderRows").addEventListener("click", event => {
    const view = event.target.closest("[data-view-order]");
    if (!view) return;

    const order = state.orders.find(o => String(o.id) === view.dataset.viewOrder);
    if (!order) return;

    const items = state.items.filter(i => String(i.order_id) === String(order.id));
    const customer = customerOf(order.user_id);

    $("orderModalTitle").textContent = orderNumber(order) + ".";
    $("orderModalBody").innerHTML = `
      <div class="mini-row"><span class="muted">Customer</span>
        <span>${escapeHTML(customer?.full_name || "Unknown")}</span></div>
      <div class="mini-row"><span class="muted">Email</span>
        <span>${escapeHTML(customer?.email || "-")}</span></div>
      <div class="mini-row"><span class="muted">Placed</span>
        <span>${escapeHTML(formatDate(order.created_at))}</span></div>
      <div class="mini-row"><span class="muted">Status</span>
        ${statusBadge(order.status)}</div>

      <div class="order-items" style="margin-top:18px;">
        ${items.length ? items.map(i => `
          <div class="order-item-row">
            <span>${escapeHTML(i.product_name)} × ${Number(i.quantity || 1)}
              <span class="muted"> @ ₱${formatPrice(i.unit_price)}</span></span>
            <strong>₱${formatPrice(i.subtotal)}</strong>
          </div>`).join("") : "<p>No product details available.</p>"}
      </div>

      <div class="order-total-row">
        <strong>Order Total</strong>
        <strong>₱${formatPrice(order.total_amount)}</strong>
      </div>`;

    openModal("orderModal");
  });

  // CSV export of whatever the current filters show
  function csvCell(value) {
    const text = String(value ?? "");
    // Prefix risky leading characters so spreadsheets don't run them as formulas
    const safe = /^[=+\-@]/.test(text) ? "'" + text : text;
    return '"' + safe.replace(/"/g, '""') + '"';
  }

  $("exportOrdersBtn").addEventListener("click", () => {
    const rows = filteredOrders();
    if (!rows.length) { toast("No orders to export.", true); return; }

    const lines = [["Order", "Customer", "Email", "Date", "Status", "Total"]];

    rows.forEach(o => lines.push([
      orderNumber(o),
      customerLabel(o.user_id),
      customerOf(o.user_id)?.email || "",
      new Date(o.created_at).toISOString(),
      o.status || "Pending",
      Number(o.total_amount || 0).toFixed(2)
    ]));

    const csv = lines.map(r => r.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);

    const a = document.createElement("a");
    a.href = url;
    a.download = "piece-by-pc-orders-" + new Date().toISOString().slice(0, 10) + ".csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  });

  /* =========================================
     CUSTOMERS
  ========================================= */

  function renderCustomers() {
    const q = $("customerSearch").value.trim().toLowerCase();

    const list = state.profiles.filter(p =>
      !q ||
      String(p.full_name || "").toLowerCase().includes(q) ||
      String(p.email || "").toLowerCase().includes(q));

    $("customerRows").innerHTML = list.length
      ? list.map(p => {
          const mine = countedOrders().filter(o => o.user_id === p.id);
          const spent = mine.reduce((s, o) => s + Number(o.total_amount || 0), 0);
          const isAdmin = p.role === "admin";

          return `
          <tr>
            <td>
              <strong>${escapeHTML(p.full_name || "No name")}</strong>
              <div class="stat-note">${escapeHTML(p.email || "")}</div>
            </td>
            <td><span class="badge ${isAdmin ? "ok" : ""}">${isAdmin ? "ADMIN" : "CUSTOMER"}</span></td>
            <td class="num">${mine.length}</td>
            <td class="num">₱${formatPrice(spent)}</td>
            <td>
              <div class="actions">
                <button class="btn ghost small" data-role="${escapeHTML(p.id)}">
                  ${isAdmin ? "REMOVE ADMIN" : "MAKE ADMIN"}
                </button>
              </div>
            </td>
          </tr>`;
        }).join("")
      : '<tr><td colspan="5" class="table-empty">No customers found.</td></tr>';
  }

  $("customerSearch").addEventListener("input", renderCustomers);

  $("customerRows").addEventListener("click", async event => {
    const btn = event.target.closest("[data-role]");
    if (!btn) return;

    const profile = state.profiles.find(p => p.id === btn.dataset.role);
    if (!profile) return;

    const { data: { user } } = await supabaseClient.auth.getUser();
    const makeAdmin = profile.role !== "admin";

    if (!makeAdmin && user && profile.id === user.id) {
      toast("You can't remove your own admin access.", true);
      return;
    }

    const who = profile.full_name || profile.email;
    if (!confirm(makeAdmin
      ? `Give ${who} full admin access?`
      : `Remove admin access from ${who}?`)) return;

    const { data: changed, error } = await supabaseClient
      .from("profiles")
      .update({ role: makeAdmin ? "admin" : "customer" })
      .eq("id", profile.id)
      .select("id");

    if (error || !changed?.length) {
      toast(error?.message || "Not allowed: nothing was changed.", true);
      return;
    }

    toast("Role updated.");
    await refresh();
  });

  /* =========================================
     SIGN OUT + INIT
  ========================================= */

  $("signoutBtn").addEventListener("click", async () => {
    const confirmed = await window.pieceDialog.confirm({
      title: "Sign out.",
      message: "Are you sure you want to sign out?",
      confirmText: "SIGN OUT",
      cancelText: "CANCEL"
    });
    if (!confirmed) return;

    const { error } = await supabaseClient.auth.signOut();
    if (error) { toast(error.message, true); return; }
    window.location.replace("index.html");
  });

  async function refresh() {
    try {
      await loadAll();
    } catch (error) {
      console.error("Admin data error:", error);
      toast("Unable to load data: " + error.message, true);
    }
  }

  (async function init() {
    const admin = await requireAdmin();
    if (!admin) return;
    await refresh();
  })();
})();
