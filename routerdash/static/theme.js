/* Runs in <head> before first paint so there is no light/dark flash.
   Saved choice ("light" / "dark") wins; otherwise follow the system and keep following it. */
(function () {
  var saved = null;
  try { saved = localStorage.getItem("rd-theme"); } catch (e) { /* private mode */ }
  var mq = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  function apply() {
    var t = saved === "light" || saved === "dark" ? saved : (mq && mq.matches ? "dark" : "light");
    document.documentElement.setAttribute("data-theme", t);
  }
  apply();
  if (mq && mq.addEventListener) mq.addEventListener("change", function () { if (saved !== "light" && saved !== "dark") apply(); });
  window.rdSetTheme = function (t) {
    saved = t;
    try { if (t) localStorage.setItem("rd-theme", t); else localStorage.removeItem("rd-theme"); } catch (e) { /* ignore */ }
    apply();
  };
})();

/* Start-up guard: if app.js can't load or start, say so on the splash instead of spinning forever. */
(function () {
  var first = null;
  function show(msg) {
    if (window.__rdStarted) return;
    var box = document.getElementById("splash-problem"), txt = document.getElementById("splash-problem-text");
    if (!box || !txt) return;
    txt.textContent = msg; box.hidden = false;
  }
  window.addEventListener("error", function (e) {
    if (window.__rdStarted) return;
    var t = e.target;
    if (t && t.tagName === "SCRIPT") first = first || "Couldn't load " + (t.src || "the page script").split("/").pop() + " - is RouterDash still running?";
    else first = first || "The page hit an error while starting: " + (e.message || "unknown error") + (e.filename ? " (" + e.filename.split("/").pop() + ":" + e.lineno + ")" : "");
    show(first);
  }, true);
  window.addEventListener("unhandledrejection", function (e) {
    if (window.__rdStarted) return;
    first = first || "The page hit an error while starting: " + ((e.reason && e.reason.message) || e.reason);
    show(first);
  });
  document.addEventListener("DOMContentLoaded", function () {
    var b = document.getElementById("splash-reload");
    if (b) b.addEventListener("click", function () { location.reload(); });
    setTimeout(function () {
      show(first || "The page script didn't start. RouterDash may have stopped while the page was loading - check it is running, then reload.");
    }, 10000);
  });
})();
