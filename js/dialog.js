/* =========================================
   IN-PAGE DIALOG (replaces alert / confirm)
   window.pieceDialog.confirm({ title, message, confirmText, cancelText }) -> Promise<boolean>
   window.pieceDialog.alert({ title, message, buttonText })               -> Promise<void>
========================================= */
(function () {
  "use strict";

  function open(opts, withCancel) {
    return new Promise(function (resolve) {
      var previousFocus = document.activeElement;

      var overlay = document.createElement("div");
      overlay.className = "pbpc-dialog-overlay show";

      var box = document.createElement("div");
      box.className = "pbpc-dialog";
      box.setAttribute("role", "dialog");
      box.setAttribute("aria-modal", "true");

      var title = document.createElement("h2");
      title.textContent = opts.title || "";

      var message = document.createElement("p");
      message.textContent = opts.message || "";

      var actions = document.createElement("div");
      actions.className = "pbpc-dialog-actions";

      var okBtn = document.createElement("button");
      okBtn.type = "button";
      okBtn.className = "primary";
      okBtn.textContent = opts.confirmText || opts.buttonText || "OK";

      if (withCancel) {
        var cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.textContent = opts.cancelText || "CANCEL";
        cancelBtn.addEventListener("click", function () { close(false); });
        actions.appendChild(cancelBtn);
      }

      actions.appendChild(okBtn);
      box.appendChild(title);
      box.appendChild(message);
      box.appendChild(actions);
      overlay.appendChild(box);
      document.body.appendChild(overlay);

      function close(result) {
        document.removeEventListener("keydown", onKey, true);
        overlay.remove();
        if (previousFocus && previousFocus.focus) previousFocus.focus();
        resolve(result);
      }

      function onKey(event) {
        if (event.key === "Escape") {
          event.preventDefault();
          close(false);
        }
      }

      okBtn.addEventListener("click", function () { close(true); });
      overlay.addEventListener("mousedown", function (event) {
        if (event.target === overlay) close(false);
      });
      document.addEventListener("keydown", onKey, true);
      okBtn.focus();
    });
  }

  window.pieceDialog = {
    confirm: function (opts) { return open(opts || {}, true); },
    alert: function (opts) { return open(opts || {}, false).then(function () {}); }
  };
})();
