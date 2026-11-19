const supabaseClient = window.pieceByPCSupabase;

/* ==================================
   PASSWORD VISIBILITY
================================== */

document.getElementById("togglePassword").addEventListener("click", function () {
    const password = document.getElementById("password");
    const visible = password.type === "password";

    password.type = visible ? "text" : "password";
    this.textContent = visible ? "HIDE" : "SHOW";
});

/* ==================================
   AUTHENTICATION
================================== */

const authMessage = document.getElementById("authMessage");
const loginSubmit = document.getElementById("loginSubmit");

function showAuthMessage(message, isError = true) {
    authMessage.textContent = message;
    authMessage.style.color = isError ? "#e06b6b" : "#55b889";
}

/* Redirect users who already have an active session. */
(async function redirectIfSignedIn() {
    try {
        const { data: { user } } = await supabaseClient.auth.getUser();
        if (!user) return;

        const { data: profile } = await supabaseClient
            .from("profiles").select("role").eq("id", user.id).maybeSingle();

        window.location.replace(
            profile?.role === "admin" ? "admin.html" : "userMenu.html"
        );
    } catch (e) { /* stay on the login page */ }
})();



/* LOGIN */

document.getElementById("loginForm").addEventListener("submit", async function (event) {
    event.preventDefault();

    const email = document.getElementById("loginEmail").value.trim();
    const password = document.getElementById("password").value;

    if (!email || !password) {
        showAuthMessage("Enter your email and password.");
        return;
    }

    loginSubmit.disabled = true;
    loginSubmit.textContent = "SIGNING IN...";

    showAuthMessage("Checking your account...", false);

    /* Accept a full name OR an email. Supabase signs in by email only,
       so a name is first resolved to its email via an RPC function. */
    let loginEmail = email;

    if (!email.includes("@")) {
        const { data: found, error: lookupError } = await supabaseClient
            .rpc("get_login_email", { p_name: email });

        if (lookupError || !found) {
            showAuthMessage(
                lookupError
                    ? "Could not look up that name. Try your email instead."
                    : "Invalid login credentials."
            );
            loginSubmit.disabled = false;
            loginSubmit.innerHTML = "LOG IN &nbsp; →";
            return;
        }

        loginEmail = found;
    }

    /* Must be set BEFORE signing in so the session lands in the right storage. */
    window.pieceByPCSetRemember(
        document.getElementById("rememberMe").checked
    );

    const { data, error } = await supabaseClient.auth.signInWithPassword({
        email: loginEmail,
        password: password
    });

    if (error) {
        showAuthMessage(error.message);

        loginSubmit.disabled = false;
        loginSubmit.innerHTML = "LOG IN &nbsp; →";
        return;
    }

    localStorage.setItem(
        "pieceByPCUserName",
        data.user.user_metadata?.full_name || ""
    );

    localStorage.setItem(
        "pieceByPCUserEmail",
        data.user.email || loginEmail
    );

    showAuthMessage("Login successful. Redirecting...", false);

    /* Send admins to the admin panel, everyone else to the store. */
    const { data: profile, error: profileError } = await supabaseClient
        .from("profiles")
        .select("role")
        .eq("id", data.user.id)
        .maybeSingle();

    if (profileError) {
        console.error("Could not read profile role:", profileError);
    }

    /* Coming from the home-page cart? Go straight to checkout. */
    const wantsCheckout =
        new URLSearchParams(window.location.search).get("next") === "checkout";

    window.location.replace(
        profile?.role === "admin"
            ? "admin.html"
            : wantsCheckout ? "userMenu.html?checkout=1" : "userMenu.html"
    );
});
