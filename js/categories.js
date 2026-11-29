/* =========================================
   PART CATEGORIES (shared by home, shop and admin)
   class Categories only has static members: it is a namespace for
   the category list. The list must match the check constraint in
   supabase/03_categories.sql.
========================================= */
class Categories {
  static #LIST = [
    "CPU", "Motherboard", "GPU", "RAM", "Storage", "Monitor",
    "Power Supply", "Case", "Cooling", "Peripherals", "Other"
  ];

  /* Item-code prefixes (must match supabase/04_stock_movements.sql). */
  static #PREFIX = {
    "CPU": "CPU", "Motherboard": "MOB", "GPU": "GPU", "RAM": "RAM",
    "Storage": "STO", "Monitor": "MON", "Power Supply": "PSU",
    "Case": "CAS", "Cooling": "COL", "Peripherals": "PER", "Other": "OTH"
  };

  static get list() { return [...Categories.#LIST]; }

  static prefixOf(name) { return Categories.#PREFIX[name] || "OTH"; }

  /* The next free item code for a category, e.g. "CPU-0004".
     `existingCodes` is every item code already in use. */
  static suggestCode(name, existingCodes) {
    const prefix = Categories.prefixOf(name);
    let highest = 0;
    (existingCodes || []).forEach(code => {
      const match = new RegExp("^" + prefix + "-(\\d+)$").exec(String(code || "").toUpperCase());
      if (match) highest = Math.max(highest, Number(match[1]));
    });
    return prefix + "-" + String(highest + 1).padStart(4, "0");
  }

  static includes(name) { return Categories.#LIST.includes(name); }

  /* The category of a product (or product-like row); unknown -> "Other". */
  static of(product) {
    return Categories.#LIST.includes(product && product.category)
      ? product.category
      : "Other";
  }

  static #esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
    })[c]);
  }

  /* Draws the filter chips: "All" plus every category that has products.
     onSelect(name) is called with "All" or a category name. */
  static renderChips(container, products, active, onSelect) {
    const counts = {};
    products.forEach(p => {
      const c = Categories.of(p);
      counts[c] = (counts[c] || 0) + 1;
    });

    const names = ["All"].concat(Categories.#LIST.filter(c => counts[c]));
    const chosen = names.includes(active) ? active : "All";
    const esc = Categories.#esc;

    container.innerHTML = names.map(name => `
      <button type="button" class="cat-chip${name === chosen ? " active" : ""}"
              data-cat="${esc(name)}" aria-pressed="${name === chosen}">
        ${esc(name)} <span>${name === "All" ? products.length : counts[name]}</span>
      </button>`).join("");

    container.onclick = event => {
      const chip = event.target.closest(".cat-chip");
      if (chip) onSelect(chip.dataset.cat);
    };
  }
}
