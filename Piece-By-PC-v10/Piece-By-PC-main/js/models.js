/* =========================================
   DOMAIN CLASSES (shared by every page)
   Product      one row of the products table
   CartItem     one line in the cart
   Cart         the shopping cart (saved in localStorage)
   OrderItem    one line of a placed order
   Order        a placed order; Order.place() talks to the database
   User         a signed-in person
   Customer     extends User
   Admin        extends User (overrides homePage / canManageProducts)
   StockMovement one line of the stock history (stock in/out, sale, ...)

   Load order: config.js -> categories.js -> models.js -> page script.
   Classes declared at the top level of a classic <script> are visible
   to the scripts that load after it.
========================================= */

class Product {
  #stock;                        // private: only changed through the rules below

  constructor(row) {
    this.id = row.id;
    this.itemCode = row.item_code ?? "";
    this.name = row.name;
    this.description = row.description ?? "";
    this.price = Number(row.price);
    this.image_url = row.image_url ?? null;
    this.is_available = row.is_available !== false;
    this.category = Categories.of(row);
    this.#stock = Math.max(0, Number(row.stock ?? 0));
  }

  get stock() { return this.#stock; }

  get inStock() { return this.is_available && this.#stock > 0; }

  /* Can one more unit be added when `quantityInCart` are already there? */
  canAddMore(quantityInCart) { return quantityInCart < this.#stock; }

  static fromRows(rows) { return (rows || []).map(row => new Product(row)); }
}


class CartItem {
  constructor({ id, name, price, quantity }) {
    this.id = String(id);
    this.name = name;
    this.price = Number(price);
    this.quantity = Number(quantity || 1);
  }

  get subtotal() { return this.price * this.quantity; }
}


class Cart {
  static KEY = "pieceByPCCart";

  #items = [];

  constructor(savedItems = []) {
    this.#items = savedItems.map(item => new CartItem(item));
  }

  /* Restores the cart saved by any page; a damaged save gives an empty cart. */
  static load() {
    try {
      const saved = JSON.parse(localStorage.getItem(Cart.KEY) || "[]");
      return new Cart(Array.isArray(saved) ? saved : []);
    } catch {
      return new Cart();
    }
  }

  save() {
    try {
      localStorage.setItem(Cart.KEY, JSON.stringify(
        this.#items.map(({ id, name, price, quantity }) =>
          ({ id, name, price, quantity }))
      ));
    } catch { /* private mode: the cart still works for this visit */ }
  }

  get items() { return [...this.#items]; }          // a copy: callers can't push into it
  get length() { return this.#items.length; }
  get isEmpty() { return this.#items.length === 0; }
  get count() { return this.#items.reduce((n, i) => n + i.quantity, 0); }
  get total() { return this.#items.reduce((n, i) => n + i.subtotal, 0); }

  /* Returns "added", "invalid" or "limit". */
  add(product) {
    if (!product || !product.name ||
        !Number.isFinite(Number(product.price)) || Number(product.price) < 0) {
      return "invalid";
    }

    const id = String(product.id ?? product.name);
    const existing = this.#items.find(i => i.id === id);
    const stock = product instanceof Product ? product.stock : Infinity;

    if (existing && existing.quantity >= stock) return "limit";

    if (existing) existing.quantity += 1;
    else this.#items.push(new CartItem({ id, name: product.name, price: product.price, quantity: 1 }));

    this.save();
    return "added";
  }

  /* Line `index` gets one more (up to `stock`). Returns false if refused. */
  increase(index, stock = Infinity) {
    const item = this.#items[index];
    if (!item || item.quantity >= stock) return false;
    item.quantity += 1;
    this.save();
    return true;
  }

  /* Line `index` gets one less; at zero the line disappears. */
  decrease(index) {
    const item = this.#items[index];
    if (!item) return;
    item.quantity -= 1;
    if (item.quantity <= 0) this.#items.splice(index, 1);
    this.save();
  }

  removeAt(indexes) {
    this.#items = this.#items.filter((_, i) => !indexes.includes(i));
    this.save();
  }

  clear() {
    this.#items = [];
    this.save();
  }

  /* Compare with the live product rows. Removes unavailable lines, lowers
     quantities, refreshes names and prices. Returns a list of messages
     (empty when nothing changed). */
  reconcile(liveRows) {
    const problems = [];
    let priceChanged = false;

    this.#items = this.#items.filter(item => {
      const p = (liveRows || []).find(x => String(x.id) === item.id);

      if (!p || !p.is_available || Number(p.stock) <= 0) {
        problems.push(`${item.name} is no longer available and was removed.`);
        return false;
      }
      if (item.quantity > Number(p.stock)) {
        problems.push(`${item.name}: only ${p.stock} left, quantity lowered.`);
        item.quantity = Number(p.stock);
      }
      if (item.price !== Number(p.price)) {
        item.price = Number(p.price);
        priceChanged = true;
      }
      item.name = p.name;
      return true;
    });

    if (priceChanged) problems.push("Some prices have changed. Totals were updated.");
    this.save();
    return problems;
  }

  /* Only ids and quantities go to the server; prices are never trusted. */
  toOrderPayload() {
    return this.#items.map(i => ({ id: i.id, quantity: i.quantity }));
  }
}


class OrderItem {
  constructor(row) {
    this.product_name = row.product_name;
    this.unit_price = Number(row.unit_price);
    this.quantity = Number(row.quantity || 1);
    this.subtotal = Number(row.subtotal ?? this.unit_price * this.quantity);
  }
}


class Order {
  constructor(row, itemRows = []) {
    this.id = row.id;
    this.total_amount = Number(row.total_amount || 0);
    this.status = row.status || "Pending";
    this.created_at = row.created_at;
    this.shipping_address = row.shipping_address || null;
    this.estimated_arrival = row.estimated_arrival || null;
    this.items = itemRows.map(r => new OrderItem(r));
  }

  get number() { return "PPC-" + this.id; }

  /* The database prices the order, checks and reduces stock, and saves the
     order and its items in one step (supabase/01_place_order.sql). */
  static async place(client, cart, address) {
    const { data, error } = await client.rpc("place_order", {
      p_items: cart.toOrderPayload(),
      p_address: address
    });
    if (error) throw error;
    return new Order(data.order, data.items);
  }

  /* Every order of one customer, newest first, with its items. */
  static async historyFor(client, userId) {
    const { data: orders, error } = await client
      .from("orders")
      .select("id, total_amount, status, created_at, shipping_address, estimated_arrival")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });
    if (error) throw error;
    if (!orders || orders.length === 0) return [];

    const { data: items, error: itemsError } = await client
      .from("order_items")
      .select("order_id, product_name, unit_price, quantity, subtotal")
      .in("order_id", orders.map(o => o.id));
    if (itemsError) throw itemsError;

    return orders.map(o => new Order(
      o, (items || []).filter(i => String(i.order_id) === String(o.id))
    ));
  }
}


class User {
  #id;
  #role;

  constructor({ id, email, full_name, role, address, displayName }) {
    this.#id = id;
    this.#role = role || "customer";
    this.email = email || "";
    this.fullName = full_name || "";
    this.address = address || null;
    this.displayName = displayName || full_name || (email || "").split("@")[0] || "Customer";
  }

  get id() { return this.#id; }
  get role() { return this.#role; }

  /* Overridden by subclasses (polymorphism). */
  get homePage() { return "userMenu.html"; }
  get canManageProducts() { return false; }
  describe() { return `Customer: ${this.displayName}`; }

  /* Builds the right subclass for a role. */
  static create(fields) {
    return fields.role === "admin" ? new Admin(fields) : new Customer(fields);
  }

  /* The signed-in user (null if nobody is signed in). */
  static async current(client) {
    const { data: { user }, error } = await client.auth.getUser();
    if (error || !user) return null;

    const { data: profile } = await client
      .from("profiles")
      .select("full_name, email, role, address")
      .eq("id", user.id)
      .maybeSingle();

    const meta = user.user_metadata || {};
    return User.create({
      id: user.id,
      email: profile?.email || user.email,
      full_name: profile?.full_name?.trim() || meta.full_name || meta.name || "",
      role: profile?.role,
      address: profile?.address
    });
  }
}


class StockMovement {
  static LABELS = {
    initial: "Opening stock",
    stock_in: "Stock in",
    stock_out: "Stock out",
    sale: "Sale",
    adjustment: "Correction"
  };

  constructor(row) {
    this.id = row.id;
    this.productId = row.product_id;
    this.itemCode = row.item_code || "";
    this.productName = row.product_name || "";
    this.type = row.movement_type;
    this.change = Number(row.quantity_change);
    this.before = Number(row.stock_before);
    this.after = Number(row.stock_after);
    this.reason = row.reason || "";
    this.reference = row.reference || "";
    this.createdBy = row.created_by || null;
    this.createdAt = row.created_at;
  }

  get label() { return StockMovement.LABELS[this.type] || this.type; }
  get isIncrease() { return this.change > 0; }
  get changeText() { return (this.change > 0 ? "+" : "") + this.change; }

  static fromRows(rows) { return (rows || []).map(row => new StockMovement(row)); }

  /* Stock In / Stock Out / Correction. The database checks the rules
     (never below zero, reason needed for a correction), changes the stock
     and writes the history row in one transaction.
     type: "stock_in" | "stock_out" | "adjustment" */
  static async record(client, productId, type, quantity, reason) {
    const { data, error } = await client.rpc("record_stock_movement", {
      p_product_id: String(productId),
      p_type: type,
      p_quantity: quantity,
      p_reason: reason || null
    });
    if (error) throw error;
    return data;
  }

  /* Newest first. Only admins can read the history (row-level security). */
  static async recent(client, limit = 500) {
    const { data, error } = await client
      .from("stock_movements")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) throw error;
    return StockMovement.fromRows(data);
  }
}


class Customer extends User {}


class Admin extends User {
  get homePage() { return "admin.html"; }
  get canManageProducts() { return true; }
  describe() { return `Admin: ${this.displayName}`; }
}
