/* RouterDash sign-in page (only shown once an account exists in Settings -> Sign-In).
   Username + password; an authenticator code when an Admin signs in from outside the home network; and for demo
   accounts, a first-come-first-served queue that opens the dashboard by itself when it's the visitor's turn. */
(function () {
  var token = document.querySelector('meta[name="rd-token"]').content;
  var $ = function (id) { return document.getElementById(id); };
  var form = $("si-form"), user = $("si-user"), pw = $("si-pw"), code = $("si-code"), codebox = $("si-codebox");
  var err = $("si-err"), go = $("si-go"), eye = $("si-eye"), queue = $("si-queue"), lede = $("si-lede");
  var LABEL = "Sign In", poll = null, tick = null, waitLeft = 0;

  function post(url, body) {
    return fetch(url, {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-RouterDash-Token": token },
      body: JSON.stringify(body || {})
    });
  }
  function say(msg) { err.textContent = msg; err.hidden = !msg; }
  function busy(on) { go.disabled = on; go.firstChild.nodeValue = on ? "Signing In…" : LABEL; }
  function mmss(s) { s = Math.max(0, Math.round(s)); var m = Math.floor(s / 60); return m + ":" + String(s % 60).padStart(2, "0"); }

  eye.addEventListener("click", function () {
    var show = pw.type === "password";
    pw.type = show ? "text" : "password";
    eye.setAttribute("aria-pressed", show ? "true" : "false");
    eye.setAttribute("aria-label", show ? "Hide password" : "Show password");
    pw.focus();
  });
  [user, pw, code].forEach(function (el) { el.addEventListener("input", function () { say(""); }); });

  // ---- the demo queue ----
  function render(st) {
    $("si-qnum").textContent = st.position || 1;
    waitLeft = st.wait || 0;
    $("si-qwait").textContent = mmss(waitLeft);
  }
  function showQueue(st) {
    form.hidden = true; queue.hidden = false;
    lede.textContent = "You're in line for the live demo.";
    render(st);
    clearInterval(poll); clearInterval(tick);
    poll = setInterval(check, 2000);
    tick = setInterval(function () { waitLeft -= 1; $("si-qwait").textContent = mmss(waitLeft); }, 1000);
  }
  function backToForm(msg) {
    clearInterval(poll); clearInterval(tick);
    queue.hidden = true; form.hidden = false;
    lede.textContent = "Sign in to RouterDash to see your home network.";
    say(msg || "");
  }
  // every new sign-in opens Overview, whatever page this browser last showed
  function home() { try { localStorage.removeItem("rd-tab"); } catch (_) {} location.replace("/"); }
  function check() {
    fetch("/api/demo/queue", { credentials: "same-origin" }).then(function (r) { return r.json(); }).then(function (st) {
      if (st.state === "active") { home(); return; }
      if (st.state === "queued") { render(st); return; }
      backToForm(st.state === "cooldown" ? st.text : "");
    }).catch(function () {});
  }
  $("si-cancel").addEventListener("click", function () {
    post("/api/auth/logout").finally(function () { backToForm("You left the queue."); });
  });

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (!user.value || !pw.value) return;
    busy(true); say("");
    post("/api/auth/login", { username: user.value.trim(), password: pw.value, code: codebox.hidden ? "" : code.value })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) {
          busy(false);
          if (r.ok && d.need_code) { codebox.hidden = false; code.value = ""; code.focus(); return; }
          if (r.ok && d.role === "demo" && d.demo && d.demo.state === "queued") { showQueue(d.demo); return; }
          if (r.ok) { home(); return; }
          say(d.error || ("Couldn't sign in (HTTP " + r.status + ")."));
          if (!codebox.hidden) code.select(); else pw.select();
        });
      })
      .catch(function () { busy(false); say("RouterDash isn't answering. Check it's running, then try again."); });
  });

  // back on this page with a demo session: still in line, or the turn is over
  fetch("/api/demo/queue", { credentials: "same-origin" }).then(function (r) { return r.json(); }).then(function (st) {
    if (st.state === "queued") showQueue(st);
    else if (st.state === "active") home();
    else if (st.state === "cooldown") say(st.text);
  }).catch(function () {});
})();
