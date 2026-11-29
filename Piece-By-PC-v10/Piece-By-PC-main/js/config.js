/* =========================================
   SHARED SUPABASE CLIENT
   Load AFTER the supabase-js CDN script and BEFORE any page script.
   Exposes only one global: window.pieceByPCSupabase
========================================= */
(function () {
  "use strict";

  var SUPABASE_URL = "https://keahdsumaiztwikoviuk.supabase.co";
  var SUPABASE_PUBLISHABLE_KEY = "sb_publishable_Lo1_wTNKOaaj_T5MAy8JFA_eLb6CIKt";

  /* REMEMBER ME
     Checked   -> session kept in localStorage (survives closing the browser).
     Unchecked -> session kept in sessionStorage (ends when the tab closes).
     The choice is stored under "pieceByPCRemember" ("0" = don't remember). */
  var REMEMBER_KEY = "pieceByPCRemember";

  function shouldRemember() {
    try { return localStorage.getItem(REMEMBER_KEY) !== "0"; }
    catch (e) { return true; }
  }

  window.pieceByPCSetRemember = function (remember) {
    try { localStorage.setItem(REMEMBER_KEY, remember ? "1" : "0"); }
    catch (e) {}
  };

  var authStorage = {
    getItem: function (key) {
      try {
        var v = sessionStorage.getItem(key);
        return v !== null ? v : localStorage.getItem(key);
      } catch (e) { return null; }
    },
    setItem: function (key, value) {
      try {
        var keep = shouldRemember();
        (keep ? localStorage : sessionStorage).setItem(key, value);
        (keep ? sessionStorage : localStorage).removeItem(key);
      } catch (e) {}
    },
    removeItem: function (key) {
      try { sessionStorage.removeItem(key); } catch (e) {}
      try { localStorage.removeItem(key); } catch (e) {}
    }
  };

  if (!window.pieceByPCSupabase) {
    window.pieceByPCSupabase = window.supabase.createClient(
      SUPABASE_URL,
      SUPABASE_PUBLISHABLE_KEY,
      { auth: { storage: authStorage } }
    );
  }
})();
