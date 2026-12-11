/* RouterDash sign-in page (only shown when App Sign-In is turned on in Settings). */
(function () {
  var token = document.querySelector('meta[name="rd-token"]').content;
  var form = document.getElementById("si-form"), pw = document.getElementById("si-pw");
  var err = document.getElementById("si-err"), go = document.getElementById("si-go"), eye = document.getElementById("si-eye");

  eye.addEventListener("click", function () {
    var show = pw.type === "password";
    pw.type = show ? "text" : "password";
    eye.setAttribute("aria-pressed", show ? "true" : "false");
    eye.setAttribute("aria-label", show ? "Hide password" : "Show password");
    pw.focus();
  });
  pw.addEventListener("input", function () { err.hidden = true; form.classList.remove("bad"); });

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (!pw.value) return;
    go.disabled = true; go.textContent = "Signing In…"; err.hidden = true;
    fetch("/api/auth/login", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-RouterDash-Token": token },
      body: JSON.stringify({ password: pw.value })
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.ok) { location.replace("/"); return; }
        err.textContent = d.error || ("Couldn't sign in (HTTP " + r.status + ")."); err.hidden = false;
        form.classList.add("bad"); pw.select();
        go.disabled = false; go.textContent = "Sign In";
      });
    }).catch(function () {
      err.textContent = "RouterDash isn't answering. Check it's running, then try again."; err.hidden = false;
      go.disabled = false; go.textContent = "Sign In";
    });
  });
})();
