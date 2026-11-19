/* =========================================
   PART CATEGORIES (shared by home, shop and admin)
   The list must match the check constraint in
   supabase/03_categories.sql.
========================================= */
(function () {
  "use strict";

  const CATEGORIES = [
    "CPU", "Motherboard", "GPU", "RAM", "Storage", "Monitor",
    "Power Supply", "Case", "Cooling", "Peripherals", "Other"
  ];

  function categoryOf(product) {
    return CATEGORIES.includes(product && product.category)
      ? product.category
      : "Other";
  }

  function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
    })[c]);
  }

  /* Draws the filter chips: "All" plus every category that has products.
     onSelect(name) is called with "All" or a category name. */
  function renderChips(container, products, active, onSelect) {
    const counts = {};
    products.forEach(p => {
      const c = categoryOf(p);
      counts[c] = (counts[c] || 0) + 1;
    });

    const names = ["All"].concat(CATEGORIES.filter(c => counts[c]));
    const chosen = names.includes(active) ? active : "All";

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

  window.PBPC_CATEGORIES = CATEGORIES;
  window.pbpcCategoryOf = categoryOf;
  window.pbpcRenderChips = renderChips;
})();
