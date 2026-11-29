/* =========================================
   RESET PASSWORD
   Supabase puts a temporary recovery session in the URL of the emailed link.
   supabase-js picks it up and fires PASSWORD_RECOVERY; only then do we show
   the form. If nothing arrives, the link is invalid or expired.
========================================= */
(function () {
  "use strict";

  const supabaseClient = window.pieceByPCSupabase;
  const form = document.getElementById("resetForm");
  const status = document.getElementById("resetStatus");
  const fallback = document.getElementById("resetFallback");
  const message = document.getElementById("authMessage");
  const submit = document.getElementById("resetSubmit");

  let ready = false;

  function show(text, isError) {
    message.textContent = text;
    message.style.color = isError ? "#e06b6b" : "#55b889";
  }

  function showForm() {
    if (ready) return;
    ready = true;
    status.textContent = "Choose a new password for your account.";
    form.hidden = false;
    fallback.hidden = true;
  }

  function showInvalid(reason) {
    if (ready) return;
    status.textContent = reason ||
      "This reset link is invalid or has expired. Request a new one to continue.";
    fallback.hidden = false;
  }

  /* Error returned by Supabase in the link itself (e.g. otp_expired). */
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const hadCode = new URLSearchParams(window.location.search).has("code");
  const urlError = hashParams.get("error_description") ||
    new URLSearchParams(window.location.search).get("error_description");

  supabaseClient.auth.onAuthStateChange(function (event) {
    if (event === "PASSWORD_RECOVERY") showForm();
  });

  if (urlError) {
    showInvalid("This reset link is invalid or has expired. Request a new one to continue.");
  } else {
    /* Give supabase-js a moment to process the link before giving up. */
    setTimeout(async function () {
      if (ready) return;
      /* A plain logged-in session is not a recovery link. */
      const isRecoveryLink =
        hashParams.get("type") === "recovery" || hadCode;
      const { data } = await supabaseClient.auth.getSession();
      if (data.session && isRecoveryLink) showForm(); else showInvalid();
    }, 2000);
  }

  /* SHOW / HIDE buttons */
  document.querySelectorAll(".show-password").forEach(function (button) {
    button.addEventListener("click", function () {
      const field = document.getElementById(button.dataset.target);
      const showing = field.type === "password";
      field.type = showing ? "text" : "password";
      button.textContent = showing ? "HIDE" : "SHOW";
    });
  });

  form.addEventListener("submit", async function (event) {
    event.preventDefault();

    const password = document.getElementById("newPassword").value;
    const confirm = document.getElementById("confirmPassword").value;

    if (password.length < 8) {
      show("Your password must be at least 8 characters long.", true);
      return;
    }
    if (password !== confirm) {
      show("Your passwords do not match.", true);
      return;
    }

    submit.disabled = true;
    submit.textContent = "UPDATING...";
    show("", false);

    const { error } = await supabaseClient.auth.updateUser({ password: password });

    if (error) {
      show(error.message, true);
      submit.disabled = false;
      submit.innerHTML = "UPDATE PASSWORD &nbsp; →";
      return;
    }

    show("Password updated. Redirecting you to log in...", false);
    form.querySelectorAll("input, button").forEach(function (el) { el.disabled = true; });

    await supabaseClient.auth.signOut();
    setTimeout(function () { window.location.replace("login.html"); }, 1800);
  });
})();
