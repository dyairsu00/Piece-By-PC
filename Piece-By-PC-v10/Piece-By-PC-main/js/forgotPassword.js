/* =========================================
   FORGOT PASSWORD
   Sends a Supabase reset email that points to reset-password.html.
   In Supabase: Authentication -> URL Configuration, add the full URL of
   reset-password.html to "Redirect URLs".
========================================= */
(function () {
  "use strict";

  const supabaseClient = window.pieceByPCSupabase;
  const form = document.getElementById("forgotForm");
  const emailInput = document.getElementById("forgotEmail");
  const submit = document.getElementById("forgotSubmit");
  const message = document.getElementById("authMessage");
  const COOLDOWN_SECONDS = 60;

  function show(text, isError) {
    message.textContent = text;
    message.style.color = isError ? "#e06b6b" : "#55b889";
  }

  function startCooldown() {
    let left = COOLDOWN_SECONDS;
    submit.disabled = true;

    const timer = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        clearInterval(timer);
        submit.disabled = false;
        submit.innerHTML = "SEND RESET LINK &nbsp; →";
        return;
      }
      submit.textContent = "RESEND IN " + left + "s";
    }, 1000);

    submit.textContent = "RESEND IN " + left + "s";
  }

  form.addEventListener("submit", async function (event) {
    event.preventDefault();

    const email = emailInput.value.trim();

    if (!email || !email.includes("@")) {
      show("Enter the email address you signed up with.", true);
      return;
    }

    submit.disabled = true;
    submit.textContent = "SENDING...";
    show("", false);

    const redirectTo = new URL("reset-password.html", window.location.href).href;

    const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
      redirectTo: redirectTo
    });

    if (error) {
      show(error.message, true);
      submit.disabled = false;
      submit.innerHTML = "SEND RESET LINK &nbsp; →";
      return;
    }

    /* Same wording whether or not the account exists. */
    show("If an account exists for that email, a reset link is on its way. Check your inbox and spam folder.", false);
    startCooldown();
  });
})();
