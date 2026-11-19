const supabaseClient = window.pieceByPCSupabase;

/* =========================================
   GLOBAL STATE
========================================= */

let cart = [];

try {
  const savedCart = JSON.parse(
    localStorage.getItem("pieceByPCCart") || "[]"
  );

  cart = Array.isArray(savedCart) ? savedCart : [];
} catch {
  cart = [];
}

let allProducts = [];
let activeCategory = "All";
let currentUser = null;
let currentProfile = null;

/* Estimated delivery window, in days after the order date. */
const ESTIMATED_ARRIVAL_DAYS = 5;


/* =========================================
   HELPERS
========================================= */

function formatPrice(amount) {
  return Number(amount || 0).toLocaleString("en-PH", {
    minimumFractionDigits:2,
    maximumFractionDigits:2
  });
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&":"&amp;",
    "<":"&lt;",
    ">":"&gt;",
    '"':"&quot;",
    "'":"&#039;"
  })[character]);
}

function saveCart() {
  localStorage.setItem("pieceByPCCart", JSON.stringify(cart));
}

function getCartCount() {
  return cart.reduce(
    (sum, item) => sum + Number(item.quantity || 1),
    0
  );
}

function getCartTotal() {
  return cart.reduce(
    (sum, item) =>
      sum + Number(item.price || 0) * Number(item.quantity || 1),
    0
  );
}


/* =========================================
   DELIVERY ADDRESS
========================================= */

const ADDRESS_FIELDS = {
  recipient_name: "addrName",
  contact_number: "addrPhone",
  street:         "addrStreet",
  barangay:       "addrBarangay",
  city:           "addrCity",
  province:       "addrProvince",
  postal_code:    "addrPostal"
};

function readAddressForm() {
  const address = {};
  let valid = true;

  Object.entries(ADDRESS_FIELDS).forEach(([key, id]) => {
    const input = document.getElementById(id);
    const value = input.value.trim();

    address[key] = value;
    input.classList.toggle("invalid", !value);

    if (!value) valid = false;
  });

  return valid ? address : null;
}

async function prefillAddressForm() {
  // Don't overwrite anything the customer has already typed.
  const alreadyFilled = Object.values(ADDRESS_FIELDS).some(
    id => document.getElementById(id).value.trim()
  );

  if (alreadyFilled) return;

  let saved = null;

  // Separate query so checkout still works if profiles.address doesn't exist yet.
  if (currentUser) {
    const { data, error } = await supabaseClient
      .from("profiles")
      .select("address")
      .eq("id", currentUser.id)
      .maybeSingle();

    if (!error) saved = data?.address || null;
  }

  Object.entries(ADDRESS_FIELDS).forEach(([key, id]) => {
    document.getElementById(id).value = saved?.[key] || "";
  });

  const nameInput = document.getElementById(ADDRESS_FIELDS.recipient_name);
  if (!nameInput.value && currentProfile?.displayName) {
    nameInput.value = currentProfile.displayName;
  }
}

function getEstimatedArrival() {
  const date = new Date();
  date.setDate(date.getDate() + ESTIMATED_ARRIVAL_DAYS);

  // Local YYYY-MM-DD (toISOString would shift the day in UTC).
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");

  return `${y}-${m}-${d}`;
}


/* =========================================
   RECEIPT
   showReceipt(order, items)
   order: { id, total_amount, created_at, status, shipping_address, estimated_arrival }
   items: [{ product_name, unit_price, quantity, subtotal }]
========================================= */

function formatLongDate(value, withTime) {
  if (!value) return "—";

  // Date-only strings (YYYY-MM-DD) are parsed as local time to avoid a day shift.
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(value + "T00:00:00")
    : new Date(value);

  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleString("en-PH", withTime
    ? { dateStyle: "long", timeStyle: "short" }
    : { dateStyle: "long" });
}

function formatAddress(address) {
  if (!address) return "Not provided";

  return [
    address.street,
    address.barangay,
    address.city,
    address.province,
    address.postal_code
  ].filter(Boolean).join(", ") || "Not provided";
}

function showReceipt(order, items) {
  const address = order.shipping_address || null;
  const buyerName =
    address?.recipient_name ||
    currentProfile?.displayName ||
    "Customer";

  const lines = (items || []).map(item => `
    <div class="receipt-line">
      <div>
        ${escapeHTML(item.product_name)}
        <small>${Number(item.quantity || 1)} × ₱${formatPrice(item.unit_price)}</small>
      </div>
      <strong>₱${formatPrice(item.subtotal)}</strong>
    </div>
  `).join("");

  const overlay = document.createElement("div");
  overlay.className = "receipt-overlay";

  overlay.innerHTML = `
    <div class="receipt-box" role="dialog" aria-modal="true" aria-label="Receipt">
      <div class="receipt-head">
        <h2>Piece by PC.</h2>
        <p>OFFICIAL RECEIPT</p>
      </div>

      <div class="receipt-meta">
        <div><span>Order no.</span><span>${escapeHTML("PPC-" + order.id)}</span></div>
        <div><span>Buyer</span><span>${escapeHTML(buyerName)}</span></div>
        <div><span>Contact</span><span>${escapeHTML(address?.contact_number || "Not provided")}</span></div>
        <div><span>Address</span><span>${escapeHTML(formatAddress(address))}</span></div>
        <div><span>Date purchased</span><span>${escapeHTML(formatLongDate(order.created_at, true))}</span></div>
        <div><span>Estimated arrival</span><span>${escapeHTML(formatLongDate(order.estimated_arrival, false))}</span></div>
        <div><span>Status</span><span>${escapeHTML(order.status || "Pending")}</span></div>
      </div>

      <div class="receipt-items">
        ${lines || "<p>No product details available.</p>"}
      </div>

      <div class="receipt-total">
        <span>TOTAL</span>
        <span>₱${formatPrice(order.total_amount)}</span>
      </div>

      <div class="receipt-actions">
        <button type="button" id="receiptClose">CLOSE</button>
        <button type="button" class="primary" id="receiptPrint">PRINT / SAVE PDF</button>
      </div>
    </div>
  `;

  function close() {
    document.removeEventListener("keydown", onKey, true);
    overlay.remove();
  }

  function onKey(event) {
    if (event.key === "Escape") close();
  }

  overlay.addEventListener("mousedown", event => {
    if (event.target === overlay) close();
  });
  overlay.querySelector("#receiptClose").addEventListener("click", close);
  overlay.querySelector("#receiptPrint").addEventListener("click", () => window.print());
  document.addEventListener("keydown", onKey, true);

  document.body.appendChild(overlay);
}


/* =========================================
   CART
========================================= */

function updateCart() {
  const count = getCartCount();

  document.getElementById("cartCount").textContent =
    count + (count === 1 ? " item" : " items");

  document.getElementById("cartTotal").textContent =
    formatPrice(getCartTotal());

  saveCart();
}

function addToCart(product) {
  if (
    !product ||
    !product.name ||
    !Number.isFinite(Number(product.price)) ||
    Number(product.price) < 0
  ) {
    window.pieceDialog.alert({
      title: "Invalid product.",
      message: "This product can't be added to your cart."
    });
    return;
  }

  const productId = String(product.id ?? product.name);

  const existingProduct = cart.find(
    item => String(item.id) === productId
  );

  const stockLimit = allProducts.find(
    p => String(p.id) === productId
  )?.stock;

  if (
    existingProduct &&
    stockLimit != null &&
    Number(existingProduct.quantity || 1) >= Number(stockLimit)
  ) {
    window.pieceDialog.alert({
      title: "Stock limit reached.",
      message: "You already have all available units of this product in your cart."
    });
    return;
  }

  if (existingProduct) {
    existingProduct.quantity =
      Number(existingProduct.quantity || 1) + 1;
  } else {
    cart.push({
      id:productId,
      name:product.name,
      price:Number(product.price),
      quantity:1
    });
  }

  updateCart();
}


/* =========================================
   LOAD PRODUCTS FROM SUPABASE
========================================= */

async function loadProducts() {
  const productGrid = document.getElementById("productGrid");

  productGrid.innerHTML =
    '<div class="product-message">Loading products...</div>';

  try {
    const { data, error } = await supabaseClient
      .from("products")
      .select("id, name, description, price, image_url, stock, is_available, category")
      .eq("is_available", true)
      .order("id", { ascending:true });

    if (error) {
      throw error;
    }

    allProducts = data || [];

    if (allProducts.length === 0) {
      productGrid.innerHTML = `
        <div class="product-message">
          No available products found.
        </div>
      `;
      return;
    }

    applyFilters();

  } catch (error) {
    console.error("Product loading error:", error);

    productGrid.innerHTML = `
      <div class="product-message">
        Unable to load products from Supabase.<br>
        Please check your products table, column names, and SELECT permissions.
        <br>
        <button class="retry-btn" id="retryProducts">
          TRY AGAIN
        </button>
      </div>
    `;

    document.getElementById("retryProducts")
      ?.addEventListener("click", loadProducts);
  }
}


/* =========================================
   DISPLAY PRODUCT CARDS
========================================= */

function renderProducts(products) {
  const productGrid = document.getElementById("productGrid");

  if (!products.length) {
    productGrid.innerHTML = `
      <div class="product-message">
        No products matched your search.
      </div>
    `;
    return;
  }

  productGrid.innerHTML = products.map(product => {
    const stock = Number(product.stock ?? 0);
    const hasStock = stock > 0;
    const imageURL = product.image_url || "";

    return `
      <article class="product-card">

        <div class="product-image-wrap">
          ${
            imageURL
              ? `
                <img
                  src="${escapeHTML(imageURL)}"
                  alt="${escapeHTML(product.name)}"
                  loading="lazy"
                  onerror="this.style.display='none';this.nextElementSibling.style.display='block';"
                >
                <div class="product-placeholder" style="display:none;">
                  Image unavailable
                </div>
              `
              : `
                <div class="product-placeholder">
                  No product image
                </div>
              `
          }
        </div>

        <div class="product-category">${escapeHTML(window.pbpcCategoryOf(product))}</div>

        <h3>${escapeHTML(product.name)}</h3>

        <p class="product-description">
          ${escapeHTML(product.description || "No description available.")}
        </p>

        <div class="product-price">
          ₱${formatPrice(product.price)}
        </div>

        <div class="product-stock">
          ${hasStock ? "In stock: " + stock : "Out of stock"}
        </div>

        <button
          type="button"
          class="add-product-btn"
          data-product-id="${escapeHTML(product.id)}"
          ${hasStock ? "" : "disabled"}
        >
          ${hasStock ? "ADD TO CART" : "OUT OF STOCK"}
        </button>

      </article>
    `;
  }).join("");

  productGrid.querySelectorAll(".add-product-btn").forEach(button => {
    button.addEventListener("click", () => {
      const product = allProducts.find(
        item => String(item.id) === button.dataset.productId
      );

      if (!product) {
        window.pieceDialog.alert({
          title: "Product not found.",
          message: "This product could not be found. Please refresh the page."
        });
        return;
      }

      addToCart({
        id:product.id,
        name:product.name,
        price:product.price
      });
    });
  });
}


/* =========================================
   PRODUCT SEARCH
========================================= */

const searchInput = document.getElementById("searchInput");

/* Search text and the part-type chip work together. */
function applyFilters() {
  const searchTerm = searchInput.value.toLowerCase().trim();

  // A chip that no longer has products (hidden, renamed) falls back to All.
  if (activeCategory !== "All" &&
      !allProducts.some(p => window.pbpcCategoryOf(p) === activeCategory)) {
    activeCategory = "All";
  }

  window.pbpcRenderChips(
    document.getElementById("catChips"),
    allProducts,
    activeCategory,
    name => { activeCategory = name; applyFilters(); }
  );

  const filteredProducts = allProducts.filter(product => {
    if (activeCategory !== "All" &&
        window.pbpcCategoryOf(product) !== activeCategory) {
      return false;
    }

    const name = String(product.name || "").toLowerCase();
    const id = String(product.id || "").toLowerCase();
    const description = String(product.description || "").toLowerCase();

    return (
      name.includes(searchTerm) ||
      id.includes(searchTerm) ||
      description.includes(searchTerm)
    );
  });

  renderProducts(filteredProducts);
}

searchInput.addEventListener("input", applyFilters);


/* =========================================
   CHECKOUT DISPLAY
========================================= */

const checkoutModal = document.getElementById("checkoutModal");
const checkoutList = document.getElementById("checkoutList");

function renderCheckout() {
  checkoutList.innerHTML = "";

  const placeOrderButton = document.getElementById("placeOrder");

  if (cart.length === 0) {
    checkoutList.innerHTML = `
      <div class="empty-cart">
        Your cart is empty. Add products before checking out.
      </div>
    `;

    document.getElementById("checkoutTotal").textContent = "0.00";
    placeOrderButton.disabled = true;
    return;
  }

  placeOrderButton.disabled = false;

  cart.forEach((item, index) => {
    const quantity = Number(item.quantity || 1);
    const price = Number(item.price || 0);
    const subtotal = price * quantity;

    const row = document.createElement("div");
    row.className = "checkout-item";

    row.innerHTML = `
      <input
        type="checkbox"
        class="remove-checkbox"
        value="${index}"
        aria-label="Select ${escapeHTML(item.name)} for removal"
      >

      <div>
        <div class="checkout-product-name">
          ${escapeHTML(item.name)}
        </div>

        <div class="checkout-product-details">
          ₱${formatPrice(price)} each
        </div>

        <div class="quantity-controls">
          <button type="button" class="quantity-minus" data-index="${index}">−</button>
          <span>${quantity}</span>
          <button type="button" class="quantity-plus" data-index="${index}">+</button>
        </div>
      </div>

      <div class="checkout-item-total">
        ₱${formatPrice(subtotal)}
      </div>
    `;

    checkoutList.appendChild(row);
  });

  document.getElementById("checkoutTotal").textContent =
    formatPrice(getCartTotal());
}


/* =========================================
   OPEN AND CLOSE CHECKOUT
========================================= */

document.getElementById("checkoutBtn").addEventListener("click", () => {
  renderCheckout();
  prefillAddressForm();
  checkoutModal.classList.add("show");
});

document.getElementById("closeCheckout").addEventListener("click", () => {
  checkoutModal.classList.remove("show");
});

checkoutModal.addEventListener("click", event => {
  if (event.target === checkoutModal) {
    checkoutModal.classList.remove("show");
  }
});


/* =========================================
   REMOVE SELECTED CART ITEMS
========================================= */

document.getElementById("removeSelected").addEventListener("click", async () => {
  const selected = Array.from(
    document.querySelectorAll(".remove-checkbox:checked")
  ).map(input => Number(input.value));

  if (selected.length === 0) {
    await window.pieceDialog.alert({
      title: "Nothing selected.",
      message: "Please select the products you want to remove."
    });
    return;
  }

  const removeConfirmed = await window.pieceDialog.confirm({
    title: "Remove products.",
    message: "Are you sure you want to remove the selected products?",
    confirmText: "REMOVE",
    cancelText: "CANCEL"
  });

  if (!removeConfirmed) {
    return;
  }

  cart = cart.filter((item, index) => !selected.includes(index));

  updateCart();
  renderCheckout();
});


/* =========================================
   CHANGE PRODUCT QUANTITY
========================================= */

checkoutList.addEventListener("click", event => {
  const minusButton = event.target.closest(".quantity-minus");
  const plusButton = event.target.closest(".quantity-plus");

  if (!minusButton && !plusButton) return;

  const index = Number(
    (minusButton || plusButton).dataset.index
  );

  if (!cart[index]) return;

  if (minusButton) {
    cart[index].quantity =
      Number(cart[index].quantity || 1) - 1;

    if (cart[index].quantity <= 0) {
      cart.splice(index, 1);
    }
  } else {
    const stockLimit = allProducts.find(
      p => String(p.id) === String(cart[index].id)
    )?.stock;

    if (stockLimit != null && Number(cart[index].quantity || 1) >= Number(stockLimit)) {
      return;
    }

    cart[index].quantity =
      Number(cart[index].quantity || 1) + 1;
  }

  updateCart();
  renderCheckout();
});


/* =========================================
   PLACE ORDER
========================================= */


document.getElementById("placeOrder").addEventListener("click", async () => {
  if (cart.length === 0) {
    await window.pieceDialog.alert({
      title: "Your cart is empty.",
      message: "Add some products before placing an order."
    });
    return;
  }

  const address = readAddressForm();

  if (!address) {
    await window.pieceDialog.alert({
      title: "Delivery address needed.",
      message: "Please complete every field in the delivery address."
    });
    return;
  }

  const orderConfirmed = await window.pieceDialog.confirm({
    title: "Place order.",
    message: "Are you sure you want to place this order?",
    confirmText: "PLACE ORDER",
    cancelText: "CANCEL"
  });

  if (!orderConfirmed) {
    return;
  }

  const button = document.getElementById("placeOrder");
  button.disabled = true;

  try {
    // Re-check the cart against live products: prices change, items get
    // hidden or sold out while sitting in a saved cart.
    const { data: live, error: liveError } = await supabaseClient
      .from("products")
      .select("id, name, price, stock, is_available")
      .in("id", cart.map(item => item.id));

    if (liveError) throw liveError;

    const problems = [];
    let priceChanged = false;

    cart = cart.filter(item => {
      const p = (live || []).find(x => String(x.id) === String(item.id));

      if (!p || !p.is_available || Number(p.stock) <= 0) {
        problems.push(`${item.name} is no longer available and was removed.`);
        return false;
      }

      if (Number(item.quantity) > Number(p.stock)) {
        problems.push(`${item.name}: only ${p.stock} left, quantity lowered.`);
        item.quantity = Number(p.stock);
      }

      if (Number(item.price) !== Number(p.price)) {
        item.price = Number(p.price);
        priceChanged = true;
      }

      item.name = p.name;
      return true;
    });

    if (priceChanged) problems.push("Some prices have changed. Totals were updated.");

    if (problems.length) {
      updateCart();
      renderCheckout();
      await window.pieceDialog.alert({
        title: "Your cart was updated.",
        message: problems.join(" ") + " Please review it and place your order again."
      });
      return;
    }

    // Get logged-in customer
    const {
      data: { user },
      error: authError
    } = await window.pieceByPCSupabase.auth.getUser();

    if (authError || !user) {
      throw new Error("Please log in first.");
    }

    // The database prices the order, checks and reduces stock, and saves the
    // order and its items in one step (see supabase/01_place_order.sql).
    // Only product ids and quantities are sent; prices are never trusted.
    const { data: placed, error: placeError } =
      await window.pieceByPCSupabase.rpc("place_order", {
        p_items: cart.map(item => ({
          id: item.id,
          quantity: Number(item.quantity || 1)
        })),
        p_address: address
      });

    if (placeError) throw placeError;

    const newOrder = placed.order;
    const receiptItems = placed.items;

    if (document.getElementById("addrSaveDefault").checked) {
      const { error: saveError } = await supabaseClient
        .from("profiles")
        .update({ address })
        .eq("id", user.id);

      if (saveError) {
        console.error("Could not save default address:", saveError);
      } else if (currentProfile) {
        currentProfile.address = address;
      }
    }

    cart = [];

    updateCart();
    checkoutModal.classList.remove("show");

    await renderOrderHistory();
    loadProducts();   // stock changed: refresh the cards

    await window.pieceDialog.alert({
      title: "Order placed.",
      message: "Your order has been placed successfully!",
      buttonText: "VIEW RECEIPT"
    });

    showReceipt(newOrder, receiptItems);

  } catch (error) {
    console.error("Order saving error:", error);
    loadProducts();   // stock or prices may have changed: refresh the cards
    await window.pieceDialog.alert({
      title: "Order failed.",
      message: "Unable to save your order: " + error.message
    });

  } finally {
    button.disabled = false;
  }
});



/* =========================================
   NAVIGATION
========================================= */

const browsePage = document.getElementById("browsePage");
const ordersPage = document.getElementById("ordersPage");
const browseNav = document.getElementById("browseNav");
const ordersNav = document.getElementById("ordersNav");

browseNav.addEventListener("click", event => {
  event.preventDefault();

  browsePage.style.display = "block";
  ordersPage.style.display = "none";

  browseNav.classList.add("active");
  ordersNav.classList.remove("active");
});

ordersNav.addEventListener("click", event => {
  event.preventDefault();

  browsePage.style.display = "none";
  ordersPage.style.display = "block";

  ordersNav.classList.add("active");
  browseNav.classList.remove("active");

  renderOrderHistory();
});


/* =========================================
   ORDER HISTORY
========================================= */

async function renderOrderHistory() {
  const orderHistoryList = document.getElementById("orderHistoryList");

  orderHistoryList.innerHTML = "<p>Loading your orders...</p>";

  try {
    // Get logged-in customer
    const {
      data: { user },
      error: authError
    } = await window.pieceByPCSupabase.auth.getUser();

    if (authError) throw authError;

    if (!user) {
      orderHistoryList.innerHTML = "<p>Please log in to view your orders.</p>";
      return;
    }

    // Fetch customer's orders from Supabase
    const { data: orders, error: ordersError } =
      await window.pieceByPCSupabase
        .from("orders")
        .select("id, total_amount, status, created_at, shipping_address, estimated_arrival")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false });

    if (ordersError) throw ordersError;

    if (!orders || orders.length === 0) {
      orderHistoryList.innerHTML = "<p>No orders available yet.</p>";
      return;
    }

    // Fetch all items belonging to these orders
    const orderIds = orders.map(order => order.id);

    const { data: orderItems, error: itemsError } =
      await window.pieceByPCSupabase
        .from("order_items")
        .select("order_id, product_name, unit_price, quantity, subtotal")
        .in("order_id", orderIds);

    if (itemsError) throw itemsError;

    orderHistoryList.innerHTML = "";

    orders.forEach(order => {
      const orderCard = document.createElement("div");
      orderCard.className = "order-card";

      const items = (orderItems || []).filter(
        item => String(item.order_id) === String(order.id)
      );

      const itemsHTML = items.map(item => `
        <div class="order-item-row">
          <span>
            ${escapeHTML(item.product_name)} × ${Number(item.quantity || 1)}
          </span>

          <strong>
            ₱${formatPrice(Number(item.subtotal || 0))}
          </strong>
        </div>
      `).join("");

      const orderDate = new Date(order.created_at).toLocaleString("en-PH");

      orderCard.innerHTML = `
        <div class="order-card-header">
          <strong>${escapeHTML("PPC-" + order.id)}</strong>
          <span class="order-date">${escapeHTML(orderDate)}</span>
        </div>

        <div class="order-status" style="margin-top:12px;">
          Status: ${escapeHTML(order.status || "Pending")}
        </div>

        <div class="order-items">
          ${itemsHTML || "<p>No product details available.</p>"}
        </div>

        <div class="order-total-row">
          <strong>Order Total</strong>
          <strong>₱${formatPrice(Number(order.total_amount || 0))}</strong>
        </div>

        <button type="button" class="view-receipt-btn">VIEW RECEIPT</button>
      `;

      orderCard.querySelector(".view-receipt-btn").addEventListener(
        "click",
        () => showReceipt(order, items)
      );

      orderHistoryList.appendChild(orderCard);
    });

  } catch (error) {
    console.error("Order history loading error:", error);
    orderHistoryList.innerHTML =
      "<p>Unable to load your orders. Please refresh the page.</p>";
  }
}


/* =========================================
   AUTHENTICATED USER
========================================= */

async function loadAuthenticatedUser() {
  const nameElement = document.getElementById("userName");
  const emailElement = document.getElementById("userEmail");
  const avatarElement = document.getElementById("userAvatar");

  nameElement.textContent = "Loading...";
  emailElement.textContent = "";
  avatarElement.textContent = "…";

  try {
    const {
      data: { user },
      error
    } = await supabaseClient.auth.getUser();

    if (error || !user) {
      console.error("Authentication error:", error);
      window.location.replace("login.html");
      return null;
    }

    currentUser = user;

    const { data: profile, error: profileError } =
      await supabaseClient
        .from("profiles")
        .select("full_name, email, role")
        .eq("id", user.id)
        .maybeSingle();

    if (profileError) {
      console.error("Profile loading error:", profileError);
    }

    const name =
      profile?.full_name?.trim() ||
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      user.email?.split("@")[0] ||
      "Customer";

    const email =
      profile?.email ||
      user.email ||
      "";

    currentProfile = { ...(profile || {}), displayName: name };

    const adminLink = document.getElementById("adminLink");
    if (adminLink && profile?.role === "admin") {
      adminLink.style.display = "flex";
    }

    nameElement.textContent = name;
    emailElement.textContent = email;
    avatarElement.textContent = name.charAt(0).toUpperCase();

    return user;

  } catch (error) {
    console.error("User loading error:", error);
    window.location.replace("login.html");
    return null;
  }
}


/* =========================================
   SIGN OUT
========================================= */

document.getElementById("signoutBtn").addEventListener("click", async () => {
  const confirmed = await window.pieceDialog.confirm({
    title: "Sign out.",
    message: "Are you sure you want to sign out?",
    confirmText: "SIGN OUT",
    cancelText: "CANCEL"
  });

  if (!confirmed) {
    return;
  }

  const { error } = await supabaseClient.auth.signOut();

  if (error) {
    console.error("Sign out error:", error);
    await window.pieceDialog.alert({
      title: "Sign out failed.",
      message: "Unable to sign out. Please try again."
    });
    return;
  }

  window.location.replace("index.html");
});


/* =========================================
   INIT
   Runs once the page loads. Without this the
   "Loading..." placeholders in userMenu.html
   are never replaced.
========================================= */

(async function init() {
  updateCart();

  // Verify the session first; redirects to login.html if missing.
  const user = await loadAuthenticatedUser();
  if (!user) return;

  await loadProducts();

  /* Arrived from the home-page cart: open checkout straight away. */
  const params = new URLSearchParams(window.location.search);
  if (params.get("checkout") === "1") {
    window.history.replaceState(null, "", window.location.pathname);
    if (cart.length) document.getElementById("checkoutBtn").click();
  }
})();
