/* =========================================
   SHARED THEME (night / light)
   Load in <head>, before the stylesheet paints.
   - Theme lives on <html data-theme="dark|light">
   - Saved in localStorage under "pieceByPCTheme"
   - Works with #themeToggle (optional #themeIcon / #themeText)
   Everything is inside an IIFE: no globals leak.
========================================= */
(function () {
  "use strict";

  var KEY = "pieceByPCTheme";
  var root = document.documentElement;

  // Older pages saved "night"; anything that isn't "light" is dark.
  function normalize(value) {
    return value === "light" ? "light" : "dark";
  }

  function readSaved() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }

  function save(theme) {
    try { localStorage.setItem(KEY, theme); } catch (e) {}
  }

  function syncButton(theme) {
    var button = document.getElementById("themeToggle");
    if (!button) return;

    var isLight = theme === "light";
    var glyph = isLight ? "\u263E" : "\u263C";
    var label = isLight ? "NIGHT MODE" : "LIGHT MODE";

    var icon = document.getElementById("themeIcon");
    var text = document.getElementById("themeText");

    if (icon && text) {
      icon.textContent = glyph;
      text.textContent = label;
    } else {
      button.innerHTML = glyph + " &nbsp; " + label;
    }

    button.setAttribute("aria-pressed", String(isLight));
    button.setAttribute(
      "aria-label",
      isLight ? "Switch to night mode" : "Switch to light mode"
    );

    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", isLight ? "#ffffff" : "#080808");
  }

  function apply(theme) {
    theme = normalize(theme);
    root.setAttribute("data-theme", theme);
    syncButton(theme);
    save(theme);
  }

  // Apply immediately (in <head>) to avoid a flash of the wrong theme.
  root.setAttribute("data-theme", normalize(readSaved()));

  document.addEventListener("DOMContentLoaded", function () {
    apply(root.getAttribute("data-theme"));

    var button = document.getElementById("themeToggle");
    if (!button) return;

    button.addEventListener("click", function () {
      apply(root.getAttribute("data-theme") === "light" ? "dark" : "light");
    });
  });
})();
