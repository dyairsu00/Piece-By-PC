const supabaseClient = window.pieceByPCSupabase;

/* ==================================
   PASSWORD VISIBILITY
================================== */

document.querySelectorAll("[data-toggle]").forEach(button => {

  button.addEventListener("click", () => {

    const field = document.getElementById(
      button.dataset.toggle
    );

    const showing = field.type === "password";

    field.type = showing ? "text" : "password";

    button.textContent = showing ? "HIDE" : "SHOW";

  });

});

/* ==================================
   AUTHENTICATION
================================== */

const authMessage = document.getElementById("authMessage");
const signupSubmit = document.getElementById("signupSubmit");

function showAuthMessage(message, isError = true) {
  authMessage.textContent = message;

  authMessage.style.color = isError
    ? "#e06b6b"
    : "#55b889";
}

/* SIGN UP */

document.getElementById("signupForm").addEventListener(
  "submit",
  async event => {

    event.preventDefault();

    const name =
      document.getElementById("fullName").value.trim();

    const email =
      document.getElementById("email").value.trim();

    const password =
      document.getElementById("newPassword").value;

    const confirmPassword =
      document.getElementById("confirmPassword").value;

    const agreed =
      document.getElementById("agreeTerms").checked;

    if (!name || !email || !password || !confirmPassword) {
      showAuthMessage("Please complete all fields.");
      return;
    }

    if (password.length < 8) {
      showAuthMessage(
        "Your password must be at least 8 characters long."
      );
      return;
    }

    if (password !== confirmPassword) {
      showAuthMessage("Your passwords do not match.");
      return;
    }

    if (!agreed) {
      showAuthMessage(
        "Please agree to the Terms and Conditions and Privacy Policy."
      );
      return;
    }

    signupSubmit.disabled = true;
    signupSubmit.textContent = "CREATING ACCOUNT...";

    showAuthMessage(
      "Creating your Piece by PC account...",
      false
    );

    const { data, error } =
      await supabaseClient.auth.signUp({

        email: email,

        password: password,

        options: {
          data: {
            full_name: name
          },

          emailRedirectTo:
            new URL("login.html", window.location.href).href
        }

      });

    if (error) {

      showAuthMessage(error.message);

      signupSubmit.disabled = false;
      signupSubmit.textContent = "CREATE ACCOUNT";

      return;
    }

    localStorage.setItem(
      "pieceByPCUserName",
      name
    );

    localStorage.setItem(
      "pieceByPCUserEmail",
      email
    );

    if (data.session) {

      showAuthMessage("", false);

      await window.pieceDialog.alert({
        title: "Account created.",
        message: "Welcome to Piece by PC! Continue to your account.",
        buttonText: "CONTINUE"
      });

      window.location.replace("userMenu.html");

    } else {

      showAuthMessage("", false);

      await window.pieceDialog.alert({
        title: "Account created.",
        message: "Check your email and confirm your address before logging in.",
        buttonText: "GO TO LOGIN"
      });

      window.location.replace("login.html");

    }

  }
);

/* PAGE TRANSITION TO LOGIN */

document.getElementById("loginLink").addEventListener(
  "click",
  event => {

    event.preventDefault();

    const destination = event.currentTarget.href;

    document.body.classList.add("page-exit");

    window.setTimeout(() => {
      window.location.href = destination;
    }, 450);

  }
);
