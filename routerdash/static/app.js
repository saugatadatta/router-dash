"use strict";
/* RouterDash front end. No frameworks, no external assets (strict CSP). */
const TOKEN = document.querySelector('meta[name="rd-token"]').content;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const state = { summary: null, wg: null, logs: { source: "activity", entries: [], filter: "", level: "" },
  traffic: { period: "today", data: null, view: "devices", apps: null, appsAvail: null, appsT: 0 }, fwTab: "ipv4", lastConf: null, loading: false, tab: "overview" };

// ---- icons (24px stroke) ----------------------------------------------------
const P = {
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  signout: "M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11",
  router: "M3 14h18v5H3zM7 16.5h.01M11 16.5h.01M8 10a5.6 5.6 0 0 1 8 0M5.5 7.5a9 9 0 0 1 13 0",
  globe: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9S14.5 18.4 12 21c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z",
  chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  key: "M15 7a4 4 0 1 1-3.9 4.9L4 19v2h3v-2h2v-2h2l1.1-1.1A4 4 0 0 1 15 7zM16 10h.01",
  shield: "M12 3l8 3v6c0 4.6-3.4 8.3-8 9-4.6-.7-8-4.4-8-9V6z",
  route: "M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 15V9a4 4 0 0 1 4-4h6M18 9v6a4 4 0 0 1-4 4H8",
  logs: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  refresh: "M21 12a9 9 0 0 1-15.5 6.2L3 16M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M3 21v-5h5",
  swap: "M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4",
  check: "M20 6L9 17l-5-5", x: "M18 6L6 18M6 6l12 12", alert: "M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  info: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01",
  plus: "M12 5v14M5 12h14", fwd: "M4 12h13M12 6l6 6-6 6M21 5v14", trash: "M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6",
  qr: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM20 14v.01M14 20h.01M17 17h4v4h-4",
  apps: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM17 14v6M14 17h6",
  ack: "M22 11.1V12a10 10 0 1 1-5.9-9.1M22 4L12 14l-3-3",
  power: "M18.4 6.6a9 9 0 1 1-12.8 0M12 2v10", chev: "M6 9l6 6 6-6", down: "M12 5v14M19 12l-7 7-7-7", up: "M12 19V5M5 12l7-7 7 7",
  wifi: "M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M2 9a15 15 0 0 1 20 0M12 20h.01",
  disk: "M22 12H2M5.5 5h13l3.5 7v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6zM6 16h.01M10 16h.01",
  users: "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  lock: "M5 11h14v10H5zM8 11V7a4 4 0 1 1 8 0v4", cpu: "M6 6h12v12H6zM9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4M10 10h4v4h-4z",
  clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2", download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3",
  edit: "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4",
  copy: "M9 9h11v11H9zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1",
  wand: "M15 4V2M15 16v-2M8 9h2M20 9h2M17.8 11.8L19 13M17.8 6.2L19 5M3 21l9-9M12.2 6.2L11 5",
  sparkle: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z",
  clip: "M9 3h6v4H9zM9 5H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-3M9 13h6M9 17h4",
  heart: "M3 12h4l2-4 3 8 2-4h7M12 21s-7.5-4.6-9.5-9.5M21.5 11.5C19.5 16.4 12 21 12 21M3 8.5A4.5 4.5 0 0 1 12 6a4.5 4.5 0 0 1 9 2.5",
  hourglass: "M6 2h12M6 22h12M7 2v4a5 5 0 0 0 5 5 5 5 0 0 0 5-5V2M7 22v-4a5 5 0 0 1 5-5 5 5 0 0 1 5 5v4", eye: "M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  link: "M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7",
  home: "M3 10l9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 22V12h6v10", fiber: "M2 12h4l3-8 4 16 3-8h6",
  activity: "M22 12h-4l-3 9L9 3l-3 9H2", pulse: "M3 12h4l2-5 4 10 2-5h6M3 5h18M3 19h18", play: "M7 4v16l13-8z", dns: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4", search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-5-5", stop: "M6 6h12v12H6z", pause: "M7 5h3v14H7zM14 5h3v14h-3z", unplug: "M18 6l-4 4M6 18l4-4M8 8l8 8M14 4l6 6M4 14l6 6",
  sun: "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  moon: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z",
  calendar: "M4 5h16v16H4zM4 10h16M8 3v4M16 3v4", tag: "M3 12V4h8l10 10-8 8zM7.5 7.5h.01", server: "M3 4h18v7H3zM3 13h18v7H3zM7 7.5h.01M7 16.5h.01",
  pin: "M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5", building: "M4 21V3h11v18M15 9h5v12M2 21h20M8 7h3M8 11h3M8 15h3",
  target: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4",
  zap: "M13 2L4 14h7l-1 8 9-12h-7z", hash: "M4 9h16M4 15h16M10 3L8 21M16 3l-2 18", layers: "M12 3l9 5-9 5-9-5zM3 13l9 5 9-5", reply: "M9 14L4 9l5-5M4 9h10a6 6 0 0 1 6 6v5",
  eject: "M12 5l7 8H5zM5 18h14", folder: "M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.2h8.5A1.5 1.5 0 0 1 21 8.7v9.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z",
  eyeOff: "M3 3l18 18M10.6 5.1A10.6 10.6 0 0 1 12 5c7 0 11 7 11 7a18 18 0 0 1-3.2 4M6.6 6.6C3.4 8.6 1 12 1 12s4 7 11 7a10.8 10.8 0 0 0 5.4-1.4M9.9 9.9a3 3 0 0 0 4.2 4.2", eraser: "M20 20H9M4 15l9-9 6 6-7.5 7.5H8z M9.5 9.5l5 5",
  toggleOn: "M8 6h8a6 6 0 0 1 0 12H8A6 6 0 0 1 8 6zM16 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  toggleOff: "M8 6h8a6 6 0 0 1 0 12H8A6 6 0 0 1 8 6zM8 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  chat: "M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z", cart: "M3 4h2l2.4 11h11l2-8H6.2M9 20h.01M17 20h.01",
  gamepad: "M6 8h12a4 4 0 0 1 4 4v1a4 4 0 0 1-7 2.6L14 14h-4l-1 1.6A4 4 0 0 1 2 13v-1a4 4 0 0 1 4-4zM7 10v4M5 12h4M16 11h.01M18 13h.01",
  book: "M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4zM20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z", briefcase: "M3 7h18v13H3zM8 7V4h8v3M3 13h18",
  video: "M3 6h12v12H3zM15 10l6-3v10l-6-3", film: "M4 3h16v18H4zM8 3v18M16 3v18M4 8h4M4 12h4M4 16h4M16 8h4M16 12h4M16 16h4",
  kid: "M9 7a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 21v-4a6 6 0 0 1 12 0v4M18 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM15.5 21v-3a2.5 2.5 0 0 1 5 0v3",
  chevL: "M15 6l-6 6 6 6",
  radar: "M12 3a9 9 0 1 0 9 9M12 7.5a4.5 4.5 0 1 0 4.5 4.5M12 12l7-7M12 12h.01",
  gauge: "M4.9 18a9 9 0 1 1 14.2 0M12 13l4-5M12 13h.01M7 13h.01M17 13h.01M12 7.5h.01",
  music: "M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  headphones: "M4 15v-3a8 8 0 0 1 16 0v3M4 15h3v6H5a1 1 0 0 1-1-1zM20 15h-3v6h2a1 1 0 0 0 1-1z",
  bulb: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z",
};
const ico = (name, cls = "") => `<span class="ico ${cls}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${P[name] || P.info}"/></svg></span>`;
const fillIcons = (root = document) => $$("[data-icon]", root).forEach((el) => { el.innerHTML = ico(el.dataset.icon).replace(/^<span class="ico ">|<\/span>$/g, ""); });

const TABS = [
  { id: "overview", label: "Overview", icon: "grid", sub: "Both routers at a glance", group: "Monitor" },
  { id: "netmap", label: "Network Map", icon: "radar", sub: "Every device on both routers: distance from Wi-Fi signal, moving dots are live traffic", group: "Monitor" },
  { id: "jio", label: "Jio Gateway", icon: "fiber", sub: "Main gateway · ISP fibre connection", group: "Monitor" },
  { id: "tplink", label: "TP-Link Router", icon: "router", sub: "Home router behind the Jio Gateway", group: "Monitor" },
  { id: "traffic", label: "Traffic", icon: "chart", sub: "Usage history from both routers", group: "Monitor" },
  { id: "dns", label: "SecureDNS", icon: "dns", sub: "AdGuard Home on your own servers - live query log, statistics and protection", group: "Monitor" },
  { id: "activity", label: "Activity", icon: "activity", sub: "New devices, who came and went, and network changes - both routers", group: "Monitor" },
  { id: "security", label: "Security", icon: "lock", sub: "What other networks can reach, Wi-Fi, firmware and admin access - both routers", group: "Monitor" },
  { id: "speedtest", label: "Speed Test", icon: "zap", sub: "Internet speed over time, from scheduled tests", group: "Monitor" },
  { id: "internet", label: "Internet Config", icon: "globe", sub: "TP-Link Router internet settings: IPv4, IPv6, Secure DNS and WAN MAC address", group: "Manage" },
  { id: "firewall", label: "Gateway Firewall", icon: "shield", sub: "Jio Gateway firewall rules and custom services", group: "Manage" },
  { id: "routing", label: "Home Network", icon: "route", sub: "TP-Link Router: routing, port forwarding and fixed addresses (192.168.0.0/24 · home network)", group: "Manage" },
  { id: "routing-jio", label: "Gateway Network", icon: "route", sub: "Jio Gateway: routing, port forwarding and fixed addresses (192.168.29.0/24 · main gateway)", group: "Manage" },
  { id: "wireguard", label: "WireGuard Server", icon: "key", sub: "Remote-access devices and live sessions on the TP-Link Router", group: "Manage" },
  { id: "vpn", label: "VPN Merge", icon: "link", sub: "Multi-VPN clients on the TP-Link Router: profiles and which devices use them", group: "Manage" },
  { id: "parental", label: "Parental Controls", icon: "kid", sub: "TP-Link Router HomeShield: profiles, content filters, bedtime and website lists", group: "Manage" },
  { id: "storage", label: "Storage", icon: "disk", sub: "The TP-Link Router's USB disk: sharing, media server, Time Machine, health scans and logs", group: "Manage" },
  { id: "diag", label: "Diagnostics", icon: "pulse", sub: "Ping, traceroute and route tables, run on the routers themselves - nothing is changed", group: "System" },
  { id: "logs", label: "Logs", icon: "logs", sub: "RouterDash activity, the TP-Link system log and firmware history", group: "System" },
  { id: "settings", label: "Settings", icon: "gear", sub: "Router addresses, logins and passwords", group: "System" },
];

// ---- helpers -----------------------------------------------------------------
const wgOnline = (n) => n ? `${n} Online` : "Zero Online";
const wgValue = (n) => tileValue(n ? String(n) : "Zero", "Online");
// Overview WireGuard: one bar segment per device (lit when connected), then a row each with its tunnel address
function wgPeers(peers, connected) {
  if (!peers.length) return `<div class="wgp-none muted small">No devices yet</div>`;
  const on = (p) => connected.some((c) => c.user === p.name);
  return `<div class="bandbar wgp-bar" role="img" aria-label="${connected.length} of ${peers.length} devices connected">${peers.map((p) =>
      `<i class="seg${on(p) ? " on" : ""}" data-peer="${esc(p.name)}"></i>`).join("")}</div>
    <ul class="wgp-list">${peers.map((p) => `<li class="${on(p) ? "on" : ""}" data-peer="${esc(p.name)}"><i></i><b>${esc(p.name)}</b>
      <span class="mono">${esc((p.address || "").split(",")[0].replace(/\/32$/, ""))}</span><span class="wgp-st">${on(p) ? "online" : "offline"}</span></li>`).join("")}</ul>`;
}
/* App Sign-In: when the server says this browser isn't signed in (signed out elsewhere, the password changed, or the
   7 days ran out), go to the sign-in page instead of showing errors. */
{ const f = window.fetch.bind(window);
  window.fetch = async (...a) => { const r = await f(...a); if (r.status === 401 && r.headers.get("X-RouterDash-Auth") === "required") location.replace("/login"); return r; }; }
async function api(path, body) {
  const opts = body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json", "X-RouterDash-Token": TOKEN }, body: JSON.stringify(body) };
  const r = await fetch(path, opts);
  const data = await r.json().catch(() => ({}));
  if (r.status === 423 && data.paused) {          // collection is stopped: show it once, don't toast every poll
    if (!state.collect?.paused) { state.collect = { ...(state.collect || {}), paused: true }; loadCollect(); }
    const e = new Error(data.error); e.paused = true; throw e;
  }
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}
/* A modal dialog puts everything else under its blurred backdrop, so while one is open the notice
   is moved inside it (same layer as the dialog); it moves back to the page when the dialog closes. */
function toast(msg, isError = false) {
  if (isError && state.collect?.paused && /RouterDash is stopped/.test(msg)) return;   // the red banner already says it
  const t = $("#toast");
  const host = $$("dialog[open]").pop() || document.body;
  if (t.parentElement !== host) host.appendChild(t);
  t.textContent = msg; t.className = "toast" + (isError ? " error" : ""); t.hidden = false;
  t.style.animation = "none"; void t.offsetWidth; t.style.animation = "";   // replay the entrance
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), isError ? 7000 : 3200);
}
$$("dialog").forEach((d) => d.addEventListener("close", () => { const t = $("#toast"); if (d.contains(t)) document.body.appendChild(t); }));
async function busy(btn, fn) {
  if (btn) { btn.disabled = true; btn.classList.add("spin"); }
  try { return await fn(); } catch (e) { toast(e.message, true); } finally { if (btn) { btn.disabled = false; btn.classList.remove("spin"); } }
}
function confirmBox(title, text, okLabel = "Continue", danger = false) {
  const d = $("#confirm");
  $("#confirm-title").textContent = title; $("#confirm-text").textContent = text;
  const ok = $("#confirm-ok"); ok.textContent = okLabel; ok.className = "btn " + (danger ? "danger solid" : "primary");
  d.showModal();
  return new Promise((res) => d.addEventListener("close", () => res(d.returnValue === "ok"), { once: true }));
}
/* Form popup: stays open while saving, shows the router's error inline, closes on success. */
function formDialog({ title, body, ok = "Save", danger = false, onSubmit, small = false }) {
  const d = $("#formdlg"), f = $("#formdlg-form"), okBtn = $("#formdlg-ok"), err = $("#formdlg-err");
  d.classList.toggle("small", small);                  // one short field: a popup sized to it
  $("#formdlg-title").textContent = title; $("#formdlg-body").innerHTML = body; err.hidden = true;
  okBtn.textContent = ok; okBtn.className = "btn " + (danger ? "danger solid" : "primary");
  okBtn.disabled = false; f.oninput = null; f.onchange = null;   // reset what a previous dialog may have set
  fillIcons(d); d.showModal();
  $("input:not([type=hidden]), select", $("#formdlg-body"))?.focus();
  f.onsubmit = async (e) => {
    if (e.submitter?.value !== "ok") return;           // Cancel / close: let the dialog close
    e.preventDefault();
    if (!f.reportValidity()) return;
    const data = Object.fromEntries(new FormData(f));   // read before disabling: disabled fields aren't submitted
    const status = $("#formdlg-status"), fields = $$("input, select, button", f).filter((x) => !x.disabled);
    fields.forEach((x) => (x.disabled = true)); status.hidden = false; err.hidden = true;
    const label = okBtn.textContent; okBtn.textContent = "Saving…";
    let msg = null;
    try { msg = await onSubmit(data, f); d.close(); if (msg) toast(msg); }
    catch (ex) { err.textContent = ex.message; err.hidden = false; }
    finally { fields.forEach((x) => (x.disabled = false)); status.hidden = true; okBtn.textContent = label; }
  };
}
const fmtBytes = (b) => {
  if (b == null || isNaN(b)) return "—";
  const u = ["B", "KB", "MB", "GB", "TB"]; let i = 0; let v = Number(b);  // base 1024, like the routers' own pages
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, "")} ${u[i]}`;
};
const splitBytes = (b) => { const s = fmtBytes(b).split(" "); return { v: s[0], u: s[1] || "" }; };
const fmtMbps = (bps) => { if (bps == null) return "—"; const m = bps / 1048576; return m >= 100 ? m.toFixed(0) : m.toFixed(1); };  // same maths as the router UI
const fmtUptime = (s) => { if (s == null) return ""; const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return (d ? `${d}d ` : "") + `${h}h ${m}m`; };
const timeAgo = (t) => { const s = Math.round(Date.now() / 1000 - t); return s < 5 ? "just now" : s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : new Date(t * 1000).toLocaleTimeString(); };
const SERVICE_NAMES = { samba: "SMB", ftp: "FTP (LAN)", ftpex: "FTP via Internet", sftp: "SFTP", sftpex: "SFTP via Internet" };
const BUILTIN_SERVICES = ["ANY", "HTTP", "HTTPS", "DNS", "DNS-TCP", "FTP", "SSH", "TELNET", "TFTP", "ICQ", "IRC", "IMAP2", "IMAP3", "NFS", "POP3", "PPTP", "REAL-AUDIO", "RIP", "SIP-UDP", "SIP-TCP"];

const kv = (rows) => `<dl class="kv">${rows.filter((r) => r && r[1] !== undefined && r[1] !== null && r[1] !== "")
  .map(([k, v, mono]) => `<dt>${esc(k)}</dt><dd${mono ? ' class="mono"' : ""}>${mono === "html" ? v : esc(v)}</dd>`).join("")}</dl>`;
/* Headings use Title Case ("Wi-Fi Networks", "Static Routes"); words that already carry capitals
   (IPv6, WAN, TP-Link, JCO4032) are left exactly as written; short joining words stay lower-case. */
const SMALL_WORDS = new Set(["a", "an", "and", "as", "at", "by", "for", "in", "of", "on", "or", "the", "to", "via", "vs"]);
const titleCase = (s) => String(s).split(" ").map((w, i) =>
  /[A-Z.]/.test(w) || !/^[a-z]/.test(w) ? w : (i && SMALL_WORDS.has(w) ? w : w[0].toUpperCase() + w.slice(1))).join(" ");
const card = (icon, title, body, extra = "", cls = "") =>
  `<div class="card ${cls}"><div class="card-head"><div class="t"><span class="chipicon">${ico(icon)}</span><h3>${esc(titleCase(title))}</h3></div>${extra}</div>${body}</div>`;
const tileValue = (value, unit) => `${esc(value ?? "—")}${unit ? `<span class="unit">${esc(unit)}</span>` : ""}`;
const tile = ({ icon, label, value, unit = "", meta = "", tone = "", small = false, meter = null, meterTone = "", id = "", extra = "", valueHtml = "", cls = "" }) => `
  <div class="card tile ${cls}"${id ? ` id="${id}"` : ""}><div class="top"><span class="label">${esc(label)}</span><span class="chipicon ${tone}">${ico(icon)}</span></div>
  <div class="value${small ? " small" : ""}">${valueHtml || tileValue(value, unit)}</div>
  ${meter != null ? `<div class="meter ${meterTone}"><i data-w="${Math.max(0, Math.min(100, meter))}"></i></div>` : ""}
  <div class="meta">${meta}</div>${extra}</div>`;
const chip = (tone, text, icon) => `<span class="chip ${tone}">${icon ? ico(icon) : ""}${esc(text)}</span>`;
const table = (head, rows, empty = "Nothing here") => rows.length
  ? `<div class="tablewrap"><table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`
  : `<div class="empty">${esc(empty)}</div>`;
const td = (v, cls = "") => `<td class="${cls}">${esc(v)}</td>`;
const tdh = (html, cls = "") => `<td class="${cls}">${html}</td>`;
const errCard = (msg) => msg === "Signing in to the Jio Gateway…"
  ? `<div class="card"><div class="card-head"><div class="t"><span class="chipicon">${ico("clock")}</span><h3>Connecting</h3></div></div><p class="muted">${esc(msg)} This page fills in by itself.</p></div>`
  : `<div class="card"><div class="card-head"><div class="t"><span class="chipicon bad">${ico("alert")}</span><h3>Router not readable</h3></div></div><p class="err">${esc(msg)}</p></div>`;

// meter widths use inline style -> CSP blocks style attributes, so set them after render
/* Meter widths travel as data-w (the page's CSP blocks style="..." attributes) and are applied here. */
function applyMeters(root) { $$(".meter > i[data-w], .lim .bar > i[data-w]", root).forEach((i) => { const w = parseFloat(i.dataset.w); delete i.dataset.w; if (!isNaN(w)) i.style.width = w + "%"; }); }


// ---- dropdowns: every <select> is shown as RouterDash's own button + list, never the system menu --------------------
/* The real <select> stays in the page (hidden), so forms, FormData, "required" and every change handler work as before;
   the button shows its choice and the list writes back to it and fires the same input / change events.
   Setting .value / .selectedIndex / .disabled from code updates the button too (the setters are wrapped below). */
const CHECK_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>`;
const CHEV_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>`;
let csCur = null, csTyped = "", csTypedT = 0;
function csPop() {
  let p = $("#cs-pop");
  if (!p) { p = document.createElement("div"); p.id = "cs-pop"; p.className = "cs-pop"; p.setAttribute("role", "listbox"); p.hidden = true;
    p.addEventListener("pointerdown", (e) => e.preventDefault());            // keep focus on the button
    p.addEventListener("click", (e) => { const o = e.target.closest(".cs-opt"); if (o && csCur) csChoose(csCur, Number(o.dataset.i)); });
    p.addEventListener("pointermove", (e) => { const o = e.target.closest(".cs-opt:not(.dis)"); if (o && csCur) csActive(Number(o.dataset.i), false); }); }
  return p;
}
function csSync(sel) {
  const b = sel._cs; if (!b) return;
  const o = sel.options[sel.selectedIndex];
  $(".cs-label", b).textContent = o ? o.text : "";
  b.disabled = sel.disabled; b.title = sel.title || "";
  if (csCur === sel) csRender(sel);
}
function enhanceSelect(sel) {
  if (sel._cs || sel.multiple || sel.closest(".cs-skip")) return;
  const b = document.createElement("button");
  b.type = "button"; b.className = "cs-btn"; b.setAttribute("aria-haspopup", "listbox"); b.setAttribute("aria-expanded", "false");
  const lab = sel.getAttribute("aria-label"); if (lab) b.setAttribute("aria-label", lab);
  b.innerHTML = `<span class="cs-label"></span><span class="cs-chev">${CHEV_SVG}</span>`;
  sel.before(b); sel._cs = b; sel.classList.add("cs-native"); sel.tabIndex = -1; sel.setAttribute("aria-hidden", "true");
  sel.addEventListener("focus", () => b.focus());          // formDialog focuses the first field: move it to the button
  b.addEventListener("click", () => (csCur === sel ? csClose() : csOpen(sel)));
  b.addEventListener("keydown", (e) => csKey(sel, e));
  b.addEventListener("focusout", () => setTimeout(() => { if (csCur === sel && document.activeElement !== b) csClose(); }, 0));
  csSync(sel);
}
function csRender(sel) {
  const p = csPop();
  p.innerHTML = [...sel.options].map((o, i) => `<div class="cs-opt${o.selected ? " sel" : ""}${o.disabled ? " dis" : ""}" role="option" id="cs-o${i}" data-i="${i}"
    aria-selected="${o.selected}"${o.disabled ? ' aria-disabled="true"' : ""}><span>${esc(o.text)}</span>${o.selected ? CHECK_SVG : ""}</div>`).join("");
}
function csPlace(sel) {
  const p = csPop(), r = sel._cs.getBoundingClientRect();
  p.style.minWidth = `${Math.max(r.width, 160)}px`; p.style.maxWidth = `${Math.max(r.width, 320)}px`;
  const h = Math.min(p.scrollHeight, 320), below = innerHeight - r.bottom - 8, above = r.top - 8;
  const up = below < Math.min(h, 220) && above > below;
  p.style.maxHeight = `${Math.max(120, Math.min(320, up ? above : below))}px`;
  p.style.left = `${Math.max(8, Math.min(r.left, innerWidth - p.offsetWidth - 8))}px`;
  p.style.top = up ? "" : `${r.bottom + 4}px`; p.style.bottom = up ? `${innerHeight - r.top + 4}px` : "";
}
function csOpen(sel) {
  if (sel.disabled) return;
  csClose();
  const p = csPop(), host = sel.closest("dialog[open]") || document.body;      // inside a dialog: same top layer as it
  if (p.parentElement !== host) host.appendChild(p);
  csCur = sel; csRender(sel); p.hidden = false; csPlace(sel);
  sel._cs.setAttribute("aria-expanded", "true"); sel._cs.classList.add("open");
  csActive(Math.max(0, sel.selectedIndex), true);
}
function csClose() {
  if (!csCur) return;
  const b = csCur._cs; b.setAttribute("aria-expanded", "false"); b.classList.remove("open"); b.removeAttribute("aria-activedescendant");
  csPop().hidden = true; csCur = null;
}
function csActive(i, scroll = true) {
  const p = csPop(); $$(".cs-opt.act", p).forEach((x) => x.classList.remove("act"));
  const o = $(`#cs-o${i}`, p); if (!o) return;
  o.classList.add("act"); csCur?._cs.setAttribute("aria-activedescendant", o.id); if (scroll) o.scrollIntoView({ block: "nearest" });
}
function csChoose(sel, i) {
  const o = sel.options[i]; if (!o || o.disabled) return;
  const changed = sel.selectedIndex !== i;
  sel.selectedIndex = i; csClose(); sel._cs.focus();
  if (changed) { sel.dispatchEvent(new Event("input", { bubbles: true })); sel.dispatchEvent(new Event("change", { bubbles: true })); }
}
function csKey(sel, e) {
  const open = csCur === sel, opts = [...sel.options];
  const cur = open ? Number($(".cs-opt.act", csPop())?.dataset.i ?? sel.selectedIndex) : sel.selectedIndex;
  const step = (d) => { let i = cur; do { i += d; } while (opts[i] && opts[i].disabled); return opts[i] ? i : cur; };
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (!open) return csOpen(sel);
    csActive(step(e.key === "ArrowDown" ? 1 : -1));
  } else if (e.key === "Home" || e.key === "End") {
    if (!open) return; e.preventDefault(); const list = opts.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);
    csActive(e.key === "Home" ? list[0] : list[list.length - 1]);
  } else if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    if (open) csChoose(sel, cur); else csOpen(sel);
  } else if (e.key === "Escape") {
    if (open) { e.preventDefault(); e.stopPropagation(); csClose(); }       // closes the list, not the dialog around it
  } else if (e.key === "Tab") {
    if (open) csClose();
  } else if (e.key.length === 1 && /\S/.test(e.key)) {                         // type to jump: "5", "mb", "day"…
    csTyped = Date.now() - csTypedT > 700 ? e.key.toLowerCase() : csTyped + e.key.toLowerCase(); csTypedT = Date.now();
    const i = opts.findIndex((o) => !o.disabled && o.text.toLowerCase().startsWith(csTyped));
    if (i >= 0) { if (open) csActive(i); else csChoose(sel, i); }
  }
}
document.addEventListener("pointerdown", (e) => { if (csCur && !e.target.closest("#cs-pop") && e.target.closest(".cs-btn") !== csCur._cs) csClose(); }, true);
addEventListener("resize", () => csClose());
document.addEventListener("scroll", (e) => { if (csCur && !(e.target instanceof Element && e.target.closest("#cs-pop"))) csClose(); }, true);
(() => {   // code that sets a select's value / index / disabled also updates its button
  const SP = HTMLSelectElement.prototype;
  for (const k of ["value", "selectedIndex", "disabled"]) {
    const d = Object.getOwnPropertyDescriptor(SP, k); if (!d?.set) continue;
    Object.defineProperty(SP, k, { ...d, set(v) { d.set.call(this, v); if (this._cs) csSync(this); } });
  }
})();
new MutationObserver((muts) => {
  for (const m of muts) {
    if (m.type === "attributes") { if (m.target._cs) csSync(m.target); continue; }
    const sel = m.target.closest?.("select"); if (sel?._cs) { csSync(sel); continue; }   // options replaced
    for (const n of m.addedNodes) if (n.nodeType === 1) (n.tagName === "SELECT" ? [n] : n.querySelectorAll("select")).forEach(enhanceSelect);
    if (csCur && !csCur.isConnected) { csPop().hidden = true; csCur = null; }
  }
}).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
$$("select").forEach(enhanceSelect);

// ---- suggestion lists: <input list="…"> gets RouterDash's own list (the browser's datalist popup is unstyled) ----
let cbCur = null;
function cbPop() {
  let p = $("#cb-pop");
  if (!p) { p = document.createElement("div"); p.id = "cb-pop"; p.className = "cs-pop cb-pop"; p.setAttribute("role", "listbox"); p.hidden = true;
    p.addEventListener("pointerdown", (e) => e.preventDefault());            // keep focus in the field
    p.addEventListener("click", (e) => { const o = e.target.closest(".cs-opt"); if (o && cbCur) cbChoose(cbCur, o.dataset.v); });
    p.addEventListener("pointermove", (e) => { const o = e.target.closest(".cs-opt"); if (o && cbCur) cbActive(Number(o.dataset.i), false); }); }
  return p;
}
function cbItems(inp, all = false) {
  const dl = document.getElementById(inp.dataset.cbList);
  const items = dl ? [...dl.options].map((o) => ({ v: o.value, l: o.label && o.label !== o.value ? o.label : o.textContent.trim() })).filter((x) => x.v) : [];
  const q = inp.value.trim().toLowerCase();
  return all || !q ? items : items.filter((x) => x.v.toLowerCase().includes(q) || (x.l || "").toLowerCase().includes(q));
}
function cbOpen(inp, all = false) {
  const items = cbItems(inp, all);
  if (!items.length) return cbClose();
  const p = cbPop(), host = inp.closest("dialog[open]") || document.body;
  if (p.parentElement !== host) host.appendChild(p);
  cbCur = inp;
  const cur = inp.value.trim().toLowerCase();
  p.innerHTML = items.map((x, i) => `<div class="cs-opt${x.v.toLowerCase() === cur ? " sel" : ""}" role="option" id="cb-o${i}" data-i="${i}" data-v="${esc(x.v)}">
    <span class="cb-v">${esc(x.v)}${x.l ? `<small>${esc(x.l)}</small>` : ""}</span>${x.v.toLowerCase() === cur ? CHECK_SVG : ""}</div>`).join("");
  p.hidden = false;
  const r = (inp.closest(".cb") || inp).getBoundingClientRect();
  p.style.minWidth = p.style.maxWidth = `${r.width}px`;
  const h = Math.min(p.scrollHeight, 300), below = innerHeight - r.bottom - 8, above = r.top - 8, up = below < Math.min(h, 200) && above > below;
  p.style.maxHeight = `${Math.max(120, Math.min(300, up ? above : below))}px`;
  p.style.left = `${Math.max(8, Math.min(r.left, innerWidth - r.width - 8))}px`;
  p.style.top = up ? "" : `${r.bottom + 4}px`; p.style.bottom = up ? `${innerHeight - r.top + 4}px` : "";
  inp.setAttribute("aria-expanded", "true"); inp.closest(".cb")?.classList.add("open");
}
function cbClose() {
  if (!cbCur) return;
  cbCur.setAttribute("aria-expanded", "false"); cbCur.closest(".cb")?.classList.remove("open"); cbCur.setAttribute("aria-activedescendant", "");
  cbPop().hidden = true; cbCur = null;
}
function cbActive(i, scroll = true) {
  const p = cbPop(); $$(".cs-opt.act", p).forEach((x) => x.classList.remove("act"));
  const o = $(`#cb-o${i}`, p); if (!o) return;
  o.classList.add("act"); cbCur?.setAttribute("aria-activedescendant", o.id); if (scroll) o.scrollIntoView({ block: "nearest" });
}
function cbChoose(inp, v) {
  inp.value = v; cbClose(); inp.focus();
  inp.dispatchEvent(new Event("input", { bubbles: true })); inp.dispatchEvent(new Event("change", { bubbles: true }));
}
function enhanceCombo(inp) {
  if (inp._cb || !inp.getAttribute("list")) return;
  inp._cb = true; inp.dataset.cbList = inp.getAttribute("list"); inp.setAttribute("list", "");
  inp.setAttribute("role", "combobox"); inp.setAttribute("aria-autocomplete", "list"); inp.setAttribute("aria-expanded", "false"); inp.setAttribute("aria-controls", "cb-pop");
  const w = document.createElement("span"); w.className = "cb"; inp.before(w); w.append(inp);
  const t = document.createElement("button"); t.type = "button"; t.className = "cb-chev"; t.tabIndex = -1; t.setAttribute("aria-label", "Show suggestions");
  t.innerHTML = CHEV_SVG; w.append(t);
  t.addEventListener("pointerdown", (e) => e.preventDefault());
  t.addEventListener("click", () => { if (cbCur === inp) cbClose(); else { inp.focus(); cbOpen(inp, true); } });
  inp.addEventListener("click", () => { if (cbCur !== inp) cbOpen(inp, true); });
  inp.addEventListener("input", (e) => { if (e.isTrusted) cbOpen(inp); });
  inp.addEventListener("blur", () => setTimeout(() => { if (cbCur === inp && document.activeElement !== inp) cbClose(); }, 0));
  inp.addEventListener("keydown", (e) => {
    const open = cbCur === inp, n = $$(".cs-opt", cbPop()).length;
    const cur = open ? Number($(".cs-opt.act", cbPop())?.dataset.i ?? -1) : -1;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); if (!open) return cbOpen(inp, true);
      cbActive(Math.max(0, Math.min(n - 1, cur + (e.key === "ArrowDown" ? 1 : -1))));
    } else if (e.key === "Enter" && open && cur >= 0) {
      e.preventDefault(); cbChoose(inp, $(`#cb-o${cur}`, cbPop()).dataset.v);
    } else if (e.key === "Escape" && open) { e.preventDefault(); e.stopPropagation(); cbClose(); }
    else if (e.key === "Tab") cbClose();
  });
}
document.addEventListener("pointerdown", (e) => { if (cbCur && !e.target.closest("#cb-pop") && !e.target.closest(".cb")?.contains(cbCur)) cbClose(); }, true);
addEventListener("resize", () => cbClose());
document.addEventListener("scroll", (e) => { if (cbCur && !(e.target instanceof Element && e.target.closest("#cb-pop"))) cbClose(); }, true);
new MutationObserver((muts) => {
  for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) (n.matches("input[list]") ? [n] : n.querySelectorAll("input[list]")).forEach(enhanceCombo);
  if (cbCur && !cbCur.isConnected) { cbPop().hidden = true; cbCur = null; }
}).observe(document.documentElement, { childList: true, subtree: true });
$$("input[list]").forEach(enhanceCombo);

// ---- navigation ----------------------------------------------------------------
function renderNav() {
  const bad = (state.summary?.checks || []).filter((c) => c.level === "bad").length;
  let group = "";
  $("#nav").innerHTML = TABS.filter((t) => t.id !== "speedtest" || sptOn()).map((t) => {
    const head = t.group !== group ? `<div class="nav-group">${(group = t.group)}</div>` : "";
    const remote = state.remote || (typeof live !== "undefined" ? live.remote : null);
    const secNeed = (state.security?.findings || []).filter((f) => (f.level === "bad" || f.level === "warn") && !f.acked).length;
    const badge = t.id === "overview" && bad ? bad : t.id === "wireguard" && remote && remote.problems ? remote.problems
      : t.id === "security" ? secNeed : t.id === "activity" ? (state.alertCount || 0) : 0;
    const tone = t.id === "wireguard" && remote && remote.status === "warn" ? " warn" : "";
    return `${head}<button role="tab" data-tab="${t.id}" aria-selected="${t.id === state.tab}">${ico(t.icon)}<span>${t.label}</span>${badge ? `<span class="badge${tone}" title="${t.id === "wireguard" ? "Remote access needs attention" : "Failing checks"}">${badge}</span>` : ""}</button>`;
  }).join("");
}
$("#nav").addEventListener("click", (e) => { const b = e.target.closest("[data-tab]"); if (b) showTab(b.dataset.tab); });
/* Phones and upright tablets: the side menu folds into a menu button (left, logo on the right) that drops the page list down. */
(() => {
  const side = $(".side"); if (!side || $("#nav-toggle")) return;
  const btn = document.createElement("button");
  btn.className = "nav-toggle"; btn.id = "nav-toggle"; btn.type = "button";
  btn.setAttribute("aria-controls", "nav");
  btn.innerHTML = `<span class="bars" aria-hidden="true"><i></i><i></i><i></i></span>`;
  side.prepend(btn);
  const isOpen = () => side.classList.contains("open");
  const set = (open) => { side.classList.toggle("open", open); btn.setAttribute("aria-expanded", String(open)); btn.setAttribute("aria-label", open ? "Close Menu" : "Open Menu"); };
  set(false);
  btn.addEventListener("click", (e) => { e.stopPropagation(); set(!isOpen()); });
  $("#nav").addEventListener("click", (e) => { if (e.target.closest("[data-tab]")) set(false); });
  document.addEventListener("click", (e) => { if (isOpen() && !side.contains(e.target)) set(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && isOpen()) { set(false); btn.focus(); } });
  // the page title moves into the top bar (between the menu button and the logo) and back again on wider screens
  const head = $("header.head"), ttl = head?.firstElementChild;
  if (ttl) ttl.classList.add("page-ttl");
  const fold = matchMedia("(max-width: 780px), (orientation: portrait) and (max-width: 1180px)");
  const place = () => { if (!ttl) return; if (fold.matches) { if (ttl.parentNode !== side) btn.after(ttl); } else if (ttl.parentNode !== head) head.prepend(ttl); };
  place();
  fold.addEventListener?.("change", () => { if (!fold.matches) set(false); place(); });
})();
// pages about the TP-Link Router alone: Refresh there reads only the TP-Link (the Jio Gateway's reading is kept)
const TP_TABS = new Set(["tplink", "internet", "routing", "wireguard", "vpn", "parental", "storage"]);
function syncRefreshLabel() {
  const tp = TP_TABS.has(state.tab), b = $("#refresh");
  b.setAttribute("aria-label", tp ? "Refresh the TP-Link Router" : "Refresh both routers"); b.title = tp ? "Refresh the TP-Link Router" : "Refresh both routers";
}
/* Page title: where you are ("Monitor / Jio Gateway") in one line, the page name drawn in with a short accent rule
   under it, and the description as runs split by accent slashes. Redrawn only when the page changes. */
// split on " · " and " - ", but never inside brackets ("(192.168.0.0/24 · home network)" stays whole)
const ptRuns = (txt) => { const out = [""]; let depth = 0;
  for (let i = 0; i < String(txt || "").length; i++) { const ch = txt[i];
    if (ch === "(") depth++; else if (ch === ")") depth = Math.max(0, depth - 1);
    if (!depth && (txt.startsWith(" · ", i) || txt.startsWith(" - ", i))) { out.push(""); i += 2; continue; }
    out[out.length - 1] += ch; }
  return out.filter(Boolean); };
function pageTitle(t) {
  const h = $("#page-title"), s = $("#page-sub");
  if (h.dataset.id === t.id) return;
  h.dataset.id = t.id;
  h.innerHTML = `<span class="pt-grp">${esc(t.group)}</span><span class="pt-sl" aria-hidden="true">/</span><span class="pt-t">${esc(t.label)}</span>`;
  s.innerHTML = ptRuns(t.sub).map((r, i) => `<span class="${i ? "" : "pt-lead"}">${esc(r)}</span>`).join(`<i class="pt-cut" aria-hidden="true">/</i>`);
  for (const el of [h, s]) { el.classList.remove("pt-in"); void el.offsetWidth; el.classList.add("pt-in"); }
}
function showTab(id, keepScroll = false) {
  if (id === "speedtest" && state.speed && !sptOn()) id = "overview";      // the page exists only while tests are on
  if (!$("#tab-speedtest")) { const sec = document.createElement("section"); sec.className = "tab"; sec.id = "tab-speedtest"; sec.hidden = true; $("#tab-traffic").after(sec); }
  state.tab = id;
  setTimeout(() => { pbStart(); pbPaint(true); }, 0);     // playing cards show the play position from the first frame
  const t = TABS.find((x) => x.id === id) || TABS[0];
  pageTitle(t);
  const section = id === "routing-jio" ? "routing" : id;       // both LAN entries draw into the one LAN section
  if (id === "routing" || id === "routing-jio") {
    state.routeTab = id === "routing-jio" ? "jio" : "tplink";
  }
  $$(".tab").forEach((s) => (s.hidden = s.id !== `tab-${section}`));
  $("#tooltip").hidden = true;
  renderNav();
  try { localStorage.setItem("rd-tab", id); } catch (_) {}
  const loaders = { speedtest: () => { renderSpeedtest(); loadSpeed(); }, internet: () => loadInternet(), wireguard: loadWg, logs: loadLogs, settings: loadSettings, jio: () => { loadJioClients(); loadJioDetails(); pollJioLoad(); pollJioLive(); if (!state.jioRes) loadJioReservations(); }, overview: () => pollJioLoad(), vpn: () => loadVpn(), storage: () => loadStorage(), tplink: () => { loadBlocked(); loadTpWifi(); loadIsolation(); loadWifiExtra(); }, parental: () => loadParental(), netmap: () => nmOpen(), routing: () => lanOpen(), "routing-jio": () => lanOpen(), security: () => loadSecurity(), activity: () => loadActivity(), diag: () => renderDiag(), dns: () => dnsOpen(),
    traffic: () => { pollLive();
      // Today's data often comes with the summary, so loadTraffic() is skipped - still learn whether Apps is offered
      if (state.traffic.appsAvail === null) loadTrafficApps();
      return state.traffic.data || loadTraffic(state.traffic.period); } };
  (loaders[id] || (() => {}))();
  syncRefreshLabel();
  if (!keepScroll) window.scrollTo({ top: 0 });
}

// ---- loading: splash + refresh with live per-router progress ---------------------
const ROUTER_LABEL = { tplink: "TP-Link Router", jio: "Jio Gateway" };
function progressMarkup(p) {
  return ["jio", "tplink"].map((r) => {
    const x = p?.[r] || { state: "idle" };
    const pct = x.state === "done" || x.state === "error" ? 100 : x.state === "reading" ? Math.min(95, (x.elapsed / (x.expected || 20)) * 100) : 2;
    const txt = x.state === "reading" ? `${x.elapsed}s / ~${Math.round(x.expected || 20)}s` : x.state === "done" ? `read in ${x.took}s` : x.state === "error" ? "failed" : "waiting";
    const icon = { done: "check", error: "x", reading: "refresh" }[x.state] || "clock";
    return `<div class="step ${x.state}">${ico(icon)}<strong>${ROUTER_LABEL[r]}</strong><span class="state">${txt}</span><div class="meter ${x.state === "error" ? "bad" : ""}"><i data-w="${pct}"></i></div></div>`;
  }).join("");
}
function renderChips(p) {
  $("#router-chips").innerHTML = ["jio", "tplink"].map((r) => {
    const x = p?.[r] || {}; const st = x.state || "idle";
    const t = st === "reading" ? `${x.elapsed ?? 0}s` : st === "done" ? `${x.took}s` : st === "error" ? "error" : "";
    const full = r === "tplink" ? "TP-Link Router" : "Jio Gateway", short = r === "tplink" ? "TP-Link" : "Jio";   // short names on phones
    return `<span class="rchip ${st}" title="${full}${t ? ` · ${t}` : ""}"><span class="dot"></span><span class="rc-long">${full}</span><span class="rc-short">${short}</span>${t ? `<span class="rc-t"> · ${t}</span>` : ""}</span>`;
  }).join("");
}
/* A failed read (e.g. this PC's network dropped for a moment) is retried by itself every 30 s while the page is open,
   instead of leaving error cards until Refresh. Jio login pauses after a refused password still apply on the server. */
/* Stop / Start: the round button in the header. Stopped = RouterDash logs out of both routers and contacts neither
   until Start (so their own pages and apps are free); the red bar says since when. Kept across restarts. */
const POWER_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.1 6.6a7.5 7.5 0 1 0 9.8 0"/><path d="M12 3.2v8.3"/></svg>`;
async function loadCollect() {
  try { state.collect = await api("/api/collect"); } catch (_) { return; }
  renderPause();
}
const hm = (t) => new Date(t * 1000).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const clock = (t) => new Date(t * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
function renderPause() {
  const c = state.collect || {}, btn = $("#pause-btn"), bar = $("#pause-bar"); if (!btn || !bar) return;
  // a timed Stop ends on the server by itself; ask again just after, so the page starts reading without a reload
  clearTimeout(state.pauseTimer);
  if (c.paused && c.until) state.pauseTimer = setTimeout(async () => {
    await loadCollect(); if (!state.collect?.paused) { toast("Started again - reading both routers"); loadSummary(true); loadMetrics(true); }
  }, Math.max(1000, c.until * 1000 - Date.now() + 1500));
  // a power button: green = collecting (power on), red = stopped; the tooltip says what a press does
  btn.className = `pausebtn ${c.paused ? "off" : "on"}`;
  btn.dataset.tip = c.paused ? (c.until ? `Stopped until ${clock(c.until)} - press to start now` : "Stopped - press to start collecting")
    : "Collecting - press to stop (frees both routers)";
  btn.setAttribute("aria-label", c.paused ? "Start collecting" : "Stop collecting");
  btn.innerHTML = POWER_SVG;
  bar.hidden = !c.paused;
  bar.innerHTML = c.paused ? `${ico("pause")}<span><strong>Collection stopped</strong>${c.since ? ` since ${esc(hm(c.since))}` : ""} ·
    RouterDash has logged out of both routers and doesn't contact them, so their own pages and apps are free.
    ${c.until ? `It starts again by itself at <strong>${esc(clock(c.until))}</strong>, or press the power button (top right) to start now.`
      : "Press the power button (top right) to start again."}</span>` : "";
  document.body.classList.toggle("is-paused", !!c.paused);
}
const STOP_FOR = [[5, "5 minutes"], [15, "15 minutes"], [30, "30 minutes"], [60, "1 hour"], [0, "Until I start it"]];
$("#pause-btn").addEventListener("click", async () => {
  if (!state.collect?.paused) {
    let last = 5;
    try { const v = localStorage.getItem("rd-stop-for"); if (v !== null && STOP_FOR.some(([m]) => m === Number(v))) last = Number(v); } catch (_) { /* no storage: 5 min */ }
    formDialog({ title: "Stop collecting", ok: "Stop", danger: true,
      body: `<p class="muted">RouterDash logs out of both routers and stops reading them (no history, no tracking, no watchdog). Use it while you work in a router's own page or app.</p>
        <label>Start again after <select name="minutes">${STOP_FOR.map(([v, l]) => `<option value="${v}"${v === last ? " selected" : ""}>${l}</option>`).join("")}</select></label>`,
      onSubmit: async (d) => {
        const m = Number(d.minutes);
        try { localStorage.setItem("rd-stop-for", String(m)); } catch (_) { /* private window: just don't remember */ }
        state.collect = await api("/api/collect", { paused: true, minutes: m }); renderPause();
        return m ? `Stopped for ${STOP_FOR.find(([v]) => v === m)[1]} - both routers are free` : "Stopped - both routers are free";
      } });
    return;
  }
  try {
    state.collect = await api("/api/collect", { paused: false }); renderPause();
    toast("Started - reading both routers"); loadSummary(true); loadMetrics(true);
  } catch (e) { toast(e.message, true); }
});
function scheduleSummaryRetry(failed) {
  clearTimeout(state.summaryRetry); state.summaryRetry = null;
  if (!failed || state.collect?.paused) return;
  state.summaryRetry = setTimeout(() => { if (document.hidden) return scheduleSummaryRetry(true); loadSummary(true); }, 30000);
}
async function loadSummary(fresh = false, first = false, only = null) {
  if (state.loading) return; state.loading = true;
  $("#busybar").hidden = false; $("#refresh").classList.add("spin"); $("#refresh").disabled = true;
  $("#content").classList.add("stale");
  const poll = setInterval(async () => {
    try { const p = await api("/api/progress"); renderChips(p); if (first) { $("#splash-steps").innerHTML = progressMarkup(p); applyMeters($("#splash-steps")); } } catch (_) {}
  }, 600);
  try {
    const s = await api("/api/summary" + (fresh ? `?fresh=1${only ? `&only=${only}` : ""}` : ""));
    state.summary = s;
    renderAll();
    $("#side-foot").innerHTML = `<span>${ico("clock")} Updated ${new Date(s.time * 1000).toLocaleTimeString()}</span>`;
    renderChips({ tplink: { state: s.tplink?.error ? "error" : "done", took: s.timing?.tplink }, jio: { state: s.jio?.pending ? "reading" : s.jio?.error ? "error" : "done", took: s.timing?.jio } });
    if (fresh && !first) toast(only === "tplink" ? "TP-Link Router refreshed" : "Both routers refreshed");
    if (s.jio?.pending) { clearTimeout(state.summaryRetry); state.summaryRetry = setTimeout(() => loadSummary(), 1500); }   // TP-Link is in; the Jio Gateway is still signing in
    else scheduleSummaryRetry(Boolean(s.tplink?.error || s.jio?.error));
  } catch (e) { if (!e.paused) { toast("Refresh failed: " + e.message, true); scheduleSummaryRetry(true); } }
  finally {
    clearInterval(poll); state.loading = false;
    $("#busybar").hidden = true; $("#refresh").classList.remove("spin"); $("#refresh").disabled = false;
    $("#content").classList.remove("stale");
    if (first) { $("#splash").classList.add("out"); setTimeout(() => ($("#splash").hidden = true), 450); }
  }
}
$("#refresh").addEventListener("click", async () => {
  if (!TP_TABS.has(state.tab)) return loadSummary(true);
  const tab = state.tab;
  await loadSummary(true, false, "tplink");
  if (state.tab === tab) showTab(tab, true);                // and the page's own TP-Link data (VPN Merge, storage, ...)
});

function renderAll() {
  const s = state.summary; if (!s) return;
  renderNav(); renderOverview(s); renderTplink(s.tplink); renderJio(s.jio); renderFirewall(); renderRouting();
  if (state.traffic.period === "today" && s.tplink?.traffic) state.traffic.data = s.tplink.traffic;  // never replace good data with a failed read
  renderTraffic();
  if (state.tab === "wireguard") renderWg();
  applyMeters($("#content"));
}

// ---- overview ------------------------------------------------------------------------
function storageNumbers(st) {
  const cap = Number((st.disks[0] || "").match(/\(([\d.]+)\s*GB\)/)?.[1] || 0);
  const free = Number(st.available || 0);
  return { cap, free, used: cap && free ? cap - free : null };
}
/* CPU / Memory on the Overview: both routers in one tile, each with its own bar; the trend line carries both
   (TP-Link series 1, Jio series 2 - the swatches next to the names are the legend). TP-Link updates every 5 s,
   the Jio Gateway every 15 s (its own reading takes ~9 s; see pollJioLoad). */
const loadTone = (v) => (v > 90 ? " bad" : v > 75 ? " warn" : "");
function dualLoadTile(k, tp) {
  const L = state.jioLoad?.data, jv = L ? (k === "cpu" ? L.cpu : L.mem_used) : null;
  const half = (cls, name, v, id) => `<div class="lpair ${cls}" id="${id}"><span class="lname"><i class="sw ${cls}"></i>${name}</span>
    <span class="lval">${tileValue(v == null ? "—" : Math.round(v), "%")}</span><div class="meter${loadTone(v)}"><i data-w="${v || 0}"></i></div></div>`;
  return tile({ icon: k === "cpu" ? "cpu" : "disk", label: k === "cpu" ? "CPU" : "Memory", id: `live-${k}-tile`, cls: "dual",
    valueHtml: `<div class="lduo">${half("s1", "TP-Link", tp[k], `live-${k}-tp`)}${half("s2", "Jio Gateway", jv, `live-${k}-jio`)}</div>`,
    meta: "TP-Link every 5 s · Jio Gateway every 15 s" });   // current values only - the history is in the CPU and memory card
}
function setLoadHalf(id, v) {
  const el = document.getElementById(id); if (!el) return;
  $(".lval", el).innerHTML = tileValue(v == null ? "—" : Math.round(v), "%");
  const m = $(".meter > i", el); if (m) { m.style.width = `${v || 0}%`; m.parentElement.className = "meter" + loadTone(v); }
}
// TP-Link samples (every 5 s) with the Jio reading that was current at each moment
function mergedLoad(k, base = null) {
  const h = state.jioLoad?.history || [], key = k === "cpu" ? "cpu" : "mem";
  if (!h.length) return null;
  if (base) { const jh = pbJioHead(); return base.map((s) => ({ ...s, ["j" + key]: pbLerp(h, s.t - (pbHead() - jh), (x) => x.t, (x) => x[key]) })); }
  let j = 0;
  return recent(10).map((s) => {
    while (j + 1 < h.length && h[j + 1].t <= s.t) j++;
    return { ...s, ["j" + key]: h[j][key] };
  });
}
function drawLoadSparks(play = false) {
  for (const k of ["cpu", "mem"]) {
    const el = $(`#spark-${k}`); if (!el || (play && el.matches(":hover"))) continue;
    const pw = play ? pbWin(600, true) : null, m = mergedLoad(k, pw?.arr);
    if (m && play && m.length) { const j = pbJioLoad()[k]; if (j != null) m[m.length - 1]["j" + k] = j; }
    sparkline(el, m || pw?.arr || recent(10), m ? k + "2" : k, pw?.w || 0);
  }
}
function renderOverview(s) {
  const tp = s.tplink || {}, jio = s.jio || {}; const tpOk = !tp.error, jioOk = !jio.error;
  const wg = tp.wireguard || {}, tr = tp.traffic || {}, sd = tp.secure_dns || {};
  const st = tp.storage ? storageNumbers(tp.storage) : {};
  const flow = networkFlow(tp, jio);
  const today = splitBytes(tr.total);
  const wanPort = jioOk ? (jio.stats?.ports || []).find((p) => p.port === "WAN") || {} : {};
  const rules = jioOk ? jio.ipv4_rules.length + jio.ipv6_rules.length : 0;
  const enabledRules = jioOk ? [...jio.ipv4_rules, ...jio.ipv6_rules].filter((r) => r.status === "Enabled").length : 0;
  const tiles = [
    // row 1 - connectivity and who is on the network
    internetTile(jio, jioOk, wanPort),
    speedTile(tp, tpOk) || tile({ icon: "link", label: "Public IPv6", value: tp.wan?.ipv6 || "none", small: true, tone: tp.wan?.ipv6 ? "" : "bad",
      meta: tpOk ? `TP-Link Router · WAN up ${esc(fmtUptime(tp.wan.uptime_s))} · LAN stays IPv4` : "" }),
    tile({ icon: "users", label: "Clients", value: tpOk ? tp.clients.length : "—", unit: "on Home Network", id: "live-clients",
      extra: tpOk ? bandBar(tp.clients.filter((c) => /5G/i.test(c.link)).length, tp.clients.filter((c) => /2\.4/i.test(c.link)).length, tp.clients.length) : "",
      meta: tpOk ? `${jioOk ? jio.lan_clients.length : "?"} more on the Jio Gateway (Wi-Fi + wired)` : "" }),
    tile({ icon: "key", label: "WireGuard", valueHtml: wg.enabled ? wgValue((wg.connected || []).length) : tileValue("Off"), tone: wg.enabled ? "ok" : "bad", id: "live-wg",
      extra: wg.enabled ? wgPeers(wg.peers || [], wg.connected || []) : "",
      meta: wg.enabled ? `UDP ${esc(wg.port)} · ${wg.access === "home" ? "home network only" : "home + internet"}` : "" }),
    // row 2 - live: TP-Link Router health and throughput, today's traffic
    dualLoadTile("cpu", tp), dualLoadTile("mem", tp),
    tile({ icon: "activity", label: "Live Throughput", valueHtml: tpOk ? tputHtml((tp.speed.down_bps || 0) + (tp.speed.up_bps || 0)) : tileValue("—"), id: "live-tput",
      meta: tpOk ? "Download + upload right now" : "", extra: `<div class="spark" id="spark"></div>` }),
    trafficTile(tr),
    // row 3 - services and the gateway
    tile({ icon: "disk", label: "NAS (USB)", value: st.free ? `${st.free}` : "No disk", unit: st.free ? "GB free" : "", meter: st.cap ? (st.used / st.cap) * 100 : null,
      meterTone: st.cap && st.used / st.cap > .9 ? "bad" : "", meta: tpOk ? `${esc(st.cap ? st.cap + " GB NVMe" : "")} · ${tp.storage.services.filter((x) => x.enabled).map((x) => esc(SERVICE_NAMES[x.protocol] || x.protocol)).join(" · ")}` : "" }),
    tile({ icon: "lock", label: "Secure DNS", value: sd.mode && sd.mode !== "none" ? sd.mode.toUpperCase() : "Off", unit: sd.strict ? "strict" : "", tone: sd.mode && sd.mode !== "none" ? "ok" : "warn",
      meta: esc((sd.servers || []).join(" · ") || "Queries leave unencrypted") }),
    tile({ icon: "fiber", label: "Jio Gateway", value: jioOk ? (wanPort.uptime ? wanPort.uptime.replace(/ Days? /, "d ").replace(/:\d\d$/, "") : "Online") : "—", small: false,
      tone: jioOk ? "ok" : jio.pending ? "" : "bad", meta: jioOk ? `WAN uptime · GPON ${esc(jio.wan.gpon)} · ${esc(jio.model)}` : esc(jio.error || "") }),
    tile({ icon: "shield", label: "Firewall · Jio Gateway", value: jioOk ? enabledRules : "—", unit: jioOk ? `of ${rules} rules on` : "",
      meta: jioOk ? `${jio.ipv6_rules.length} IPv6 · ${jio.ipv4_rules.length} IPv4 · ${jio.services.length} custom services` : "" }),
  ];
  $("#tab-overview").innerHTML = `
    ${flow}
    <div class="g4 mt">${tiles.join("")}</div>
    <div class="mt" id="metrics-card">${metricsCard()}</div>
    <div class="mt">${glanceBoard(s.checks || [])}</div>`;
  attachCharts($("#tab-overview"));
  trBars();
  drawMetrics(); loadMetrics();
}

/* CPU and memory, last 24 h (stored by RouterDash: TP-Link a point a minute, Jio every ~5 min). Small multiples, one
   chart per router, CPU = series 1, memory = series 2, one 0-100 % axis; hover shows both values. */
/* The one place for CPU / memory history (the tiles above show the current values): 1 h, 6 h or 24 h (default),
   remembered per browser. */
function metricsHours() { let v = 24; try { v = Number(localStorage.getItem("rd-metrics-hours")) || 24; } catch (_) { /* default */ } return [1, 6, 24].includes(v) ? v : 24; }
async function loadMetrics(force = false) {
  const hours = metricsHours();
  if (!force && state.metrics && state.metrics.hours === hours && Date.now() / 1000 - state.metrics.now < 60) return drawMetrics();
  try { state.metrics = await api(`/api/metrics?hours=${hours}`); } catch (_) { return; }
  drawMetrics();
}
function metricsCard() {
  const h = metricsHours();
  const seg = `<div class="seg small" role="group" aria-label="Show the last">${[1, 6, 24].map((v) =>
    `<button data-act="metrics-hours" data-h="${v}" aria-pressed="${h === v}">${v} h</button>`).join("")}</div>`;
  return card("cpu", "CPU and memory", `<div class="chart-legend"><span><i class="sw s1"></i>CPU</span><span><i class="sw s2"></i>Memory</span>
      <span class="muted small mright">Live at the right edge · before that, TP-Link a point a minute, Jio every 1–5 min</span></div>
    <div class="metrics2"><div class="mchart" data-r="tplink"></div><div class="mchart" data-r="jio"></div></div>`, seg);
}
function drawMetrics() {
  const m = state.metrics; if (!m) return;
  $$("#metrics-card .mchart").forEach((el) => metricsChart(el, el.dataset.r, m[el.dataset.r] || [], m.now, m.hours || 24));
}
/* The stored points (a minute apart) end where the live readings begin: the right edge then follows the same
   playback as the tiles above (TP-Link read every 5 s, Jio every ~25 s), so the line keeps moving instead of
   waiting a minute for the next stored point. Nothing is made up: the tail runs through real readings only. */
function metricsChart(el, router, pts, now, hours = 24) {
  const W = 520, H = 150, L = 34, R = 8, T = 8, B = 20, name = router === "tplink" ? "TP-Link Router" : "Jio Gateway";
  const y = (v) => T + (H - T - B) * (1 - Math.max(0, Math.min(100, v)) / 100);
  el._m = { router, hist: pts, now, span: hours * 3600, W, H, L, R, T, B, y, gapAfter: router === "jio" ? 12 * 60 : 5 * 60, at: 0, tax: "" };
  let g = `<g class="grid">`;
  [0, 50, 100].forEach((v) => { g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/>`; });
  g += `</g><g class="axis">`;
  [0, 50, 100].forEach((v) => { g += `<text x="${L - 6}" y="${y(v) + 3.5}" text-anchor="end">${v}%</text>`; });
  g += `<g class="tax"></g></g>`;
  el.innerHTML = `<div class="mhead"><strong>${name}</strong> <span class="muted small mval">no readings yet</span></div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${name} CPU and memory over the last ${hours === 1 ? "hour" : hours + " hours"}">${g}
    <path class="mline s2"/><path class="mline s1"/><circle class="mend s2" r="4" hidden/><circle class="mend s1" r="4" hidden/>
    <line class="mcross" y1="${T}" y2="${H - B}" hidden/><circle class="mdot s1" r="4" hidden/><circle class="mdot s2" r="4" hidden/>
    <rect class="hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}"/></svg>
    <p class="muted small mnone" hidden>RouterDash adds a point ${router === "tplink" ? "every minute" : "every few minutes"} while it runs.</p>`;
  const svg = $("svg", el), hit = $(".hit", el), tip = $("#tooltip");
  hit.addEventListener("mousemove", (e) => {
    const m = el._m, all = m.all || []; if (!all.length) return;
    const r = svg.getBoundingClientRect(), tx = m.start + (((e.clientX - r.left) * W) / r.width - L) / (W - L - R) * m.span;
    let best = all[0];
    for (const q of all) if (Math.abs(q[0] - tx) < Math.abs(best[0] - tx)) best = q;
    const cx = m.x(best[0]); const cross = $(".mcross", el); cross.removeAttribute("hidden"); cross.setAttribute("x1", cx); cross.setAttribute("x2", cx);
    [[".mdot.s1", 1], [".mdot.s2", 2]].forEach(([sel, i]) => { const c = $(sel, el); if (best[i] == null) return c.setAttribute("hidden", "");
      c.removeAttribute("hidden"); c.setAttribute("cx", cx); c.setAttribute("cy", y(best[i])); });
    tip.innerHTML = `<div class="tiprow head"><span>${new Date(best[0] * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", ...(m.span <= 3600 ? { second: "2-digit" } : {}) })}</span><b></b></div>
      <div class="tiprow"><span><i class="sw s1"></i>CPU</span><b>${best[1] == null ? "—" : Math.round(best[1]) + "%"}</b></div>
      <div class="tiprow"><span><i class="sw s2"></i>Memory</span><b>${best[2] == null ? "—" : Math.round(best[2]) + "%"}</b></div>`;
    tip.hidden = false; tip.style.left = Math.min(e.clientX + 14, innerWidth - 200) + "px"; tip.style.top = e.clientY + 14 + "px";
  });
  hit.addEventListener("mouseleave", () => { tip.hidden = true; $(".mcross", el).setAttribute("hidden", ""); $$(".mdot", el).forEach((c) => c.setAttribute("hidden", "")); });
  metricsPaint(el, true);
}
/* The live readings after the last stored point, up to the play position, plus one in-between point at it. */
function metricsTail(m) {
  const lastT = m.hist.length ? m.hist[m.hist.length - 1][0] : 0;
  if (m.router === "tplink") {
    if (!live.samples.length) return { tail: [], now: m.now };
    const head = pbHead(), tail = pbLoadPts().filter((x) => x.t > lastT && x.t < head).map((x) => [x.t, x.cpu, x.mem]);
    if (head > lastT) tail.push([head, pbLoad("cpu"), pbLoad("mem")]);
    return { tail, now: head };
  }
  const h = state.jioLoad?.history || [];
  if (!h.length || state.jioLoad?.error) return { tail: [], now: Date.now() / 1000 };
  const head = pbJioHead(), j = pbJioLoad(), tail = h.filter((x) => x.t > lastT && x.t < head).map((x) => [x.t, x.cpu, x.mem]);
  if (head > lastT && j.cpu != null) tail.push([head, j.cpu, j.mem]);
  return { tail, now: head };
}
function metricsPaint(el, force = false) {
  const m = el._m; if (!m) return;
  const t0 = performance.now(); if (!force && (t0 - m.at < 250 || el.matches(":hover"))) return; m.at = t0;
  const { tail, now } = metricsTail(m), all = m.hist.concat(tail), { W, H, L, R, B, y, span } = m, start = now - span;
  const x = (t) => L + ((W - L - R) * (t - start)) / span;
  m.all = all; m.start = start; m.x = x;
  const line = (i) => { let d = "", prev = null;
    for (const q of all) { if (q[0] < start - 120) continue; if (q[i] == null) { prev = null; continue; }
      d += `${prev && q[0] - prev <= m.gapAfter ? "L" : "M"}${x(q[0]).toFixed(1)},${y(q[i]).toFixed(1)}`; prev = q[0]; }
    return d; };
  $(".mline.s1", el).setAttribute("d", line(1)); $(".mline.s2", el).setAttribute("d", line(2));
  const last = [...all].reverse().find((q) => q[1] != null || q[2] != null);
  [[1, "s1"], [2, "s2"]].forEach(([i, c]) => { const dot = $(`.mend.${c}`, el);
    if (!last || last[i] == null) return dot.setAttribute("hidden", "");
    dot.removeAttribute("hidden"); dot.setAttribute("cx", x(last[0]).toFixed(1)); dot.setAttribute("cy", y(last[i]).toFixed(1)); });
  const tx = last ? `CPU ${Math.round(last[1] ?? 0)}% · memory ${Math.round(last[2] ?? 0)}%` : "no readings yet", v = $(".mval", el);
  if (v.textContent !== tx) v.textContent = tx;
  $(".mnone", el).hidden = !!all.length;
  const labels = [0, 1, 2, 3, 4].map((k) => k === 4 ? "now" : new Date((start + (span * k) / 4) * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
  const key = labels.join("|");
  if (key !== m.tax) { m.tax = key;
    $(".tax", el).innerHTML = labels.map((lab, k) => `<text x="${L + ((W - L - R) * k) / 4}" y="${H - 5}" text-anchor="${k === 0 ? "start" : k === 4 ? "end" : "middle"}">${lab}</text>`).join(""); }
}
function metricsLive() { $$("#metrics-card .mchart").forEach((el) => metricsPaint(el)); }

/* At a Glance: one board - a health bar, then each topic as a short list; problems open up in place. */
const GLANCE_AREAS = [["internet", "Internet", "globe"], ["remote", "Remote access", "key"], ["privacy", "Privacy & DNS", "lock"],
  ["storage", "USB storage", "disk"], ["routers", "Routers", "router"]];
function glanceBoard(all) {
  const order = { bad: 0, warn: 1, info: 2, ok: 3 }, n = (l) => all.filter((c) => c.level === l).length;
  const ok = n("ok"), info = n("info"), issues = n("bad") + n("warn"), total = Math.max(1, all.length);
  const seg = (count, cls) => count ? `<i class="${cls}" data-w="${(count / total) * 100}"></i>` : "";
  const verdict = n("bad") ? `${n("bad") + n("warn")} need${n("bad") + n("warn") === 1 ? "s" : ""} attention` : n("warn") ? `${n("warn")} to look at` : "All healthy";
  const head = `<div class="glance-head"><div><h3>At a Glance</h3><p>${esc(verdict)}</p></div>
    <div class="glance-tally"><span class="ok"><b>${ok}</b> healthy</span>${issues ? `<span class="${n("bad") ? "bad" : "warn"}"><b>${issues}</b> to fix</span>` : ""}${info ? `<span><b>${info}</b> ${info === 1 ? "note" : "notes"}</span>` : ""}</div></div>
    <div class="glance-bar" role="img" aria-label="${ok} healthy, ${issues} to fix, ${info} notes">${seg(n("bad"), "bad")}${seg(n("warn"), "warn")}${seg(ok, "ok")}${seg(info, "info")}</div>`;
  const glyph = { ok: "check", warn: "alert", bad: "x", info: "info" };
  const row = (c) => {
    const open = c.level === "bad" || c.level === "warn";
    return `<li class="${c.level}${open ? " open" : ""}"><span class="gstate">${ico(glyph[c.level])}</span>
      <div class="gtext"><strong>${esc(c.title)}</strong>${c.detail ? `<span title="${esc(c.detail)}">${esc(c.detail)}</span>` : ""}</div>
      ${c.fix ? `<button class="btn small primary" data-act="fix" data-fix="${esc(c.fix)}">Fix</button>` : ""}</li>`;
  };
  const groups = GLANCE_AREAS.map(([id, label, icon]) => {
    const items = all.filter((c) => (c.area || "routers") === id).sort((a, b) => order[a.level] - order[b.level]);
    if (!items.length) return "";
    const worst = items[0].level, probs = items.filter((c) => c.level === "bad" || c.level === "warn").length;
    return `<section class="glance-group ${worst}"><h4><span class="gicon">${ico(icon)}</span>${label}<em class="${probs ? worst : ""}">${probs ? `${probs} to fix` : "all good"}</em></h4>
      <ul>${items.map(row).join("")}</ul></section>`;
  }).join("");
  return `<div class="card glance">${head}<div class="glance-groups">${groups}</div></div>`;
}

/* Internet Health: is the connection steady? A verdict, the last week as seven day cells (a cell lights up on a day the
   internet dropped - a router's link restarting or the Jio Gateway's address changing), latency from the latest speed
   test, and how long the fibre has been up. The addresses live on the Network Path above. */
const IH = { t: 0, drops: null, busy: false };
async function ihLoad() {
  if (IH.busy || Date.now() - IH.t < 5 * 60e3) return;
  IH.busy = true;
  try {
    const a = await api("/api/activity");
    IH.drops = (a.events || []).filter((e) => e.kind === "network" && /restarted|went down|offline|reconnect|IPv4 changed/i.test(e.title || ""))
      .map((e) => ({ t: e.t * 1000, title: e.title }));
    IH.t = Date.now();
    const el = $("#inet-health"); if (el && state.summary) el.outerHTML = internetTile(state.summary.jio, state.summary.jio && !state.summary.jio.error, {}, true);
  } catch { IH.t = Date.now() - 4 * 60e3; } finally { IH.busy = false; }
}
function internetTile(jio, jioOk, wanPort, fromLoad) {
  if (!fromLoad) ihLoad();
  if (!jioOk) return tile({ icon: "globe", label: "Internet Health", id: "inet-health", value: jio?.pending ? "Connecting" : "Unknown", tone: jio?.pending ? "" : "bad", meta: esc(jio?.error || "Jio Gateway not read") });
  const up = (!jio.wan.ipv4_state || /^connected$/i.test(jio.wan.ipv4_state)) && !!jio.wan.ipv4;   // the internet itself, over IPv4
  const port = wanPort?.uptime ? wanPort : (jio.stats?.ports || []).find((x) => x.port === "WAN") || {};
  const uptime = (port.uptime || "").replace(/(\d+)\s*Days?\s+(\d+):(\d+):\d+/i, (_, dd, hh) => `${dd}d ${Number(hh)}h`);
  // the last seven days, oldest first
  const day0 = new Date(); day0.setHours(0, 0, 0, 0);
  const days = Array.from({ length: 7 }, (_, i) => { const st = day0.getTime() - (6 - i) * 864e5; return { st, en: st + 864e5, today: i === 6 }; });
  const drops = IH.drops || [], week = drops.filter((x) => x.t >= days[0].st);
  for (const dd of days) dd.n = week.filter((x) => x.t >= dd.st && x.t < dd.en);
  const last = drops.length ? drops.reduce((m, x) => (x.t > m.t ? x : m)) : null;
  const sp = (state.speed?.results || []).filter((r) => r.status === "ok" && r.ping != null).at(-1);
  const verdict = !up ? ["bad", "Offline"] : IH.drops === null ? ["", "Checking"] : week.length ? ["warn", week.length === 1 ? "1 Drop" : `${week.length} Drops`] : ["ok", "Steady"];
  const dayName = (dd) => dd.today ? "Today" : new Date(dd.st).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  const cell = (dd) => `<i class="${dd.n.length ? "drop" : "fine"}${dd.today ? " today" : ""}" title="${esc(dayName(dd))}: ${dd.n.length ? esc(dd.n.map((x) => `${clock(x.t / 1000)} ${x.title}`).join("\n")) : "no drops"}">
      <b>${dd.n.length || ""}</b><span>${esc(new Date(dd.st).toLocaleDateString(undefined, { weekday: "narrow" }))}</span></i>`;
  return tile({ icon: "globe", label: "Internet Health", tone: verdict[0], id: "inet-health", cls: "ih-tile",
    valueHtml: `<span class="status-line"><span class="pulse ${verdict[0] || "ok"}"></span>${verdict[1]}</span>`,
    extra: `<div class="ih-week" aria-label="Drops in the last 7 days">${days.map(cell).join("")}</div>
      ${sp ? `<div class="ih-lat" title="From the speed test at ${esc(clock(sp.t))}"><span><em>Latency</em><b>${Math.round(sp.ping)}</b> ms</span>
        ${sp.jitter != null ? `<span><em>Jitter</em><b>${Math.round(sp.jitter)}</b> ms</span>` : ""}${sp.loaded != null ? `<span><em>Busy</em><b>${Math.round(sp.loaded)}</b> ms</span>` : ""}</div>` : ""}`,
    meta: `${uptime ? `Fibre up ${esc(uptime)}` : "Jio Fibre"}${last ? ` · last drop ${esc(new Date(last.t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))}` : IH.drops ? " · no drops on record" : ""}` });
}
/* Clients split by band: one segmented bar (no axis), parts named in the legend line under it. */
function bandBar(n5, n24, total) {
  const other = Math.max(0, total - n5 - n24), seg = (n, cls) => n ? `<i class="seg ${cls}" data-w="${(n / Math.max(1, total)) * 100}"></i>` : "";
  return `<div class="bandbar" role="img" aria-label="${n5} on 5 GHz, ${n24} on 2.4 GHz, ${other} on MLO or wired">${seg(n5, "s1")}${seg(n24, "s2")}${seg(other, "s3")}</div>
    <div class="bandlegend"><span><i class="sw s1"></i>5 GHz <b>${n5}</b></span><span><i class="sw s2"></i>2.4 GHz <b>${n24}</b></span>${other ? `<span><i class="sw s3"></i>MLO / wired <b>${other}</b></span>` : ""}</div>`;
}
/* Network Path: Internet → Jio Gateway → TP-Link Router → Home Network, with labelled links. */
const shortV6 = (a) => { if (!a) return ""; const p = a.split(":"); return p.length > 5 ? `${p.slice(0, 2).join(":")}:…:${p.slice(-2).join(":")}` : a; };
/* Network Path: four devices joined by two-lane cables. Download dashes run towards home (blue), upload dashes run
   back out (orange); each lane's pace follows the live speed and a lane with nothing moving rests. The link type sits
   above each cable and its subnet below. Narrow cards turn it on its side: devices down the left, cables running down. */
/* every device at home: the TP-Link Router's clients plus the Jio Gateway's, leaving out the TP-Link Router itself
   (it is one of the Jio Gateway's clients) */
let npGpon = "";
function npDevices(tp = state.summary?.tplink, jio = state.summary?.jio, tpLive) {
  const tpN = tpLive ?? (tp && !tp.error ? tp.clients.length : 0), wan = tp && !tp.error ? tp.wan?.ipv4 : "";
  const jioN = jio && !jio.error ? (jio.lan_clients || []).filter((c) => !wan || (c.ipv4 || c.ip) !== wan).length : 0;
  return { n: tpN + jioN, title: `${tpN + jioN} devices: ${tpN} on the TP-Link Router, ${jioN} on the Jio Gateway` };
}
/* device drawings for the Network Path circles: a soft tinted body with a fine outline */
const NP_ICO = {
  internet: `<circle class="t" cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="3.9" ry="9"/><path d="M3.8 8.6h16.4M3.8 15.4h16.4"/>`,
  gateway: `<rect class="t" x="2.8" y="9.5" width="18.4" height="8.6" rx="2.2"/><path d="M12 9.5V7.2a2.6 2.6 0 0 1 2.6-2.6h4.6"/><path d="M6.6 13.8h.01M9.3 13.8h.01M12 13.8h.01"/><path d="M15.4 13.8h2.6M6 18.1v1.7M18 18.1v1.7"/>`,
  router: `<rect class="t" x="2.8" y="12" width="18.4" height="7.4" rx="2.1"/><path d="M6.2 12 4.9 5.2M17.8 12l1.3-6.8M12 12V7.4"/><path d="M9.6 5a3.4 3.4 0 0 1 4.8 0"/><path d="M6.6 15.7h.01M9.3 15.7h.01M12 15.7h.01M15.4 15.7h2.6"/>`,
  // a house's weight sits in its wide body, so it reads low when boxed-centred: drawn a touch higher to look centred
  home: `<g transform="translate(0 -1.1)"><path class="t" d="M5.4 10v10h13.2V10L12 4.6z"/><path d="M3.2 11.6 12 4.4l8.8 7.2"/><path d="M8.9 14.6a4.4 4.4 0 0 1 6.2 0M10.6 16.6a2 2 0 0 1 2.8 0"/><path d="M12 18.6h.01"/></g>`,
};
const npIco = (k) => `<svg class="np-svg" viewBox="0 0 24 24" aria-hidden="true">${NP_ICO[k]}</svg>`;
function networkFlow(tp, jio) {
  const tpOk = tp && !tp.error, jioOk = jio && !jio.error, wg = tp?.wireguard || {}, st = tpOk ? storageNumbers(tp.storage) : {};
  const fact = (k, v) => (v === undefined || v === null || v === "") ? "" : `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`;
  const tag = (tone, t) => `<em class="np-tag ${tone}">${esc(t)}</em>`;
  const addr = (full, shown) => `<span class="mono" title="${esc(full || "")}">${esc(shown || full || "none")}</span>`;
  const cable = (l) => !l ? "" : `
      <div class="np-cable${l.ok === false ? " down" : ""}" aria-hidden="true">
        <span class="np-lt"><b>${esc(l.name)}</b>${l.sub ? ` <span class="mono">${esc(l.sub)}</span>` : ""}</span>
        <span class="np-lane dn"></span><span class="np-lane up"></span>
        <span class="np-lb mono">${esc(l.addr || "")}</span>
      </div>`;
  const total = npDevices(tp, jio);
  // the live Jio reading carries no fibre (GPON) state, so keep the last one the full reading gave
  if (jioOk && jio.wan.gpon) npGpon = jio.wan.gpon;
  const gpon = jioOk ? (jio.wan.gpon || npGpon) : "";
  // Internet is fine when the Jio Gateway's IPv4 link is up and the fibre is in service (O5); unknown when not read
  const v4Up = jioOk && (!jio.wan.ipv4_state || /^connected$/i.test(jio.wan.ipv4_state)) && !!jio.wan.ipv4;
  const inetOk = jioOk ? v4Up && (!gpon || gpon === "O5") : undefined;
  const node = ({ icon, title, sub, ok, facts, link, tab, count }) => {
    const state = ok === true ? "working" : ok === false ? "problem" : "not read";
    const dot = ok === true ? `<i class="np-ok"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.6 6.3 5 8.6l4.4-5"/></svg></i>`
      : ok === false ? `<i class="np-bad"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3.4 3.4l5.2 5.2M8.6 3.4 3.4 8.6"/></svg></i>` : "<i></i>";
    const ic = tab ? `<button type="button" class="np-ic go" data-act="sec-go" data-tab="${tab}" title="Open ${esc(title)} (${state})" aria-label="Open ${esc(title)}">${npIco(icon)}${dot}${count ? `<b class="np-count" id="flow-total" title="${esc(count.title)}">${count.n}</b>` : ""}</button>`
      : `<div class="np-ic" title="${esc(title)}: ${state}">${npIco(icon)}${dot}</div>`;
    return `
    <li class="np-node ${ok === true ? "ok" : ok === false ? "bad" : ""}">
      ${ic}
      ${cable(link)}
      <div class="np-hd"><h4>${esc(title)}</h4><small>${esc(sub || "")}</small></div>
      <dl class="np-facts">${facts.join("")}</dl>
      ${link ? `<div class="np-vl${link.ok === false ? " down" : ""}"><b>${esc(link.name)}</b>${link.sub ? ` · <span class="mono">${esc(link.sub)}</span>` : ""}${link.addr ? ` · <span class="mono">${esc(link.addr)}</span>` : ""}</div>` : ""}
    </li>`; };
  const v6 = jioOk && jio.wan.ipv6.length, up = jioOk ? (jio.stats?.ports?.find((x) => x.port === "WAN")?.uptime || "") : "";
  const upShort = up.replace(/(\d+)\s*Days?\s+(\d+):(\d+):\d+/i, (_, dd, hh) => `${dd}d ${Number(hh)}h`);
  const tpS = tpOk ? Number(tp.wan?.uptime_s) : NaN;   // how long the TP-Link Router's link to the Jio Gateway has been up
  const tpUp = tpS >= 0 ? (tpS >= 86400 ? `${Math.floor(tpS / 86400)}d ${Math.floor(tpS % 86400 / 3600)}h` : tpS >= 3600 ? `${Math.floor(tpS / 3600)}h ${Math.floor(tpS % 3600 / 60)}m` : `${Math.floor(tpS / 60)}m`) : "";
  const lan = tpOk ? `${(tp.lan_ip || "192.168.0.1").split(".").slice(0, 3).join(".")}.0/24` : "";
  return `<section class="card np" aria-label="Network path">
    <div class="card-head"><div class="t"><span class="chipicon">${ico("route")}</span><h3>Network Path</h3></div>
      <span class="np-live"><span class="np-key dn" title="Download">${ico("down")}</span><span id="flow-dn">—</span><span class="np-key up" title="Upload">${ico("up")}</span><span id="flow-up">—</span><span class="np-u">Mbps</span></span></div>
    <ol class="np-row">
      ${node({ icon: "internet", title: "Internet", sub: "Jio Fibre (ISP)", ok: inetOk,
        link: { name: "Fibre", sub: gpon ? `GPON ${gpon}` : "", ok: jioOk && gpon ? gpon === "O5" : undefined },
        facts: jioOk ? [fact("IPv4", `${addr(jio.wan.ipv4)} ${jio.wan.cgnat ? tag("warn", "CGNAT") : tag("ok", "public")}`),
          fact("IPv6", v6 ? `${addr(jio.wan.ipv6[0], shortV6((jio.wan.ipv6[0] || "").split("/")[0]))} ${tag("ok", "public")}` : tag("bad", "down")),
          fact("Up", upShort ? esc(upShort) : "")] : [fact("Status", esc(jio?.error || "not read"))] })}
      ${node({ icon: "gateway", tab: "jio", title: "Jio Gateway", sub: `${jioOk ? jio.model : "JCO4032"} · main gateway`, ok: jioOk ? true : false,
        link: { name: "Ethernet", ok: tpOk && jioOk ? !!tp.wan?.ipv4 : undefined, addr: "192.168.29.0/24" },
        facts: jioOk ? [fact("LAN", addr("192.168.29.1")),
          fact("Clients", `${jio.lan_clients.length} ${jio.lan_clients.length === 1 ? "device" : "devices"}`),
          fact("Firewall", `${jio.ipv4_rules.length} IPv4 · ${jio.ipv6_rules.length} IPv6 rules`)] : [fact("Status", esc(jio?.error || "not read"))] })}
      ${node({ icon: "router", tab: "tplink", title: "TP-Link Router", sub: tpOk ? tp.model : "Archer", ok: tpOk ? !!tp.wan?.ipv4 : false,
        link: { name: "Wi-Fi · LAN", ok: tpOk ? true : undefined, addr: lan },
        facts: tpOk ? [fact("WAN", addr(tp.wan.ipv4)),
          fact("IPv6", addr(tp.wan.ipv6, shortV6(tp.wan.ipv6))),
          fact("Up", tpUp ? esc(tpUp) : "")] : [fact("Status", esc(tp?.error || "not read"))] })}
      ${node({ icon: "home", tab: "routing", count: total, title: "Home Network", sub: tpOk ? `LAN ${tp.lan_ip}` : "", ok: tpOk ? true : undefined,
        facts: tpOk ? [fact("Clients", `<span id="flow-clients">${tp.clients.length}</span> · IPv4 only`),
          fact("WireGuard", wg.enabled ? `on · <span id="flow-wg">${(wg.connected || []).length}</span> connected` : "off"),
          fact("NAS", st.free ? `${st.free} GB free` : "no disk")] : [] })}
    </ol>
  </section>`;
}
/* each lane's dashes move faster the more data it carries (one dash every ~1.1 s idle-ish, ~0.12 s at 100+ Mbps);
   a lane carrying almost nothing rests */
function flowPace(dn, up) {
  const el = $(".np"); if (!el) return;
  const pace = (bps) => Math.max(0.12, 1.1 - Math.log10(1 + bps / 1e6) * 0.5).toFixed(2) + "s";
  const set = (k, v) => { if (el.style.getPropertyValue(k) !== v) el.style.setProperty(k, v); };
  set("--np-dn", pace(dn)); set("--np-up", pace(up));
  el.classList.toggle("dn-idle", dn < 20e3); el.classList.toggle("up-idle", up < 20e3);
  const w = (id, v) => { const t = $(id), tx = fmtMbps(v); if (t && t.textContent !== tx) t.textContent = tx; };
  w("#flow-dn", dn); w("#flow-up", up);
}

// ---- TP-Link ----------------------------------------------------------------------------
/* Wi-Fi networks (access points). Drawn at once from the summary (names and on/off only); the full list with
   switches comes from /api/tplink/wifi when the tab opens. Switching off a main network asks first, and warns
   harder when this PC is connected through that band. */
const WIFI_SEC = { psk_sae: "WPA2/WPA3", sae: "WPA3", psk: "WPA2", none: "open" };
function pcOnNetwork(n, pc) {
  const link = (pc?.link || "").toLowerCase();
  if (!link || link === "wired" || n.group !== "main") return false;
  if (n.id === "mlo_host") return link.includes("mlo");
  return n.id.endsWith("_2g") ? link.includes("2.4") : link.includes("5") && !link.includes("2.4") && !link.includes("mlo");
}
// full-width card, one column per kind of network (main / guest / IoT), so it stays about three rows tall
const WIFI_GROUPS = [["main", "Main", "switching off asks first"], ["guest", "Guest", "visitors, no LAN access"], ["iot", "IoT", "smart-home devices"]];
const wifiGroupOf = (band) => (/^guest/i.test(band) ? "guest" : /^iot/i.test(band) ? "iot" : "main");
function tpWifiCard(tp) {
  const w = state.tpWifi, busy = state.tpWifiBusy;
  const reload = `<button class="btn small ghost icon" data-act="tp-wifi-reload" title="Read again"${busy ? " disabled" : ""}>${ico("refresh")}</button>`;
  // before the full list arrives: names and on/off from the summary, no switches yet
  const nets = w ? w.networks : (tp?.wifi || []).map((x) => ({ id: "", group: wifiGroupOf(x.band), ssid: x.ssid, label: x.band, enabled: x.enabled }));
  const row = (n) => {
    const mine = w && pcOnNetwork(n, w.pc);
    const detail = [n.label, WIFI_SEC[n.security] || n.security, n.enabled && n.channel && n.channel !== "N/A" ? `ch ${n.channel}` : "", n.hidden ? "hidden" : "",
      n.held_off ? "held off by schedule / button" : "", mine ? "this PC" : ""].filter(Boolean).join(" · ");
    const ctl = w
      ? `<button class="switch${n.enabled ? " on" : ""}" role="switch" aria-checked="${n.enabled}" data-act="tp-wifi-toggle" data-id="${esc(n.id)}"${busy ? " disabled" : ""}
          title="Switch ${esc(n.ssid)} ${n.enabled ? "off" : "on"}" aria-label="${esc(n.ssid)} (${esc(n.label)})"><i></i></button>`
      : chip(`${n.enabled ? "ok" : "neutral"} fixed-state`, n.enabled ? "on" : "off");
    return `<li class="${n.enabled ? "" : "off"}"><span class="sicon">${ico(n.group === "guest" ? "users" : n.group === "iot" ? "cpu" : "wifi")}</span>
      <div><strong>${esc(n.ssid)}</strong><p>${esc(detail)}</p></div>${ctl}</li>`;
  };
  const allRow = (list) => {
    const n = list.filter((x) => x.enabled).length, on = n > 0;
    return `<li class="wifiall${on ? "" : " off"}"><span class="sicon">${ico("power")}</span>
      <div><strong>All Guest Wi-Fi</strong><p>${n} of ${list.length} on · one switch for every guest band</p></div>
      <button class="switch${on ? " on" : ""}" role="switch" aria-checked="${on}" data-act="tp-wifi-guest-all"${busy ? " disabled" : ""}
        title="Switch all guest Wi-Fi ${on ? "off" : "on"}" aria-label="All guest Wi-Fi"><i></i></button></li>`;
  };
  const cols = WIFI_GROUPS.map(([g, name, note]) => {
    const list = nets.filter((n) => n.group === g);
    const top = g === "guest" && w && list.length > 1 ? allRow(list) : "";
    return list.length ? `<section><h4 class="sechead">${name} <span>${note}</span></h4><ul class="seclist wifilist">${top}${list.map(row).join("")}</ul></section>` : "";
  }).join("");
  const on = nets.filter((n) => n.enabled).length;
  return card("wifi", "Wi-Fi Networks", nets.length
      ? `<div class="wifigroups">${cols}</div>${state.tpWifiError ? `<p class="err small">${esc(state.tpWifiError)}</p>` : ""}`
      : `<div class="empty">No Wi-Fi data</div>`,
    `<span class="row"><span class="muted small">${on} of ${nets.length} on</span>${reload}</span>`);
}
async function loadTpWifi() {
  state.tpWifiBusy = true; drawTpWifi();
  try { state.tpWifi = await api("/api/tplink/wifi"); state.tpWifiError = null; }
  catch (e) { state.tpWifiError = e.message; }
  finally { state.tpWifiBusy = false; drawTpWifi(); }
}
function drawTpWifi() {
  const el = $("#tp-wifi"); if (!el) return;
  el.innerHTML = tpWifiCard(state.summary?.tplink); fillIcons?.(el);
}
async function toggleTpWifi(id, btn) {
  const n = state.tpWifi?.networks.find((x) => x.id === id); if (!n) return;
  const on = !n.enabled; let confirm = false;
  const restart = "To apply this the router restarts all of its Wi-Fi, so every Wi-Fi device in the house - on every network - drops for a short while (usually under a minute) and then reconnects by itself. Devices on a cable are not affected.";
  const onWifi = (state.tpWifi.networks || []).some((x) => x.enabled && pcOnNetwork(x, state.tpWifi.pc));
  const here = onWifi ? " The computer RouterDash runs on is on Wi-Fi too, so RouterDash loses the router for that moment and catches up afterwards." : "";
  if (!on && n.group === "main") {
    const mine = pcOnNetwork(n, state.tpWifi.pc);
    const msg = `Switch off ${n.ssid} (${n.label})? Every device on it disconnects. ${restart}` +
      (mine ? " This PC is connected through it: RouterDash loses the router until the PC reconnects another way (cable or another network)." : here);
    if (!(await confirmBox("Switch off Wi-Fi network", msg, "Switch off", true))) return;
    confirm = true;
  } else if (!(await confirmBox(`Switch ${on ? "on" : "off"} ${n.ssid}`, `${on ? "Switch on" : "Switch off"} ${n.ssid} (${n.label})? ${restart}${here}`, on ? "Switch on" : "Switch off", !on))) return;
  busy(btn, async () => {
    const r = await api(`/api/tplink/wifi/${encodeURIComponent(id)}`, { enable: on, confirm });
    Object.assign(n, r.network);
    toast(`${n.ssid} is ${on ? "on" : "off"}`);
    drawTpWifi();
  });
}
async function toggleTpWifiGuestAll(btn) {
  const nets = state.tpWifi?.networks || [], list = nets.filter((x) => x.group === "guest"); if (!list.length) return;
  const on = !list.some((x) => x.enabled);
  const names = list.map((x) => x.label).join(" + ");
  const restart = "To apply this the router restarts all of its Wi-Fi once, so every Wi-Fi device in the house - on every network - drops for a short while (usually under a minute) and then reconnects by itself. Devices on a cable are not affected.";
  const here = nets.some((x) => x.enabled && pcOnNetwork(x, state.tpWifi.pc)) ? " The computer RouterDash runs on is on Wi-Fi too, so RouterDash loses the router for that moment and catches up afterwards." : "";
  const who = on ? "" : " Every guest connected now is disconnected and can't rejoin until you switch it back on.";
  if (!(await confirmBox(`Switch ${on ? "on" : "off"} all guest Wi-Fi`, `${on ? "Switch on" : "Switch off"} every guest network (${names}) in one go?${who} ${restart}${here}`,
    on ? "Switch all on" : "Switch all off", !on))) return;
  busy(btn, async () => {
    const r = await api("/api/tplink/wifi-guest", { enable: on });
    for (const n of r.networks || []) Object.assign(nets.find((x) => x.id === n.id) || {}, n);
    toast(`All guest Wi-Fi is ${on ? "on" : "off"}`);
    drawTpWifi();
  });
}
function renderTplink(tp) {
  const el = $("#tab-tplink");
  if (!tp || tp.error) { el.innerHTML = errCard(tp?.error || "No data"); return; }
  const pd = { prefix: "on (LAN gets IPv6)", non_temp: "off (router only)" }[tp.wan.prefix_delegation] || tp.wan.prefix_delegation;
  const st = tp.storage, sd = tp.secure_dns, sn = storageNumbers(st);
  const keep = $("#tp-extra");    // the Additional Settings card keeps any unsaved edits across refreshes
  el.innerHTML = `<div class="g3">
    ${card("router", `TP-Link Router · ${tp.model}`, `${kv([["Hardware", tp.hardware], ["Firmware", tp.firmware], ["LAN", tp.lan_ip, 1], ["LAN MAC", tp.lan_mac, 1]])}
      <div class="duo ld-duo"><div><div class="ld-k"><i class="sw s1"></i><span id="live-cpu-t">CPU ${tp.cpu ?? "?"}%</span></div><div class="meter s1"><i id="live-cpu" data-w="${tp.cpu || 0}"></i></div></div>
      <div><div class="ld-k"><i class="sw s2"></i><span id="live-mem-t">Memory ${tp.mem ?? "?"}%</span></div><div class="meter s2 ${tp.mem > 85 ? "warn" : ""}"><i id="live-mem" data-w="${tp.mem || 0}"></i></div></div></div>
      <div class="spark tall nolegend" id="spark-load"></div>`, `<span class="rchip done live"><span class="dot"></span>live</span>`)}
    ${card("activity", "Live Throughput", `<div class="tpt">
      <div class="tpt-figs">${[["dn", "down", "Download", "live-down", tp.speed.down_bps], ["up", "up", "Upload", "live-up", tp.speed.up_bps]].map(([k, ic, name, id, v]) =>
        `<div class="tpt-fig ${k}"><div class="tpt-k"><i class="dk ${k}">${ico(ic)}</i>${name}</div><div class="tile"><div class="value" id="${id}">${fmtMbps(v)}<span class="unit">Mbps</span></div></div><div class="tpt-sub" id="tpt-${k}"></div></div>`).join("")}</div>
      <div class="spark tall nolegend" id="spark-tp"></div>
      <div class="tpt-foot" id="live-tp-hint"></div></div>`, `<span class="rchip done live" id="live-badge-tp"><span class="dot"></span>live</span>`)}
    ${card("globe", "Internet side (WAN)", kv([["IPv4", tp.wan.ipv4, 1], ["Gateway", tp.wan.gateway, 1], ["DNS", tp.wan.dns.join(", "), 1], ["Type", tp.wan.type], ["WAN MAC", tp.wan.mac, 1], ["Uptime", fmtUptime(tp.wan.uptime_s)]]))}
  </div>
  <h4 class="tp-sec">Internet &amp; DNS</h4>
  <div class="g3">
    ${card("link", "IPv6", kv([["Status", tp.wan.ipv6_enabled ? "on" : "off"], ["Address", tp.wan.ipv6 || "none", 1], ["Gateway", tp.wan.ipv6_gateway, 1], ["Type", tp.wan.ipv6_type], ["Prefix delegation", pd], ["LAN IPv6", tp.lan_ipv6.prefix || "none (IPv4 only)"]]))}
    ${card("lock", "Secure DNS", `${kv([["Protocol", sd.mode === "dot" ? "DNS over TLS (DoT)" : sd.mode === "doh" ? "DNS over HTTPS (DoH)" : "off"],
        ["Mode", sd.strict ? "Strict - no fallback to plain DNS" : "Opportunistic - falls back to plain DNS"]])}
        ${sd.servers.length ? `<div class="stack">${sd.servers.map((x, i) => `<div class="row"><span class="chip ${i ? "neutral" : "ok"}">${i ? "Secondary" : "Primary"}</span><span class="mono">${esc(x)}</span></div>`).join("")}</div>` : `<p class="muted">No servers configured.</p>`}`,
        chip(sd.mode && sd.mode !== "none" ? "ok" : "warn", sd.mode && sd.mode !== "none" ? "encrypted" : "plain", sd.mode && sd.mode !== "none" ? "lock" : "alert"))}
    ${card("key", "VPN client", kv([["State", tp.vpn_client.enabled ? "on" : "off"], ["Server", tp.vpn_client.endpoint, 1], ["Tunnel address", tp.vpn_client.address, 1]]),
        chip(tp.vpn_client.enabled ? "info" : "neutral", tp.vpn_client.enabled ? "connected" : "off"))}
  </div>
  <h4 class="tp-sec">Wi-Fi</h4>
  <div id="tp-wifi">${tpWifiCard(tp)}</div>
  <div class="mt" id="tp-extra">${wxCard()}</div>
  <h4 class="tp-sec">Devices</h4>
  <div class="g3">
    <div class="span2">${card("users", `Clients (${tp.clients.length})`, table(["Name", "IP", "MAC", "Link", ""], tp.clients.map((c) => `<tr>${tdh(`<strong>${esc(c.name || "—")}</strong>`)}${td(c.ip, "mono nowrap")}${td(c.mac, "mono nowrap")}${tdh(chip(`${/5G/i.test(c.link) ? "info" : "neutral"} fixed-band`, c.link || "?"))}
      <td class="actions"><button class="btn small" data-act="client-rename" data-mac="${esc(c.mac)}" data-name="${esc(c.name)}">${ico("edit")}Rename</button>
      <button class="btn small danger" data-act="client-block" data-mac="${esc(c.mac)}" data-name="${esc(c.name)}" data-ip="${esc(c.ip)}">${ico("x")}Block</button></td></tr>`)))}</div>
    <div class="stack">${card("shield", "Blocked Devices", `<div id="tp-blocked">${blockedTable()}</div>
      <p class="hint">Blocked devices can still join Wi-Fi but get no internet. Uses the TP-Link Router's Access Control (deny list).</p>`)}
      <div id="tp-iso">${isolationCard()}</div></div>
  </div>`;
  if (keep) $("#tp-extra").replaceWith(keep);
}

// ---- Jio ---------------------------------------------------------------------------------
/* "60 Days 02:39:35" -> 60 d 2 h 39 m, and the moment the link came up */
function jioUpParts(u) { const m = String(u || "").match(/(\d+)\s*Days?\s+(\d+):(\d+):(\d+)/i) || String(u || "").match(/()(\d+):(\d+):(\d+)/);
  return m ? { d: Number(m[1] || 0), h: Number(m[2]), m: Number(m[3]), s: Number(m[4]) } : null; }
function jioUptime(u) { const p = jioUpParts(u); if (!p) return esc(u || "—");
  const part = (v, unit) => `${v}<span class="unit">${unit}</span>`;
  return [p.d ? part(p.d, p.d === 1 ? "day" : "days") : "", part(p.h, "h"), p.d ? "" : part(p.m, "min")].filter(Boolean).join(" "); }
function jioSince(u, t) { const p = jioUpParts(u); if (!p || !t) return "";     // t: when the gateway reported it
  const at = new Date(t * 1000 - ((p.d * 24 + p.h) * 3600 + p.m * 60 + p.s) * 1000);
  return `<div class="jt-line"><span>Up since</span><b>${esc(at.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))}</b></div>`; }
/* the Jio Gateway's own clients, named, for its tile */
function jioMini() {
  const list = state.jioClients?.clients; if (!list) return `<div class="jt-line"><span>Reading clients…</span></div>`;
  if (!list.length) return "";
  return list.slice(0, 3).map((c) => `<div class="jt-dev">${ico(c.link === "wifi" ? "wifi" : "link")}<span>${esc(c.name || c.mac)}</span></div>`).join("")
    + (list.length > 3 ? `<div class="jt-line"><span>+${list.length - 3} more</span></div>` : "");
}
function renderJio(j) {
  const el = $("#tab-jio");
  if (!j || j.error) { el.innerHTML = errCard(j?.error || "No data"); return; }
  const wanPort = j.stats?.ports?.find((p) => p.port === "WAN") || {};
  const L = state.jioLoad?.data;
  el.innerHTML = `<div class="g4">
    ${tile({ icon: "cpu", label: "CPU · Jio Gateway", value: L ? Math.round(L.cpu) : "—", unit: "%", id: "jio-cpu-tile", meter: L ? L.cpu : 0,
      meta: "", extra: `<div class="spark" id="spark-jio-cpu"></div>` })}
    ${tile({ icon: "disk", label: "Memory · Jio Gateway", value: L ? Math.round(L.mem_used) : "—", unit: "%", id: "jio-mem-tile", meter: L ? L.mem_used : 0,
      meta: "", extra: `<div class="spark" id="spark-jio-mem"></div>` })}
    ${tile({ icon: "fiber", label: "WAN Link", value: "—", valueHtml: jioUptime(wanPort.uptime), tone: j.wan.gpon === "O5" ? "ok" : "warn", cls: "jt",
      extra: `<div class="jt-body">${jioSince(wanPort.uptime, j.read_t)}<div class="jt-line"><span>Now</span><b id="jio-wan-now" class="dirv"><i class="dk dn" title="Download">${ico("down")}</i><span id="jwn-dn">—</span><i class="dk up" title="Upload">${ico("up")}</i><span id="jwn-up">—</span><small>Mbps</small></b></div></div>`,
      meta: `GPON ${esc(j.wan.gpon || "?")}${j.wan.gpon === "O5" ? " (in service)" : ""} · MAP-T ${j.mapt_enabled == null ? "unknown" : j.mapt_enabled ? "on" : "off"}` })}
    ${tile({ icon: "users", label: "Clients · Jio Gateway", value: j.lan_clients.length, unit: "devices", id: "jio-clients-tile", cls: "jt",
      extra: `<div class="jt-body" id="jio-clients-mini">${jioMini()}</div>`, meta: "Wi-Fi + wired, with a gateway address" })}
  </div>
  <div class="g3 mt">
    ${card("globe", "WAN IPv4", kv([["Address", `${j.wan.ipv4} / ${j.wan.ipv4_mask}`, 1], ["State", j.wan.ipv4_state], ["DNS", j.wan.dns4, 1]]) +
        `<p class="hint">${j.wan.cgnat ? "This is a CGNAT (shared private) address. Nothing on the internet can reach you over IPv4." : "Public IPv4."}</p>`,
        chip(j.wan.cgnat ? "warn" : "ok", j.wan.cgnat ? "CGNAT" : "public"))}
    ${card("link", "WAN IPv6", kv([["Address", j.wan.ipv6.join(", "), 1], ["State", j.wan.ipv6_state], ["Type", j.wan.ipv6_type], ["DNS", j.wan.dns6, 1]]),
        chip(j.wan.ipv6.length ? "ok" : "bad", j.wan.ipv6.length ? "online" : "down"))}
    ${card("home", "LAN IPv6", kv([["Gateway address", j.lan_ipv6.address, 1], ["Prefix length", `/${j.lan_ipv6.prefix_len}`], ["Prefix delegation", j.lan_ipv6.prefix_delegation ? "on" : "off"]]))}
  </div>
  <div class="g3 mt">
    ${card("fiber", `Jio Gateway · ${j.model}`, kv([["Role", "Main gateway (ISP)"], ["Firmware", j.firmware], ["Serial", j.serial], ["GPON", j.wan.gpon], ["MAP-T", j.mapt_enabled == null ? "unknown" : j.mapt_enabled ? "on" : "off"], ["WAN uptime", wanPort.uptime]]), `<span class="row jio-age" id="jio-details-age"></span>`)}
    <div class="slot" id="jio-sys"></div>
    <div class="slot" id="jio-lan"></div>
  </div>
  <div class="g2 mt">
    ${card("wifi", "Wi-Fi networks", table(["SSID", "Security"], j.wifi.map((w) => `<tr>${td(w.ssid)}${td(w.security)}</tr>`)))}
    ${card("activity", "Port Health", table(["Port", "Packets in", "Packets out", "Dropped", "Errors", "Up"], (j.stats?.ports || []).map((p) => `<tr>${td(p.port)}${td(Number(p.rx_pkts).toLocaleString())}${td(Number(p.tx_pkts).toLocaleString())}${tdh(chip(p.drop_rx + p.drop_tx ? "warn" : "ok", String(p.drop_rx + p.drop_tx)))}${tdh(chip(p.err_rx + p.err_tx ? "bad" : "ok", String(p.err_rx + p.err_tx)))}${td(p.uptime)}</tr>`)) +
        `<p class="hint">Byte totals are left out on purpose: on this firmware they wrap at 4 GB and, measured against the live WAN speed, miss about 90% of the traffic (most of it takes a hardware fast path). Usage figures come from the TP-Link Router.</p>`)}
  </div>
  <div class="mt" id="jio-clients"></div>
  <div class="mt" id="jio-security"></div>`;
  applyMeters(el); renderJioLoad(); renderJioClients(); renderJioDetails();
}

/* Jio Gateway CPU / memory. The gateway needs ~9 s per reading, so RouterDash reads it in the background every 15 s
   while this tab is open; the page asks every 5 s (instant, from the last reading) and redraws only these two tiles,
   and only when a new reading has arrived. No spinner: the tiles keep the last value until a newer one exists. */
async function pollJioLoad() {
  if (!["jio", "overview", "netmap"].includes(state.tab) || document.hidden || state.jioLoadBusy) return;
  state.jioLoadBusy = true;
  try {
    const r = await api("/api/jio/load");
    const changed = !state.jioLoad || r.t !== state.jioLoad.t || r.error !== state.jioLoad.error;
    state.jioLoad = r;
    if (changed) { renderJioLoad(); pbStart(); if (state.tab === "netmap" && nm.sel === "hub-jio") nmPopUpdate(); }
  } catch (_) { /* RouterDash itself unreachable - keep what is shown */ }
  finally { state.jioLoadBusy = false; }
}
setInterval(pollJioLoad, 5000);
/* Jio Gateway live view: WAN state, clients and port counters, read in the background every 20 s while the Jio tab
   is open (/api/jio/live answers at once with the last reading). The tab redraws only when a new reading arrives. */
async function pollJioLive() {
  if (state.tab !== "jio" || document.hidden || state.jioLiveBusy) return;
  state.jioLiveBusy = true;
  try {
    const r = await api("/api/jio/live");
    if (!r.data || r.t === state.jioLiveT) return;
    state.jioLiveT = r.t;
    const j = state.summary?.jio;
    if (j && !j.error) Object.assign(j, { wan: r.data.wan, lan_clients: r.data.lan_clients, stats: r.data.stats, read_t: r.t });
    if (!state.jioClientsLoading) state.jioClients = { clients: r.data.clients, t: r.t };
    if (state.tab === "jio" && j && !j.error) renderJio(j);
  } catch (_) { /* RouterDash itself unreachable - keep what is shown */ }
  finally { state.jioLiveBusy = false; }
}
setInterval(pollJioLive, 5000);
function renderJioLoad() {
  const r = state.jioLoad, d = r?.data;
  // Overview: the Jio half of the shared CPU / Memory tiles
  setLoadHalf("live-cpu-jio", d?.cpu); setLoadHalf("live-mem-jio", d?.mem_used);
  if ($("#spark-cpu")) drawLoadSparks();
  const hist = (r?.history || []).map((h) => ({ t: h.t, cpu: h.cpu, mem: h.mem }));
  for (const [k, val, meta] of [
    ["cpu", d?.cpu, d ? `user ${d.user}% · kernel ${d.kernel}% · IO ${d.io}%` : ""],
    ["mem", d?.mem_used, d ? `${d.mem_free}% free` : ""]]) {
    const el = $(`#jio-${k}-tile`); if (!el) continue;
    $(".value", el).innerHTML = tileValue(val == null ? "—" : Math.round(val), "%");
    const m = $(".meter > i", el);
    if (m) { m.style.width = `${val || 0}%`; m.parentElement.className = "meter" + (val > 90 ? " bad" : val > 75 ? " warn" : ""); }
    // a clock time, not "x s ago": the tiles only redraw when a new reading arrives
    const when = r?.t ? `at ${new Date(r.t * 1000).toLocaleTimeString()}` : r?.error ? "not readable yet" : "first reading in a few seconds";
    $(".meta", el).textContent = [meta, when].filter(Boolean).join(" · ");
    $(".meta", el).title = r?.error || "";
    sparkline($(`#spark-jio-${k}`), hist, k);
  }
}

/* Extra Jio pages (system, time, LAN/DHCP, security, Wi-Fi clients): loaded when the tab is opened, cached 5 min. */
/* Internet Config: the TP-Link Router's WAN settings, edited the way its own Internet / IPv6 pages save them. */
async function loadInternet() {
  state.internetError = null; renderInternet(true); loadQos();
  try { state.internet = await api("/api/tplink/internet"); } catch (e) { state.internetError = e.message; }
  renderInternet();
}
const DNS_MODE = { dynamic: "Automatic (from the Jio Gateway)", static: "Manual" };
const V6_MODE = { prefix: "Prefix delegation - LAN devices get public IPv6", non_temp: "Non-temporary address - only the router gets IPv6" };
const V6_CONFIG = { auto: "Auto", slaac: "SLAAC", dhcpv6: "DHCPv6", non_address: "None (prefix only)" };
const DOT_NAME = { dot: "DNS over TLS (DoT)", doh: "DNS over HTTPS (DoH)", none: "Off" };
const MAC_NAME = { default: "Router's own (default)", computer: "This computer's MAC", custom: "Custom" };
// rows here are already escaped markup (values pass through esc() where they are built)
const kvh = (rows) => `<dl class="kv">${rows.filter((r) => r && r[1]).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join("")}</dl>`;
function renderInternet(loading = false) {
  const el = $("#tab-internet"); if (!el) return;
  const n = state.internet;
  const reload = `<button class="btn small" data-act="internet-reload"${loading ? " disabled" : ""}>${ico("refresh")}${loading ? "Reading…" : "Reload"}</button>`;
  if (!n) { el.innerHTML = state.internetError ? errCard(state.internetError) : `<div class="g3 stale">${["IPv4", "IPv6", "WAN MAC Address"].map((t) => card("globe", t, `<p class="muted">Reading from the TP-Link Router…</p>`)).join("")}</div>`; return; }
  const v4 = n.ipv4, v6 = n.ipv6, sd = n.secure_dns, mac = n.mac;
  const up = (s) => chip(s === "connected" ? "ok" : "warn", s || "unknown");
  const dnsList = (a) => a.filter((x) => x && x !== "0.0.0.0" && x !== "::").map((x) => `<span class="mono">${esc(x)}</span>`).join("<br>") || "—";
  const edit = (act, ok = true) => ok ? `<button class="btn small" data-act="${act}">${ico("edit")}Edit</button>` : "";
  const v4Card = card("globe", "IPv4 · Internet", kvh([
      ["Connection", `${esc(v4.type_name || v4.type)} ${up(v4.status)}`], ["Address", `<span class="mono">${esc(v4.ip)}</span> / ${esc(v4.netmask)}`],
      ["Gateway", `<span class="mono">${esc(v4.gateway)}</span>`], ["DNS", `${esc(DNS_MODE[v4.dns_mode] || v4.dns_mode)}<br>${dnsList(v4.dns_mode === "static" ? v4.manual_dns : v4.dns)}`],
      ["MTU", esc(v4.mtu)], ["Host name", esc(v4.hostname)]]) +
      (v4.type !== "dhcp" ? `<p class="hint">Only Dynamic IP can be edited here - change the connection type on the router itself.</p>` : ""),
    edit("internet-ipv4", v4.type === "dhcp"));
  const v6Card = card("globe", "IPv6", kvh([
      ["IPv6", v6.enabled ? `${esc(v6.type_name || v6.type)} ${up(v6.status)}` : chip("warn", "off")],
      ["Address", v6.address ? `<span class="mono">${esc(v6.address)}</span>${v6.prefix_len ? ` /${esc(v6.prefix_len)}` : ""}` : "—"],
      ["Address mode", esc(V6_MODE[v6.ip_mode] || v6.ip_mode)], ["Assignment", esc(V6_CONFIG[v6.ip_config] || v6.ip_config)],
      ["DNS", `${esc(DNS_MODE[v6.dns_mode] || v6.dns_mode)}<br>${dnsList(v6.dns_mode === "static" ? v6.manual_dns : v6.dns)}`],
      ["LAN", esc({ slaac: "SLAAC", dhcpv6: "DHCPv6", rdnss: "RDNSS", ndp: "NDP proxy" }[v6.lan_assign] || v6.lan_assign || "—")]]) +
      `<p class="hint">Remote access (WireGuard) depends on this IPv6. Turning IPv6 off or changing its type is left to the router's own IPv6 page.</p>`,
    edit("internet-ipv6", v6.enabled && v6.type === "dhcp6c"));
  const sdCard = card("lock", "Secure DNS", kvh([["Mode", `${esc(DOT_NAME[sd.privacy] || sd.privacy)}${sd.privacy !== "none" ? ` ${chip(sd.mode === "strict" ? "ok" : "info", sd.mode)}` : ""}`],
      ["Servers", sd.servers.map((x) => `<span class="mono">${esc(x)}</span>`).join("<br>") || "—"]]) +
      `<p class="hint">Covers your devices' DNS. The router's own lookups (DDNS, NTP, firmware checks) use the IPv4 / IPv6 DNS above. Saving tests every server first (like the router's own page) and saves nothing unless all of them answer.</p>`, edit("internet-dot"));
  const macCard = card("link", "WAN MAC Address", kvh([["In use", esc(MAC_NAME[mac.type] || mac.type)],
      ["Router's own", `<span class="mono">${esc(mac.default)}</span>`], ["This computer", `<span class="mono">${esc(mac.computer || "—")}</span>`],
      ...(mac.type === "custom" ? [["Custom", `<span class="mono">${esc(mac.custom)}</span>`]] : [])]), edit("internet-mac"));
  el.innerHTML = `<div class="toolbar"><span class="muted">Changes apply to the TP-Link Router's internet connection - it may reconnect for a few seconds.</span>${reload}</div>
    <div class="g2 mt${loading ? " stale" : ""}">${v4Card}${v6Card}</div>
    <div class="g2 mt qos-row2${loading ? " stale" : ""}" id="inet-row2"><div class="inet-stack">${macCard}${sdCard}</div>${qosCard()}</div>`;
}
// ---- QoS (the TP-Link Router's HomeShield > QoS) ----------------------------------------------------------------
/* QoS gives chosen app groups ("scenes", in priority order) and chosen devices ("clients") the bandwidth first when
   the connection is busy. It needs the line's real speeds. Everything is saved the way the router's own page saves it;
   the router's "acceleration mode" is only which of the two lists are filled. */
const QOS_ICONS = { audio: "headphones", file: "folder", game: "gamepad", home: "home", light: "bulb", like: "heart", media: "film",
  meeting: "video", music: "music", read: "book", sleep: "moon", social: "users" };
const QOS_MODE = { gaming: ["Gaming", "game", "Online games and game stores"], streaming_media: ["Streaming & Media", "media", "Video and music streaming"],
  online_conferences: ["Online Conferences", "meeting", "Video calls and meetings"], social: ["Social", "social", "Social networks and chat"],
  file_sharing: ["File Sharing", "file", "Cloud storage and downloads"] };
const QOS_TIMING = { "1": "1 hour", "2": "2 hours", "4": "4 hours", "-1": "Always" };
const qosTimingTxt = (c) => (c.timing === "-1" ? "Always" : c.timing === "schedule" ? "On a schedule (set on the router)" : `${QOS_TIMING[c.timing] || c.timing} · ${qosLeft(c)}`);
let qosCatP = null;   // the app catalog (about 2100 apps), read when a custom scene is first opened
const qosCatalog = () => (qosCatP ||= api("/api/tplink/qos/apps").catch((e) => { qosCatP = null; throw e; }));
const qosName = (sc) => (sc.mode === "custom" ? sc.name : QOS_MODE[sc.mode]?.[0] || sc.name);
const qosApps = (n) => `${n} app${n === 1 ? "" : "s"}`;
const qosSub = (sc) => (sc.mode === "custom" ? `Custom · ${qosApps((sc.apps || []).length)}` : QOS_MODE[sc.mode]?.[2] || "");
const qosIcon = (sc) => QOS_ICONS[sc.icon] || QOS_ICONS[QOS_MODE[sc.mode]?.[1]] || "layers";
const qosDev = (t) => `<span class="ico"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${nmIcon(String(t || ""))}"/></svg></span>`;
const qosUnit = (u) => (u === "kbps" ? "Kbps" : "Mbps");
const qosLeft = (c) => (c.remain_s >= 60 ? `${Math.floor(c.remain_s / 3600)} h ${Math.floor((c.remain_s % 3600) / 60)} min left` : "time is up");
const qosChosen = (q) => q.scenes.filter((x) => x.selected).sort((a, b) => a.priority - b.priority);
async function loadQos() {
  try { state.qos = await api("/api/tplink/qos"); state.qosError = null; } catch (e) { state.qosError = e.message; }
  qosRedraw();
}
const qosRedraw = () => { const slot = $("#inet-row2 .qos-card"); if (slot) slot.outerHTML = qosCard(); };
function qosCard() {
  const q = state.qos, cls = "qos-card";
  if (!q) return card("gauge", "QoS", state.qosError ? `<p class="err">${esc(state.qosError)}</p>` : `<p class="muted">Reading from the TP-Link Router…</p>`, "", cls);
  if (!q.set_up) return card("gauge", "QoS", `<div class="qos-empty">
      <p class="qos-lede">When the line is busy, QoS gives the apps and devices you choose the bandwidth first, so a video call keeps going while something else downloads.</p>
      <div class="qos-two"><div><b>${ico("layers")}Scene Acceleration</b><span>Groups of apps, like video calls or streaming, in the order you choose.</span></div>
        <div><b>${ico("users")}Client Acceleration</b><span>Chosen devices go first, for 1–4 hours or always.</span></div></div>
      <button class="btn primary" data-act="qos-setup">${ico("sparkle")}Set Up QoS</button></div>`, chip("neutral", "not set up"), cls);
  const sel = qosChosen(q), on = q.enabled, sceneOn = on && sel.length > 0, clientOn = on && q.clients.length > 0;
  const head = `<span class="qos-head">${chip(on ? "ok" : "warn", on ? "on" : "off")}${swBtn(on, "qos-toggle", "", on ? "Turn QoS off" : "Turn QoS on")}</span>`;
  const mode = (ok, name, sub) => `<div class="qos-mode${ok ? " on" : ""}"><span class="qos-led"></span><div><b>${name}</b><small>${sub}</small></div></div>`;
  const bw = q.bandwidth;
  const scenes = sel.length ? sel.map((x, i) => { const go = on && x.accelerating;
    return `<li class="qos-row"><span class="qos-rank">${i + 1}</span><span class="qos-ic${go ? " go" : ""}">${ico(qosIcon(x))}</span>
      <div class="qos-main"><b>${esc(qosName(x))}</b><small>${go && x.accelerating_apps?.length ? `Speeding up ${esc(x.accelerating_apps.join(", "))}` : esc(qosSub(x))}</small></div>
      <span class="qos-st${go ? " go" : ""}">${go ? "Accelerating" : "Idle"}</span></li>`; }).join("")
    : `<li class="qos-none">No scenes chosen.</li>`;
  const clients = q.clients.length ? q.clients.map((c) => { const go = on && c.online && c.accelerating;
    return `<li class="qos-row"><span class="qos-ic${go ? " go" : ""}">${qosDev(c.type)}</span>
      <div class="qos-main"><b>${esc(c.name)}</b><small>${esc(qosTimingTxt(c))}</small></div>
      <span class="qos-st${go ? " go" : ""}">${!c.online ? "Offline" : go ? "Accelerating" : "Idle"}</span></li>`; }).join("")
    : `<li class="qos-none">No devices chosen.</li>`;
  return card("gauge", "QoS", `<div class="qos-body${on ? "" : " off"}">
    <div class="qos-modes">${mode(sceneOn, "Scene Acceleration", sel.length ? `${sel.length} of ${q.limits.scenes} scenes` : "no scenes chosen")}${mode(clientOn, "Client Acceleration", q.clients.length ? `${q.clients.length} device${q.clients.length > 1 ? "s" : ""}` : "no devices chosen")}</div>
    <div class="qos-bw"><span class="k">Bandwidth</span><span class="v"><i class="sw s1"></i>${ico("down")}<b>${esc(bw.down)}</b>${qosUnit(bw.down_unit)}<i class="sw s2"></i>${ico("up")}<b>${esc(bw.up)}</b>${qosUnit(bw.up_unit)}</span>
      <button class="btn small" data-act="qos-bw">${ico("edit")}Edit</button></div>
    <div class="qos-sec"><div class="qos-sh"><span>Scenes<small>When several are busy at once, the higher one goes first.</small></span><button class="btn small" data-act="qos-scenes">${ico("edit")}Edit</button></div><ol class="qos-list">${scenes}</ol></div>
    <div class="qos-sec"><div class="qos-sh"><span>Clients<small>Go first whenever they are busy.</small></span><button class="btn small" data-act="qos-clients">${ico("edit")}Edit</button></div><ul class="qos-list">${clients}</ul></div>
    ${on ? "" : `<p class="hint qos-offnote">QoS is off, so nothing is sped up. Your scenes and clients are kept for when you turn it back on.</p>`}</div>`, head, cls);
}
const qosSave = async (path, body) => { state.qos = await api(path, body); qosRedraw(); };
const qosPlan = () => { const p = state.speed?.settings; return p?.plan_down ? { down: p.plan_down, up: p.plan_up || p.plan_down } : null; };
function qosBwFields(bw, plan) {
  const u = (n, v) => `<select name="${n}">${["mbps", "kbps"].map((x) => `<option value="${x}"${x === v ? " selected" : ""}>${qosUnit(x)}</option>`).join("")}</select>`;
  return `<div class="qos-bwf"><label><span>${ico("down")}Download</span><span class="qos-in"><input name="down" type="number" min="1" required value="${esc(bw.down)}">${u("down_unit", bw.down_unit)}</span></label>
    <label><span>${ico("up")}Upload</span><span class="qos-in"><input name="up" type="number" min="1" required value="${esc(bw.up)}">${u("up_unit", bw.up_unit)}</span></label></div>
    <p class="hint">Enter your plan's real speeds. Set too low, QoS holds your line back; set too high, it can't tell when the line is busy.</p>
    ${plan ? `<button type="button" class="btn small ghost qos-planbtn" data-qbw-plan="${plan.down}|${plan.up}">${ico("gauge")}Use Your Plan · ${plan.down} / ${plan.up} Mbps</button>` : ""}`;
}
function qosBwCheck(d, q) {
  for (const k of ["down", "up"]) {
    const v = Number(d[k]), max = (k === "down" ? q.bandwidth.max_down : q.bandwidth.max_up) * (d[k + "_unit"] === "kbps" ? 1024 : 1);
    if (!(v >= 1 && v <= max)) throw new Error(`${k === "down" ? "Download" : "Upload"} must be 1 to ${max} ${qosUnit(d[k + "_unit"])}.`);
  }
  return { down: Number(d.down), up: Number(d.up), down_unit: d.down_unit, up_unit: d.up_unit };
}
function qosBwDialog() {
  const q = state.qos;
  formDialog({ title: "QoS Bandwidth", ok: "Save", small: true, body: qosBwFields(q.bandwidth, qosPlan()),
    onSubmit: async (d) => { await qosSave("/api/tplink/qos/bandwidth", qosBwCheck(d, q)); return "QoS bandwidth saved"; } });
}
/* Scenes: the chosen ones in priority order (arrows move them), then the rest; custom scenes are made and edited here. */
function qosScenesDialog(draft) {
  const q = state.qos; draft ||= q.scenes.map((x) => ({ ...x, apps: [...(x.apps || [])] })); draft.deleted ||= [];
  const sel = () => draft.filter((x) => x.selected).sort((a, b) => a.priority - b.priority), renum = (l) => l.forEach((y, i) => (y.priority = i + 1));
  const draw = () => {
    const chosen = sel(), rest = draft.filter((x) => !x.selected), full = chosen.length >= q.limits.scenes;
    const row = (x, i, isSel) => `<li class="qos-row"><span class="qos-rank">${isSel ? i + 1 : ""}</span><span class="qos-ic">${ico(qosIcon(x))}</span>
      <div class="qos-main"><b>${esc(qosName(x))}</b><small>${esc(qosSub(x))}</small></div>
      <span class="qos-acts">${isSel ? `<button type="button" class="btn icon ghost small" data-qs="up" data-id="${esc(x.id)}" title="Move up"${i ? "" : " disabled"}>${ico("up")}</button><button type="button" class="btn icon ghost small" data-qs="down" data-id="${esc(x.id)}" title="Move down"${i < chosen.length - 1 ? "" : " disabled"}>${ico("down")}</button>` : ""}${x.mode === "custom" ? `<button type="button" class="btn icon ghost small" data-qs="edit" data-id="${esc(x.id)}" title="Edit this scene">${ico("edit")}</button>` : ""}${isSel ? `<button type="button" class="btn small qos-rm" data-qs="off" data-id="${esc(x.id)}" title="Remove">${ico("x")}<span>Remove</span></button>` : `<button type="button" class="btn small" data-qs="on" data-id="${esc(x.id)}"${full ? ` disabled title="Remove one first: up to ${q.limits.scenes}"` : ""}>${ico("plus")}Add</button>`}</span></li>`;
    $("#qos-sd").innerHTML = `<div class="qos-dsh"><span>Sped Up, Highest First</span><span class="muted">${chosen.length} of ${q.limits.scenes}</span></div>
      <ol class="qos-list boxed">${chosen.map((x, i) => row(x, i, true)).join("") || `<li class="qos-none">Add up to ${q.limits.scenes} scenes from the list below.</li>`}</ol>
      <div class="qos-dsh"><span>More Scenes</span><button type="button" class="btn small ghost" data-qs="new"${draft.filter((x) => x.mode === "custom").length >= q.limits.custom ? " disabled" : ""}>${ico("plus")}New Custom Scene</button></div>
      <ul class="qos-list boxed">${rest.map((x) => row(x, 0, false)).join("") || `<li class="qos-none">Every scene is in use.</li>`}</ul>`;
  };
  formDialog({ title: "QoS Scenes", ok: "Save", body: `<div id="qos-sd"></div>`,
    onSubmit: async () => { await qosSave("/api/tplink/qos/scenes", { scenes: draft, deleted: draft.deleted }); return "QoS scenes saved"; } });
  draw();
  $("#qos-sd").onclick = (e) => {
    const b = e.target.closest("[data-qs]"); if (!b) return; const x = draft.find((y) => y.id === b.dataset.id), a = b.dataset.qs;
    if (a === "on") { x.selected = true; x.priority = sel().length + 1; }
    else if (a === "off") { x.selected = false; x.priority = 0; renum(sel()); }
    else if (a === "up" || a === "down") { const l = sel(), i = l.indexOf(x), j = i + (a === "up" ? -1 : 1); [l[i], l[j]] = [l[j], l[i]]; renum(l); }
    else if (a === "edit" || a === "new") { $("#formdlg").close(); qosCustomDialog(a === "edit" ? x : null, draft); return; }
    draw();
  };
}
/* A custom scene: name, icon and apps by category (with a search). Saving or cancelling returns to the scene list. */
async function qosCustomDialog(sc, draft) {
  let catalog;
  try { catalog = await qosCatalog(); } catch (e) { toast(e.message, true); setTimeout(() => qosScenesDialog(draft), 0); return; }
  const q = state.qos, picked = new Set((sc?.apps || []).map(Number)), cats = catalog.filter((c) => c.name !== "online_conferences");
  const icons = Object.keys(QOS_ICONS).sort().map((k) => `<label class="qos-icopt" title="${k}"><input type="radio" name="icon" value="${k}"${(sc?.icon || "audio") === k ? " checked" : ""}>${ico(QOS_ICONS[k])}</label>`).join("");
  const draw = (filter = "") => {
    const f = filter.trim().toLowerCase();
    $("#qos-apps").innerHTML = cats.map((c) => { const apps = c.apps.filter((a) => !f || a.name.toLowerCase().includes(f)); if (!apps.length) return "";
      const n = c.apps.filter((a) => picked.has(a.id)).length, all = n === c.apps.length;
      return `<details class="qos-cat"${f || n ? " open" : ""}><summary><input type="checkbox" data-cat="${esc(c.name)}"${all ? " checked" : ""}${n && !all ? ' data-mixed="1"' : ""}><span class="qos-ic sm">${ico(APP_CAT[c.name]?.[1] || "apps")}</span><span>${esc(titleCase(APP_CAT[c.name]?.[0] || c.name))}</span><small>${n ? `${n} of ${c.apps.length}` : `${c.apps.length}`}</small>${ico("chev", "qos-chev")}</summary>
        <div class="qos-apps">${apps.map((a) => `<label class="qos-app"><input type="checkbox" data-app="${a.id}"${picked.has(a.id) ? " checked" : ""}><span>${esc(a.name)}</span></label>`).join("")}</div></details>`; }).join("") || `<p class="qos-none">No app matches.</p>`;
    $$("#qos-apps [data-mixed]").forEach((x) => (x.indeterminate = true));
    $("#qos-napps").textContent = picked.size ? `${picked.size} chosen` : "none chosen yet";
  };
  let saved = false;
  formDialog({ title: sc ? `Edit Scene · ${sc.name}` : "New Custom Scene", ok: sc ? "Done" : "Add Scene",
    body: `<div class="qos-cfrow"><label>Scene Name <input name="name" maxlength="20" required value="${esc(sc?.name || "")}" placeholder="e.g. Work"></label></div>
      <div class="qos-field"><span>Icon</span><div class="qos-icons">${icons}</div></div>
      <div class="qos-field"><span>Apps <small id="qos-napps"></small></span><input type="search" id="qos-find" placeholder="Search apps"><div id="qos-apps" class="qos-applist"></div></div>
      ${sc ? `<button type="button" class="btn small ghost danger qos-del" id="qos-delscene">${ico("trash")}Delete This Scene</button>` : ""}`,
    onSubmit: async (d) => {
      const name = d.name.trim(); if (!name) throw new Error("Give the scene a name.");
      if (!picked.size) throw new Error("Choose at least one app.");
      if (sc) Object.assign(sc, { name, icon: d.icon, apps: [...picked] });
      else draft.push({ id: `-${Date.now() % 1e8}`, name, icon: d.icon, mode: "custom", selected: false, priority: 0, apps: [...picked] });
      saved = true; return null;
    } });
  const dlg = $("#formdlg"), back = () => { if (dlg.open) return; dlg.removeEventListener("close", back); setTimeout(() => qosScenesDialog(draft), 0); };
  dlg.addEventListener("close", back);                     // the scene list's own close event arrives late: skip it while open
  draw();
  $("#qos-find").oninput = (e) => draw(e.target.value);
  $("#qos-apps").onchange = (e) => { const t = e.target;
    if (t.dataset.app) t.checked ? picked.add(Number(t.dataset.app)) : picked.delete(Number(t.dataset.app));
    else if (t.dataset.cat) cats.find((y) => y.name === t.dataset.cat).apps.forEach((a) => (t.checked ? picked.add(a.id) : picked.delete(a.id)));
    draw($("#qos-find").value); };
  $("#qos-apps").onclick = (e) => { if (e.target.matches("summary input")) e.stopPropagation(); };
  const del = $("#qos-delscene");
  if (del) del.onclick = () => {   // taken out of the list now; the router deletes it when the scene list is saved
    draft.splice(draft.indexOf(sc), 1); if (!String(sc.id).startsWith("-")) draft.deleted.push(sc.id);
    const sel = draft.filter((y) => y.selected).sort((a, b) => a.priority - b.priority); sel.forEach((y, i) => (y.priority = i + 1));
    $("#formdlg").close();
  };
}
/* Clients: tick devices, choose how long each goes first. */
function qosClientsBody(q, chosen) {
  const devs = [...q.devices].sort((a, b) => (chosen.has(b.mac) - chosen.has(a.mac)) || (b.online - a.online) || a.name.localeCompare(b.name));
  return `<div class="qos-dsh"><span>${chosen.size ? `${chosen.size} chosen` : "Choose devices"}</span><input type="search" id="qos-cfind" placeholder="Search ${devs.length} devices"></div>
    <ul class="qos-list boxed qos-clist" id="qos-cl">${devs.map((d) => { const c = chosen.get(d.mac);
    return `<li class="qos-row${c ? " picked" : ""}" data-name="${esc(d.name.toLowerCase())}"><label class="qos-pick"><input type="checkbox" data-mac="${esc(d.mac)}"${c ? " checked" : ""}${d.gaming ? " disabled" : ""}>
      <span class="qos-ic">${qosDev(d.type)}</span><div class="qos-main"><b>${esc(d.name)}</b><small>${d.online ? "online" : "offline"}${d.limit ? " · has a speed limit" : ""}${d.gaming ? " · a game console, sped up by Gaming" : ""}</small></div></label>
      ${c ? `<select data-time="${esc(d.mac)}" aria-label="How long">${Object.entries({ ...QOS_TIMING, ...(c === "schedule" ? { schedule: "Schedule" } : {}) }).map(([k, v]) => `<option value="${k}"${k === c ? " selected" : ""}>${v}</option>`).join("")}</select>` : ""}</li>`; }).join("")}</ul>
    <p class="qos-warn" id="qos-limwarn" hidden></p>`;
}
function qosClientsWire(q, chosen, redraw) {
  const warn = () => { const lim = q.devices.filter((d) => d.limit && chosen.has(d.mac)).map((d) => d.name), w = $("#qos-limwarn");
    w.hidden = !lim.length; w.innerHTML = lim.length ? `${ico("alert")}<span>The speed limit will be turned off on ${esc(lim.join(", "))}. The router can't limit a device and speed it up at once.</span>` : ""; };
  $("#qos-cl").onchange = (e) => { const t = e.target;
    if (t.dataset.mac) { t.checked ? chosen.set(t.dataset.mac, "1") : chosen.delete(t.dataset.mac); redraw(); return; }
    if (t.dataset.time) chosen.set(t.dataset.time, t.value); warn(); };
  $("#qos-cfind").oninput = (e) => { const f = e.target.value.trim().toLowerCase(); $$("#qos-cl > li").forEach((li) => (li.hidden = !!f && !li.dataset.name.includes(f))); };
  warn();
}
function qosClientsDialog() {
  const q = state.qos, chosen = new Map(q.clients.map((c) => [c.mac, c.timing]));
  const draw = () => { const f = $("#qos-cfind")?.value || ""; $("#qos-cd").innerHTML = qosClientsBody(q, chosen); qosClientsWire(q, chosen, draw);
    if (f) { $("#qos-cfind").value = f; $("#qos-cfind").dispatchEvent(new Event("input")); } };
  formDialog({ title: "QoS Clients", ok: "Save", body: `<div id="qos-cd"></div>`,
    onSubmit: async () => { await qosSave("/api/tplink/qos/clients", { clients: [...chosen].map(([mac, timing]) => ({ mac, timing })) }); return "QoS clients saved"; } });
  draw();
}
/* First-time setup, like the router's: what to speed up -> bandwidth -> scenes -> clients, saved together at the end. */
function qosSetup() {
  const q = state.qos, w = { step: 0, scenes: true, clients: true, bw: { ...q.bandwidth }, sel: [], chosen: new Map() };
  const plan = qosPlan(); if (plan) Object.assign(w.bw, { down: plan.down, up: plan.up, down_unit: "mbps", up_unit: "mbps" });
  const steps = () => ["Choose", "Bandwidth", ...(w.scenes ? ["Scenes"] : []), ...(w.clients ? ["Clients"] : [])];
  const draw = () => {
    const st = steps(), name = st[w.step], last = w.step === st.length - 1;
    const bar = `<ol class="qos-steps">${st.map((t, i) => `<li class="${i < w.step ? "done" : i === w.step ? "now" : ""}"><span>${i < w.step ? ico("check") : i + 1}</span>${t}</li>`).join("")}</ol>`;
    let body = "";
    if (name === "Choose") body = `<p class="qos-lede">What should QoS speed up? You can change this later.</p>
      <label class="qos-choice"><input type="checkbox" name="w_scenes"${w.scenes ? " checked" : ""}><span class="qos-ic">${ico("layers")}</span><span><b>Scene Acceleration</b><small>Groups of apps, like video calls, streaming or file sharing, in the order you choose.</small></span></label>
      <label class="qos-choice"><input type="checkbox" name="w_clients"${w.clients ? " checked" : ""}><span class="qos-ic">${ico("users")}</span><span><b>Client Acceleration</b><small>Chosen devices go first whenever they're busy.</small></span></label>`;
    else if (name === "Bandwidth") body = `<p class="qos-lede">How fast is your internet line?</p>${qosBwFields(w.bw, plan)}`;
    else if (name === "Scenes") { const full = w.sel.length >= q.limits.scenes;
      body = `<p class="qos-lede">Tick up to ${q.limits.scenes}, in the order they should go first. You can make your own scenes from the QoS card later.</p>
      <ul class="qos-list boxed">${q.scenes.map((x) => { const i = w.sel.indexOf(x.id);
        return `<li class="qos-row${i >= 0 ? " picked" : ""}"><label class="qos-pick"><input type="checkbox" data-scene="${esc(x.id)}"${i >= 0 ? " checked" : ""}${i < 0 && full ? " disabled" : ""}><span class="qos-ic">${ico(qosIcon(x))}</span><div class="qos-main"><b>${esc(qosName(x))}</b><small>${esc(qosSub(x))}</small></div></label><span class="qos-rank big">${i >= 0 ? i + 1 : ""}</span></li>`; }).join("")}</ul>`; }
    else body = `<div id="qos-cd"></div>`;
    $("#qos-wz").innerHTML = bar + body;
    if (name === "Clients") { const redraw = () => { $("#qos-cd").innerHTML = qosClientsBody(q, w.chosen); qosClientsWire(q, w.chosen, redraw); }; redraw(); }
    $("#formdlg-ok").textContent = last ? "Turn On QoS" : "Next";
    $("#qos-wzback").hidden = !w.step;
  };
  formDialog({ title: "Set Up QoS", ok: "Next", body: `<div id="qos-wz"></div>`,
    onSubmit: async () => {
      const lim = q.devices.filter((d) => d.limit && w.chosen.has(d.mac));
      await qosSave("/api/tplink/qos/setup", { bandwidth: w.bw, scenes: w.scenes ? w.sel : [], clients: w.clients ? [...w.chosen].map(([mac, timing]) => ({ mac, timing })) : [] });
      return lim.length ? `QoS is on · speed limit turned off on ${lim.length} device${lim.length > 1 ? "s" : ""}` : "QoS is on";
    } });
  const f = $("#formdlg-form"), finish = f.onsubmit, okBtn = $("#formdlg-ok");
  if (!$("#qos-wzback")) okBtn.insertAdjacentHTML("beforebegin", `<button type="button" class="btn ghost" id="qos-wzback" hidden>${ico("chevL")}Back</button>`);
  $("#qos-wzback").onclick = () => { w.step--; draw(); };
  $("#formdlg").addEventListener("close", () => $("#qos-wzback")?.remove(), { once: true });
  f.onsubmit = (e) => {
    if (e.submitter?.value !== "ok") return finish(e);
    const name = steps()[w.step], err = $("#formdlg-err"); err.hidden = true;
    try {
      if (name === "Choose") { w.scenes = f.w_scenes.checked; w.clients = f.w_clients.checked; if (!w.scenes && !w.clients) throw new Error("Choose at least one."); }
      if (name === "Bandwidth") w.bw = qosBwCheck(Object.fromEntries(new FormData(f)), q);
      if (name === "Scenes" && !w.sel.length) throw new Error("Tick at least one scene, or go back and untick Scene Acceleration.");
      if (name === "Clients" && !w.chosen.size) throw new Error("Tick at least one device, or go back and untick Client Acceleration.");
    } catch (ex) { e.preventDefault(); err.textContent = ex.message; err.hidden = false; return; }
    if (w.step < steps().length - 1) { e.preventDefault(); w.step++; draw(); return; }
    return finish(e);
  };
  $("#qos-wz").onchange = (e) => { const id = e.target.dataset.scene; if (!id) return;
    e.target.checked ? w.sel.push(id) : w.sel.splice(w.sel.indexOf(id), 1); draw(); };
  draw();
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act^='qos-'], [data-qbw-plan]"); if (!b) return;
  if (b.dataset.qbwPlan) { const [dn, up] = b.dataset.qbwPlan.split("|"), f = $("#formdlg-form");
    f.down.value = dn; f.up.value = up; f.down_unit.value = "mbps"; f.up_unit.value = "mbps"; return; }
  const q = state.qos; if (!q) return;
  switch (b.dataset.act) {
    case "qos-setup": qosSetup(); break;
    case "qos-bw": qosBwDialog(); break;
    case "qos-scenes": qosScenesDialog(); break;
    case "qos-clients": qosClientsDialog(); break;
    case "qos-toggle":
      if (!q.enabled && !q.set_up) { qosSetup(); break; }
      if (q.enabled && !(await confirmBox("Turn off QoS", "Nothing is sped up until you turn it back on. Your scenes and clients are kept.", "Turn Off"))) break;
      b.disabled = true;
      try { await qosSave("/api/tplink/qos/enable", { on: !q.enabled }); toast(q.enabled ? "QoS off" : "QoS on"); } catch (ex) { toast(ex.message, true); b.disabled = false; }
      break;
  }
});

/* Secure DNS dialog: DoH needs https://host/dns-query (added for you), Save unlocks only after Detect passes. */
const dohUrl = (x) => { x = x.trim(); if (!x) return x; if (/^https:\/\//i.test(x)) return x; x = x.replace(/^[a-z]+:\/\//i, "").replace(/\/+$/, ""); return `https://${x}${x.includes("/") ? "" : "/dns-query"}`; };
const dotHost = (x) => x.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
function secureDnsDialog(presets) {
  const f = $("#formdlg-form"), ok = $("#formdlg-ok"), btn = $("#dot-detect"), msg = $("#dot-msg");
  const inputs = [f.s0, f.s1, f.s2], marks = $$(".dot-st", f);
  const setMsg = (text, tone = "") => { msg.textContent = text; msg.className = `small ${tone}`; };
  const lock = () => {
    const off = f.privacy.value === "none";
    ok.disabled = !off; btn.disabled = off; marks.forEach((m) => (m.innerHTML = ""));
    setMsg(off ? "Turning Secure DNS off needs no test." : "Run Detect - Save turns on when every server answers.", "muted");
  };
  const fillPresets = () => { $("#dot-presets").innerHTML = (presets[f.privacy.value] || []).map((p) => `<option value="${esc(p)}">`).join(""); };
  let last = f.privacy.value;
  f.onchange = (e) => {
    if (e.target === f.privacy && f.privacy.value !== last) {   // convert the entries to the new protocol's form
      const to = f.privacy.value; last = to;
      inputs.forEach((i) => { if (i.value.trim()) i.value = to === "doh" ? dohUrl(i.value) : to === "dot" ? dotHost(i.value) : i.value; });
      fillPresets();
    }
    if (e.target.name?.startsWith("s") && f.privacy.value === "doh" && e.target.value.trim()) e.target.value = dohUrl(e.target.value);
    lock();
  };
  f.oninput = lock;
  btn.onclick = async () => {
    if (f.privacy.value === "doh") inputs.forEach((i) => { if (i.value.trim()) i.value = dohUrl(i.value); });
    btn.disabled = true; ok.disabled = true; setMsg("Testing each server from the TP-Link Router…", "muted");
    marks.forEach((m, i) => (m.innerHTML = inputs[i].value.trim() ? chip("neutral fixed-state", "…") : ""));
    try {
      const r = await api("/api/tplink/internet/secure-dns/detect", { privacy: f.privacy.value, mode: f.mode.value, servers: inputs.map((i) => i.value.trim()) });
      const entered = inputs.map((i) => i.value.trim()).filter(Boolean);
      r.status.forEach((s, i) => { if (marks[i]) marks[i].innerHTML = r.servers[i] ? chip(s === true ? "ok fixed-state" : "bad fixed-state", s === true ? "OK" : "fail") : ""; });
      // the router packs the entered servers into its 3 slots in order; keep the boxes in the same order
      inputs.forEach((inp, i) => { inp.value = r.servers[i] || ""; });
      if (r.ok) { ok.disabled = false; setMsg(`All ${entered.length} server${entered.length === 1 ? "" : "s"} answered - you can save.`, "ok-text"); }
      else setMsg("A server didn't answer - fix or remove it, then Detect again.", "bad-text");
    } catch (e) { setMsg(e.message, "bad-text"); marks.forEach((m) => (m.innerHTML = "")); }
    finally { btn.disabled = f.privacy.value === "none"; }
  };
  fillPresets(); lock();
}
const opts = (map, cur) => Object.entries(map).map(([v, l]) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(l)}</option>`).join("");
async function internetSave(path, payload) {
  const r = await api(path, payload); state.internet = r.internet; renderInternet(); return "Saved - the TP-Link Router applied it";
}

/* Jio Gateway clients: its DHCP and Wi-Fi tables matched by MAC, read fresh with their own Refresh. */
async function loadJioClients() {
  if (state.jioClientsLoading) return;
  state.jioClientsLoading = true; renderJioClients();
  try { state.jioClients = await api("/api/jio/clients"); state.jioClientsError = null; }
  catch (e) { state.jioClientsError = e.message; }
  finally { state.jioClientsLoading = false; renderJioClients(); }
}
function renderJioClients() {
  const el = $("#jio-clients"); if (!el) return;
  const r = state.jioClients, busy = state.jioClientsLoading;
  const btn = `<div class="row">${r ? `<span class="muted small">read ${esc(timeAgo(r.t))}</span>` : ""}<button class="btn small" data-act="jio-clients-reload"${busy ? " disabled" : ""}>${ico("refresh")}${busy ? "Reading…" : "Refresh"}</button></div>`;
  if (!r) { el.innerHTML = card("users", "Clients", state.jioClientsError ? `<p class="err">${esc(state.jioClientsError)}</p>` : `<div class="empty">Reading the Jio Gateway's client tables…</div>`, btn); return; }
  const list = r.clients, wifi = list.filter((c) => c.link === "wifi").length, wired = list.length - wifi;
  const mix = !list.length ? "" : !wired ? "all on Wi-Fi" : !wifi ? "all wired" : `${wifi} Wi-Fi · ${wired} wired`;
  const t = $("#jio-clients-tile");
  if (t) { $(".value", t).innerHTML = tileValue(list.length, list.length === 1 ? "device" : "devices"); $(".meta", t).textContent = mix || "none connected"; const mi = $("#jio-clients-mini"); if (mi) mi.innerHTML = jioMini(); }
  const rows = list.map((c) => {
    const who = (c.name ? `<strong>${esc(c.name)}</strong>` : `<strong class="muted">Unnamed device</strong>`) + (c.blocked ? ` ${chip("bad", "blocked")}` : "");
    const hint = [c.private_mac ? "private MAC (phone / laptop)" : "", jioIsTp(c) ? "this is the TP-Link Router" : ""].filter(Boolean).join(" · ");
    const link = c.link === "wifi"
      ? `<div class="dev"><span>${ico("wifi")} ${esc(c.ssid)}</span><span class="muted small">${esc([c.band, c.security].filter(Boolean).join(" · "))}</span></div>`
      : `<div class="dev"><span>${ico("link")} Wired / DHCP lease</span><span class="muted small">no Wi-Fi association (wired, or left)</span></div>`;
    return `<tr${c.connected_s != null && c.connected_s < 900 ? ' class="fresh"' : ""}>
      <td><div class="devname"><div class="dev">${who}<span class="muted small"><span class="mono">${esc(c.mac)}</span>${hint ? ` · ${esc(hint)}` : ""}</span></div>
        <button class="btn small ghost icon" data-act="jio-client-name" data-mac="${esc(c.mac)}" data-name="${esc(c.in_access ? c.gw_name : c.auto_name ? "" : c.name)}" data-gw="${c.in_access ? 1 : 0}" title="Rename this device" aria-label="Rename ${esc(c.name || c.mac)}">${ico("edit")}</button></div></td>
      <td>${link}</td><td class="mono nowrap">${esc(c.ipv4 || "—")}</td><td class="mono small nowrap">${esc(c.ipv6 ? shortV6(c.ipv6) : "—")}</td>
      <td class="nowrap">${esc(c.connected || "—")}</td>
      <td class="actions nowrap">${jioClientActions(c)}</td></tr>`;
  }).join("");
  el.innerHTML = card("users", `Clients (${list.length})${mix ? ` · ${mix}` : ""}`, list.length
    ? `<div class="tablewrap"><table class="jio-clients"><thead><tr><th>Device</th><th>Connection</th><th>IPv4</th><th>IPv6</th><th>Connected for</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
       ${jioBlockedElsewhere(r)}
       <p class="hint">Names come from the Jio Gateway's client list (Rename changes it there). Block uses its Client Access Control; the TP-Link Router can't be blocked here, as that would cut the whole home network. Joined in the last 15 min is highlighted.</p>`
    : `<div class="empty">No devices on the Jio Gateway</div>`, btn);
}
function jioClientActions(c) {
  const res = (state.jioRes?.reservations || []).some((x) => x.mac === c.mac);
  const fix = c.ipv4 && !res ? `<button class="btn small ghost" data-act="jres-keep" data-mac="${esc(c.mac)}" data-ip="${esc(c.ipv4)}" data-name="${esc(c.name || "")}" title="Always give it ${esc(c.ipv4)}">${ico("lock")}Fixed address</button>` : "";
  if (jioIsTp(c) || !c.in_access) return fix;
  return fix + (c.blocked
    ? `<button class="btn small" data-act="jio-allow" data-mac="${esc(c.mac)}" data-name="${esc(c.name || c.mac)}">${ico("check")}Allow</button>`
    : `<button class="btn small danger" data-act="jio-block" data-mac="${esc(c.mac)}" data-name="${esc(c.name || c.mac)}">${ico("unplug")}Block</button>`);
}
/* Blocked devices that aren't connected right now still need an Allow button. */
function jioBlockedElsewhere(r) {
  const here = new Set(r.clients.map((c) => c.mac));
  const list = (r.access?.clients || []).filter((a) => a.blocked && !here.has(a.mac));
  if (!list.length) return "";
  return `<h4 class="sechead mt">Blocked, not connected now</h4>${table(["Device", "MAC", ""], list.map((a) =>
    `<tr>${tdh(`<strong>${esc(a.name || "Unnamed")}</strong>`)}${td(a.mac, "mono nowrap")}<td class="actions"><button class="btn small" data-act="jio-allow" data-mac="${esc(a.mac)}" data-name="${esc(a.name || a.mac)}">${ico("check")}Allow</button></td></tr>`))}`;
}
async function loadJioDetails(fresh = false) {
  if (state.jioDetailsLoading) return;
  if (!fresh && state.jioDetails && Date.now() / 1000 - state.jioDetails.cached_at < 300) { renderJioDetails(); return; }
  state.jioDetailsLoading = true; renderJioDetails();
  try { state.jioDetails = await api("/api/jio/details" + (fresh ? "?fresh=1" : "")); state.jioDetailsError = null; }
  catch (e) { state.jioDetailsError = e.message; }
  finally { state.jioDetailsLoading = false; renderJioDetails(); }
}
/* Jio Gateway security: what should stay closed, then what should stay on - each row says what it means. */
const PROTECTION_INFO = {
  "DNS amplification": ["globe", "Stops the gateway being used to reflect DNS floods"],
  "Fraggle": ["activity", "Drops UDP echo floods sent to broadcast"],
  "Ping of death": ["alert", "Drops oversized, malformed ping packets"],
  "Smurf": ["wifi", "Drops ICMP floods sent to broadcast"],
};
function jioSecurityCard(sec) {
  const exposure = [
    { icon: "router", name: "DMZ (IPv4)", what: sec.dmz4 ? `Every inbound IPv4 connection goes to ${sec.dmz4_host || "one device"}` : "No device takes all inbound IPv4", bad: sec.dmz4 },
    { icon: "globe", name: "DMZ (IPv6)", what: sec.dmz6 ? `${sec.dmz6_host || "One device"} is open to all inbound IPv6` : "No device is open to all inbound IPv6", bad: sec.dmz6 },
    { icon: "link", name: "UPnP", what: sec.upnp == null ? "This gateway firmware doesn't show its UPnP setting" : sec.upnp ? "Devices can open ports on the gateway by themselves" : "Devices can't open ports by themselves", bad: !!sec.upnp, unknown: sec.upnp == null },
    { icon: "activity", name: "Ping on WAN", what: sec.wan_ping ? "Answers pings from the internet" : "Silent to pings from the internet", bad: sec.wan_ping },
  ];
  const guards = Object.entries(sec.protections).map(([k, v]) => ({ icon: (PROTECTION_INFO[k] || ["shield"])[0], name: k, what: (PROTECTION_INFO[k] || [, "Blocks this attack"])[1], bad: !v, on: v }));
  const issues = exposure.filter((x) => x.bad).length + guards.filter((x) => x.bad).length, total = exposure.length + guards.length;
  const row = (x, on) => `<li class="${x.bad ? "bad" : ""}"><span class="sicon">${ico(x.icon)}</span>
      <div><strong>${esc(x.name)}</strong><p>${esc(x.what)}</p></div>${chip(`${x.bad ? "warn" : x.unknown ? "" : "ok"} fixed-state`, x.unknown ? "unknown" : on ? "on" : "off")}</li>`;
  const score = `<div class="secscore ${issues ? "warn" : "ok"}"><span class="ring">${ico(issues ? "alert" : "check")}</span>
      <div><strong>${issues ? `${issues} of ${total} need attention` : `All ${total} as recommended`}</strong>
      <p>${issues ? "Highlighted rows differ from the safe setting." : "Nothing is exposed and every attack filter is on."}</p></div></div>`;
  return card("shield", "Security", `${score}
    <div class="secgroups"><section><h4 class="sechead">Exposure <span>safest off</span></h4><ul class="seclist">${exposure.map((x) => row(x, x.bad)).join("")}</ul></section>
    <section><h4 class="sechead">Attack protection <span>keep on</span></h4><ul class="seclist">${guards.map((x) => row(x, x.on)).join("")}</ul></section></div>`);
}
function renderJioDetails() {
  const sys = $("#jio-sys"), lan = $("#jio-lan"), secEl = $("#jio-security"); if (!sys || !lan || !secEl) return;
  const d = state.jioDetails, age = $("#jio-details-age"), stale = state.jioDetailsLoading ? "stale" : "";
  if (!d) {
    const wait = `<p class="muted">Reading from the gateway…</p>`;
    sys.innerHTML = state.jioDetailsError ? errCard(state.jioDetailsError) : card("clock", "System & time", wait, "", "stale");
    lan.innerHTML = state.jioDetailsError ? "" : card("home", "LAN & DHCP", wait, "", "stale");
    secEl.innerHTML = state.jioDetailsError ? "" : card("shield", "Security", wait, "", "stale");
    if (age) age.textContent = ""; return;
  }
  if (age) age.innerHTML = `<span class="muted small">read ${esc(timeAgo(d.cached_at))}</span><button class="btn small ghost icon" data-act="jio-details-reload" title="Read the gateway details again" aria-label="Read the gateway details again">${ico("refresh")}</button>`;
  sys.innerHTML = card("clock", "System & time", kv([["Hardware", d.system.hardware], ["System uptime", d.system.uptime], ["Wi-Fi radio", d.system.wifi_enabled ? "on" : "off"],
    ["Router time", d.time.now], ["Time zone", d.time.zone], ["NTP", d.time.ntp ? d.time.servers.join(", ") : "off", 1], ["Resync", d.time.resync_min ? `every ${Math.round(d.time.resync_min / 60)} h` : ""]]), "", stale);
  lan.innerHTML = card("home", "LAN & DHCP", kv([["Address", d.lan.ipv4, 1], ["MAC", d.lan.mac, 1], ["DHCP (IPv4)", `${d.lan.dhcp4}${d.lan.dhcp_range ? ` · ${d.lan.dhcp_range}` : ""}`],
    ["Lease", d.lan.lease_hours ? `${d.lan.lease_hours} h` : ""], ["DHCP relay", d.lan.dhcp_relay], ["DHCP (IPv6)", d.lan.dhcp6], ["IPv6", d.lan.ipv6.filter((a) => !a.startsWith("fe80")).join(", "), 1]]), "", stale);
  secEl.innerHTML = `<div class="${stale}">${jioSecurityCard(d.security)}</div>`;
}

// ---- Traffic -----------------------------------------------------------------------------
// today: clock hours from midnight. week / month: the last 7 / 30 days ending today (router's own convention).
function bucketLabels(period, n) {
  if (period === "today") return Array.from({ length: n }, (_, i) => `${String(i).padStart(2, "0")}:00`);
  const now = new Date();
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(now); d.setDate(now.getDate() - (n - 1 - i));
    if (i === n - 1) return "Today";
    return period === "week" ? d.toLocaleDateString(undefined, { weekday: "short" }) : d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
  });
}
function trafficChartCard(tr, cls = "", period = "today") {
  if (!tr || !tr.enabled) return card("chart", "Traffic", `<div class="empty">Traffic statistics are off on the TP-Link.</div>`, "", cls);
  const labels = bucketLabels(period, tr.buckets.length);
  const named = (t) => t && t.name && t.name !== "unknow";
  const data = tr.buckets.map((b, i) => ({ label: labels[i], value: b.total,
    range: period === "today" ? `${String(i).padStart(2, "0")}:00 – ${String((i + 1) % 24).padStart(2, "0")}:00` : labels[i],
    // stacked like the TP-Link page: other devices at the bottom, then the 2nd and the top device
    segs: [{ name: "Other devices", label: "Other devices", group: true, bytes: b.other, cls: "s3" },
           { name: named(b.top[1]) ? b.top[1].name : "", label: "2nd device", bytes: b.top[1]?.bytes || 0, cls: "s2" },
           { name: named(b.top[0]) ? b.top[0].name : "", label: "Top device", bytes: b.top[0]?.bytes || 0, cls: "s1" }] }));
  const notes = (tr.notes || []).length ? `<p class="hint">${ico("info")} ${tr.notes.map(esc).join(" · ")}</p>` : "";
  return card("chart", trafficTitle(period), `<div class="chart" data-chart='${esc(JSON.stringify(data))}'></div>${notes}`,
    `<div class="hacts">${trafficViewSwitch()}<span class="muted">${fmtBytes(tr.total)} total</span></div>`, cls);
}
const trafficTitle = (period) => ({ today: "Today by hour", week: "This week by day", month: "This month by day" }[period]);
/* Devices | Apps - shown only once the TP-Link Router has answered with app statistics. */
function trafficViewSwitch() {
  if (!state.traffic.appsAvail) return "";
  return `<div class="seg small" role="group" aria-label="Show usage by">${[["devices", "Devices"], ["apps", "Apps"]].map(([v, l]) =>
    `<button data-act="tview" data-view="${v}" aria-pressed="${state.traffic.view === v}">${l}</button>`).join("")}</div>`;
}
/* The same history by app. Traffic the router couldn't name gets its own grey part instead of the "Top app" colour. */
function appsChartCard(ap, cls = "", period = "today") {
  const busy = state.traffic.appsLoading ? " stale" : "";
  if (!ap) return card("chart", trafficTitle(period), `<p class="muted">Reading app statistics…</p>`, trafficViewSwitch(), cls + busy);
  const labels = bucketLabels(period, ap.buckets.length);
  const data = ap.buckets.map((b, i) => ({ label: labels[i], value: b.total,
    range: period === "today" ? `${String(i).padStart(2, "0")}:00 – ${String((i + 1) % 24).padStart(2, "0")}:00` : labels[i],
    segs: [{ name: "Other apps", label: "Other apps", group: true, bytes: b.other, cls: "s3" },
           { name: "Not recognised", label: "Not recognised", group: true, bytes: b.unknown, cls: "su" },
           { name: b.top[1]?.name || "", label: "2nd app", bytes: b.top[1]?.bytes || 0, cls: "s2" },
           { name: b.top[0]?.name || "", label: "Top app", bytes: b.top[0]?.bytes || 0, cls: "s1" }] }));
  return card("chart", trafficTitle(period), `<div class="chart" data-chart='${esc(JSON.stringify(data))}'></div>`,
    `<div class="hacts">${trafficViewSwitch()}<span class="muted">${fmtBytes(ap.total)} total</span></div>`, cls + busy);
}
function attachCharts(root) {
  $$(".chart[data-chart]", root).forEach((el) => columnChart(el, JSON.parse(el.dataset.chart)));
  $$(".hbar .bar[data-w]", root).forEach((b) => { b.style.width = `calc(${b.dataset.w}% - 70px)`; });
  $$(".hbar.app .bar[data-w]", root).forEach((b) => { b.style.width = `calc((100% - 70px) * ${b.dataset.w / 100})`; });   // scaled to the space beside the value
  $$(".hbar .bar.split .dn[data-w]", root).forEach((s) => { s.style.width = `${s.dataset.w}%`; });
  $$(".bandbar .seg[data-w]", root).forEach((s) => { s.style.flexGrow = s.dataset.w; });
  $$(".glance-bar i[data-w]", root).forEach((s) => { s.style.flexGrow = s.dataset.w; });
}
function columnChart(el, data) {
  const W = 720, H = 240, L = 52, R = 8, T = 10, B = 26, GAP = 2;
  const max = Math.max(1, ...data.map((d) => d.value));
  const { max: nice, steps } = niceScale(max);
  const band = (W - L - R) / data.length, colW = Math.min(24, Math.max(4, band - 2));
  const px = (v) => (H - T - B) * (v / nice);
  let g = `<g class="grid">`;
  for (let i = 0; i <= steps; i++) { const yy = T + ((H - T - B) * i) / steps; g += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}"/>`; }
  g += `</g><g class="axis">`;
  for (let i = 0; i <= steps; i++) { const v = nice * (1 - i / steps); g += `<text x="${L - 8}" y="${T + ((H - T - B) * i) / steps + 4}" text-anchor="end">${esc(fmtBytes(v))}</text>`; }
  const every = data.length > 16 ? Math.ceil(data.length / 8) : 1;
  data.forEach((d, i) => { if (i % every === 0) g += `<text x="${L + band * i + band / 2}" y="${H - 6}" text-anchor="middle">${esc(d.label)}</text>`; });
  g += `</g>`;
  let cols = "";
  data.forEach((d, i) => {
    const x = L + band * i + (band - colW) / 2;
    let parts = d.segs.filter((p) => px(p.bytes) >= 3);   // slivers are unreadable: tiny parts fold into one thin mark
    if (!parts.length && d.value > 0) parts = [{ bytes: Math.max(d.value, nice * 0.008), cls: "s1" }];
    let base = H - B;
    parts.forEach((p, k) => {
      const last = k === parts.length - 1, gap = k ? GAP : 0;
      const h = Math.max(1, px(p.bytes) - gap), top = base - gap - h, r = last ? Math.min(4, h, colW / 2) : 0;
      cols += `<path class="col ${p.cls}" d="M${x},${top + h} V${top + r} Q${x},${top} ${x + r},${top} H${x + colW - r} Q${x + colW},${top} ${x + colW},${top + r} V${top + h} Z"/>`;
      base = top;
    });
    cols += `<rect class="hit" data-i="${i}" x="${L + band * i}" y="${T}" width="${band}" height="${H - T - B}"/>`;
  });
  const keys = (data[0]?.segs || []).slice().reverse();   // top of the stack first, as in the legend
  const legend = `<div class="chart-legend">${keys.map((p) => `<span><i class="sw ${p.cls}"></i>${esc(p.label)}</span>`).join("")}</div>`;
  const part = (p) => (p.group ? fmtBytes(p.bytes) : p.name ? `${p.name} · ${fmtBytes(p.bytes)}` : "");
  el.innerHTML = `${legend}<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Traffic column chart">${g}${cols}</svg>
    <details class="mt"><summary class="muted">Table view</summary>${table(["Period", "Total traffic", ...keys.map((p) => p.label)],
      data.map((d) => `<tr>${td(d.range)}${td(fmtBytes(d.value))}${d.segs.slice().reverse().map((p) => td(part(p))).join("")}</tr>`))}</details>`;
  const tip = $("#tooltip");
  $$(".hit", el).forEach((h) => {
    h.addEventListener("mousemove", (e) => {
      const d = data[h.dataset.i];
      const line = (p) => `<div class="tiprow"><span><i class="sw ${p.cls}"></i>${esc(p.name)}</span><b>${esc(fmtBytes(p.bytes))}</b></div>`;
      tip.innerHTML = `<div class="tiprow head"><span>Total Traffic</span><b>${esc(fmtBytes(d.value))}</b></div>
        ${d.segs.slice().reverse().filter((p) => p.name && p.bytes).map(line).join("")}<div class="tipfoot">${esc(d.range)}</div>`;
      tip.hidden = false; tip.style.left = Math.min(e.clientX + 14, innerWidth - 270) + "px"; tip.style.top = e.clientY + 14 + "px";
    });
    h.addEventListener("mouseleave", () => (tip.hidden = true));
  });
}
// Round the axis in the unit it is displayed in (bytes are shown base-1024), so ticks read 0/50/100/150/200 GB.
function niceScale(v) {
  const k = Math.max(0, Math.floor(Math.log(v) / Math.log(1024))), unit = Math.pow(1024, k), x = v / unit;
  const p = Math.pow(10, Math.floor(Math.log10(x))), n = x / p;
  const m = n <= 1 ? 1 : n <= 2 ? 2 : n <= 4 ? 4 : n <= 5 ? 5 : n <= 8 ? 8 : 10;
  return { max: m * p * unit, steps: m === 5 || m === 10 || m === 1 ? 5 : 4 };   // 0/10/20/30/40/50, 0/50/100/150/200…
}

async function loadTraffic(period) {
  state.traffic.period = period;
  if (state.traffic.apps?.period !== period) state.traffic.apps = null;
  renderTraffic(true);
  if (state.traffic.view === "apps" || state.traffic.appsAvail === null) loadTrafficApps(period);
  try { state.traffic.data = await api(`/api/traffic?period=${period}`); } catch (e) { toast(e.message, true); }
  renderTraffic();
}
/* App statistics: read once to learn whether this firmware has them, then whenever the Apps view needs them. */
async function loadTrafficApps(period = state.traffic.period) {
  if (state.traffic.appsLoading) return;
  state.traffic.appsLoading = true;
  try {
    const ap = await api(`/api/traffic?period=${period}&view=apps`);
    state.traffic.appsAvail = !!(ap.available && ap.enabled);
    if (!state.traffic.appsAvail) state.traffic.view = "devices";
    if (period === state.traffic.period) { state.traffic.apps = ap; state.traffic.appsT = Date.now(); }
  } catch (e) { if (state.traffic.view === "apps") toast(e.message, true); }
  finally { state.traffic.appsLoading = false; if (state.tab === "traffic") renderTraffic(); }
}
function renderTraffic(loading = false) {
  if (state.dev) { renderDevice(); return; }
  const el = $("#tab-traffic"); const tr = state.traffic.data; const period = state.traffic.period; const j = state.summary?.jio;
  const seg = `<div class="seg" role="group">${["today", "week", "month"].map((p) => `<button data-act="period" data-period="${p}" aria-pressed="${p === period}">${p[0].toUpperCase() + p.slice(1)}</button>`).join("")}</div>`;
  // live sections first, then the usage history with its Today / Week / Month selector
  const liveBadge = `<span class="rchip done live" title="Read from the TP-Link Router every ${liveRate()} s and played back about ${PB_DELAY} s behind, gliding between readings"><span class="dot"></span>live</span>`;
  // Time window: 10 / 15 / 30 (default) / 60 min, remembered in this browser. (Speeds stream live; no pace to pick.)
  const winSeg = `<div class="seg small" role="group" aria-label="Show the last">${LIVE_WINS.map((m) =>
    `<button data-act="live-window" data-m="${m}" aria-pressed="${liveWindow() === m}">${winWord(m)}</button>`).join("")}</div>`;
  const liveCards = `${card("activity", "Live Throughput · TP-Link Router", `<div class="lt"><div class="lt-figs" id="live-thru-now"></div><div class="spark tall xl nolegend" id="spark-traffic"></div></div>`,
    `<div class="hacts">${winSeg}${liveBadge}</div>`)}
    <div class="mt">${card("users", "Live Traffic by Client", `<div id="live-clients-body">${liveClientsTable()}</div>`, liveBadge)}</div>`;
  const historyBar = (note) => `<h2>Usage History</h2><div class="toolbar">${seg}<span class="muted">${esc(note)}</span></div>`;
  if (!tr) {
    el.innerHTML = `${liveCards}${historyBar(loading ? "Loading…" : "")}<div class="empty mt">${loading ? "Loading…" : "No traffic data"}</div>`;
    applyLive(); renderLiveClients(); return;
  }
  const peak = tr.buckets.reduce((m, b, i) => (b.total > m.v ? { v: b.total, i } : m), { v: 0, i: -1 });
  const labels = bucketLabels(period, tr.buckets.length);
  const tot = splitBytes(tr.total), avg = splitBytes(tr.average), pk = splitBytes(peak.v);
  const wan = j?.stats?.ports?.find((p) => p.port === "WAN");
  const updated = tr.t ? `updated ${timeAgo(tr.t)} · refreshes every 30 s` : "TP-Link Router traffic statistics";
  el.innerHTML = `${liveCards}
    ${historyBar(loading ? "Loading…" : period === "today" ? updated : "TP-Link Router traffic statistics")}
    <div class="g4 mt">
      ${tile({ icon: "chart", label: `Total · ${period === "today" ? "Today" : period === "week" ? "Last 7 Days" : "Last 30 Days"}`, value: tot.v, unit: tot.u, tone: "violet", meta: "as reported by the TP-Link Router, incl. LAN / NAS" })}
      ${tile({ icon: "activity", label: "Average", value: avg.v, unit: avg.u, meta: "as reported by the TP-Link Router" })}
      ${tile({ icon: "up", label: "Peak", value: pk.v, unit: pk.u, meta: peak.i >= 0 ? `at ${esc(labels[peak.i])}` : "" })}
      ${wanHealthTile(wan)}
    </div>
    <div class="g3 mt">${state.traffic.view === "apps" ? appsChartCard(state.traffic.apps, "span2", period) + topAppsCard(state.traffic.apps)
      : trafficChartCard(tr, "span2", period) + topDevicesCard(tr)}</div>`;
  attachCharts(el); applyMeters(el); applyLive(); renderLiveClients();
}

// ---- WireGuard -----------------------------------------------------------------------------
async function loadWg() {
  if (!state.wg) $("#tab-wireguard").innerHTML = `<div class="empty">Reading WireGuard…</div>`;
  try { state.wg = await api("/api/wg"); renderWg(); } catch (e) { $("#tab-wireguard").innerHTML = errCard(e.message); }
  if (!state.remote || Date.now() / 1000 - state.remote.t > 120) loadRemote();   // check on every visit (cached 2 min)
  loadWatchdog();
}

/* WireGuard watchdog: restarts the TP-Link Router's WireGuard server every N hours, only while nobody is connected. */
async function loadWatchdog() {
  try { state.wd = await api("/api/wg/watchdog"); state.wdError = null; } catch (e) { state.wdError = e.message; }
  drawWatchdog();
}
function drawWatchdog() { const el = $("#wg-watchdog"); if (el) { el.innerHTML = watchdogCard(); wdPlace(); } if (state.tab === "wireguard") drawRemote(); }
/* the strip's marks are placed here, not with a style attribute (the page's security policy allows no inline styles) */
function wdPlace() { $$(".wds-m[data-x]").forEach((m) => m.style.setProperty("--x", `${m.dataset.x}%`)); }
/* the last 48 hours of restarts on one line: a mark per restart (green confirmed, red needs a look) and the next one */
function wdStrip(w) {
  const now = Date.now() / 1000, t0 = now - 48 * 3600, x = (t) => ((t - t0) / (48 * 3600)) * 100;
  const hh = (t) => new Date(t * 1000).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });
  const marks = (w.history || []).filter((h) => h.t >= t0).map((h) =>
    `<i class="wds-m ${h.ok ? "ok" : "bad"}" data-x="${x(h.t).toFixed(2)}" data-tip="${esc(`${hh(h.t)} · ${h.ok ? "confirmed working" : "needs a look"}`)}"></i>`).join("");
  return `<div class="wds"><div class="wds-track">${marks}<i class="wds-now"></i></div>
    <div class="wds-ax"><span>48 h ago</span><span>24 h ago</span><span>Now</span></div></div>`;
}
function watchdogCard() {
  const w = state.wd;
  if (!w) return card("heart", "WireGuard watchdog", state.wdError ? `<p class="err">${esc(state.wdError)}</p>` : `<p class="muted">Reading…</p>`);
  const hhmm = (t) => new Date(t * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const day = (t) => { const d = new Date(t * 1000), now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1);
    return d.toDateString() === now.toDateString() ? "Today" : d.toDateString() === y.toDateString() ? "Yesterday" : d.toLocaleDateString([], { day: "numeric", month: "short" }); };
  const left = (t) => { const mins = Math.round(Math.max(0, t - Date.now() / 1000) / 60), h = Math.floor(mins / 60), m = mins % 60;
    return mins < 1 ? "due now" : `in ${h ? `${h} h` : ""}${h && m ? " " : ""}${m || !h ? `${m} min` : ""}`; };
  const conn = w.connected || [];
  const sw = `<button class="switch${w.enabled ? " on" : ""}" role="switch" aria-checked="${w.enabled}" data-act="wd-toggle" data-tip="Turn the watchdog ${w.enabled ? "off" : "on"}"><i></i></button>`;
  const seg = `<div class="seg small" role="group" aria-label="Restart every">${[3, 6, 12, 24].map((h) => `<button data-act="wd-hours" data-h="${h}" aria-pressed="${w.hours === h}">${h} h</button>`).join("")}</div>`;
  const last = w.last;
  const stats = `${wdStrip(w)}<div class="wdstats">
      <div class="wdst"><span>Next restart</span><b>${w.enabled && w.next ? esc(left(w.next)) : "—"}</b><small>${w.enabled && w.next ? `around ${esc(hhmm(w.next))}` : "watchdog is off"}</small></div>
      <div class="wdst"><span>Last restart</span><b>${last ? `${esc(day(last.t))} ${esc(hhmm(last.t))}` : "—"}</b><small class="${last && last.ok ? "ok" : last ? "bad" : ""}">${last ? (last.ok ? (last.steps ? "confirmed working" : `came back in ${last.back} s`) : "needs a look - see its log") : "none yet"}</small></div>
      <div class="wdst"><span>Connected now</span><b>${conn.length} ${conn.length === 1 ? "device" : "devices"}</b><small>${conn.length ? esc(conn.map((c) => c.user).join(", ")) + " · restart waits" : "free to restart"}</small></div>
    </div>`;
  const wait = w.waiting_since ? `<div class="wdwait">${ico("hourglass")}<span>${esc(w.waiting_for || "A device")} is connected - the restart waits until it disconnects (checked every 5 min)</span></div>` : "";
  const how = { auto: "Automatic restart", manual: "Restart by you" };
  // the log: one row per restart, opening to its steps (older entries from before the step log show a summary)
  const stepsOf = (h) => h.steps || [{ name: "WireGuard server restarted", ok: h.ok, detail: h.ok ? `interface back in ${h.back} s` : "interface not back after 20 s" }];
  const hist = (w.history || []).slice(0, 8).map((h, i) => `<details class="wdlog"${i === 0 && w.openFirst ? " open" : ""}>
      <summary><time>${esc(day(h.t))} ${esc(hhmm(h.t))}</time><span class="wdhow">${how[h.how] || "Restart"}${h.waited >= 60 ? ` · waited ${Math.round(h.waited / 60)} min` : ""}</span>
        ${h.ok ? chip("ok", h.steps ? "confirmed" : "done") : chip("bad", "needs a look")}${ico("chev")}</summary>
      <ol>${stepsOf(h).map((s) => `<li class="${s.ok ? "ok" : "bad"}">${ico(s.ok ? "check" : "x")}<span><b>${esc(s.name)}</b>${s.detail ? `<small>${esc(s.detail)}</small>` : ""}</span></li>`).join("")}</ol>
    </details>`).join("");
  const busy = w.busy ? `<div class="wdbusy">${ico("refresh")}<span>${esc(w.step || "Restarting")}…</span></div>` : "";
  return card("heart", "WireGuard Watchdog", `
    <p class="muted small wdsub">Restarts the server now and then, so a stuck server doesn't lock you out. Only while nobody is connected; never turns on a server you switched off.</p>
    <div class="wdbody${w.enabled ? "" : " off"}">
      <div class="wdrow"><span>Restart every</span>${seg}</div>
      <label class="checkline wdopt"><input type="checkbox" data-act="wd-jio" ${w.jio_rule ? "checked" : ""}> Also switch the Jio Gateway's IPv6 WireGuard rule off and on</label>
      ${stats}${wait}
    </div>
    ${busy}
    ${hist ? `<details class="wdmore"${w.openFirst ? " open" : ""}><summary>Restart Log <span>${Math.min(8, w.history.length)} latest · each restart, step by step</span>${ico("chev")}</summary><div class="wdhist">${hist}</div></details>` : ""}
    <div class="wdfoot"><p class="hint">Runs while RouterDash is running. Each restart is confirmed with the remote-access check; it changes no settings.</p>
      <button class="btn small" data-act="wd-restart"${w.busy ? " disabled" : ""}>${ico("refresh")}${w.busy ? "Restarting…" : "Restart now"}</button></div>`, sw);
}
function renderWg() {
  const w = state.wg; if (!w) return; const sv = w.server;
  $("#tab-wireguard").innerHTML = `
    <div id="remote-check">${remoteCheckCard()}</div>
    <div class="mt" id="wg-devs">${wgDevicesCard()}</div>
    <div class="wgg mt">
      <div id="wg-watchdog">${watchdogCard()}</div>
      ${card("gear", "Server", `<dl class="wgkv">
          <div><dt>Tunnel address</dt><dd class="mono">${esc(sv.address || "—").replace(/,/g, "<br>")}</dd></div>
          <div><dt>Public key</dt><dd class="mono wgkey"><span>${esc(sv.public_key || "—")}</span>${sv.public_key ? `<button class="btn small icon" type="button" data-act="wg-copykey" data-tip="Copy public key" aria-label="Copy public key">${ico("copy")}</button>` : ""}</dd></div>
          <div><dt>Router IPv6</dt><dd class="mono">${esc(w.wan_ipv6 || "none")}</dd></div>
          <div><dt>Last issued endpoint</dt><dd class="mono">${esc(w.issued_endpoint || "—")}</dd></div></dl>
        <form class="form wgform" data-form="wg-hostname"><label>Endpoint Name (DDNS)
          <div class="row nowrap"><input name="hostname" value="${esc(w.hostname || "")}" placeholder="empty = router's IPv6 literal" spellcheck="false">
          <button class="btn" type="submit">${ico("check")}Save</button></div></label>
          ${w.hostname_check ? `<p class="wgcheck ${w.hostname_check.level === "ok" ? "ok" : w.hostname_check.level === "bad" ? "bad" : "warn"}">${ico(w.hostname_check.level === "ok" ? "check" : "alert")}<span><b>${esc(w.hostname_check.title)}</b> ${esc(w.hostname_check.detail)}</span></p>`
            : `<p class="hint">An AAAA-only name kept current by Home DDNS survives a Jio prefix change; phones then never need a new QR.</p>`}</form>
        <form class="form wgform" data-form="wg-access"><label>Access for Connected Devices
          <div class="row nowrap"><select name="access">
          <option value="home"${sv.access === "home" ? " selected" : ""}>Home network only</option>
          <option value="internet"${sv.access === "internet" ? " selected" : ""}>Home network + internet</option></select>
          <button class="btn" type="submit">${ico("check")}Save</button></div></label></form>`)}
    </div>
    <div class="mt" id="wg-output"></div>`;
  wdPlace();
  if (state.lastConf) showConf(state.lastConf);
}
/* Devices: every phone or laptop with a config, live sessions folded in (online, where from, Disconnect). */
const wgIp4 = (a) => (a || "").split(",")[0].replace(/\/32$/, "");
const wgAll = (p) => /0\.0\.0\.0\/0/.test(p.allowed || "");
function wgDevicesCard() {
  const sv = state.wg.server, conn = sv.connected || [];
  const by = (p) => conn.find((c) => c.user === p.name);
  const strays = conn.filter((c) => !sv.peers.some((p) => p.name === c.user));
  const glyph = (name) => { if (/home|house|parent|office/i.test(name)) return P.home;
    const d = nmIcon(name); return d === NM_IC.chip ? NM_IC.Mobile : d; };
  const avatar = (name) => `<span class="wgd-av"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${glyph(name)}"/></svg><i></i></span>`;
  const kick = (c) => `<button class="btn small icon" data-act="wg-kick" data-key="${esc(c.key)}" data-index="${c.index}" data-user="${esc(c.user)}" data-endpoint="${esc(c.endpoint)}" data-tip="Disconnect ${esc(c.user)}" aria-label="Disconnect ${esc(c.user)}">${ico("unplug")}</button>`;
  const qr = (p) => `<button class="btn small icon" data-act="wg-qr" data-key="${esc(p.key)}" data-tip="QR code and config file" aria-label="QR code for ${esc(p.name)}">${ico("qr")}</button>`;
  const del = (p) => `<button class="btn small icon danger" data-act="wg-del" data-key="${esc(p.key)}" data-name="${esc(p.name)}" data-tip="Delete ${esc(p.name)}" aria-label="Delete ${esc(p.name)}">${ico("trash")}</button>`;
  const route = (p) => `<span class="wgd-rt">${ico(wgAll(p) ? "globe" : "home")}${wgAll(p) ? "All traffic" : "Home network"}</span>`;
  const state1 = (c) => (c ? `<span class="wgd-st on">Online from <span class="mono">${esc(c.endpoint)}</span></span>` : `<span class="wgd-st">Offline</span>`);
  const item = (name, c, ip, ipTip, rt, acts) => `<li class="wgd${c ? " on" : ""}">${avatar(name)}
      <div class="wgd-txt"><div class="wgd-top"><b>${esc(name)}</b>${state1(c)}</div>
        <div class="wgd-sub"><span class="mono"${ipTip ? ` data-tip="${esc(ipTip)}"` : ""}>${esc(ip)}</span>${rt}</div></div>
      <div class="wgd-act">${acts}</div></li>`;
  const rows = sv.peers.map((p) => { const c = by(p);
      return item(p.name, c, wgIp4(p.address), (p.address || "").replace(",", "  ·  "), route(p), `${c ? kick(c) : ""}${qr(p)}${del(p)}`); }).join("")
    + strays.map((c) => item(c.user, c, c.tunnel_ip, "", "", kick(c))).join("");
  const n = conn.length, total = sv.peers.length + strays.length;
  return card("key", "Devices", total ? `<ul class="wgds">${rows}</ul>`
      : `<div class="wgnone">${ico("qr")}<div><b>No devices yet</b><span>Add a phone or laptop to get its QR code. Then turn the server on.</span></div></div>`,
    `<div class="hacts"><span class="wgcount${n ? " on" : ""}"><i></i>${total ? `${n} of ${total} online` : "Nobody online"}</span>
     <button class="btn small primary" data-act="wg-add-open">${ico("plus")}Add Device</button></div>`);
}
function wgAddDialog() {
  const w = state.wg;
  formDialog({ title: "Add Device", ok: "Create & Show QR", body: `
    <label>Name <input name="name" required maxlength="32" pattern="[A-Za-z0-9_\\-]+" placeholder="e.g. tab-s9"></label>
    <label>Route Through Tunnel<select name="mode"><option value="lan">Home network only (recommended)</option><option value="all">All traffic</option></select></label>
    <label>Endpoint <input name="endpoint" value="${esc(w.suggested_endpoint || "")}" spellcheck="false"></label>
    <p class="hint">${w.hostname
      ? `Uses ${esc(w.hostname)}: AAAA only, so the WireGuard app connects over IPv6, and it follows the router when Jio changes the prefix.`
      : "With no endpoint name set, keep the IPv6 literal: the WireGuard Android app prefers IPv4 when a hostname has both records, and your IPv4 is CGNAT."}</p>`,
    onSubmit: async (d) => {
      if (d.mode === "all" && !(await confirmBox("All-traffic device", "This switches the WireGuard server to 'Home network + internet' access. Continue?"))) throw new Error("Cancelled");
      const conf = await api("/api/wg/peers", d); await loadWg(); showConf(conf); return "Device created"; } });
}
/* Remote Access check: every link a phone needs, with a one-click fix per problem.
   Runs in the background every 5 min while RouterDash is open; "Auto-repair" applies the safe fixes itself. */
async function loadRemote(fresh = false) {
  state.remoteLoading = true; drawRemote();
  try { state.remote = await api("/api/remote/check" + (fresh ? "?fresh=1" : "")); state.remoteError = null; }
  catch (e) { state.remoteError = e.message; }
  finally { state.remoteLoading = false; drawRemote(); renderNav(); }
}
const drawRemote = () => { const el = $("#remote-check"); if (el) { el.innerHTML = remoteCheckCard(); fillIcons(el); } };
/* The check drawn as the path a phone's connection takes: one step per link, problems listed under it. */
const REMOTE_STEPS = [
  { ids: ["jio-ipv6"], icon: "globe", label: "Internet", cap: (c) => c ? shortV6((c.detail || "").split("/")[0]) || "IPv6" : "" },
  { ids: ["jio-rule"], icon: "shield", label: "Gateway rule", cap: (c) => c?.level === "ok" ? "UDP open" : "blocked" },
  // the DDNS name (when set) belongs to this link: phones find the router's IPv6 through it
  { ids: ["tp-ipv6", "ddns-name"], icon: "router", label: "Router IPv6", cap: (c, all) => {
    const t = all.find((x) => x.id === "tp-ipv6"), n = all.find((x) => x.id === "ddns-name");
    if (n && n.level !== "ok" && t?.level === "ok") return "name out of date";
    const p = (t?.detail || "").split(":");
    return t?.level === "ok" && p.length > 3 ? (n ? "name → " : "…:") + p.slice(-2).join(":") : "none"; } },
  { ids: ["wg-on", "wg-devices"], icon: "key", label: "WireGuard", cap: (c, all) => c?.level === "ok" ? (c.detail.match(/UDP \d+/) || ["running"])[0] : (all.find((x) => x.id === "wg-devices") ? "no devices" : "off") },
  { prefix: "dev-", icon: "qr", label: "Phone configs", cap: (c, all) => { const d = all.filter((x) => x.id.startsWith("dev-")); const ok = d.filter((x) => x.level === "ok").length; return d.length ? `${ok}/${d.length} up to date` : "none"; } },
  { ids: ["wg-sessions"], icon: "activity", label: "Connected", cap: (c) => c ? (c.title.match(/^\d+/) || ["0"])[0] + " now" : "" },
];
const LEVEL_RANK = { bad: 3, warn: 2, info: 1, ok: 0 };
/* the hero's left side: the server switch, its state in big type, and what it serves */
function wgHeroSide() {
  const sv = state.wg?.server; if (!sv) return "";
  const n = (sv.connected || []).length, wd = state.wd;
  const left = wd?.enabled && wd.next ? Math.max(0, Math.round((wd.next - Date.now() / 1000) / 60)) : null;
  const nxt = left == null ? "off" : left < 1 ? "due" : left < 60 ? `${left} min` : `${Math.floor(left / 60)} h ${left % 60 ? `${left % 60} min` : ""}`.trim();
  return `<div class="wgh-side ${sv.enabled ? "on" : "off"}">
    <div class="wgh-state"><button class="switch${sv.enabled ? " on" : ""}" role="switch" aria-checked="${sv.enabled}" data-act="wg-server-toggle" data-on="${sv.enabled}" data-tip="Turn the WireGuard server ${sv.enabled ? "off" : "on"}"><i></i></button>
      <b>${sv.enabled ? "Running" : "Off"}</b></div>
    <p class="wgh-sub">${sv.enabled ? `UDP ${esc(sv.port)} · ${sv.access === "home" ? "Home network only" : "Home network + internet"}` : sv.peers.length ? "Turn on to allow remote access" : "Add a device first, then turn it on"}</p>
    <div class="wgh-nums">
      <div><b>${sv.peers.length}</b><span>${sv.peers.length === 1 ? "Device" : "Devices"}</span></div>
      <div class="${n ? "on" : ""}"><b id="wgh-online">${n}</b><span>Online</span></div>
      <div><b>${esc(nxt)}</b><span>Next Restart</span></div></div></div>`;
}
function remoteCheckCard() {
  const r = state.remote;
  const head = r ? (r.status === "ok" ? chip("ok", "all links OK", "check") : chip(r.status === "bad" ? "bad" : "warn", `${r.problems} to fix`, "alert")) : "";
  const runBtn = `<button class="btn small" data-act="remote-run"${state.remoteLoading ? " disabled" : ""}>${ico("refresh")}${state.remoteLoading ? "Checking…" : "Check now"}</button>`;
  if (state.remoteError) return card("route", "Remote Access", `<p class="err">${esc(state.remoteError)}</p>`, runBtn);
  if (!r) return card("route", "Remote Access", `<div class="wgh">${wgHeroSide()}<div class="rpath loading">${REMOTE_STEPS.map((s) => `<div class="rstep"><span class="rnode">${ico(s.icon)}</span><span class="rlabel">${s.label}</span><span class="rcap">checking…</span></div>`).join("")}</div></div>`, runBtn);
  const steps = REMOTE_STEPS.map((s) => {
    const mine = r.checks.filter((c) => (s.ids && s.ids.includes(c.id)) || (s.prefix && c.id.startsWith(s.prefix)));
    const worst = mine.reduce((w, c) => (LEVEL_RANK[c.level] > LEVEL_RANK[w.level] ? c : w), mine[0] || { level: "info" });
    const level = mine.length ? worst.level : "info";
    const title = mine.map((c) => `${c.title}${c.detail ? ` - ${c.detail}` : ""}`).join("\n");
    return `<div class="rstep ${level}" data-tip="${esc(title)}"><span class="rnode">${ico(s.icon)}<i class="rbadge">${ico({ ok: "check", warn: "alert", bad: "x", info: "info" }[level])}</i></span>
      <span class="rlabel">${s.label}</span><span class="rcap">${esc(s.cap(worst, r.checks))}</span></div>`;
  }).join("");
  const issues = r.checks.filter((c) => c.level === "bad" || c.level === "warn");
  const list = issues.length
    ? `<ul class="rissues">${issues.map((c) => `<li class="${c.level}"><span class="ricon">${ico(c.level === "bad" ? "x" : "alert")}</span>
        <div><strong>${esc(c.title)}</strong><p>${esc(c.detail)}</p></div>
        ${c.fix ? `<button class="btn small ${c.level === "bad" ? "primary" : ""}" data-act="remote-fix" data-fix="${esc(c.fix)}">${esc(c.fix_label || "Fix")}</button>` : ""}</li>`).join("")}</ul>`
    : `<p class="rcalm">${ico("check")} Everything a phone needs to reach your home network is in place.${r.checks.find((c) => c.id === "wg-sessions" && c.level !== "ok") ? " Nobody is connected right now — that is normal until a phone opens its tunnel." : ""}</p>`;
  const foot = `<div class="rfoot"><label class="checkline"><input type="checkbox" data-act="auto-repair" ${r.auto_repair ? "checked" : ""}> Auto-repair</label>
    <span class="muted small">restarts a stuck server, restores the gateway rule · never turns on a server you switched off</span>
    <span class="muted small rwhen">checked ${esc(timeAgo(r.t))} · every 5 min</span></div>`;
  return card("route", "Remote Access", `<div class="wgh">${wgHeroSide()}<div class="rpath">${steps}</div></div>${list}${foot}`, `<div class="row">${head}${runBtn}</div>`);
}
/* Active WireGuard sessions come with the 5 s TP-Link Router sample; the Devices list and path redraw in place. */
function applyLiveWg(conn) {
  if (!state.wg || !Array.isArray(conn)) return;
  const sig = (l) => l.map((c) => `${c.user}|${c.tunnel_ip}|${c.endpoint}`).join(",");
  const changed = sig(conn) !== sig(state.wg.server.connected || []);
  state.wg.server.connected = conn;
  if (!changed || state.tab !== "wireguard") return;   // redraw only when someone connects / disconnects
  const box = $("#wg-devs"); if (box) { box.innerHTML = wgDevicesCard(); fillIcons(box); }
  drawRemote();
}
function showConf(c) {
  state.lastConf = c;
  $("#wg-output").innerHTML = card("qr", `Config · ${c.filename.replace(/\.conf$/, "")}`, `<div class="qrwrap"><div class="qr">${c.qr_svg}</div>
    <div class="stack"><pre>${esc(c.conf)}</pre><div class="row"><button class="btn" data-act="wg-download">${ico("download")}Download .conf</button>
    <button class="btn" data-act="wg-copy">${ico("copy")}Copy</button><button class="btn ghost" data-act="wg-hide">${ico("eye")}Hide</button></div>
    <p class="hint">Contains the device's private key. Scan it, then hide it.</p></div></div>`);
  $("#wg-output").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// ---- Firewall (Jio) ---------------------------------------------------------------------------
function renderFirewall() {
  const el = $("#tab-firewall"); const j = state.summary?.jio;
  if (!j || j.error) { el.innerHTML = errCard(j?.error || "Jio not read yet"); return; }
  const tab = state.fwTab;
  const svcPorts = Object.fromEntries(j.services.map((s) => [s.name, `${s.protocol} ${s.ports}`]));
  const services = [...new Set([...BUILTIN_SERVICES, ...j.services.map((s) => s.name)])];
  const seg = `<div class="seg" role="group">${[["ipv4", `IPv4 rules (${j.ipv4_rules.length})`], ["ipv6", `IPv6 rules (${j.ipv6_rules.length})`], ["services", `Custom services (${j.services.length})`]]
    .map(([k, l]) => `<button data-act="fwtab" data-fw="${k}" aria-pressed="${k === tab}">${l}</button>`).join("")}</div>`;
  state.fwServices = services;
  let body;
  if (tab === "services") {
    body = card("shield", "Custom services", table(["Name", "Protocol", "Ports", "Used by", ""], j.services.map((s) => {
      const used = [...j.ipv4_rules, ...j.ipv6_rules].filter((r) => r.service === s.name).length;
      return `<tr>${tdh(`<strong>${esc(s.name)}</strong>`)}${tdh(chip("neutral", s.protocol))}${td(s.ports, "mono")}${td(used ? `${used} rule(s)` : "—")}
        <td class="actions"><button class="btn small danger" data-act="svc-del" data-id="${esc(s.id)}" data-name="${esc(s.name)}" data-used="${used}">${ico("trash")}Delete</button></td></tr>`; }), "No custom services"),
      `<button class="btn small primary" data-act="svc-new">${ico("plus")}New service</button>`);
  } else {
    const rules = tab === "ipv6" ? j.ipv6_rules : j.ipv4_rules;
    const title = tab === "ipv6" ? "IPv6 rules" : "IPv4 rules · LAN → internet";
    body = card("shield", title, table(["", "Direction", "Service", "Action", "Source", "Destination", "Schedule", ""],
      rules.map((r) => { const on = r.status === "Enabled"; const allow = r.action.startsWith("Allow"); const label = `${r.service} ${r.source} → ${r.destination}`;
        return `<tr class="${on ? "" : "off"}">${tdh(`<button class="switch${on ? " on" : ""}" role="switch" aria-checked="${on}" title="${on ? "Enabled - click to disable" : "Disabled - click to enable"}" data-act="rule-toggle" data-id="${esc(r.id)}" data-on="${on}" data-label="${esc(label)}"><i></i></button>`)}
        ${tdh(`<span class="dir">${ico(r.direction === "Inbound" ? "down" : "up")}${esc(r.direction)}</span>`)}
        ${tdh(`<strong>${esc(r.service)}</strong>${svcPorts[r.service] ? `<div class="muted small">${esc(svcPorts[r.service])}</div>` : ""}`)}
        ${tdh(chip(allow ? "ok" : "bad", allow ? "allow" : "block", allow ? "check" : "x"))}
        ${td(r.source === "ANY" ? "Any" : r.source, "mono")}${td(r.destination === "ANY" ? "Any" : r.destination, "mono")}${td(r.schedule === "No Schedule" ? "Always" : r.schedule)}
        <td class="actions"><button class="btn small" data-act="rule-edit" data-id="${esc(r.id)}">${ico("gear")}Edit</button>
        <button class="btn small icon danger" title="Delete" aria-label="Delete rule" data-act="rule-del" data-id="${esc(r.id)}" data-label="${esc(label)}">${ico("trash")}</button></td></tr>`; }),
      "No rules yet"), `<button class="btn small primary" data-act="rule-new">${ico("plus")}New rule</button>`);
    if (tab === "ipv4") body += `<p class="hint mt">The Jio Gateway's IPv4 rules filter traffic from its LAN (192.168.29.x, i.e. the TP-Link) out to the internet. Inbound IPv4 is impossible behind CGNAT.</p>`;
  }
  el.innerHTML = `<div class="toolbar">${seg}<button class="btn small" data-act="fw-reload">${ico("refresh")}Reload from Jio</button></div><div class="mt">${body}</div>`;
}

const addrKind = (v) => (!v || v === "ANY" ? "0" : v.includes("-") ? "2" : "1");
function ruleForm(family, r) {
  const services = state.fwServices || BUILTIN_SERVICES;
  const sel = (name, opts, cur) => `<select name="${name}">${opts.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(cur) ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
  const addr = (p, label, val) => { const k = addrKind(val); const [a, b] = k === "2" ? val.split("-") : [k === "1" ? val : "", ""];
    return `<label>${label} ${sel(`${p}_type`, [["0", "Any"], ["1", "Single address"], ["2", "Address range"]], k).replace("<select", `<select data-act="addrtype"`)}</label>
      <div class="two" data-addr="${p}"${k === "0" ? " hidden" : ""}><input name="${p}_start" value="${esc(a.trim())}" placeholder="${family === "ipv6" ? "2405:201:…" : "192.168.29.x"}"><input name="${p}_end" value="${esc(b.trim())}" placeholder="range end"${k === "2" ? "" : " disabled"}></div>`; };
  return `<input type="hidden" name="family" value="${family}">
    ${family === "ipv6" ? `<label>Direction ${sel("direction", [["Inbound", "Inbound · internet → home"], ["Outbound", "Outbound · home → internet"]], r?.direction || "Inbound")}</label>`
      : `<p class="hint">IPv4 rules filter traffic from the gateway's LAN out to the internet.</p>`}
    <div class="two"><label>Service ${sel("service", services.map((s) => [s, s]), r?.service || "ANY")}</label>
    <label>Action ${sel("action", [["ACCEPT", "Allow always"], ["DROP", "Block always"]], r ? (r.action.startsWith("Allow") ? "ACCEPT" : "DROP") : "ACCEPT")}</label></div>
    ${addr("source", "Source", r?.source)}${addr("dest", "Destination", r?.destination)}
    <p class="hint">Need a port that isn't listed? Add it under <strong>Custom services</strong> first.</p>`;
}
async function reloadFirewall(given) {
  const fw = given && given.rules ? given : await api("/api/jio/firewall");
  Object.assign(state.summary.jio, { ipv4_rules: fw.rules.ipv4, ipv6_rules: fw.rules.ipv6, services: fw.services });
  renderFirewall();
}

// ---- VPN Merge (TP-Link Router multi-VPN clients) ---------------------------------------------------------
async function loadVpn() {
  if (!state.vpn) $("#tab-vpn").innerHTML = `<div class="empty">Reading VPN Merge from the TP-Link Router…</div>`;
  try { state.vpn = await api("/api/vpn"); state.vpnT = Date.now(); renderVpn(); } catch (e) { $("#tab-vpn").innerHTML = errCard(e.message); }
}
const vpnStatusChip = (p) => p.status === "connected" ? chip("ok", "connected", "check") : p.status === "connecting" ? chip("info", "connecting") : chip("neutral", p.enabled ? "not connected" : "off");
function renderVpn() {
  const v = state.vpn; if (!v) return;
  const all = v.mode === "all", using = v.assigned.filter((a) => a.enabled), stale = v.assigned.filter((a) => a.stale);
  const on = v.profiles.filter(vpnOn), allName = esc(v.mode_server_des || v.profiles.find((p) => p.key === v.mode_server_key)?.name || "?");
  const profOpts = (cur) => v.profiles.map((p) => `<option value="${esc(p.key)}"${p.key === cur ? " selected" : ""}>${esc(p.name)}${p.enabled ? "" : " (off)"}</option>`).join("");
  const profOf = (key) => v.profiles.find((p) => p.key === key);
  const usersOf = (p) => all ? (v.mode_server_key === p.key ? null : []) : v.assigned.filter((a) => a.server_key === p.key);
  const stWord = (p) => !v.enabled ? "VPN Merge off" : vpnStatus(p) === "connected" ? "Connected" : vpnStatus(p) === "connecting" ? "Connecting…" : p.enabled ? "Not connected" : "Off";
  const arrows = `<i class="dk dn">${ico("down")}</i>`, arrowsUp = `<i class="dk up">${ico("up")}</i>`;
  // top row: the switch with each tunnel's state, the mode drawn as who goes where, live tunnel speed, the devices
  const tunState = (p) => !v.enabled ? ["", "Off"] : vpnOn(p) ? ["on", "Connected"] : vpnStatus(p) === "connecting" ? ["wait", "Connecting"] : p.enabled ? ["bad", "Not connected"] : ["", "Off"];
  const more = (n, shown) => n > shown ? `<li class="more">+${n - shown} more</li>` : "";
  const tunList = v.profiles.length ? `<ul class="vpk-list">${v.profiles.slice(0, 4).map((p) => { const [c, w] = tunState(p);
    return `<li class="${c}"><i></i><b>${esc(p.name)}</b><span>${w}</span></li>`; }).join("")}${more(v.profiles.length, 4)}</ul>` : `<p class="vpk-none">No tunnels yet</p>`;
  const devList = all ? `<ul class="vpk-list"><li class="${v.enabled && on.some((p) => p.key === v.mode_server_key) ? "on" : ""}"><i></i><b>Every device</b><span>${allName}</span></li></ul>`
    : v.assigned.length ? `<ul class="vpk-list">${v.assigned.slice(0, 4).map((a) => { const t = profOf(a.server_key), live1 = v.enabled && a.enabled && t && vpnOn(t);
      return `<li class="${live1 ? "on" : a.enabled ? "" : "dim"}"><i></i><b>${esc(a.name || a.mac)}</b><span>${!t ? "No tunnel" : a.enabled ? esc(t.name) : "Off"}</span></li>`; }).join("")}${more(v.assigned.length, 4)}</ul>`
    : `<p class="vpk-none">No devices added yet</p>`;
  const tiles = `<div class="g4 vpn-tiles">
    ${tile({ icon: "power", label: "VPN Merge", tone: v.enabled ? "ok" : "", id: "vpn-master", cls: "vpk",
      valueHtml: `<span class="status-line"><button class="switch${v.enabled ? " on" : ""}" role="switch" aria-checked="${v.enabled}" data-act="vpn-enable" data-on="${v.enabled}" title="Turn VPN Merge ${v.enabled ? "off" : "on"}"><i></i></button>${v.enabled ? "On" : "Off"}</span>`,
      extra: `<div class="vpk-body">${tunList}</div>`,
      meta: v.enabled ? `${on.length} of ${v.profiles.length} ${v.profiles.length === 1 ? "tunnel" : "tunnels"} connected` : "No device uses a VPN while this is off" })}
    ${tile({ icon: "swap", label: "Mode", tone: all ? "info" : "", small: true, cls: "vpk",
      valueHtml: `<span class="vpm-v">${all ? "All Devices" : "Selected Devices"}</span>`,
      extra: `<div class="vpk-body">${vpnRouteSvg(v)}</div>`,
      meta: `<div class="vpk-foot"><span>${all ? `All through ${allName}` : "Each device, its own tunnel"}</span><button class="btn small" data-act="vpn-mode-change">${ico("swap")}Change</button></div>` })}
    ${tile({ icon: "activity", label: "Tunnel Speed", id: "vpn-speed", tone: on.length ? "ok" : "", cls: "vpk",
      valueHtml: on.length ? tputHtml(on.reduce((a, p) => a + (p.down_bps || 0) + (p.up_bps || 0), 0)) : tileValue("Idle"),
      extra: on.length ? `<div class="vpk-body"><div class="vpk-dirs">
          <div><span class="k"><i class="dk dn">${ico("down")}</i>Download</span><span class="n"><b id="vpn-k-dn">${fmtMbps(on.reduce((a, p) => a + (p.down_bps || 0), 0))}</b><small>Mbps</small></span></div>
          <div><span class="k"><i class="dk up">${ico("up")}</i>Upload</span><span class="n"><b id="vpn-k-up">${fmtMbps(on.reduce((a, p) => a + (p.up_bps || 0), 0))}</b><small>Mbps</small></span></div></div>
        <div class="spark nolegend vpk-spark" id="spark-vpn"></div></div>` : `<div class="vpk-body"><p class="vpk-none">${v.enabled ? "No tunnel is connected" : "Turn VPN Merge on to use a tunnel"}</p></div>`,
      meta: on.length ? (on.length > 2 ? `Through ${on.length} tunnels at once` : `Through ${esc(on.map((p) => p.name).join(" and "))}`) : "" })}
    ${tile({ icon: "users", label: "Devices Using a VPN", value: all ? "All" : using.length, unit: all ? "devices" : `of ${v.assigned.length} listed`,
      tone: stale.length ? "warn" : "", cls: "vpk", extra: `<div class="vpk-body">${devList}</div>`,
      meta: stale.length ? `${stale.length} ${stale.length === 1 ? "device points" : "devices point"} to a deleted tunnel` : all ? "Change Mode to pick devices one by one" : "Switch VPN Access in Devices below" })}
  </div>`;
  // tunnels: one row each - who it is, live speed with its last 2 minutes, who goes through it, controls
  const tunnels = v.profiles.length ? `<ul class="vpt-list">${v.profiles.map((p, i) => { const u = usersOf(p), live1 = vpnOn(p), st = stWord(p);
    const who = u === null ? "Every device on the Home Network" : u.length ? u.map((a) => `<span class="${a.enabled ? "" : "off"}">${esc(a.name || a.mac)}</span>`).join("") : `<span class="off">No device picks it</span>`;
    return `<li class="vpt${live1 ? " on" : ""}${p.enabled ? "" : " disabled"}" data-vpt="${i}">
      <div class="vpt-id"><div class="vpt-name"><i class="vpt-dot"></i><strong>${esc(p.name)}</strong><span class="vpt-st">${st}</span></div>
        <dl class="vpt-facts"><div><dt>Server</dt><dd class="mono">${esc(p.server || "—")}${p.port ? `:${esc(p.port)}` : ""}</dd></div>
          <div><dt>Type</dt><dd>${esc(p.type_label)}</dd></div><div><dt>Kill switch</dt><dd>${p.kill_switch == null ? "—" : p.kill_switch ? "On" : "Off"}</dd></div>
          <div class="vpt-wd" data-wd="${esc(p.key)}">${vwFacts(p.key)}</div></dl></div>
      <div class="vpt-live"><div class="vpt-nums"><span>${arrows}<b class="vpt-dn">${live1 ? fmtMbps(p.down_bps || 0) : "—"}</b></span><span>${arrowsUp}<b class="vpt-up">${live1 ? fmtMbps(p.up_bps || 0) : "—"}</b></span><small>Mbps</small></div>
        ${live1 ? `<div class="spark nolegend vpt-spark"></div>` : `<div class="vpt-idle">${v.enabled ? (p.enabled ? "Waiting for the tunnel to connect" : "Switched off") : "VPN Merge is off"}</div>`}</div>
      <div class="vpt-who"><span class="k">Devices</span><div class="vpt-devs">${who}</div></div>
      <div class="vpt-ctl"><button class="switch${p.enabled ? " on" : ""}" role="switch" aria-checked="${p.enabled}" data-act="vpn-prof-toggle" data-key="${esc(p.key)}" data-on="${p.enabled}" data-label="${esc(p.name)}" title="${p.enabled ? "Disconnect" : "Connect"} ${esc(p.name)}"><i></i></button>
        <button class="btn small icon" title="Edit ${esc(p.name)}" aria-label="Edit ${esc(p.name)}" data-act="vpn-prof-edit" data-key="${esc(p.key)}">${ico("edit")}</button>
        <button class="btn small icon danger" title="Delete ${esc(p.name)}" aria-label="Delete ${esc(p.name)}" data-act="vpn-prof-del" data-key="${esc(p.key)}" data-label="${esc(p.name)}">${ico("trash")}</button></div></li>`; }).join("")}</ul>`
    : `<div class="empty">No VPN tunnels yet. Add a WireGuard, OpenVPN, PPTP or L2TP profile from your VPN provider.</div>`;
  // devices: which tunnel each one uses, whether it is on, and what it is moving right now
  const devices = all ? `<p class="vp-all">Every device on the Home Network goes through <strong>${allName}</strong>. The TP-Link Router can't work as a VPN server in this mode; switch to Selected Devices to pick devices one by one.</p>`
    : `<div class="vplist">` + table(["Device", "Tunnel", "Right Now", "VPN Access", ""], v.assigned.map((a) => { const sp = profOf(a.server_key), st = sp ? stWord(sp) : "";
      return `<tr class="${a.enabled ? "" : "off"}" data-vpc="${esc(a.mac)}">
      <td><div class="vpdev"><svg class="vpdev-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${nmIcon(a.type || "")}"/></svg><div class="dev"><strong>${esc(a.name || a.mac)}</strong><span class="mono muted small">${esc(a.mac)}</span><span class="vpf" data-vpf="${esc(a.mac)}">${vfTag(a.mac)}</span></div></div></td>
      <td><div class="vpsrv"><select data-act="vpn-assign-profile" data-mac="${esc(a.raw_mac)}" data-label="${esc(a.name)}" aria-label="Tunnel for ${esc(a.name)}">${a.stale ? `<option value="" selected>- Please Select -</option>` : ""}${profOpts(a.server_key)}</select>
        ${sp ? `<span class="vpst ${vpnOn(sp) ? "on" : ""}">${st}</span>` : `<span class="vpst warn">Tunnel deleted - pick another</span>`}</div></td>
      <td><span class="vpc-now">${arrows}<b class="vpc-dn">—</b>${arrowsUp}<b class="vpc-up">—</b><small>Mbps</small><span class="vpc-off">Offline</span></span></td>
      <td><button class="switch${a.enabled ? " on" : ""}" role="switch" aria-checked="${a.enabled}" aria-label="VPN Access for ${esc(a.name)}" data-act="vpn-assign-toggle" data-mac="${esc(a.raw_mac)}" data-on="${a.enabled}" data-label="${esc(a.name)}" ${a.stale ? `disabled title="Pick a tunnel for this device first"` : ""}><i></i></button></td>
      <td class="actions"><button class="btn small icon danger" title="Remove from VPN Merge" aria-label="Remove ${esc(a.name)}" data-act="vpn-unassign" data-mac="${esc(a.raw_mac)}" data-label="${esc(a.name)}">${ico("trash")}</button></td></tr>`; }), "No devices yet - add the ones that should use a VPN") + `</div>`;
  $("#tab-vpn").innerHTML = `${tiles}
    <div class="mt">${card("link", "Tunnels", tunnels,
      `<div class="row"><button class="btn small" data-act="vpn-reload">${ico("refresh")}Reload</button><button class="btn small primary" data-act="vpn-prof-new">${ico("plus")}New Profile</button></div>`)}</div>
    <div class="mt">${card("users", "Devices", devices,
      all ? `<button class="btn small" data-act="vpn-reload">${ico("refresh")}Refresh</button>`
        : `<div class="row"><span class="vf-ctl" id="vf-ctl">${vfCtl()}</span><button class="btn small primary" data-act="vpn-assign-new">${ico("plus")}Add Devices</button><button class="btn small" data-act="vpn-reload">${ico("refresh")}Refresh</button></div>`)}</div>
    <div class="mt" id="vpn-vwlog">${vwLogCard()}</div>`;
  fillIcons($("#tab-vpn"));
  pbVpnTab();
  if (!state.vw) loadVw();
}
/* ---- VPN Merge watchdog: notices a tunnel that says Connected but carries nothing, and reconnects it.
   On for every tunnel unless switched off in its row; every step goes to the Watchdog Log and the activity log. ---- */
async function loadVw() {
  try { state.vw = await api("/api/vpn/watchdog"); state.vwError = ""; } catch (e) { state.vwError = e.message; }
  drawVw();
}
function drawVw() {
  for (const el of $$("#tab-vpn [data-wd]")) { el.innerHTML = vwFacts(el.dataset.wd); fillIcons(el); }
  drawVf();
  const lg = $("#vpn-vwlog"); if (!lg) return;
  const top = lg.querySelector(".vw-log")?.scrollTop || 0;                 // keep the reader's place
  lg.innerHTML = vwLogCard(); fillIcons(lg);
  const ol = lg.querySelector(".vw-log"); if (ol) ol.scrollTop = top;
}
setInterval(() => { if (state.tab === "vpn" && !document.hidden && state.vw) loadVw(); }, 5000);
/* Follow by Name: phones and tablets that come back with a new private MAC are added to their tunnel again by name,
   and their old offline MAC removed after 10 min. The switch sits in the Devices card; each row says what was done. */
function vfCtl() {
  const f = state.vw?.follow; if (!f) return "";
  return `<button class="switch${f.on ? " on" : ""}" role="switch" aria-checked="${f.on}" aria-label="Follow Devices by Name" data-act="vpn-follow" data-on="${f.on}"><i></i></button>
    <span class="vf-lbl">Follow by Name</span><button type="button" class="wx-q${state.vfHelp ? " on" : ""}" data-act="vf-help" aria-expanded="${!!state.vfHelp}" aria-controls="vf-pop" aria-label="What is Follow by Name?">?</button>
    ${state.vfHelp ? `<div class="wx-pop vf-pop" id="vf-pop" role="note"><b>Follow Devices by Name</b>
      Phones, tablets and many newer devices join with a private (random) address, sometimes a new one for each Wi-Fi network.
      VPN Merge lists devices by address, so a new one drops the device out of its tunnel.
      <span class="vf-p">When a device listed here comes back with a new private address and the same name, RouterDash adds it
      to the same tunnel with the same VPN Access (on or off) within about 30 s - as long as the type matches too, so a phone
      never follows a laptop with the same name.</span>
      <span class="vf-p">One address is kept for each Wi-Fi network the device uses (5G, 2.4G, guest), so moving between them never
      drops it out of the tunnel. An address is removed 10 min after the device starts using a newer one on the same network,
      or when a name has more than 3 addresses (the one unused longest goes).</span>
      <span class="vf-p">Devices with a real hardware address, blank or "Unknown" names, and any device you remove yourself are left alone.
      Every change is in the Watchdog Log.</span></div>` : ""}`;
}
function vfTag(mac) {
  const f = state.vw?.follow; if (!f || !f.on) return "";
  const ap = f.aps?.[mac], net = ap ? `<span class="vpf-net">${ico("wifi")}${esc(ap)}</span>` : "";
  const w = f.waiting?.[mac];
  if (w != null) return `<span class="vpf-tag">${ico("clock")}Old${ap ? ` ${esc(ap)}` : ""} address · removed in ${Math.max(1, Math.ceil(w / 60))} min</span>`;
  if (f.added?.includes(mac)) return `<span class="vpf-tag ok">${ico("wand")}Added by name</span>${net}`;
  return net ? `<span class="vpf-tag mute">${net}</span>` : "";
}
function drawVf() {
  const c = $("#vf-ctl"); if (c) { c.innerHTML = vfCtl(); fillIcons(c); }
  for (const el of $$("#tab-vpn [data-vpf]")) { const h = vfTag(el.dataset.vpf); if (el.innerHTML !== h) { el.innerHTML = h; fillIcons(el); } }
}
const vwAgo = (t) => { const m = Math.round((Date.now() / 1000 - t) / 60); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
const vwClock = (t) => new Date(t * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
function vwFacts(key) {
  const w = state.vw, t = w?.tunnels?.find((x) => x.key === key);
  if (!t) return `<div><dt>Watchdog</dt><dd class="muted">${state.vwError ? "Couldn't read" : "Reading…"}</dd></div>`;
  const PH = {
    unwatched: ["", "Off", "You switched the watchdog off for this tunnel"],
    off: ["", "Waiting", "Checks start when the tunnel is switched on"],
    idle: ["", "Idle", "No device is using it; checked the moment one starts"],
    checking: ["info", "Checking", `${t.watch_who || "A device"} started using it; checking that traffic flows`],
    healthy: ["ok", "Traffic flowing", `${t.users_online} ${t.users_online === 1 ? "device" : "devices"} online${t.last_good ? `, confirmed ${vwAgo(t.last_good)}` : ""}`],
    suspect: ["warn", "Nothing coming back", `Devices are sending but nothing returns; it reconnects after ${w.dead_after} s of this`],
    reconnecting: ["info", "Reconnecting", w.busy === t.name && w.step ? `${w.step}…` : "Switching the tunnel off and on"],
    verifying: ["info", "Verifying", "Reconnected; waiting for traffic to come back"],
    gave_up: ["bad", "Stopped", `Reconnecting didn't help ${w.max_tries} times in a row; the VPN server or provider is probably down`],
  };
  const [tone, word, why] = w.merge_on === false ? ["", "Waiting", "VPN Merge is off"] : (PH[t.phase] || PH.idle);
  const note = t.phase === "gave_up" ? `<button class="vw-link" data-act="vw-reset" data-key="${esc(t.key)}" data-label="${esc(t.name)}">Try Again</button>` : "";
  const more = !t.watch ? "" : t.cool_until ? ` · Next reconnect allowed after ${vwClock(t.cool_until)}` : t.last_action ? ` · Last reconnected ${vwAgo(t.last_action)}` : "";
  const sw = `<button class="switch sm${t.watch ? " on" : ""}" role="switch" aria-checked="${t.watch}" aria-label="Watchdog for ${esc(t.name)}" data-act="vw-toggle" data-key="${esc(t.key)}" data-on="${t.watch}" data-label="${esc(t.name)}" title="${t.watch ? "Stop" : "Start"} watching ${esc(t.name)}"><i></i></button>`;
  const ka = t.keepalive == null ? ""
    : `<div><dt>Keepalive</dt><dd>${t.keepalive ? `<span class="vw-ka ok" title="The router sends a tiny packet every ${esc(t.keepalive)} s, so the tunnel doesn't go stale while idle">${ico("check")}${esc(t.keepalive)} s</span>`
      : `<span class="vw-ka warn" title="Without keepalive a quiet WireGuard tunnel can go stale and stop carrying traffic">${ico("alert")}Off</span><button class="vw-link" data-act="vw-keepalive" data-key="${esc(t.key)}" data-label="${esc(t.name)}">Set 25 s</button>`}</dd></div>`;
  return `<div class="vw-f ${tone}"><dt>Watchdog</dt><dd>${sw}<span class="vw-w" title="${esc(why + more)}">${word}</span>${note}</dd></div>${ka}`;
}
function vwLogCard() {
  const w = state.vw; if (!w) return "";
  const day = (t) => { const x = new Date(t * 1000), n = new Date(), y = new Date(n); y.setDate(n.getDate() - 1);
    return x.toDateString() === n.toDateString() ? "Today" : x.toDateString() === y.toDateString() ? "Yesterday" : x.toLocaleDateString([], { day: "numeric", month: "short" }); };
  const LV = { ok: ["ok", "check"], error: ["bad", "x"], warn: ["warn", "alert"], info: ["info", "info"] };
  const hist = (w.history || []).slice(0, 40);
  const log = hist.map((h) => { const [c, i] = LV[h.level] || LV.info;
    return `<li class="${c}">${ico(i)}<time>${esc(day(h.t))} ${esc(vwClock(h.t))}</time><b>${esc(h.tunnel)}</b><span>${esc(h.text)}</span></li>`; }).join("");
  return card("logs", "Watchdog Log", `
    <p class="muted small wdsub">The watchdog checks each tunnel while devices use it, and the moment a device starts using it. If devices keep sending but nothing comes back for ${w.dead_after} s, it pings the VPN server, then switches the tunnel off and on: at most once every ${Math.round(w.cooldown / 60)} min per tunnel, stopping after ${w.max_tries} tries in a row. It never turns on a tunnel you switched off. Every step below is also in Logs › RouterDash activity.</p>
    ${log ? `<ol class="vw-log">${log}</ol>` : `<div class="empty">Nothing logged yet.</div>`}`);
}
/* Profile form - fields follow the profile type, like the router's own dialog. */
const VPN_TYPES = [["wireguard", "WireGuard"], ["openvpn", "OpenVPN"], ["pptpvpn", "PPTP"], ["l2tpvpn", "L2TP/IPsec"]];
function vpnFieldsHtml(type, f = {}, editing = false) {
  const keep = (has) => editing && has ? "•••••••• (leave blank to keep)" : "";
  const p = state.vpnEditing, has = (k) => (p?.has || []).includes(k);
  const inp = (name, label, val = "", attrs = "") => `<label>${label} <input name="${name}" value="${esc(val ?? "")}" ${attrs}></label>`;
  const secret = (name, label, req) => `<label>${label} <input name="${name}" type="password" autocomplete="new-password" placeholder="${esc(keep(has(name)))}" ${req && !(editing && has(name)) ? "required" : ""}></label>`;
  if (type === "wireguard") return `
    <label>Paste a WireGuard .conf to fill the fields <textarea id="wg-paste" rows="3" placeholder="[Interface]&#10;PrivateKey = …"></textarea></label>
    <div class="row"><button type="button" class="btn small" data-act="wg-parse">${ico("download")}Fill from pasted config</button></div>
    <div class="two">${secret("private_key", "Private key", true)}${inp("address", "Tunnel address", f.address, 'required placeholder="10.2.0.2/32"')}</div>
    <div class="two">${inp("public_key", "Server public key", f.public_key, "required")}${secret("preshared_key", "Preshared key (optional)", false)}</div>
    <div class="two">${inp("endpoint_address", "Endpoint address", f.endpoint_address, 'required placeholder="vpn.example.com"')}${inp("endpoint_port", "Endpoint port", f.endpoint_port || "51820", 'required inputmode="numeric"')}</div>
    <div class="two">${inp("wg_dns", "DNS", f.wg_dns)}${inp("wg_dns_bk", "Secondary DNS", f.wg_dns_bk)}</div>
    <div class="two">${inp("allowed_ips", "Allowed IPs", f.allowed_ips || "0.0.0.0/0")}${inp("persistent_keepalive", "Keepalive (s)", f.persistent_keepalive || "25")}</div>
    <div class="two">${inp("mtu", "MTU", f.mtu || "1420")}<label class="checkline at-field"><input type="checkbox" name="nat" ${f.nat === false ? "" : "checked"}> NAT</label></div>`;
  if (type === "openvpn") return `
    ${editing ? `<p class="hint">The .ovpn file stays as uploaded; to replace it, delete and re-create the profile.</p>` : `<label>.ovpn file from your VPN provider <input type="file" name="ovpn_file" accept=".ovpn,.conf" required></label>`}
    <div class="two">${inp("username", "Username (if required)", f.username, 'autocomplete="off"')}${secret("password", "Password", false)}</div>`;
  const common = `${inp("server", "Server", f.server, 'required placeholder="vpn.example.com"')}
    <div class="two">${inp("username", "Username", f.username, 'required autocomplete="off"')}${secret("password", "Password", true)}</div>`;
  if (type === "pptpvpn") return `${common}<label>Encryption <select name="encryption">${[["auto", "Auto"], ["max", "Maximum (MPPE-128)"], ["none", "None"]].map(([v, l]) => `<option value="${v}"${(f.encryption || "auto") === v ? " selected" : ""}>${l}</option>`).join("")}</select></label>`;
  return `${common}${secret("psk", "Pre-shared key (IPsec)", true)}`;
}
function vpnProfileForm(p) {
  const type = p?.type || "wireguard", f = p?.fields || {};
  return `<div class="two"><label>Profile name <input name="des" required maxlength="32" pattern="[A-Za-z0-9 _.\\-]+" value="${esc(p?.name || "")}" placeholder="e.g. Singapore"></label>
    <label>Type <select name="type" data-act="vpntype"${p ? " disabled" : ""}>${VPN_TYPES.map(([v, l]) => `<option value="${v}"${v === type ? " selected" : ""}>${l}</option>`).join("")}</select></label></div>
    ${p ? `<input type="hidden" name="type" value="${esc(type)}">` : ""}
    <div id="vpn-type-fields" class="form">${vpnFieldsHtml(type, f, !!p)}</div>
    <div class="two"><label class="checkline"><input type="checkbox" name="enable" ${p ? (p.enabled ? "checked" : "") : ""}> Connect now</label>
    <label class="checkline"><input type="checkbox" name="kill_switch" ${p?.kill_switch ? "checked" : ""}> Kill switch (block traffic if the VPN drops)</label></div>`;
}
const fileToB64 = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] || ""); r.onerror = rej; r.readAsDataURL(file); });
async function vpnProfilePayload(d) {
  const out = { ...d, enable: d.enable === "on", kill_switch: d.kill_switch === "on", nat: d.nat === "on" };
  delete out.ovpn_file;
  if (d.ovpn_file instanceof File && d.ovpn_file.size) { out.ovpn_b64 = await fileToB64(d.ovpn_file); out.ovpn_name = d.ovpn_file.name; }
  return out;
}
function parseWgConf(text) {
  const get = (k) => (text.match(new RegExp(`^\\s*${k}\\s*=\\s*(.+)$`, "im")) || [])[1]?.trim() || "";
  const ep = get("Endpoint"), m = ep.match(/^\[?([^\]]+?)\]?:(\d+)$/), dns = get("DNS").split(",").map((s) => s.trim()).filter(Boolean);
  return { private_key: get("PrivateKey"), address: get("Address").split(",")[0].trim(), public_key: get("PublicKey"), preshared_key: get("PresharedKey"),
    endpoint_address: m ? m[1] : ep, endpoint_port: m ? m[2] : "", wg_dns: dns[0] || "", wg_dns_bk: dns[1] || "",
    allowed_ips: get("AllowedIPs"), persistent_keepalive: get("PersistentKeepalive"), mtu: get("MTU") };
}

// ---- TP-Link Router clients: rename / block -------------------------------------------------------------
async function loadBlocked() {
  try { state.access = await api("/api/tplink/blocked"); } catch (_) { return; }
  const box = $("#tp-blocked"); if (box) box.innerHTML = blockedTable();
}
function blockedTable() {
  const a = state.access;
  if (!a) return `<div class="empty">Reading the deny list…</div>`;
  if (a.mode === "white" && a.enabled) return `<p class="hint">Access Control runs as an <strong>allow list</strong> on this router: only listed devices get internet. Blocking removes a device from that list.</p>`;
  const rows = a.enabled ? a.list : [];
  return table(["Device", "MAC", ""], rows.map((x) => `<tr><td><strong>${esc(x.name || x.mac)}</strong></td><td class="mono">${esc(x.mac)}</td>
    <td class="actions"><button class="btn small" data-act="client-unblock" data-mac="${esc(x.mac)}" data-name="${esc(x.name)}">${ico("unplug")}Unblock</button></td></tr>`), "No devices are blocked");
}

// ---- Activity: new-device alerts, timeline, devices seen ----------------------------------------------
/* Built from the client lists RouterDash already reads (TP-Link every 5 s, Jio Gateway every ~20 s on its page) -
   no extra router requests. Alerts are checked every 15 s on any page: a toast, the nav badge, and a desktop
   notification if allowed. Nothing is observed while RouterDash is closed. */
const EV_ICON = { new: "alert", join: "plus", leave: "unplug", network: "globe", baseline: "check" };
const ROUTER_SHORT = { tplink: "TP-Link", jio: "Jio" };
async function loadActivity() {
  if (state.activityBusy) return;
  state.activityBusy = true;
  try { state.activity = await api("/api/activity"); state.activityError = null; state.alertCount = state.activity.alerts.length; }
  catch (e) { state.activityError = e.message; }
  finally { state.activityBusy = false; renderActivity(); renderNav(); }
}
async function pollAlerts() {
  if (document.hidden) return;
  try {
    const r = await api("/api/activity/alerts");
    const before = state.alertCount ?? null;
    state.alertCount = r.count;
    if (before !== null && r.count > before) {
      const latest = r.latest[r.latest.length - 1];
      toast(latest ? latest.title : "New device", true);
      try { if (window.Notification && Notification.permission === "granted") new Notification("RouterDash", { body: latest ? `${latest.title}\n${latest.detail}` : "New device" }); } catch (_) {}
      if (state.tab === "activity") loadActivity();
    }
    if (before !== r.count) renderNav();
  } catch (_) { /* RouterDash itself unreachable */ }
}
setInterval(pollAlerts, 15000);
setTimeout(pollAlerts, 3000);
const TL_PAGE = 20, DEV_PAGE = 18;
/* Pager under a paged list: "21-40 of 312", Previous / Next, and page numbers (first, last, and two either side of
   the current one, with … in the gaps). Only when there is more than one page. */
function pager(total, page, pages, act = "tl-page", size = TL_PAGE, label = "Timeline pages") {
  if (pages <= 1) return "";
  const nums = [...new Set([1, page - 2, page - 1, page, page + 1, page + 2, pages])].filter((p) => p >= 1 && p <= pages).sort((a, b) => a - b);
  let out = "", prev = 0;
  for (const p of nums) {
    if (p - prev > 1) out += `<span class="pgap">…</span>`;
    out += `<button class="pnum" data-act="${act}" data-p="${p}"${p === page ? ' aria-current="page"' : ""}>${p}</button>`;
    prev = p;
  }
  const from = (page - 1) * size + 1, to = Math.min(total, page * size);
  return `<nav class="pager" aria-label="${label}"><span class="muted small">${from}–${to} of ${total}</span>
    <div class="pbtns"><button class="pnum wide" data-act="${act}" data-p="${page - 1}"${page <= 1 ? " disabled" : ""} aria-label="Previous page">${ico("chev")}</button>
    ${out}<button class="pnum wide next" data-act="${act}" data-p="${page + 1}"${page >= pages ? " disabled" : ""} aria-label="Next page">${ico("chev")}</button></div></nav>`;
}
function renderActivity() {
  const el = $("#tab-activity"); if (!el) return;
  const r = state.activity;
  if (!r) { el.innerHTML = state.activityError ? errCard(state.activityError) : `<div class="empty">Reading the timeline…</div>`; return; }
  const when = (t) => { const d = new Date(t * 1000), today = new Date().toDateString() === d.toDateString();
    return today ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : d.toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); };
  const filt = state.activityFilter || "all";
  const evs = r.events.filter((e) => filt === "all" || (filt === "devices" ? ["new", "join", "leave"].includes(e.kind) : e.kind === "network")).slice().reverse();
  // Timeline pages: 20 events a page, newest first; the page is kept while the list refreshes
  const pages = Math.max(1, Math.ceil(evs.length / TL_PAGE)), page = Math.min(Math.max(1, state.actPage || 1), pages);
  state.actPage = page;
  const evsPage = evs.slice((page - 1) * TL_PAGE, page * TL_PAGE);
  const notif = window.Notification ? Notification.permission : "unsupported";
  const notifBtn = notif === "default" ? `<button class="btn small" data-act="act-notify">${ico("alert")}Desktop notifications</button>`
    : `<span class="muted small">Desktop notifications: ${notif === "granted" ? "on" : notif === "denied" ? "blocked in the browser" : "not available"}</span>`;
  const alertRow = (a) => { const d = r.devices.find((x) => x.mac === a.mac && x.router === a.router) || {};
    return `<li class="bad"><span class="sicon">${ico("alert")}</span><div><strong>${esc(a.title)}</strong><p>${esc(a.detail)} · ${esc(when(a.t))}</p></div>
      <span class="row"><button class="btn small" data-act="act-trust" data-mac="${esc(a.mac)}">${ico("check")}Trust</button>
      <button class="btn small danger" data-act="act-block" data-router="${esc(a.router)}" data-mac="${esc(a.mac)}" data-name="${esc(d.name || a.mac)}" data-ip="${esc(d.ip || "")}">${ico("unplug")}Block</button></span></li>`; };
  const seg = `<div class="seg" role="group">${[["all", "All"], ["devices", "Devices"], ["network", "Network"]].map(([k, l]) =>
    `<button data-act="act-filter" data-f="${k}" aria-pressed="${filt === k}">${l}</button>`).join("")}</div>`;
  const online = r.devices.filter((d) => d.online).length;
  // Devices seen: online first, then most recently seen; paged like the timeline so both cards stay the same height
  const devs = r.devices.slice().sort((a, b) => (b.online ? 1 : 0) - (a.online ? 1 : 0) || (b.last || 0) - (a.last || 0));
  const dPages = Math.max(1, Math.ceil(devs.length / DEV_PAGE)), dPage = Math.min(Math.max(1, state.devPage || 1), dPages);
  state.devPage = dPage;
  const devsPage = devs.slice((dPage - 1) * DEV_PAGE, dPage * DEV_PAGE);
  el.innerHTML = `<div class="g4">
    ${tile({ icon: "alert", label: "New devices", value: r.alerts.length, unit: "to review", tone: r.alerts.length ? "warn" : "ok", meta: r.alerts.length ? "Trust or block them below" : "Nothing new" })}
    ${tile({ icon: "users", label: "Devices online", value: online, unit: `of ${r.devices.length} seen`, meta: `${r.devices.filter((d) => d.router === "tplink" && d.online).length} TP-Link · ${r.devices.filter((d) => d.router === "jio" && d.online).length} Jio` })}
    ${tile({ icon: "activity", label: "Events today", value: r.events.filter((e) => new Date(e.t * 1000).toDateString() === new Date().toDateString()).length, meta: "Joins, departures, network changes" })}
    ${tile({ icon: "clock", label: "Watching", value: r.watching.tplink ? timeAgo(r.watching.tplink) : "—", meta: "Only while RouterDash is open", extra: `<div class="mt">${notifBtn}</div>` })}
  </div>
  ${r.alerts.length ? `<div class="mt">${card("alert", "New devices to review", `<ul class="seclist wrap">${r.alerts.slice().reverse().map(alertRow).join("")}</ul>
      <p class="hint">Trust keeps the device as known. Block cuts it off on the router it joined (TP-Link: internet access; Jio: Client Access Control). To name it, use the TP-Link Router or Jio Gateway page.</p>`,
      `<button class="btn small" data-act="act-trust" data-mac="">${ico("check")}Trust all</button>`)}</div>` : ""}
  <div class="g2 mt act-two">
    ${card("activity", "Timeline", evs.length ? `<ul class="seclist wrap timeline">${evsPage.map((e) => `<li class="${e.alert && !e.ack ? "bad" : ""}">
        <span class="sicon">${ico(EV_ICON[e.kind] || "info")}</span><div><strong>${esc(e.title)}</strong>${e.detail ? `<p>${esc(e.detail)}</p>` : ""}</div>
        <span class="muted small nowrap">${esc(when(e.t))} · ${esc(ROUTER_SHORT[e.router] || "")}</span></li>`).join("")}</ul>${pager(evs.length, page, pages)}`
      : `<div class="empty">Nothing yet - events appear while RouterDash is running</div>`, seg)}
    ${card("users", `Devices seen (${r.devices.length})`, table(["Device", "Router", "IP", "Last seen", ""], devsPage.map((d) =>
      `<tr class="${d.online ? "" : "off"}">${tdh(`<strong>${esc(d.alias || d.name || "Unnamed device")}</strong><br><span class="mono muted small">${esc(d.mac)}</span>`)}${td(ROUTER_SHORT[d.router] || d.router, "nowrap")}${td(d.ip || "—", "mono nowrap")}
       ${td(d.online ? "online" : when(d.last), "nowrap")}${tdh(d.trusted ? chip("ok", "known") : chip("warn", "new"))}</tr>`), "No devices yet") + pager(devs.length, dPage, dPages, "dev-page", DEV_PAGE, "Device pages"))}
  </div>`;
  fillIcons(el); applyMeters(el);
}

// ---- SecureDNS: AdGuard Home (read live through RouterDash; nothing stored) ---------------------------------------
// Status and Reason, as AdGuard Home's own query log has them; together they narrow each other
const AG_STATUSES = [["all", "All statuses"], ["processed", "Processed"], ["allowed", "Allowed"], ["blocked", "Blocked"], ["rewritten", "Rewritten"]];
const AG_REASONS = [["all", "All reasons"], ["filtered", "Blocked by filter"], ["services", "Blocked services"], ["threats", "Blocked threats"],
  ["parental", "Blocked by parental control"], ["rewritten", "DNS rewrites"], ["safesearch", "Safe search"]];
// AdGuard's filtering reason -> label and chip tone
const AG_REASON_LABEL = {
  FilteredBlackList: ["Blocked by filter", "bad"], FilteredInvalid: ["Blocked (invalid)", "bad"], FilteredBlockedService: ["Blocked service", "bad"],
  FilteredSafeBrowsing: ["Blocked threat", "bad"], FilteredParental: ["Parental control", "bad"], NotFilteredWhiteList: ["Allowed by rule", "ok"],
  Rewrite: ["DNS rewrite", "info"], RewriteEtcHosts: ["Rewrite (hosts)", "info"], RewriteRule: ["DNS rewrite", "info"],
  FilteredSafeSearch: ["Safe search", "info"], NotFilteredNotFound: ["Processed", "ok"], NotFilteredError: ["Error", "warn"],
};
const AG_PROTO = { dot: "DNS-over-TLS", doh: "DNS-over-HTTPS", doq: "DNS-over-QUIC", dnscrypt: "DNSCrypt", "": "Plain DNS" };
// how long "off" lasts; 5 minutes unless another is picked for this visit
const AG_OFF_FOR = [[1, "1 minute"], [5, "5 minutes"], [10, "10 minutes"], [30, "30 minutes"], [60, "1 hour"], [480, "8 hours"], [1440, "24 hours"], [0, "Until I turn it on"]];
const agOpt = (key, def) => { try { return localStorage.getItem(key) || def; } catch (_) { return def; } };
const agSave = (key, v) => { try { localStorage.setItem(key, v); } catch (_) { /* this visit only */ } };
function agState() {
  state.ag = state.ag || { server: "all", search: "", reason: "all", status: "all", offFor: 5, paused: false, open: null, items: null, overview: null, errors: [] };
  return state.ag;
}
const AG_EVERY = [1, 2, 3, 5];
const agEvery = () => { const v = Number(agOpt("rd-ag-every", "1")); return AG_EVERY.includes(v) ? v : 1; };
function dnsOpen() {
  const a = agState();
  renderDnsShell();
  loadAgOverview();
  a.items = null; agPoll(true);
}
/* The page frame is drawn once per visit; the live parts (protection, tiles, rows, top lists) redraw in place, so typing
   in the search box is never interrupted. */
function renderDnsShell() {
  const el = $("#tab-dns"); if (!el) return;
  const a = agState(), servers = a.overview?.servers || [];
  if (a.overview && !servers.length) {
    el.innerHTML = card("dns", "SecureDNS", `<div class="empty">No AdGuard Home server yet.<br>
      <button class="btn primary mt" data-act="ag-settings">${ico("plus")}Add one in Settings</button></div>`);
    return;
  }
  if (!AG_REASONS.some(([v]) => v === a.reason)) a.reason = "all";
  const seg = (act, items, cur) => `<div class="seg small" role="group">${items.map(([v, l]) =>
    `<button data-act="${act}" data-v="${esc(v)}" aria-pressed="${String(cur) === String(v)}">${esc(l)}</button>`).join("")}</div>`;
  const pick = (id, label, items, cur) => `<select id="${id}" aria-label="${label}">${items.map(([v, l]) => `<option value="${v}"${cur === v ? " selected" : ""}>${l}</option>`).join("")}</select>`;
  el.innerHTML = `<div class="agprotbar">
      <div class="agprots" id="ag-chips"></div>
    </div>
    <div class="card agb stale" id="ag-tiles"><div class="agb-wait">Reading statistics…</div></div>
    <div class="mt">${card("logs", "Query log", `
      <div class="agtool">
        <span id="ag-srvseg">${seg("ag-server", [["all", "Both"]], a.server)}</span>
        <div class="agsearch">${ico("search")}<input id="ag-search" placeholder="Domain or client" value="${esc(a.search)}" autocomplete="off" spellcheck="false"></div>
        ${pick("ag-status", "Status", AG_STATUSES, a.status)}${pick("ag-reason", "Reason", AG_REASONS, a.reason)}
        <button class="btn small ghost" data-act="ag-clear" id="ag-clear"${a.status === "all" && a.reason === "all" && !a.search ? " hidden" : ""}>${ico("x")}Clear</button>
      </div>
      <div class="tablewrap aglogwrap"><table class="aglog"><thead><tr><th>Time</th><th>Domain</th><th>Client</th><th>Status</th></tr></thead><tbody id="ag-rows">
        <tr><td colspan="4" class="muted">Reading the query logs…</td></tr></tbody></table></div>
      <p class="hint" id="ag-note">Newest first. Click a query for its details.</p>`,
      `<div class="hacts"><span class="rchip done live" id="ag-live"><span class="dot"></span>${agLiveText()}</span>
        <button class="btn small" data-act="ag-pause">${ico(a.paused ? "play" : "pause")}${a.paused ? "Resume" : "Pause"}</button></div>`)}</div>
    <div class="g2 mt" id="ag-tops"></div>`;
  fillIcons(el); drawAgOverview(); drawAgRows();
}
async function loadAgOverview() {
  const a = agState();
  try {
    a.overview = await api(`/api/adguard/overview?server=${encodeURIComponent(a.server)}`); a.ovError = null;
    agHistAdd(a);
    // a timed "off" counts down here; AdGuard Home turns protection back on by itself when it ends
    for (const s of a.overview.servers) s.until = !s.error && !s.protection && s.paused_ms ? Date.now() + s.paused_ms : 0;
  } catch (e) { a.ovError = e.message; if (/No AdGuard Home server/.test(e.message)) a.overview = { servers: [] }; }
  if (state.tab !== "dns") return;
  if (!$("#ag-tiles") || (a.overview && !a.overview.servers.length)) renderDnsShell(); else drawAgOverview();
}
const agLeft = (ms) => { const m = Math.floor(ms / 60000), sec = Math.floor((ms % 60000) / 1000);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m}:${String(sec).padStart(2, "0")}`; };
function agProtState(s) {
  // the <span class="agx"> words drop on phones, where the two servers share one row
  if (s.protection) return `<span class="agx">Protection </span>On`;
  return s.until ? `Off · <span class="agx">back on in </span>${agLeft(Math.max(0, s.until - Date.now()))}` : `Off<span class="agx"> until turned on</span>`;
}
// One per server: name, version, state and its on/off switch
function agProtChip(s) {
  const why = s.error && s.error.startsWith(`${s.name}: `) ? s.error.slice(s.name.length + 2) : s.error;
  if (s.error) return `<div class="agprot err"><span class="dot"></span><b>${esc(s.name)}</b>
    <span class="agst" tabindex="0" data-tip="${esc(why)}">not reachable</span>
    <button class="agretry" data-act="ag-retry" data-id="${esc(s.id)}" data-name="${esc(s.name)}" aria-label="Try ${esc(s.name)} again" data-tip="Try ${esc(s.name)} again">${ico("refresh")}</button></div>`;
  const on = !!s.protection;
  return `<div class="agprot ${on ? "on" : "off"}"><span class="dot"></span><b>${esc(s.name)}</b>
    <span class="agver">v${esc(String(s.version || "").replace(/^v/, ""))}</span>
    <span class="agst" data-id="${esc(s.id)}">${agProtState(s)}</span>
    <button class="switch${on ? " on" : ""}" data-act="ag-prot" data-id="${esc(s.id)}" data-name="${esc(s.name)}" data-on="${on ? "0" : "1"}" aria-pressed="${on}"
      aria-label="Protection on ${esc(s.name)}" data-tip="${on ? "Turn protection off" : "Turn protection on"}"><i></i></button></div>`;
}
// the countdown, once a second while the page is open
setInterval(() => {
  if (state.tab !== "dns") return;
  const a = agState(); let ended = false;
  for (const s of a.overview?.servers || []) {
    if (!s.until) continue;
    const el = $(`#ag-chips .agst[data-id="${CSS.escape(s.id)}"]`);
    if (el) el.innerHTML = agProtState(s);
    if (s.until <= Date.now()) ended = true;
  }
  if (ended && !a.ending) { a.ending = true; setTimeout(() => { a.ending = false; loadAgOverview(); }, 1500); }
}, 1000);
/* A 24-hour tile graph in RouterDash's own style (2px line, soft fill, end dot) with an hour-by-hour readout on hover.
   tone: ok (green) or bad (red). AdGuard Home's arrays hold one value per hour, the current hour last. */
function agSpark(arr, tone, label) {
  if (!arr || arr.length < 2) return "";
  const n = arr.length, max = Math.max(1, ...arr), W = 300, H = 40, top = 4, bottom = 3;
  const x = (i) => (i / (n - 1)) * W, y = (v) => top + (H - top - bottom) * (1 - v / max);
  const line = arr.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return `<div class="spark agspark ${tone}" data-vals="${arr.join(",")}" data-label="${esc(label)}"><div class="spark-plot">
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(label)}, hour by hour, last 24 hours">
      <path class="spark-area" d="${line} L${W},${H} L0,${H} Z"/><path class="spark-line" d="${line}"/>
      <line class="spark-x" x1="0" x2="0" y1="0" y2="${H}" hidden/><circle class="spark-dot" cx="${W}" cy="${y(arr[n - 1]).toFixed(1)}" r="3"/></svg></div></div>`;
}
document.addEventListener("mousemove", (e) => {
  const plot = e.target.closest?.(".agspark .spark-plot"), tip = $("#tooltip");
  document.querySelectorAll(".agspark .spark-x:not([hidden])").forEach((l) => { if (!plot || !plot.contains(l)) l.setAttribute("hidden", ""); });
  if (!plot) { if (tip?.dataset.ag) { tip.hidden = true; delete tip.dataset.ag; } return; }
  const box = plot.closest(".agspark"), vals = box.dataset.vals.split(",").map(Number), n = vals.length;
  const r = plot.getBoundingClientRect(), i = Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1))));
  const cross = $(".spark-x", plot), cx = (i / (n - 1)) * 300;
  cross.setAttribute("x1", cx); cross.setAttribute("x2", cx); cross.removeAttribute("hidden");
  const from = new Date(); from.setMinutes(0, 0, 0); from.setHours(from.getHours() - (n - 1 - i));
  const hh = (d) => d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  tip.innerHTML = `<div class="tiprow head"><span>${i === n - 1 ? "This hour" : `${n - 1 - i} h ago`}</span><span class="muted">${hh(from)}–${hh(new Date(from.getTime() + 3600e3))}</span></div>
    <div class="tiprow"><span><i class="sw ${box.classList.contains("bad") ? "bad" : "ok"}"></i>${esc(box.dataset.label)}</span><b>${vals[i].toLocaleString()}</b></div>`;
  tip.dataset.ag = "1"; tip.hidden = false;
  tip.style.left = Math.min(e.clientX + 14, innerWidth - 240) + "px"; tip.style.top = e.clientY + 14 + "px";
});
const agSegPressed = () => $$("#ag-srvseg [data-act=ag-server]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === agState().server)));
function drawAgOverview() {
  const a = agState(), o = a.overview; if (!o || !$("#ag-tiles")) return;
  const servers = o.servers || [];
  $("#ag-chips").innerHTML = servers.map(agProtChip).join("");
  // the server switch always lists every server; it is redrawn only when the list itself changes
  const segEl = $("#ag-srvseg"), segSig = servers.map((s) => `${s.id}:${s.name}`).join("|");
  if (segEl && segEl.dataset.sig !== segSig) {
    segEl.dataset.sig = segSig;
    segEl.innerHTML = `<div class="seg small" role="group">${[["all", servers.length > 2 ? "All" : "Both"], ...servers.map((s) => [s.id, s.name])].map(([v, l]) =>
      `<button data-act="ag-server" data-v="${esc(v)}" aria-pressed="${a.server === v}">${esc(l)}</button>`).join("")}</div>`;
  }
  agSegPressed();
  $("#ag-tiles").classList.remove("stale");
  const picked = servers.filter((s) => s.selected !== false);
  const st = o.stats;
  if (!st) { $("#ag-tiles").innerHTML = agWait(a.ovError || picked.map((s) => s.error).filter(Boolean).join(" · ") || "No statistics"); fillIcons($("#tab-dns")); return; }
  const q = st.num_dns_queries || 0;
  const fmt = (n) => Number(n || 0).toLocaleString();
  const per = picked.filter((s) => !s.error).map((s) => `${esc(s.name)} ${s.avg_ms} ms`).join(" · ");
  const v = a.shown || agPlayed() || agNums(st), hrs = st.dns_queries || [], blk = st.blocked_filtering || [];
  const full = hrs.length > 1 ? hrs[hrs.length - 2] : 0;
  const oneIn = v.b ? Math.max(1, Math.round(v.q / v.b)) : 0;
  const okSrv = picked.filter((x) => !x.error);
  const fig = (cls, k, val, note) => `<div class="agb-fig ${cls}"><div class="agb-k">${k}</div><div class="agb-v">${val}</div><div class="agb-n">${note}</div></div>`;
  $("#ag-tiles").innerHTML = `<div class="agb-row">
      ${fig("main", `<span class="aglive"></span>DNS Queries`, `<span data-agv="q">${agFmt("q", v)}</span>`,
        `Last 24 hours · ${a.server === "all" ? "all servers" : esc(picked.map((x) => x.name).join(", "))}${full ? ` · about ${Math.round(full / 60).toLocaleString()} a minute` : ""}`)}
      ${fig("bad", "Blocked by Filters", `<span data-agv="b">${agFmt("b", v)}</span><span class="u" data-agp="b">${agPct(v.b, v.q)}</span>`,
        oneIn ? `Roughly 1 in ${oneIn} lookups` : "Nothing blocked")}
      ${fig(v.s ? "bad" : "", "Blocked Threats", `<span data-agv="s">${agFmt("s", v)}</span>`,
        v.s ? "Malware and phishing stopped" : "No malware or phishing")}
      ${fig("", "Average Processing", `<span data-agv="avg">${agFmt("avg", v)}</span><span class="u">ms</span>`,
        okSrv.length > 1 ? okSrv.map((x) => `${esc(x.name)} ${x.avg_ms}`).join(" · ") : "From asking to answering")}
    </div>
    ${agBars(hrs, blk)}`;
  $$("#ag-tiles [data-h]").forEach((x) => { x.style.height = `${Math.max(0, Math.min(100, x.dataset.h))}%`; delete x.dataset.h; });
  agPlayStart();  agPlayStart();
  agTops(st);
  fillIcons($("#tab-dns"));
}
/* ---- live counting: the statistics are read every ~10 s; the tiles play them back ~20 s behind, gliding from one
   reading to the next, so the counts tick up steadily instead of jumping. Shown values are only in-between points of
   two real readings - nothing is guessed ahead. */
const AG_PLAY = ["q", "b", "s", "avg"], AG_LAG = 20000;
const agNums = (st) => ({ q: st.num_dns_queries || 0, b: st.num_blocked_filtering || 0, s: st.num_replaced_safebrowsing || 0, avg: st.avg_processing_ms || 0 });
const agFmt = (k, v) => (k === "avg" ? (Math.round(v.avg * 10) / 10).toFixed(1) : Math.round(v[k]).toLocaleString());
const agPct = (n, q) => (q ? `${((n / q) * 100).toFixed(n / q < 0.1 ? 1 : 0)}%` : "0%");
function agHistAdd(a) {
  const st = a.overview?.stats; if (!st) return;
  if (a.histFor !== a.server) { a.hist = []; a.histFor = a.server; a.playP = 0; }
  const n = agNums(st), last = a.hist[a.hist.length - 1], t = Date.now();
  if (last && AG_PLAY.every((k) => last.v[k] === n[k])) return;      // the same reading again: wait for a new one
  if (!last) {
    // the first reading: start 10 s before it at last hour's pace, so the count moves at once instead of waiting
    const hr = (arr) => (arr && arr.length > 1 ? (arr[arr.length - 2] || 0) / 3600 : 0);
    const back = { q: hr(st.dns_queries) * 10, b: hr(st.blocked_filtering) * 10, s: hr(st.replaced_safebrowsing) * 10, avg: 0 };
    a.hist.push({ t: t - 10000, v: Object.fromEntries(AG_PLAY.map((k) => [k, Math.max(0, n[k] - back[k])])) });
    a.playP = t - 10000; a.playLast = t;
  }
  a.hist.push({ t, v: n }); if (a.hist.length > 6) a.hist.shift();
}
function agPlayed() {
  const a = agState(), h = a.hist || []; if (!h.length) return null;
  // a play head that moves with the clock (a little faster when it falls behind) and waits at the newest reading
  const now = Date.now(), newest = h[h.length - 1].t; let dt = now - (a.playLast || now); a.playLast = now;
  if (!a.playP) a.playP = h[0].t;
  if (dt > 2000) { a.playP = Math.max(a.playP, newest - AG_LAG); dt = 0; }
  const P = a.playP = Math.min(newest, a.playP + dt * (newest - a.playP > AG_LAG ? 1.5 : 1));
  if (P <= h[0].t) return h[0].v;
  for (let i = 1; i < h.length; i++) {
    if (P <= h[i].t) { const f = (P - h[i - 1].t) / (h[i].t - h[i - 1].t), o = {};
      for (const k of AG_PLAY) o[k] = h[i - 1].v[k] + (h[i].v[k] - h[i - 1].v[k]) * f; return o; }
  }
  return h[h.length - 1].v;                                           // caught up: hold the newest until the next one
}
/* What is on screen follows the playback, but never jumps: it chases it with a short ease, so a big change (the oldest
   hour leaving the 24 h window, another server picked, coming back to the tab) runs down or up quickly and smoothly,
   while the steady count moves at the pace the readings set. */
function agShown() {
  const a = agState(), target = agPlayed(); if (!target) return null;
  const now = performance.now(), dt = Math.min(0.25, a.shownAt ? (now - a.shownAt) / 1000 : 0); a.shownAt = now;
  if (!a.shown) { a.shown = { ...target }; return a.shown; }
  const f = 1 - Math.exp(-dt / 0.28);
  for (const k of AG_PLAY) { const d = target[k] - a.shown[k]; a.shown[k] = Math.abs(d) < (k === "avg" ? 0.01 : 0.5) ? target[k] : a.shown[k] + d * f; }
  return a.shown;
}
function agPlayStart() {
  const a = agState(); if (a.playRaf) return;
  const frame = () => {
    if (state.tab !== "dns" || !$("#ag-tiles")) { a.playRaf = 0; return; }
    const v = agShown();
    if (v && !document.hidden) for (const k of AG_PLAY) {
      const e = $(`#ag-tiles [data-agv="${k}"]`), t = agFmt(k, v); if (e && e.textContent !== t) e.textContent = t;
      const u = $(`#ag-tiles [data-agp="${k}"]`); if (u) { const pt = agPct(v[k], v.q); if (u.textContent !== pt) u.textContent = pt; }
    }
    a.playRaf = requestAnimationFrame(frame);
  };
  a.playRaf = requestAnimationFrame(frame);
}
const agWait = (msg) => `<div class="agb-wait">${esc(msg)}</div>`;
/* The last 24 hours, a bar per hour: the whole bar is that hour's queries, the red part at its foot the blocked ones.
   The current hour shows what it has so far (lighter, dashed edge). */
function agBars(hrs, blk) {
  const n = hrs.length; if (n < 2) return "";
  const max = Math.max(1, ...hrs);
  return `<div class="agb-bars" data-q="${hrs.join(",")}" data-b="${blk.join(",")}" role="img" aria-label="DNS queries and blocked lookups, hour by hour, last 24 hours">
    ${hrs.map((q, i) => `<i data-i="${i}" class="${i === n - 1 ? "now" : ""}" data-h="${(q / max) * 100}"><b data-h="${q ? ((blk[i] || 0) / q) * 100 : 0}"></b></i>`).join("")}
  </div>
  <div class="agb-axis"><span>24 h ago</span><span>18 h</span><span>12 h</span><span>6 h</span><span>Now</span>
    <span class="agb-key"><i class="sw ok"></i>Queries <i class="sw bad"></i>Blocked</span></div>`;
}
document.addEventListener("mousemove", (e) => {
  const bar = e.target.closest?.(".agb-bars i[data-i]"), tip = $("#tooltip");
  if (!bar) { if (tip?.dataset.agb) { tip.hidden = true; delete tip.dataset.agb; } return; }
  const box = bar.parentElement, q = box.dataset.q.split(",").map(Number), b = box.dataset.b.split(",").map(Number), n = q.length, i = Number(bar.dataset.i);
  const from = new Date(); from.setMinutes(0, 0, 0); from.setHours(from.getHours() - (n - 1 - i));
  const hh = (dt) => dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  tip.innerHTML = `<div class="tiprow head"><span>${i === n - 1 ? "This hour so far" : `${n - 1 - i} h ago`}</span><span class="muted">${hh(from)}–${hh(new Date(from.getTime() + 3600e3))}</span></div>
    <div class="tiprow"><span><i class="sw ok"></i>Queries</span><b>${q[i].toLocaleString()}</b></div>
    <div class="tiprow"><span><i class="sw bad"></i>Blocked</span><b>${b[i].toLocaleString()}<span class="muted"> · ${q[i] ? Math.round((b[i] / q[i]) * 100) : 0}%</span></b></div>`;
  tip.dataset.agb = "1"; tip.hidden = false;
  tip.style.left = Math.min(e.clientX + 14, innerWidth - 250) + "px"; tip.style.top = e.clientY + 14 + "px";
});
/* ---- Top Domains (Blocked / Queried) and Top Clients: one strip shows how much of the whole the top 8 are, each
   segment keyed to its row by colour; hovering either lights up the other; a row click shows it in the query log */
function agTops(st) {
  const a = agState(), box = $("#ag-tops"); if (!box) return;
  const mode = a.topMode || "blocked", fmt = (n) => Number(n || 0).toLocaleString();
  const doms = (mode === "blocked" ? st.top_blocked_domains : st.top_queried_domains) || [];
  const dTotal = (mode === "blocked" ? st.num_blocked_filtering : st.num_dns_queries) || 0, clients = st.top_clients || [], cTotal = st.num_dns_queries || 0;
  const sig = `${mode}|${doms.map((x) => x[0]).join()}|${clients.map((x) => x[0]).join()}`;
  const share = (v, t) => (t ? `${((v / t) * 100).toFixed(v / t < 0.1 ? 1 : 0)}%` : "");
  const strip = (id, list, total) => `<div class="agr-strip" id="${id}">${list.map(([, v], k) => `<i class="k${k}" data-k="${k}" data-w="${total ? (v / total) * 100 : 0}"></i>`).join("")}<i class="rest"></i></div>`;
  const keyLine = (list, total, what, lead) => {
    const sum = list.reduce((t, x) => t + x[1], 0);
    return `<span>Top ${list.length} · <b>${total ? Math.round((sum / total) * 100) : 0}%</b> of ${what}</span>${lead ? `<span>${lead}</span>` : `<span>Everything else · ${total ? 100 - Math.round((sum / total) * 100) : 0}%</span>`}`;
  };
  const lead = () => {
    if (!doms.length || !dTotal) return "";
    const by = {}; for (const [n, v] of doms) { const x = pcSite(n); by[x] = (by[x] || 0) + v; }
    const [site, v] = Object.entries(by).sort((p1, p2) => p2[1] - p1[1])[0];
    return v / dTotal >= 0.2 ? `<b>${esc(site)}</b> alone · ${Math.round((v / dTotal) * 100)}%` : "";
  };
  const what = mode === "blocked" ? "blocked lookups" : "all queries";
  if (box.dataset.sig === sig) {                       // same rows: counts, shares and the strip move in place
    const upd = (id, list, total) => {
      $$(`#${id}-list li`, box).forEach((li, k) => { const v = list[k]?.[1] || 0;
        li.querySelector(".agr-ct").textContent = fmt(v); li.querySelector(".agr-pc").textContent = share(v, total); });
      $$(`#${id}-strip i[data-k]`, box).forEach((seg, k) => { seg.style.width = `${total ? ((list[k]?.[1] || 0) / total) * 100 : 0}%`; });
    };
    upd("ag-doms", doms, dTotal); upd("ag-clis", clients, cTotal);
    $("#ag-doms-key").innerHTML = keyLine(doms, dTotal, what, lead()); $("#ag-clis-key").innerHTML = keyLine(clients, cTotal, "all queries", "");
    return;
  }
  box.dataset.sig = sig;
  const domRow = ([n, v], k) => {
    const site = pcSite(n), sub = n.length > site.length ? n.slice(0, n.length - site.length) : "";
    return `<li data-act="ag-pick" data-v="${esc(n)}" data-k="${k}" title="Show ${esc(n)} in the query log"><i class="agr-sw k${k}"></i>
      <span class="agr-fav"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg><img alt="" data-fav loading="lazy" src="/api/favicon?d=${encodeURIComponent(site)}"></span>
      <span class="agr-nm">${sub ? `<span class="sub">${esc(sub)}</span>` : ""}<b>${esc(site)}</b></span><span class="agr-ct">${fmt(v)}</span><span class="agr-pc">${share(v, dTotal)}</span></li>`;
  };
  const cliRow = ([n, v], k) => {
    const full = agClientName(n, "client"), [main, ip] = full !== n ? full.split(" · ") : [n, ""];
    return `<li data-act="ag-pick" data-v="${esc(n)}" data-k="${k}" title="Show ${esc(n)} in the query log"><i class="agr-sw k${k}"></i>
      <span class="agr-nm"><b>${esc(main)}</b>${ip ? `<span class="sub ip">${esc(ip)}</span>` : ""}</span><span class="agr-ct">${fmt(v)}</span><span class="agr-pc">${share(v, cTotal)}</span></li>`;
  };
  const block = (id, list, total, row, key, cls) => list.length
    ? `${strip(`${id}-strip`, list, total)}<div class="agr-key" id="${id}-key">${key}</div><ol class="agr ${cls}" id="${id}-list">${list.map(row).join("")}</ol>`
    : `<div class="empty">Nothing yet</div>`;
  const seg = `<div class="seg small" role="group">${[["blocked", "Blocked"], ["queried", "Queried"]].map(([m, l]) =>
    `<button data-act="ag-topmode" data-v="${m}" aria-pressed="${mode === m}">${l}</button>`).join("")}</div>`;
  box.innerHTML = card("globe", "Top Domains", `<div class="agr-wrap ${mode === "blocked" ? "bad" : "acc"}">${block("ag-doms", doms, dTotal, domRow, keyLine(doms, dTotal, what, lead()), "dom")}</div>`, seg, "agr-card")
    + card("users", "Top Clients", `<div class="agr-wrap acc">${block("ag-clis", clients, cTotal, cliRow, keyLine(clients, cTotal, "all queries", ""), "cli")}</div>`,
      `<span class="muted small">Last 24 hours · click a row to see its lookups</span>`, "agr-card");
  $$(".agr-strip i[data-w]", box).forEach((x) => { x.style.width = `${x.dataset.w}%`; delete x.dataset.w; });
  $$("img[data-fav]", box).forEach((img) => {
    const ok = () => img.parentElement.classList.add("ok");
    img.addEventListener("load", ok); img.addEventListener("error", () => img.remove());
    if (img.complete) { if (img.naturalWidth) ok(); else img.remove(); }
  });
}
// a row and its strip segment light up together
document.addEventListener("mouseover", (e) => {
  const hit = e.target.closest?.(".agr-wrap [data-k]"), wrap = hit?.closest(".agr-wrap");
  $$(".agr-wrap.hot").forEach((w) => { if (w !== wrap) { w.classList.remove("hot"); $$(".on", w).forEach((x) => x.classList.remove("on")); } });
  if (!hit) return;
  wrap.classList.add("hot"); $$(".on", wrap).forEach((x) => x.classList.remove("on"));
  $$(`[data-k="${hit.dataset.k}"]`, wrap).forEach((x) => x.classList.add("on"));
});
// a client IP with its name: AdGuard's own client name from the log, else the device RouterDash knows on that address
function agClientName(v, kind) {
  if (kind !== "client") return v;
  const seen = (agState().items || []).find((i) => i.client === v && i.client_name);
  if (seen) return `${seen.client_name} · ${v}`;
  const dev = (state.summary?.tplink?.clients || []).find((c) => c.ip === v);
  return dev?.name ? `${dev.name} · ${v}` : v;
}
async function agPoll(now = false) {
  const a = agState();
  clearTimeout(a.timer);
  if (state.tab !== "dns") { agStreamClose(); return; }
  if (!now && (a.paused || document.hidden)) { a.timer = setTimeout(agPoll, 1000); return; }
  const qs = `server=${encodeURIComponent(a.server)}&status=${a.status}&reason=${a.reason}&search=${encodeURIComponent(a.search)}&limit=60`;
  const seq = a.seq = (a.seq || 0) + 1;            // only the newest request is drawn (filters may change while one is out)
  try { const r = await api(`/api/adguard/querylog?${qs}`); if (seq !== a.seq) return; a.items = r.items; a.errors = r.errors; a.logError = null; }
  catch (e) { if (seq !== a.seq) return; a.logError = e.message; }
  if (state.tab !== "dns") return;
  drawAgRows();
  if (!a.ovT || Date.now() - a.ovT > 10000) { a.ovT = Date.now(); loadAgOverview(); }
  if (a.noStream) { a.timer = setTimeout(agPoll, agEvery() * 1000); return; }
  if (seq === a.seq && !a.paused) agStream();            // reopened with the filters this fill used
  agTick();
}
/* The live stream (RouterDash's /api/adguard/querylog/stream): each new query arrives on its own, 2 s after it
   happened, so a burst of lookups comes in at its real spacing. Filters and the server choice go with it; a change
   fills the table again (agPoll) and reopens the stream. */
function agStreamClose() { const a = agState(); if (a.es) { a.es.close(); a.es = null; } a.streaming = false; }
function agStream() {
  const a = agState(); agStreamClose();
  if (state.tab !== "dns" || a.paused || a.noStream) return;
  const qs = `server=${encodeURIComponent(a.server)}&status=${a.status}&reason=${a.reason}&search=${encodeURIComponent(a.search)}`;
  const es = a.es = new EventSource(`/api/adguard/querylog/stream?${qs}`);
  es.onopen = () => { if (a.es !== es) return; a.streaming = true; a.esFails = 0; drawAgLive(); };
  es.onmessage = (e) => {
    if (a.es !== es) return;
    if (state.tab !== "dns") { agStreamClose(); return; }
    if (!a.paused) { try { agAdd(JSON.parse(e.data)); } catch (_) { /* a broken line: skip it */ } }
  };
  es.addEventListener("errors", (e) => { if (a.es !== es) return; try { a.errors = JSON.parse(e.data); agNote(); } catch (_) { /* keep the last */ } });
  es.onerror = () => {                                   // the browser reconnects by itself; after 3 failures, poll instead
    if (a.es !== es) return;
    a.streaming = false; drawAgLive();
    // closed for good (e.g. an older RouterDash without the stream): poll at once; else after 3 failed reconnects
    if (es.readyState === 2 || ++a.esFails >= 3) { agStreamClose(); a.noStream = true; agPoll(true); }
  };
}
// every 5 s while the page is open: close the stream once the page is left, refresh the tiles every 30 s
function agTick() {
  const a = agState(); clearTimeout(a.tick);
  if (state.tab !== "dns") { agStreamClose(); return; }
  if (!a.ovT || Date.now() - a.ovT > 10000) { a.ovT = Date.now(); loadAgOverview(); }
  a.tick = setTimeout(agTick, 2000);
}
// one new query from the stream: a row slides in at the top; the list keeps its newest 40 rows
function agAdd(i) {
  const a = agState(), k = agKey(i);
  if (!a.items || a.items.some((x) => agKey(x) === k)) return;
  a.items.unshift(i); if (a.items.length > 60) a.items.length = 60;
  const tb = $("#ag-rows"); if (!tb) return;
  if (!tb.querySelector("tr.agrow")) { drawAgRows(); return; }
  tb.insertAdjacentHTML("afterbegin", agRowHtml(i, false));
  const tr = tb.firstElementChild; tr.classList.add("agnew"); fillIcons(tr);
  const rows = tb.querySelectorAll("tr.agrow");
  for (let n = 40; n < rows.length; n++) { const det = rows[n].nextElementSibling; if (det?.classList.contains("agdet")) det.remove(); rows[n].remove(); }
  agNote();
}
const agLiveText = () => { const a = agState(); return a.paused ? "paused" : a.noStream ? `live · every ${agEvery()} s` : a.streaming ? "live" : "connecting…"; };
function drawAgLive() { const a = agState(), live = $("#ag-live"); if (live) { live.className = `rchip ${a.paused || (!a.streaming && !a.noStream) ? "" : "done live"}`; live.innerHTML = `<span class="dot"></span>${agLiveText()}`; } }
function agNote() {
  const a = agState(), note = $("#ag-note"); if (!note || !a.items) return;
  const shown = Math.min(40, a.items.length);
  note.textContent = a.errors?.length ? `Not reachable: ${a.errors.map((e) => e.error).join(" · ")}` : `Newest first, ${shown} shown. Click a query for its details.`;
}
function agKey(i) { return `${i.server}|${i.t}|${i.domain}|${i.client}`; }
// Processed / Allowed / Blocked / Rewritten, as AdGuard Home's own page sums up a query
function agOutcome(i) {
  if (i.blocked) return ["Blocked", "bad"];
  if (i.reason === "NotFilteredWhiteList") return ["Allowed", "ok"];
  if (/^Rewrite|SafeSearch/.test(i.reason)) return ["Rewritten", "info"];
  return ["Processed", "neutral"];
}
// the details of one query: plain columns (Query, Response, Client, Tracker), each line a tiny icon, label and value
function agDetails(i) {
  const [label] = AG_REASON_LABEL[i.reason] || [i.reason || "—"];
  const d = new Date(i.t * 1000);
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .replace(/(:\d\d)(?!.*:\d\d)/, `$1.${String(d.getMilliseconds()).padStart(3, "0")}`);
  const f = (icon, k, v, cls = "") => v === "" || v == null ? "" : `<dt>${ico(icon)}${k}</dt><dd class="${cls}">${v}</dd>`;
  const ans = (list) => list.map((x) => `${esc(x.type)} ${esc(x.value)}${x.ttl != null ? ` <span class="dim">ttl ${esc(x.ttl)}</span>` : ""}`).join("<br>");
  const col = (title, body) => body ? `<div class="agcol"><h4>${title}</h4><dl>${body}</dl></div>` : "";
  const name = i.client_name || (agClientName(i.client, "client") !== i.client ? agClientName(i.client, "client").split(" · ")[0] : "");
  const where = [i.whois?.city, i.whois?.country].filter(Boolean).join(", ");
  const rules = i.rules.map((r) => `<span class="mono">${esc(r.text)}</span>${r.list ? `<br><span class="dim">${esc(r.list)}</span>` : ""}`).join("<br>");
  return `<div class="agdetail">
    ${col("Query", f("clock", "Time", esc(time), "num")
      + f("calendar", "Date", esc(d.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })))
      + f("tag", "Type", esc(i.type) + (i.qclass ? ` <span class="dim">${esc(i.qclass)}</span>` : ""))
      + f("lock", "Protocol", esc(AG_PROTO[i.proto] ?? i.proto))
      + f("globe", "Punycode", i.puny ? esc(i.puny) : "", "mono")
      + f("id", "Client ID", i.client_id ? esc(i.client_id) : "", "mono")
      + f("route", "Client subnet", i.ecs ? esc(i.ecs) : "", "mono")
      + f("server", "Server", esc(i.server)))}
    ${col("Response", f("info", "Reason", esc(i.service ? `${label}: ${i.service}` : label), i.blocked ? "bad" : "")
      + f("shield", "Rule", rules)
      + f("reply", "Answer", ans(i.answer) || (i.blocked ? "none (blocked)" : ""), "mono")
      + f("reply", "Original", ans(i.original || []), "mono")
      + f("hash", "Code", esc(i.status || "—"))
      + f("zap", "Elapsed", `${esc(i.elapsed)} ms`, "num")
      + f("layers", "Cache", i.cached ? "Served from cache" : "No")
      + f("check", "DNSSEC", i.dnssec ? "Validated" : "")
      + f("fwd", "Upstream", esc(i.upstream || (i.blocked ? "not sent upstream" : "")), "mono"))}
    ${col("Client", f("pin", "Address", esc(i.client), "mono")
      + f("users", "Name", esc(name))
      + f("building", "Organisation", esc(i.whois?.orgname || ""))
      + f("globe", "Location", esc(where))
      + f("lock", "Access", i.disallowed ? `blocked${i.disallowed_rule ? ` (${esc(i.disallowed_rule)})` : ""}` : "", "bad"))}
    ${i.tracker ? col("Known tracker", f("target", "Name", esc(i.tracker.name)) + f("tag", "Category", esc(i.tracker.category))) : ""}
  </div>`;
}
function agRowHtml(i, open) {
  const [label, tone] = AG_REASON_LABEL[i.reason] || [i.reason || "—", "neutral"];
  const time = new Date(i.t * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const row = `<tr class="agrow${open ? " open" : ""}" data-act="ag-row" data-k="${esc(agKey(i))}"><td class="mono nowrap">${esc(time)}</td>
    <td><div class="dev"><strong>${esc(i.domain)}</strong><span class="muted small">${esc(i.type)}${i.cached ? " · cached" : ""} · ${esc(i.server)}${i.tracker ? ` · <span class="agtrk">${ico("target")}${esc(i.tracker.name)}</span>` : ""}</span></div></td>
    <td><div class="dev"><span>${esc(i.client_name || agClientName(i.client, "client").split(" · ")[0])}</span><span class="mono muted small">${esc(i.client)}</span></div></td>
    <td>${chip(tone, i.service ? `${label}: ${i.service}` : label)}</td></tr>`;
  return open ? row + `<tr class="agdet"><td colspan="4">${agDetails(i)}</td></tr>` : row;
}
function drawAgRows() {
  const a = agState(), tb = $("#ag-rows"); if (!tb) return;
  const clear = $("#ag-clear"); if (clear) clear.hidden = a.status === "all" && a.reason === "all" && !a.search;
  drawAgLive();
  if (a.logError && !a.items) { tb.innerHTML = `<tr><td colspan="4" class="err">${esc(a.logError)}</td></tr>`; return; }
  if (!a.items) return;
  const shown = a.items.slice(0, 40);
  tb.innerHTML = shown.length ? shown.map((i) => agRowHtml(i, a.open === agKey(i))).join("") : `<tr><td colspan="4" class="muted">No queries match these filters.</td></tr>`;
  fillIcons(tb);
  agNote();
}
document.addEventListener("input", (e) => {
  if (e.target.id === "ag-search") {
    const a = agState(); a.search = e.target.value.trim(); a.open = null;
    clearTimeout(a.searchT); a.searchT = setTimeout(() => agPoll(true), 300);
  }
  if (e.target.id === "ag-reason" || e.target.id === "ag-status") {
    const a = agState(); a[e.target.id === "ag-reason" ? "reason" : "status"] = e.target.value; a.open = null; a.items = null; agPoll(true);
  }
});
// Try one server that could not be reached; when it answers, the page reads everything again
async function agRetry(b) {
  b.disabled = true; b.classList.add("spin");
  let back = false;
  try {
    const s = (await api(`/api/adguard/overview?server=${encodeURIComponent(b.dataset.id)}`)).servers.find((x) => x.id === b.dataset.id);
    back = !!s && !s.error;
    toast(back ? `${b.dataset.name} is reachable again` : (s?.error || `${b.dataset.name}: still not reachable`), !back);
    if (!back && s) { const tip = b.parentElement.querySelector(".agst"); if (tip) tip.dataset.tip = s.error.replace(`${s.name}: `, ""); }
  } catch (e) { toast(e.message, true); }
  if (back) { const a = agState(); a.ovT = Date.now(); await loadAgOverview(); agPoll(true); }
  else if (b.isConnected) { b.disabled = false; b.classList.remove("spin"); }
}
// Protection on straight away; off asks how long first (like Stop collecting), remembering the choice for each server
async function agProtect(b) {
  const on = b.dataset.on === "1", name = b.dataset.name, id = b.dataset.id, key = `rd-ag-off-${id}`;
  if (on) {
    b.disabled = true;
    try {
      const r = await api("/api/adguard/protection", { server: id, enabled: true, minutes: 0 });
      toast(r.errors?.length ? r.errors.join(" · ") : `${name}: protection on`, !!r.errors?.length);
    } catch (e) { toast(e.message, true); }
    await loadAgOverview();
    return;
  }
  let last = 5;
  try { const v = localStorage.getItem(key); if (v !== null && AG_OFF_FOR.some(([m]) => m === Number(v))) last = Number(v); } catch (_) { /* no storage: 5 min */ }
  formDialog({ title: `Turn Off Protection · ${name}`, ok: "Turn Off", danger: true,
    body: `<p class="muted">${esc(name)} stops filtering: ads, trackers and blocked sites load normally for every device that uses it. Queries are still logged.</p>
      <label>Turn on again after <select name="minutes">${AG_OFF_FOR.map(([v, l]) => `<option value="${v}"${v === last ? " selected" : ""}>${l}</option>`).join("")}</select></label>`,
    onSubmit: async (f) => {
      const m = Number(f.minutes);
      try { localStorage.setItem(key, String(m)); } catch (_) { /* private window: just don't remember */ }
      const r = await api("/api/adguard/protection", { server: id, enabled: false, minutes: m });
      if (r.errors?.length) throw new Error(r.errors.join(" · "));
      loadAgOverview();
      return m ? `${name}: protection off - back on in ${AG_OFF_FOR.find(([v]) => v === m)[1]}` : `${name}: protection off until you turn it on`;
    } });
}

/* Settings > AdGuard Home servers */
async function loadAgSettings() {
  const el = $("#ag-settings"); if (!el) return;
  let list = [], ov = {};
  try { list = (await api("/api/adguard/servers")).servers; } catch (e) { el.innerHTML = errCard(e.message); return; }
  if (list.length) { try { for (const s of (await api("/api/adguard/overview")).servers) ov[s.id] = s; } catch (_) { /* shown as not checked */ } }
  const n = (v) => Number(v || 0).toLocaleString();
  const row = (s) => {
    const o = ov[s.id], bad = !!o?.error, up = !!o && !bad;
    const ver = up && o.version ? `AdGuard Home v${String(o.version).replace(/^v/, "")}` : "";
    const prot = !up ? "—" : o.protection ? "On" : o.paused_ms ? "Paused" : "Off";
    const pct = up && o.queries ? Math.round((o.blocked / o.queries) * 100) : 0;
    return `<li class="ags ${up ? "up" : bad ? "down" : "unk"}">
      <span class="ags-mark">${ico("dns")}</span>
      <div class="ags-id"><b>${esc(s.name)}</b><span class="mono">${esc(s.url)}</span></div>
      <dl class="ags-facts">
        <div><dt>Status</dt><dd class="st"><i class="dot"></i>${up ? "Connected" : bad ? "Not reachable" : "Not checked"}<small>${up ? esc(ver) : bad ? esc(String(o.error).slice(0, 80)) : "&nbsp;"}</small></dd></div>
        <div><dt>Protection</dt><dd class="${up ? (o.protection ? "on" : "off") : ""}">${prot}<small>${!up ? "&nbsp;" : o.protection ? "Filtering and blocking" : o.paused_ms ? `${Math.ceil(o.paused_ms / 60000)} min left` : "Answers without blocking"}</small></dd></div>
        <div><dt>Queries</dt><dd>${up ? `${n(o.queries)}<small>${pct}% blocked · ${o.avg_ms} ms average</small>` : `—<small>&nbsp;</small>`}</dd></div>
      </dl>
      <div class="ags-ctl"><button class="btn small icon" type="button" data-act="ag-edit" data-id="${esc(s.id)}" title="Edit ${esc(s.name)}" aria-label="Edit ${esc(s.name)}">${ico("edit")}</button>
        <button class="btn small icon danger" type="button" data-act="ag-del" data-id="${esc(s.id)}" data-name="${esc(s.name)}" title="Remove ${esc(s.name)}" aria-label="Remove ${esc(s.name)}">${ico("trash")}</button></div>
    </li>`;
  };
  const vault = state.collect?.server ? "RouterDash's encrypted vault" : "Windows Credential Manager";
  el.innerHTML = card("dns", "AdGuard Home Servers", `${list.length ? `<ul class="ags-list">${list.map(row).join("")}</ul>`
      : `<div class="ags-empty"><b>No servers yet</b><p>Add each AdGuard Home server you run, and the SecureDNS page shows them together.</p></div>`}
    <p class="hint ags-note">RouterDash reads status, statistics and the query log. The one change it makes is turning protection off and on, from the SecureDNS page, when you ask. Passwords are kept in ${vault}.</p>`,
    `<button class="btn small primary" type="button" data-act="ag-add">${ico("plus")}Add Server</button>`);
  fillIcons(el);
}
function agDialog(e = {}) {
  const vault = state.collect?.server ? "RouterDash's encrypted vault" : "Windows Credential Manager";
  formDialog({ title: e.id ? `Edit ${e.name}` : "Add AdGuard Home Server", ok: e.id ? "Save" : "Test and Add",
    body: `<input type="hidden" name="id" value="${esc(e.id || "")}">
      <label>Name <input name="name" required maxlength="40" value="${esc(e.name || "")}" placeholder="e.g. Cloud server"></label>
      <label>Address <input name="url" required value="${esc(e.url || "")}" placeholder="https://dns.example.com"></label>
      <div class="two"><label>Username <input name="username" value="${esc(e.username || "")}" placeholder="admin" autocomplete="off"></label>
      <label>Password <input name="password" type="password" autocomplete="new-password" placeholder="${e.id ? "Leave blank to keep" : "AdGuard Home password"}"></label></div>
      <div class="row"><button class="btn small" type="button" data-act="ag-test">${ico("power")}Test Connection</button></div>
      <p class="hint">RouterDash saves a server only once it answers. The password is kept in ${vault}.</p>`,
    onSubmit: async (d) => {
      const r = await api("/api/adguard/servers", d);
      state.agEdit = null; state.ag = null; loadAgSettings();
      return `${d.name} saved · AdGuard Home v${String(r.status.version || "").replace(/^v/, "")}`;
    } });
}
async function agSaveForm(f) {
  const d = Object.fromEntries(new FormData(f));
  const r = await api("/api/adguard/servers", d);
  state.agEdit = null; state.ag = null;
  toast(`${d.name} saved · AdGuard Home v${String(r.status.version || "").replace(/^v/, "")}`);
  loadAgSettings();
}

// ---- Diagnostics (both routers) ----------------------------------------------------------------------
/* One card per router. The TP-Link Router streams its output (start, then "continue" every second, then stop - as its
   own page does); the Jio Gateway answers in one go. Targets are checked server-side (address or host name only). */
const DIAG_TOOLS = {
  tplink: [["ping", "Ping"], ["traceroute", "Traceroute"]],
  jio: [["ping", "Ping"], ["ping6", "Ping IPv6"], ["traceroute", "Traceroute"], ["traceroute6", "Traceroute IPv6"], ["dns", "DNS lookup"],
        ["route4", "IPv4 routes"], ["route6", "IPv6 routes"]],
};
function diagState(r) {
  state.diag = state.diag || {
    tplink: { tool: "ping", target: "google.com", count: 4, size: 64, ttl: 20, out: "", running: false },
    jio: { tool: "ping", target: "1.1.1.1", out: "", running: false },
  };
  return state.diag[r];
}
function diagPicks(r, tool = "") {
  if (r === "tplink") return [["Jio Gateway", "192.168.29.1"], ["1.1.1.1", "1.1.1.1"], ["google.com", "google.com"], ["Cloudflare IPv6", "2606:4700:4700::1111"]];
  if (tool === "dns") return [["google.com", "google.com"], ["jio.com", "jio.com"], ["one.one.one.one", "one.one.one.one"]];
  if (tool.endsWith("6")) return [["Cloudflare IPv6", "2606:4700:4700::1111"], ["Google IPv6", "2001:4860:4860::8888"], ["google.com", "google.com"]];
  return [["1.1.1.1", "1.1.1.1"], ["8.8.8.8", "8.8.8.8"], ["google.com", "google.com"]];   // the TP-Link WAN doesn't answer pings
}
function diagCard(r) {
  const d = diagState(r), tp = r === "tplink";
  const needsTarget = tp || !d.tool.startsWith("route");
  const tools = `<div class="seg small" role="group" aria-label="Tool">${DIAG_TOOLS[r].map(([v, l]) =>
    `<button data-act="diag-tool" data-r="${r}" data-tool="${v}" aria-pressed="${d.tool === v}"${d.running ? " disabled" : ""}>${l}</button>`).join("")}</div>`;
  const num = (k, label, lo, hi) => `<label class="diagnum">${label}<input id="diag-${r}-${k}" type="number" min="${lo}" max="${hi}" value="${esc(d[k])}"${d.running ? " disabled" : ""}></label>`;
  const extra = tp ? (d.tool === "ping" ? num("count", "Count", 1, 50) + num("size", "Size", 4, 1472) : num("ttl", "Max hops", 1, 30)) : "";
  const run = d.running
    ? (tp ? `<button class="btn spin diagstop" data-act="diag-stop" data-r="${r}" title="Stop the test" aria-label="Running - stop the test"><span class="ru">${ico("refresh")}Running…</span><span class="st">${ico("x")}Stop</span></button>`
          : `<button class="btn spin" disabled>${ico("refresh")}Running…</button>`)
    : `<button class="btn primary" data-act="diag-run" data-r="${r}">${ico("play")}Run</button>`;
  const form = `<div class="diagform${tp ? "" : " short"}">${needsTarget ? `<label class="diagtarget">Target<input id="diag-${r}-target" value="${esc(d.target)}" placeholder="1.1.1.1 or google.com" spellcheck="false" autocomplete="off"${d.running ? " disabled" : ""}></label>` : `<span class="muted small diagtarget">Shows the gateway's ${d.tool === "route4" ? "IPv4" : "IPv6"} routing table.</span>`}${extra}${run}</div>`;
  const picks = needsTarget ? `<div class="diagpicks">${diagPicks(r, d.tool).map(([l, v]) => `<button class="pick" data-act="diag-pick" data-r="${r}" data-v="${esc(v)}"${d.running ? " disabled" : ""}>${esc(l)}</button>`).join("")}</div>` : "";
  const note = tp ? "Output fills in while it runs - click Running… to stop it at any time." : "The gateway answers in one go after a few seconds.";
  return card(tp ? "router" : "fiber", tp ? "TP-Link Router" : "Jio Gateway",
    `${tools}${form}${picks}<pre class="diagout" id="diag-${r}-out">${esc(d.out || "Results show here.")}</pre><p class="hint">${note}</p>`,
    `<span class="diaghost mono">${tp ? "192.168.0.1" : "192.168.29.1"}</span>`);
}
function renderDiag() {
  const el = $("#tab-diag"); if (!el) return;
  el.innerHTML = `<div class="g2">${diagCard("tplink")}${diagCard("jio")}</div>
    <p class="hint">Each test runs on the router itself, so it shows what that router can reach. Only reads - no setting is changed.</p>`;
}
function diagOut(r, text) {
  diagState(r).out = text;
  const o = $(`#diag-${r}-out`); if (o) { o.textContent = text || "(no output)"; o.scrollTop = o.scrollHeight; }
}
function diagReadForm(r) {
  const d = diagState(r);
  for (const k of ["target", "count", "size", "ttl"]) { const i = $(`#diag-${r}-${k}`); if (i) d[k] = i.value.trim(); }
  return d;
}
async function diagRun(r) {
  const d = diagReadForm(r);
  d.running = true; d.out = ""; renderDiag();
  if (r === "jio") {
    try { diagOut("jio", (await api("/api/diag/jio", { tool: d.tool, target: d.target })).result); }
    catch (e) { diagOut("jio", e.message); }
    finally { d.running = false; renderDiag(); }
    return;
  }
  const body = { tool: d.tool, target: d.target, count: d.count, size: d.size, ttl: d.ttl };
  try {
    let res = await api("/api/diag/tplink/start", body); diagOut("tplink", res.result);
    const t0 = Date.now();
    while (!res.finish && d.running && Date.now() - t0 < 120000) {     // the router's page polls once a second
      await new Promise((ok) => setTimeout(ok, 1000));
      if (!d.running) break;
      res = await api("/api/diag/tplink/continue", body); diagOut("tplink", res.result);
    }
    const end = await api("/api/diag/tplink/stop", body);
    if (end.result) diagOut("tplink", end.result);
  } catch (e) { diagOut("tplink", (diagState("tplink").out ? diagState("tplink").out + "\n\n" : "") + e.message); }
  finally { d.running = false; renderDiag(); }
}

// ---- Security (both routers) -----------------------------------------------------------------------
/* One list of findings from /api/security: what other networks can reach, Wi-Fi, firmware, admin access. Read-only;
   each finding says where in RouterDash (or on the router) to change it. Kept 2 minutes on the server. */
const SEC_AREAS = [["exposure", "globe", "Exposure"], ["wifi", "wifi", "Wi-Fi"],
  ["firmware", "download", "Firmware & maintenance"], ["admin", "key", "Admin access"]];
const SEC_LEVEL = { bad: ["bad", "Fix", 0], warn: ["warn", "Check", 1], info: ["neutral", "Info", 2], ok: ["ok", "OK", 3] };
async function loadSecurity(fresh = false) {
  if (state.securityBusy) return;
  state.securityBusy = true; renderSecurity();
  try { state.security = await api("/api/security" + (fresh ? "?fresh=1" : "")); state.securityError = null; }
  catch (e) { state.securityError = e.message; }
  finally { state.securityBusy = false; renderSecurity(); renderNav(); }
}
function renderSecurity() {
  const el = $("#tab-security"); if (!el) return;
  const r = state.security, busy = state.securityBusy;
  const reload = `<button class="btn small" data-act="sec-reload"${busy ? " disabled" : ""}>${ico("refresh")}${busy ? "Checking…" : "Check again"}</button>`;
  if (!r) {
    el.innerHTML = state.securityError ? errCard(state.securityError)
      : `<div class="g2 stale">${SEC_AREAS.map(([, icon, title]) => card(icon, title, `<p class="muted">Reading both routers…</p>`)).join("")}</div>`;
    fillIcons(el); return;
  }
  const f = r.findings, count = (lv) => f.filter((x) => x.level === lv && !x.acked).length;
  const bad = count("bad"), warn = count("warn"), good = count("ok"), acked = f.filter((x) => x.acked).length;
  const who = { tplink: ["router", "TP-Link"], jio: ["fiber", "Jio"] };
  const src = (x) => `<span class="src ${esc(x.router)}">${esc((who[x.router] || ["", x.router])[1])}</span>`;
  const action = (x) => x.go?.kind === "password" ? `<button class="btn small primary" data-act="sec-pw" data-router="${esc(x.go.router)}">${ico("lock")}${esc(x.go.label)}</button>`
    : x.fix ? `<button class="btn small${x.fix.undo ? " ghost" : " primary"}" data-act="sec-fix" data-fix="${esc(x.fix.id)}" data-label="${esc(x.fix.label)}" data-title="${esc(x.title)}" data-confirm="${esc(x.fix.confirm)}">${esc(x.fix.label)}</button>`
    : x.tab ? `<button class="btn small ghost" data-act="sec-go" data-tab="${esc(x.tab)}">Open</button>` : "";
  // full rows (needs a look, or worth knowing): icon | title + source + explanation | status | action - fixed columns
  const row = (x) => {
    const [tone, label] = SEC_LEVEL[x.level] || SEC_LEVEL.info;
    return `<div class="secrow${x.level === "bad" || x.level === "warn" ? " need" : ""}"><span class="sicon">${ico((who[x.router] || ["info"])[0])}</span>
      <div class="secmain"><div class="sectitle"><strong>${esc(x.title)}</strong>${src(x)}</div>${x.detail ? `<p>${esc(x.detail)}</p>` : ""}</div>
      <span class="secstate">${chip(`${tone} fixed-state`, label)}</span><span class="secact">${ackBtn(x)}${action(x)}</span></div>`;
  };
  // acknowledge: "I know, leave it" - stops counting until the finding changes; it then sits under All good with Undo
  const ackBtn = (x) => `<button class="btn small ghost icon ackbtn" data-act="sec-ack" data-key="${esc(x.key)}" data-on="1" title="Acknowledge - stop flagging this until it changes" aria-label="Acknowledge ${esc(x.title)}">${ico("ack")}</button>`;
  const ackItem = (x) => `<div class="ackitem" title="${esc(x.detail || "")}">${ico("ack")}
    <div class="ackmain"><span class="ackname">${esc(x.title)}</span> ${src(x)}
      <span class="ackbadge" title="Acknowledged ${esc(new Date(x.acked * 1000).toLocaleString())}">Acknowledged</span></div>
    <button class="btn small ghost" data-act="sec-ack" data-key="${esc(x.key)}" data-on="0">Undo</button></div>`;
  // settings already as recommended: a compact two-column list, folded by default (undo buttons stay reachable)
  const okItem = (x) => x.acked ? ackItem(x)
    : `<div class="okitem" title="${esc(x.detail || "")}">${ico("check")}<span class="okname">${esc(x.title)}</span>${src(x)}${x.fix ? action(x) : ""}</div>`;
  state.secOkOpen = state.secOkOpen || {};
  const areaCard = ([area, icon, title]) => {
    const list = f.filter((x) => x.area === area).sort((a, b) => (SEC_LEVEL[a.level] || [, , 2])[2] - (SEC_LEVEL[b.level] || [, , 2])[2]);
    // acknowledged items join All good (listed first, each with its badge and Undo)
    const full = list.filter((x) => x.level !== "ok" && !x.acked), ok = [...list.filter((x) => x.acked), ...list.filter((x) => x.level === "ok")];
    const need = full.filter((x) => x.level === "bad" || x.level === "warn").length;
    const open = state.secOkOpen[area] ?? !full.length;
    const okBlock = ok.length ? `<button class="okhead" data-act="sec-ok-toggle" data-area="${area}" aria-expanded="${open}">${ico("check")}<span class="oklabel">All good (${ok.length})</span>${ico("chev")}</button>
      ${open ? `<div class="oklist">${ok.map(okItem).join("")}</div>` : ""}` : "";
    return card(icon, title, list.length ? `<div class="secrows">${full.map(row).join("")}</div>${okBlock}` : `<div class="empty">Nothing to show</div>`,
      need ? chip(list.some((x) => x.level === "bad") ? "bad" : "warn", `${need} to check`) : chip("ok", "fine"));
  };
  const errs = [r.tp_error && `TP-Link Router: ${r.tp_error}`, r.jio_error && `Jio Gateway: ${r.jio_error}`].filter(Boolean);
  el.innerHTML = `<div class="g4 sec-tiles${busy ? " stale" : ""}">
    ${tile({ icon: "alert", label: "Fix", value: bad, unit: bad === 1 ? "item" : "items", tone: bad ? "bad" : "ok", meta: bad ? "Open to other networks, or unsafe" : "Nothing critical" })}
    ${tile({ icon: "info", label: "Check", value: warn, unit: warn === 1 ? "item" : "items", tone: warn ? "warn" : "ok", meta: (warn ? "Worth a look" : "Nothing to check") + (acked ? ` · ${acked} acknowledged` : "") })}
    ${tile({ icon: "check", label: "As recommended", value: good, unit: `of ${f.length}`, tone: "ok", meta: "Both routers' settings" })}
    ${tile({ icon: "clock", label: "Checked", value: new Date(r.t * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }), meta: `${timeAgo(r.t)} · read only, nothing changed`, extra: `<div class="mt">${reload}</div>` })}
  </div>
  ${errs.length ? `<p class="err mt">${errs.map(esc).join("<br>")}</p>` : ""}
  <div class="g2 mt${busy ? " stale" : ""}">${SEC_AREAS.map(areaCard).join("")}</div>
  <div class="mt" id="sec-backups"></div>
  <p class="hint">The TP-Link Router sits behind the Jio Gateway, so its "outside" is the Jio Gateway's network (192.168.29.x): devices on Jio's Wi-Fi can reach what it opens, the internet can't over IPv4 (Jio gives a CGNAT address). IPv6 openings and the Jio Gateway's own settings face the internet.</p>`;
  fillIcons(el); applyMeters(el); renderBackups();
}
/* Config backups: the TP-Link Router's own backup file (restore it on the router's Backup & Restore page). */
async function loadBackups() { try { state.backups = (await api("/api/backups")).backups; } catch (_) { state.backups = []; } renderBackups(); }
function renderBackups() {
  const el = $("#sec-backups"); if (!el) return;
  if (!state.backups) { loadBackups(); return; }
  const list = state.backups;
  el.innerHTML = card("download", "Config backups · TP-Link Router", table(["Backup", "Size", ""], list.map((b) =>
    `<tr>${td(new Date(b.t * 1000).toLocaleString([], { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }))}${td(`${Math.round(b.size / 1024)} KB`)}
     <td class="actions"><a class="btn small" href="/api/backups/${encodeURIComponent(b.name)}" download>${ico("download")}Download</a></td></tr>`), "No backups yet") +
    `<p class="hint">The router's own encrypted backup file, kept in RouterDash's settings folder (newest 10). Restore it on the router: System → Backup &amp; Restore. The Jio Gateway has no backup function.</p>`,
    `<button class="btn small primary" data-act="backup-now">${ico("download")}Back up now</button>`);
  fillIcons(el);
}

// ---- Routing (TP-Link Router and Jio Gateway) ---------------------------------------------------
const routeSwitch = () => `<div class="toolbar mb"><div class="seg" role="group" aria-label="Section">
      <button data-act="lan-view" data-view="routing" aria-pressed="${state.lanView !== "forward" && state.lanView !== "addr"}">Routing</button>
      <button data-act="lan-view" data-view="forward" aria-pressed="${state.lanView === "forward"}">Port forwarding</button>
      <button data-act="lan-view" data-view="addr" aria-pressed="${state.lanView === "addr"}">Fixed addresses</button></div>
  <span class="muted small">${state.routeTab === "jio" ? "Jio Gateway · 192.168.29.0/24" : "TP-Link Router · 192.168.0.0/24"}</span></div>`;
/* LAN Config = router (TP-Link | Jio) x section (Routing | Port forwarding); each view reads its own data when opened. */
function loadLanView() {
  if (state.lanView === "addr") return state.routeTab === "jio" ? loadJioReservations() : loadTpReservations();
  if (state.lanView === "forward") return state.routeTab === "jio" ? loadJioForwards() : loadTpForwards();
  if (state.routeTab === "jio") return loadJioRouting();
  renderRouting();
}
function lanOpen() {
  const have = state.lanView === "addr" ? (state.routeTab === "jio" ? state.jioRes : state.tpRes) : state.lanView === "forward" ? (state.routeTab === "jio" ? state.jioFwd : state.tpFwd) : (state.routeTab === "jio" ? state.jioRouting : true);
  if (have) renderRouting(); else loadLanView();
}
function renderRouting(routes) {
  if (state.lanView === "addr") return renderAddresses();
  if (state.lanView === "forward") return state.routeTab === "jio" ? renderJioForwards() : renderTpForwards();
  if (state.routeTab === "jio") return renderJioRouting();
  const el = $("#tab-routing"); const tp = state.summary?.tplink;
  if (!tp || tp.error) { el.innerHTML = routeSwitch() + errCard(tp?.error || "TP-Link not read yet"); return; }
  const r = routes || tp.routes; tp.routes = r;
  const ifTone = (i) => ({ wan: "info", lan: "ok" }[String(i).toLowerCase()] || "neutral");
  const ifName = (i) => ({ wan: "WAN", lan: "LAN", wg_s: "WireGuard server", vpn0: "VPN client" }[String(i).toLowerCase()] || i);
  el.innerHTML = `${routeSwitch()}<div class="g3">
    ${tile({ icon: "route", label: "Routes in table", value: r.system.length, meta: `${r.system.filter((x) => x.interface === "wan").length} via WAN · ${r.system.filter((x) => x.interface === "lan").length} on LAN` })}
    ${tile({ icon: "globe", label: "Default gateway", value: r.system.find((x) => x.dest === "0.0.0.0/0")?.gateway || "—", small: true, meta: "All other traffic goes here (the Jio Gateway)" })}
    ${tile({ icon: "plus", label: "Static routes", value: `${r.static.length}`, unit: r.max ? `of ${r.max}` : "", meta: r.static.length ? esc(r.static.map((x) => x.name).join(", ")) : "None defined" })}
  </div>
  <div class="g2 mt">
    ${card("route", "Routing table · live", table(["Destination", "Gateway", "Interface"], r.system.map((x) => `<tr>${td(x.dest, "mono")}${td(x.gateway === "0.0.0.0" ? "direct" : x.gateway, "mono")}${tdh(chip(ifTone(x.interface), ifName(x.interface)))}</tr>`)),
      `<button class="btn small" data-act="routes-reload">${ico("refresh")}Reload</button>`)}
    ${card("route", "Static routes", table(["Name", "Destination", "Gateway", "Interface", ""], r.static.map((x) => `<tr>${tdh(`<strong>${esc(x.name)}</strong>`)}${td(x.target, "mono")}${td(x.gateway, "mono")}${tdh(chip(ifTone(x.interface), x.interface))}
      <td class="actions"><button class="btn small icon danger" title="Delete" aria-label="Delete route" data-act="route-del" data-index="${x.index}" data-label="${esc(`${x.name} ${x.target}`)}">${ico("trash")}</button></td></tr>`), "No static routes"),
      `<button class="btn small primary" data-act="route-new">${ico("plus")}New route</button>`)}
  </div>`;
}
/* Jio Gateway routing: live IPv4 / IPv6 tables (its Diagnostics "Display" buttons), static routes with add /
   delete (its own Add dialog), and its routing mode (NAT - read only here). Read when the Jio view opens. */
const JIO_IF = { bdg1: ["Internet (WAN)", "info"], bdg2: ["LAN", "ok"], lo: ["loopback", "neutral"], sit0: ["6in4 tunnel", "neutral"] };
const jioIf = (i) => chip((JIO_IF[i] || [i, "neutral"])[1], (JIO_IF[i] || [i])[0]);
const maskBits = (m) => String(m).split(".").reduce((n, o) => n + ((Number(o) >>> 0).toString(2).match(/1/g) || []).length, 0);
async function loadJioRouting() {
  if (state.jioRoutingBusy) return;
  state.jioRoutingBusy = true; renderJioRouting();
  try { state.jioRouting = await api("/api/jio/routing"); state.jioRoutingError = null; }
  catch (e) { state.jioRoutingError = e.message; }
  finally { state.jioRoutingBusy = false; renderJioRouting(); }
}
function renderJioRouting() {
  const el = $("#tab-routing"); if (!el || state.routeTab !== "jio" || state.lanView === "forward") return;
  const r = state.jioRouting, busy = state.jioRoutingBusy;
  const reload = `<button class="btn small" data-act="jio-routing-reload"${busy ? " disabled" : ""}>${ico("refresh")}${busy ? "Reading…" : "Reload"}</button>`;
  if (!r) {
    el.innerHTML = routeSwitch() + (state.jioRoutingError ? errCard(state.jioRoutingError)
      : `<div class="g2 stale">${["Routing table · live", "Static routes"].map((t) => card("route", t, `<p class="muted">Reading from the Jio Gateway…</p>`)).join("")}</div>`);
    return;
  }
  const def = r.table4.find((x) => x.destination === "0.0.0.0");
  const tpWan = state.summary?.tplink?.wan?.ipv4 || "192.168.29.52";
  const hasTpRoute = r.static4.some((x) => x.destination === "192.168.0.0" && x.active);
  el.innerHTML = `${routeSwitch()}<div class="g3${busy ? " stale" : ""}">
    ${tile({ icon: "route", label: "Routes in table", value: r.table4.length, unit: "IPv4", meta: `${r.table6.length} IPv6 · read ${esc(timeAgo(r.t))}` })}
    ${tile({ icon: "globe", label: "Default gateway", value: def?.gateway || "—", small: true, meta: "Jio's network - everything not local goes here" })}
    ${tile({ icon: "plus", label: "Static routes", value: r.static4.filter((x) => x.active).length, unit: `of ${r.static4.length} active`,
      meta: `Routing mode: ${r.mode === "nat" ? "NAT" : r.mode === "routing" ? "classical routing" : esc(r.mode)} (gateway's own WAN side)` })}
  </div>
  <div class="g2 mt${busy ? " stale" : ""}">
    ${card("route", "IPv4 routing table · live", table(["Destination", "Gateway", "Interface", "Metric"], r.table4.map((x) =>
      `<tr>${td(x.destination === "0.0.0.0" ? "default" : `${x.destination}/${maskBits(x.mask)}`, "mono")}${td(x.gateway || "direct", "mono")}${tdh(jioIf(x.iface))}${td(x.metric)}</tr>`)), reload)}
    ${card("route", "IPv4 static routes", table(["Name", "Destination", "Gateway", "Network", "Metric", "Active", ""], r.static4.map((x) =>
      `<tr>${tdh(`<strong>${esc(x.name)}</strong>`)}${td(`${x.destination}/${maskBits(x.mask)}`, "mono")}${td(x.gateway || "—", "mono")}${td(x.network)}${td(x.metric)}
       ${tdh(chip(x.active ? "ok" : "neutral", x.active ? "yes" : "no"))}
       <td class="actions"><button class="btn small icon" title="Edit ${esc(x.name)}" aria-label="Edit route ${esc(x.name)}" data-act="jio-route-edit" data-id="${esc(x.id)}">${ico("edit")}</button><button class="btn small icon danger" title="Delete" aria-label="Delete route ${esc(x.name)}" data-act="jio-route-del" data-id="${esc(x.id)}" data-label="${esc(`${x.name} ${x.destination}/${maskBits(x.mask)}`)}">${ico("trash")}</button></td></tr>`), "No static routes") +
      `<p class="hint">${hasTpRoute ? "Jio devices are sent to the TP-Link network through the TP-Link Router." :
        `To reach the TP-Link network from Jio devices, a route <span class="mono">192.168.0.0/24</span> via the TP-Link Router's WAN address <span class="mono">${esc(tpWan)}</span> is needed - and the TP-Link Router must let that traffic in (its NAT normally drops it).`}</p>`,
      `<button class="btn small primary" data-act="jio-route-new">${ico("plus")}New route</button>`)}
  </div>
  <div class="mt${busy ? " stale" : ""}">${card("route", "IPv6 routing table · live", table(["Destination", "Gateway", "Interface", "Source"], r.table6.map((x) =>
      `<tr>${td(x.destination === "::/0" ? "default" : x.destination, "mono")}${td(x.gateway || "direct", "mono")}${tdh(jioIf(x.iface))}${td(x.proto === "ra" ? "router advert" : x.proto)}</tr>`)) +
      `<p class="hint">IPv6 static routes: ${r.static6.length ? r.static6.map((x) => `<span class="mono">${esc(x.name)} ${esc(x.destination)} → ${esc(x.gateway || "—")}</span>${x.active ? "" : " (off)"}`).join(", ") : "none"} - listed only; both routers hand out public IPv6 directly, so none are needed.</p>`)}</div>`;
  fillIcons(el);
}
// ---- Fixed addresses: TP-Link Router DHCP reservations ----------------------------------------------
async function loadTpReservations() {
  if (state.tpResBusy) return;
  state.tpResBusy = true; renderAddresses();
  try { state.tpRes = await api("/api/tplink/reservations"); state.tpResError = null; }
  catch (e) { state.tpResError = e.message; }
  finally { state.tpResBusy = false; renderAddresses(); }
}
function renderAddresses() {
  const el = $("#tab-routing"); if (!el || state.lanView !== "addr") return;
  if (state.routeTab === "jio") { renderJioReservations(el); return; }
  const r = state.tpRes, busy = state.tpResBusy;
  if (!r) { el.innerHTML = routeSwitch() + (state.tpResError ? errCard(state.tpResError) : `<div class="stale">${card("lock", "Fixed addresses", `<p class="muted">Reading the TP-Link Router…</p>`)}</div>`); fillIcons(el); return; }
  const norm = (m) => String(m || "").toUpperCase().replace(/-/g, ":");
  const clients = state.summary?.tplink?.clients || [];
  const reserved = new Set(r.reservations.map((x) => norm(x.mac)));
  const nameOf = (mac) => clients.find((c) => norm(c.mac) === norm(mac))?.name || "";
  const free = clients.filter((c) => c.mac && !reserved.has(norm(c.mac)));
  el.innerHTML = `${routeSwitch()}<div class="${busy ? "stale" : ""}">
    ${card("lock", `Fixed addresses (${r.reservations.length})`, table(["Device", "Address", "MAC", ""], r.reservations.map((x) =>
      `<tr>${tdh(`<strong>${esc(nameOf(x.mac) || x.name || "—")}</strong>${x.name && nameOf(x.mac) && x.name !== nameOf(x.mac) ? `<br><span class="muted small">${esc(x.name)}</span>` : ""}`)}${td(x.ip, "mono nowrap")}${td(x.mac, "mono nowrap")}
       <td class="actions"><button class="btn small icon danger" title="Remove" aria-label="Remove fixed address" data-act="res-del" data-mac="${esc(x.mac)}" data-label="${esc(`${nameOf(x.mac) || x.name} → ${x.ip}`)}">${ico("trash")}</button></td></tr>`), "No fixed addresses") +
      `<p class="hint">The TP-Link Router always gives these devices the same address - port forwards and bookmarks keep working. The device picks it up at its next DHCP renewal (or reconnect).</p>`,
      `<button class="btn small primary" data-act="res-new">${ico("plus")}New</button>`)}
    <div class="mt">${card("users", "Keep a device's current address", table(["Device", "Now", ""], free.map((c) =>
      `<tr>${tdh(`<strong>${esc(c.name || "Unnamed")}</strong><br><span class="mono muted small">${esc(norm(c.mac))}</span>`)}${td(c.ip, "mono nowrap")}
       <td class="actions"><button class="btn small" data-act="res-keep" data-mac="${esc(norm(c.mac))}" data-ip="${esc(c.ip)}" data-name="${esc(c.name || "")}">${ico("lock")}Keep</button></td></tr>`), "Every connected device already has a fixed address"))}</div>
  </div>`;
  fillIcons(el);
}

/* Jio Gateway fixed addresses: Network > LAN > LAN IPv4 Reserved IPs (name, address, MAC), with its own Add / Edit / Delete. */
async function loadJioReservations() {
  if (state.jioResBusy) return;
  state.jioResBusy = true; renderAddresses();
  try { state.jioRes = await api("/api/jio/reservations"); state.jioResError = null; }
  catch (e) { state.jioResError = e.message; }
  finally { state.jioResBusy = false; renderAddresses(); if (state.tab === "jio") renderJioClients(); }
}
function renderJioReservations(el) {
  const r = state.jioRes, busy = state.jioResBusy;
  if (!r) { el.innerHTML = routeSwitch() + (state.jioResError ? errCard(state.jioResError) : `<div class="stale">${card("lock", "Fixed addresses", `<p class="muted">Reading the Jio Gateway…</p>`)}</div>`); fillIcons(el); return; }
  const clients = state.jioClients?.clients || [];
  const nameOf = (mac) => clients.find((c) => c.mac === mac)?.name || "";
  const reserved = new Set(r.reservations.map((x) => x.mac));
  const free = clients.filter((c) => c.mac && c.ipv4 && !reserved.has(c.mac) && c.ipv4.startsWith("192.168.29."));
  el.innerHTML = `${routeSwitch()}<div class="${busy ? "stale" : ""}">
    ${card("lock", `Fixed addresses (${r.reservations.length})`, table(["Device", "Address", "MAC", ""], r.reservations.map((x) => {
      const tp = x.mac === r.tp_mac;
      return `<tr>${tdh(`<strong>${esc(x.name)}</strong>${tp ? ` ${chip("info", "TP-Link Router")}` : nameOf(x.mac) && nameOf(x.mac) !== x.name ? `<br><span class="muted small">${esc(nameOf(x.mac))}</span>` : ""}`)}${td(x.ip, "mono nowrap")}${td(x.mac, "mono nowrap")}
       <td class="actions"><button class="btn small icon ghost" title="Edit" aria-label="Edit fixed address" data-act="jres-edit" data-id="${esc(x.id)}">${ico("edit")}</button>
       ${tp ? "" : `<button class="btn small icon danger" title="Remove" aria-label="Remove fixed address" data-act="jres-del" data-id="${esc(x.id)}" data-label="${esc(`${x.name} → ${x.ip}`)}">${ico("trash")}</button>`}</td></tr>`; }), "No fixed addresses") +
      `<p class="hint">The Jio Gateway always gives these devices the same address. The TP-Link Router's own entry keeps its WAN address (192.168.29.52) steady, so it can't be removed here.</p>`,
      `<button class="btn small primary" data-act="jres-new">${ico("plus")}New</button>`)}
    ${free.length ? `<div class="mt">${card("users", "Keep a device's current address", table(["Device", "Now", ""], free.map((c) =>
      `<tr>${tdh(`<strong>${esc(c.name || "Unnamed")}</strong><br><span class="mono muted small">${esc(c.mac)}</span>`)}${td(c.ipv4, "mono nowrap")}
       <td class="actions"><button class="btn small" data-act="jres-keep" data-mac="${esc(c.mac)}" data-ip="${esc(c.ipv4)}" data-name="${esc(c.name || "")}">${ico("lock")}Keep</button></td></tr>`)))}</div>` : ""}
  </div>`;
  fillIcons(el);
}
function jioResForm(v = {}) {
  const clients = state.jioClients?.clients || [];
  formDialog({ title: `${v.id ? "Edit" : "New"} fixed address · Jio Gateway`, ok: v.id ? "Save" : "Add", body: `
    <label>Device MAC <input name="mac" required list="jres-macs" value="${esc(v.mac || "")}" placeholder="AA:BB:CC:DD:EE:FF" autocomplete="off"></label>
    <datalist id="jres-macs">${clients.map((c) => `<option value="${esc(c.mac)}">${esc(c.name || "")}</option>`).join("")}</datalist>
    <div class="two"><label>Address <input name="ip" required value="${esc(v.ip || "")}" placeholder="192.168.29.x"></label>
    <label>Name <input name="name" required maxlength="32" value="${esc(v.name || "")}" placeholder="e.g. SetTopBox"></label></div>
    <p class="hint">An address on 192.168.29.x. The device moves to it at its next DHCP renewal (or reconnect).</p>`,
    onSubmit: async (d) => { state.jioRes = await api("/api/jio/reservations", { ...d, id: v.id || "-1" }); renderAddresses(); return v.id ? "Fixed address saved" : "Fixed address added"; } });
}

// ---- Port forwarding: TP-Link Router (NAT > Virtual Servers) and Jio Gateway (Firewall > Port Forwarding) ----
async function loadTpForwards() {
  if (state.tpFwdBusy) return;
  state.tpFwdBusy = true; renderTpForwards();
  try { state.tpFwd = await api("/api/tplink/forwards"); state.tpFwdError = null; }
  catch (e) { state.tpFwdError = e.message; }
  finally { state.tpFwdBusy = false; renderTpForwards(); }
}
async function loadJioForwards() {
  if (state.jioFwdBusy) return;
  state.jioFwdBusy = true; renderJioForwards();
  try { state.jioFwd = await api("/api/jio/forwards"); state.jioFwdError = null; }
  catch (e) { state.jioFwdError = e.message; }
  finally { state.jioFwdBusy = false; renderJioForwards(); }
}
// Is this Jio Gateway client the TP-Link Router itself? The server says so (is_tplink); the page also checks the
// TP-Link's own WAN MAC and addresses, so it never shows up as a Jio device while either side is still loading.
function jioIsTp(c) {
  if (c.is_tplink) return true;
  const w = state.summary?.tplink?.wan || {}, js = state.jioClients || {};
  const macs = new Set([w.mac, state.summary?.tplink?.lan_mac, js.tp_mac, ...(js.tp_macs || [])].filter(Boolean).map((m) => m.toUpperCase().replace(/-/g, ":")));
  const ips = new Set([w.ipv4, (w.ipv6 || "").toLowerCase(), ...(js.tp_ips || [])].filter((x) => x && x !== "0.0.0.0"));
  return macs.has((c.mac || "").toUpperCase()) || [c.ipv4, (c.ipv6 || "").toLowerCase(), c.ip].some((x) => x && ips.has(x));
}
const tpWanIp = () => state.summary?.tplink?.wan?.ipv4 || "192.168.29.52";
const fwdDevice = (ip) => {
  const jio = state.routeTab === "jio";
  const c = (jio ? state.jioClients?.clients : state.summary?.tplink?.clients || []) || [];
  const n = jio && ip === tpWanIp() ? "TP-Link Router" : c.find((x) => x.ip === ip)?.name || "";
  return `${n ? `<strong>${esc(n)}</strong> ` : ""}<span class="mono${n ? " muted" : ""}">${esc(ip || "—")}</span>`;
};
const fwdButtons = (busy) => `<div class="row"><button class="btn small" data-act="fwd-reload"${busy ? " disabled" : ""}>${ico("refresh")}${busy ? "Reading…" : "Reload"}</button>
  <button class="btn small primary" data-act="fwd-new">${ico("plus")}New port forward</button></div>`;
const fwdShell = (el, error, what) => {
  el.innerHTML = routeSwitch() + (error ? errCard(error) : `<div class="stale">${card("fwd", "Port forwards", `<p class="muted">Reading from the ${what}…</p>`)}</div>`);
  fillIcons(el);
};
const portText = (p) => String(p || "").replace(/^(\d+)-\1$/, "$1");
function renderTpForwards() {
  const el = $("#tab-routing"); if (!el || state.lanView !== "forward" || state.routeTab === "jio") return;
  const r = state.tpFwd, busy = state.tpFwdBusy;
  if (!r) return fwdShell(el, state.tpFwdError, "TP-Link Router");
  const list = r.forwards, on = list.filter((x) => x.enabled);
  const jioToTp = (state.jioFwd?.forwards || []).filter((x) => x.destination === tpWanIp());
  el.innerHTML = `${routeSwitch()}<div class="g3${busy ? " stale" : ""}">
    ${tile({ icon: "fwd", label: "Port forwards", value: on.length, unit: `of ${list.length} on`, meta: list.length ? esc(list.map((x) => x.name).join(", ")) : "None defined" })}
    ${tile({ icon: "globe", label: "Reached at", value: tpWanIp(), small: true, meta: "The TP-Link Router's WAN address on the Jio network" })}
    ${tile({ icon: "route", label: "From the internet (IPv4)", value: state.jioFwd ? jioToTp.length : "—", unit: state.jioFwd ? "Jio forwards here" : "",
      meta: "Also needs the port forwarded on the Jio Gateway to this router" })}
  </div>
  <div class="mt${busy ? " stale" : ""}">${card("fwd", "Port forwards · Virtual Servers", table(["", "Name", "Device", "Protocol", "External port", "Internal port", ""], list.map((x) =>
    `<tr class="${x.enabled ? "" : "off"}">${tdh(`<button class="switch${x.enabled ? " on" : ""}" role="switch" aria-checked="${x.enabled}" title="${x.enabled ? "On - click to turn off" : "Off - click to turn on"}" data-act="fwd-toggle" data-id="${x.index}" data-name="${esc(x.name)}" data-on="${x.enabled}"><i></i></button>`)}
     ${tdh(`<strong>${esc(x.name)}</strong>`)}${tdh(fwdDevice(x.ip))}${td(x.protocol === "ALL" ? "TCP + UDP" : x.protocol)}${td(x.external_port, "mono")}${td(x.internal_port || x.external_port, "mono")}
     <td class="actions"><button class="btn small icon danger" title="Delete" aria-label="Delete ${esc(x.name)}" data-act="fwd-del" data-id="${x.index}" data-name="${esc(x.name)}" data-label="${esc(`${x.name} → ${x.ip}`)}">${ico("trash")}</button></td></tr>`), "No port forwards") +
    `<p class="hint">Devices on the Jio network (192.168.29.x) open <span class="mono">${esc(tpWanIp())}</span> on the external port to reach the device here. For the internet, also forward that port on the Jio Gateway to <span class="mono">${esc(tpWanIp())}</span>. The router's own pages and services can't be forwarded.</p>`,
    fwdButtons(busy))}</div>`;
  fillIcons(el);
}
function renderJioForwards() {
  const el = $("#tab-routing"); if (!el || state.lanView !== "forward" || state.routeTab !== "jio") return;
  const r = state.jioFwd, busy = state.jioFwdBusy;
  if (!r) return fwdShell(el, state.jioFwdError, "Jio Gateway");
  const list = r.forwards, toTp = list.filter((x) => x.destination === tpWanIp());
  el.innerHTML = `${routeSwitch()}<div class="g3${busy ? " stale" : ""}">
    ${tile({ icon: "fwd", label: "Port forwards", value: list.length, meta: list.length ? esc(list.map((x) => x.service).join(", ")) : "None defined" })}
    ${tile({ icon: "router", label: "To the TP-Link Router", value: toTp.length, unit: `of ${list.length}`, meta: `Passed on to ${tpWanIp()} - forward the same port there` })}
    ${tile({ icon: "plus", label: "Custom services", value: r.services.length, meta: "Each forward uses a service: protocol + external port" })}
  </div>
  <div class="mt${busy ? " stale" : ""}">${card("fwd", "Port forwards · Jio Gateway", table(["Service", "Protocol", "External port", "Device", "Internal port", "From", "Status", ""], list.map((x) =>
    `<tr class="${x.enabled ? "" : "off"}">${tdh(`<strong>${esc(x.service)}</strong>`)}${td(x.protocol || "built-in")}${td(portText(x.external_port) || "—", "mono")}${tdh(fwdDevice(x.destination))}${td(portText(x.internal_port) || portText(x.external_port), "mono")}
     ${td(/^any$/i.test(x.source) || !x.source ? "anywhere" : x.source, "mono")}${tdh(chip(x.enabled ? "ok" : "neutral", x.status || "—"))}
     <td class="actions"><button class="btn small icon danger" title="Delete" aria-label="Delete ${esc(x.service)}" data-act="fwd-del" data-id="${esc(x.id)}" data-name="${esc(x.service)}" data-label="${esc(`${x.service} → ${x.destination}`)}">${ico("trash")}</button></td></tr>`), "No port forwards") +
    `<p class="hint">Opens a port on the Jio connection's public IPv4 address. To reach a device on the TP-Link network, forward to the TP-Link Router (<span class="mono">${esc(tpWanIp())}</span>) here, then forward the same port on the TP-Link Router to the device. Deleting a forward keeps its custom service (Firewall → Custom services).</p>`,
    fwdButtons(busy))}</div>`;
  fillIcons(el);
}
const ipList = (id, items) => `<datalist id="${id}">${items.filter((x) => x.ip).map((x) => `<option value="${esc(x.ip)}">${esc(x.name || "")}</option>`).join("")}</datalist>`;
function newTpForward() {
  formDialog({ title: "New port forward · TP-Link Router", ok: "Add port forward", body: `
    <label>Name <input name="name" required maxlength="64" placeholder="e.g. NAS web"></label>
    <div class="two"><label>Device IP <input name="ip" required list="fwd-tp-ips" placeholder="192.168.0.x" autocomplete="off"></label>
    <label>Protocol <select name="protocol"><option value="ALL">TCP + UDP</option><option>TCP</option><option>UDP</option></select></label></div>
    ${ipList("fwd-tp-ips", state.summary?.tplink?.clients || [])}
    <div class="two"><label>External port <input name="external_port" required pattern="\\d{1,5}(-\\d{1,5})?" placeholder="8080 or 8000-8010"></label>
    <label>Internal port <input name="internal_port" type="number" min="1" max="65535" placeholder="same as external"></label></div>
    <label class="checkline"><input type="checkbox" name="enabled" checked> On</label>
    <p class="hint">Traffic reaching <span class="mono">${esc(tpWanIp())}</span> on the external port goes to the device. A port range keeps the same ports on the device.</p>`,
    onSubmit: async (d) => { state.tpFwd = await api("/api/tplink/forwards", { ...d, enabled: d.enabled === "on" }); renderTpForwards(); return "Port forward added on the TP-Link Router"; } });
}
function newJioForward() {
  if (!state.jioClients) loadJioClients();
  const devices = [{ ip: tpWanIp(), name: "TP-Link Router" }, ...(state.jioClients?.clients || []).filter((c) => c.ip !== tpWanIp())];
  formDialog({ title: "New port forward · Jio Gateway", ok: "Add port forward", body: `
    <label>Name <input name="name" required maxlength="32" pattern="[A-Za-z0-9_\\-]+" placeholder="e.g. NAS-web"></label>
    <div class="two"><label>Protocol <select name="protocol"><option>TCP</option><option>UDP</option></select></label>
    <label>External port <input name="external_port" type="number" min="1" max="65535" required></label></div>
    <div class="two"><label>Device IP <input name="ip" required list="fwd-jio-ips" value="${esc(tpWanIp())}" autocomplete="off"></label>
    <label>Internal port <input name="internal_port" type="number" min="1" max="65535" placeholder="same as external"></label></div>
    ${ipList("fwd-jio-ips", devices)}
    <label>Allow from <input name="source" placeholder="anywhere - or one IPv4 address"></label>
    <p class="hint">The name becomes a custom service (protocol + external port) on the gateway. Keep the TP-Link Router (<span class="mono">${esc(tpWanIp())}</span>) as the device to pass the port on to the home network, then add the same port under TP-Link Router → Port forwarding.</p>`,
    onSubmit: async (d) => { state.jioFwd = await api("/api/jio/forwards", d); renderJioForwards(); return "Port forward added on the Jio Gateway"; } });
}
const jioRouteForm = (v = null) => {
  const tpWan = state.summary?.tplink?.wan?.ipv4 || "192.168.29.52";
  const dest = v ? `${v.destination}/${maskBits(v.mask)}` : "", net = v?.network || "Local";
  return `<label>Name <input name="name" required maxlength="32" pattern="[A-Za-z0-9_\\-]+" placeholder="e.g. tplink-lan" value="${esc(v?.name || "")}"></label>
  <div class="two"><label>Destination network <input name="destination" required placeholder="192.168.0.0/24" value="${esc(dest)}"></label>
  <label>Gateway <input name="gateway"${v && !v.gateway ? "" : " required"} placeholder="${v && !v.gateway ? "direct (none)" : esc(tpWan)}" value="${esc(v?.gateway || "")}"></label></div>
  <div class="two"><label>Network <select name="network"><option value="Local"${net === "Local" ? " selected" : ""}>Local (LAN side)</option><option value="Internet"${net === "Internet" ? " selected" : ""}>Internet (WAN side)</option></select></label>
  <label>Metric <input name="metric" type="number" min="1" max="15" value="${esc(v?.metric || 2)}"></label></div>
  <label class="checkline"><input type="checkbox" name="active"${!v || v.active ? " checked" : ""}> Active</label>
  <p class="hint">Example: <span class="mono">192.168.0.0/24</span> via <span class="mono">${esc(tpWan)}</span> (the TP-Link Router's WAN address), network Local, sends Jio devices' traffic for the TP-Link network to the TP-Link Router.</p>`;
};
const routeForm = () => `<label>Name <input name="name" required maxlength="32" pattern="[A-Za-z0-9 _\\-]+" placeholder="e.g. lab-net"></label>
  <div class="two"><label>Destination network <input name="target" required placeholder="10.10.0.0/24"></label>
  <label>Gateway <input name="gateway" required placeholder="192.168.0.250"></label></div>
  <label>Interface <select name="interface"><option value="LAN">LAN / Wi-Fi</option><option value="WAN">WAN</option></select></label>
  <p class="hint">Traffic for the destination network is sent to the gateway, which must be reachable on the chosen interface.</p>`;
const serviceForm = () => `<label>Name <input name="name" required maxlength="32" pattern="[A-Za-z0-9_\\-]+" placeholder="e.g. HomeSSH"></label>
  <label>Protocol <select name="protocol"><option>TCP</option><option>UDP</option></select></label>
  <div class="two"><label>Port from <input name="port_start" type="number" min="1" max="65535" required></label><label>Port to <input name="port_end" type="number" min="1" max="65535" placeholder="same as from"></label></div>
  <p class="hint">A service names a protocol and port range so firewall rules can use it.</p>`;

// ---- Logs ------------------------------------------------------------------------------------------
// ---- Storage (the TP-Link Router's USB disk: sharing, media server, Time Machine, health scans, logs) -----------------
const SHARE_LABEL = { samba: "Samba (SMB)", ftp: "FTP", ftpex: "FTP via Internet", sftp: "SFTP", sftpex: "SFTP via Internet" };
const SHARE_NOTE = { samba: "Windows, macOS and phones on the home network", ftp: "FTP on the home network",
  ftpex: "Plain FTP from the internet - passwords travel unencrypted", sftp: "Encrypted FTP on the home network", sftpex: "Encrypted FTP from the internet" };
const ST_HIDDEN = /^(\$|System Volume Information$|LOST\.DIR$|lost\+found$|\.)/i;   // system folders nobody shares
const SCAN_FREQ = [["disable", "Off"], ["weekly", "Weekly"], ["monthly", "Monthly"]];
const stDate = (t) => t ? new Date(t * 1000).toLocaleString([], { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
const gb = (b) => b == null ? "—" : `${(b / 1024 ** 3).toFixed(b >= 100 * 1024 ** 3 ? 0 : 1)} GB`;
const swBtn = (on, act, attrs = "", title = "") => `<button class="switch${on ? " on" : ""}" role="switch" aria-checked="${on}" data-act="${act}" data-on="${on}" ${attrs}${title ? ` title="${esc(title)}"` : ""}><i></i></button>`;

async function loadStorage(quiet = false) {
  if (!state.storage && !quiet) $("#tab-storage").innerHTML = `<div class="empty">Reading the USB disk from the TP-Link Router…</div>`;
  try {
    const [st, act] = await Promise.all([api("/api/storage"), api("/api/logs?source=activity&limit=1000").catch(() => ({ entries: [] }))]);
    state.storage = st; state.storageActs = (act.entries || []).filter((e) => /^Storage:/.test(e.action || ""));
    renderStorage();
  } catch (e) { if (!quiet) $("#tab-storage").innerHTML = errCard(e.message); }
  storageWatch();
}
/* While a health scan runs, re-read every 4 s (only on this page) so its steps appear as the router logs them. */
function storageWatch() {
  clearTimeout(state.storageTimer);
  const st = state.storage, last = st?.scan?.timeline?.at(-1)?.text || "";
  /* right after Scan / Format the router can still say "none" for a moment: keep following for up to 10 min until it reports the end */
  const f = state.storageFollow, age = f ? Date.now() - f.t : 0;
  const done = f && (f.kind === "scan" ? /finished|failed|error/i.test(last) : age > 8000 && !st?.format?.running && /success|fail/i.test(st?.format?.state || ""));
  const following = f && age < 600000 && !done;
  if (state.storageFollow && !following) state.storageFollow = 0;
  if (state.tab === "storage" && (st?.scan?.running || st?.format?.running || following)) state.storageTimer = setTimeout(() => loadStorage(true), 4000);
}
function storageSet(r) { state.storage = r.storage; renderStorage(); storageWatch(); }

function renderStorage() {
  const s = state.storage; if (!s) return;
  const el = $("#tab-storage");
  const parts = s.disks.flatMap((d) => d.partitions.map((p) => ({ ...p, disk: d })));
  const cap = parts.reduce((a, p) => a + (p.capacity || 0), 0), free = parts.reduce((a, p) => a + (p.free || 0), 0), used = cap - free;
  const last = [...s.scan.history].sort((a, b) => b.t - a.t)[0];
  const svcOn = s.services.filter((x) => x.enabled);
  const exposed = s.services.filter((x) => x.enabled && /ex$/.test(x.protocol));
  const freqLabel = (SCAN_FREQ.find(([v]) => v === s.scan.frequency) || [0, s.scan.frequency || "—"])[1];

  if (!s.disks.length) {
    el.innerHTML = `<div class="stempty">${ico("disk")}<div><h3>No USB disk</h3><p class="muted">Plug a USB drive into the TP-Link Router and press Reload. Sharing, the media server and Time Machine all need one.</p>
      <button class="btn small" data-act="st-reload">${ico("refresh")}Reload</button></div></div>${storageLogs(s)}`;
    return;
  }

  /* hero: one number that matters - free space - with the disk's own bar; health and sharing sit beside it as plain lines */
  const hero = `<div class="sthero card">
    <div class="sthero-main">
      <span class="label">${esc(s.disks.map((d) => d.name).join(" · "))}</span>
      <div class="sthero-num">${esc(gb(free).replace(" GB", ""))}<span class="unit">GB free</span></div>
      <div class="meter ${cap && used / cap > .9 ? "bad" : cap && used / cap > .75 ? "warn" : ""}"><i data-w="${cap ? (used / cap) * 100 : 0}"></i></div>
      <span class="muted small">${esc(gb(used))} used of ${esc(gb(cap))} · ${parts.length} partition${parts.length === 1 ? "" : "s"}</span>
    </div>
    <dl class="sthero-facts">
      <dt>Disks</dt><dd>${s.disks.length} · ${parts.length} partition${parts.length === 1 ? "" : "s"}</dd>
      <dt>Used</dt><dd>${cap ? `${Math.round((used / cap) * 100)}%` : "—"} <span class="muted small">· ${esc(gb(used))} of ${esc(gb(cap))}</span></dd>
      <dt>Health</dt><dd>${s.scan.running ? `<span class="stdot run"></span>Scanning now…` : last ? `<span class="stdot ${last.healthy ? "ok" : "bad"}"></span>${last.healthy ? "Healthy" : "Problems found"} <span class="muted small">· checked ${esc(stDate(last.t))}</span>` : `<span class="stdot"></span>Not scanned yet`}</dd>
      ${s.format.running ? `<dt>Format</dt><dd><span class="stdot run"></span>Formatting now…</dd>` : ""}
      <dt>Automatic scan</dt><dd>${esc(freqLabel)}</dd>
      <dt>Sharing</dt><dd>${svcOn.length ? esc(svcOn.map((x) => SHARE_LABEL[x.protocol] || x.protocol).join(" · ")) : "off"}${s.media_sharing ? " · DLNA" : ""}${s.time_machine.enabled ? " · Time Machine" : ""}</dd>
      <dt>Network name</dt><dd class="mono">\\\\${esc(s.server)}</dd>
      <dt>Logins</dt><dd>${s.secure_sharing ? "required" : `<span class="sttxt warn">not required</span>`} <span class="muted small">· ${s.accounts.length} account${s.accounts.length === 1 ? "" : "s"}</span></dd>
      <dt>Shared folders</dt><dd>${s.folders.length ? esc(s.folders.join(" · ")) : "whole disk"}</dd>
      <dt>Backups</dt><dd>${s.time_machine.enabled ? `Time Machine on <span class="muted small">· ${esc(s.time_machine.label)}</span>` : "Time Machine off"}</dd>
      <dt>From the internet</dt><dd>${exposed.length ? `<span class="sttxt warn">${ico("alert")}${esc(exposed.map((x) => SHARE_LABEL[x.protocol]).join(", "))} open</span>` : `<span class="stdot ok"></span>closed`}</dd>
    </dl>
    <div class="sthero-act">
      <button class="btn small" data-act="st-reload">${ico("refresh")}Reload</button>
    </div>
  </div>`;

  /* row 2: three short cards of the same height - the disk, who can open it, media and backups */
  const partLine = (p) => {
    const pct = p.capacity ? (p.used / p.capacity) * 100 : 0;
    return `<li class="stpart${p.enabled ? "" : " off"}"><strong title="${p.enabled ? "shared" : "not shared"}">${esc(p.volume)}</strong>
      <div class="meter ${pct > 90 ? "bad" : pct > 75 ? "warn" : ""}"><i data-w="${pct}"></i></div>
      <span class="stpart-n"><b>${esc(gb(p.free))}</b> free of ${esc(gb(p.capacity))}</span></li>`;
  };
  const disks = card("disk", s.disks.length > 1 ? `Disks (${s.disks.length})` : "Disk", `<div class="stdisks">${s.disks.map((d) => `<div class="stdisk">
      <div class="stdisk-h"><span class="stdisk-name">${esc(d.name)}</span>
        <button class="btn small icon" data-act="st-scan" data-serial="${esc(d.serial)}" data-label="${esc(d.name)}" data-tip="${s.scan.running ? "Scanning…" : "Scan for errors"}" aria-label="Scan ${esc(d.name)} for errors"${s.scan.running ? " disabled" : ""}>${ico("heart")}</button>
        <button class="btn small icon danger" data-act="st-format" data-serial="${esc(d.serial)}" data-label="${esc(d.name)}" data-tip="${s.format.running ? "Formatting…" : "Format a partition"}" aria-label="Format a partition on ${esc(d.name)}"${s.format.running || !d.partitions.length ? " disabled" : ""}>${ico("eraser")}</button>
        <button class="btn small icon danger" data-act="st-remove" data-serial="${esc(d.serial)}" data-label="${esc(d.name)}" data-tip="Eject - safely remove" aria-label="Eject ${esc(d.name)}">${ico("eject")}</button></div>
      <ul class="stpartlist">${d.partitions.map(partLine).join("") || `<li class="muted small">No partitions found</li>`}</ul></div>`).join("")}</div>
    <p class="hint stfoot">Eject a disk before you unplug it - its shares stop until it is plugged in again.</p>`);

  /* folders: each shared path with the partition it lives on; logins: who can open them, password on request */
  const partOf = (path) => parts.find((p) => p.volume.includes(`(${String(path).split("/")[0]})`));
  const sharedParts = new Set(s.folders.map((f) => partOf(f)?.volume).filter(Boolean));
  const folderRows = s.folders.map((f) => {
    const p = partOf(f), whole = !String(f).includes("/");
    return `<li class="stitem"><span class="stglyph">${ico("folder")}</span>
      <div class="stitem-t"><strong>${esc(whole ? f : f.split("/").slice(1).join("/"))}</strong>
        <span class="muted small">${whole ? "whole partition" : `on ${esc(f.split("/")[0])}`}${p ? ` · ${esc(p.volume)} · ${esc(gb(p.free))} free of ${esc(gb(p.capacity))}` : ""}</span></div></li>`;
  }).join("");
  const loginRows = s.accounts.map((a) => `<li class="stitem">
      <span class="stinit ${a.role === "admin" ? "adm" : ""}" aria-hidden="true">${esc((a.username[0] || "?").toUpperCase())}</span>
      <div class="stitem-t"><strong>${esc(a.username)}</strong>
        <span class="muted small">${a.role === "admin" ? "Admin" : "Visitor"} · ${esc(a.permission)}</span>
        <span class="stpw" data-user="${esc(a.username)}"><span class="mono">••••••••</span></span></div>
      <div class="stitem-a">
        <button class="btn small icon" data-act="st-pw" data-user="${esc(a.username)}" data-tip="Show password" aria-label="Show the password of ${esc(a.username)}">${ico("eye")}</button>
        <button class="btn small icon" data-act="st-login" data-user="${esc(a.username)}" data-tip="Change name or password" aria-label="Edit ${esc(a.username)}">${ico("edit")}</button></div></li>`).join("");
  const access = card("users", "Folders and Logins", `
    <div><div class="sth4"><h4>Shared folders <span class="stcount">${s.folders.length ? `${sharedParts.size} of ${parts.length} partition${parts.length === 1 ? "" : "s"}` : "whole disk"}</span></h4>
      <button class="btn small icon" data-act="st-folders" data-tip="Choose shared folders" aria-label="Choose shared folders">${ico("edit")}</button></div>
      ${folderRows ? `<ul class="stitems">${folderRows}</ul>` : `<p class="muted small">Every partition is shared whole.</p>`}</div>
    <div><div class="sth4"><h4>Share logins <span class="stcount">${s.accounts.length}</span></h4></div>
      ${loginRows ? `<ul class="stitems">${loginRows}</ul>` : `<p class="muted small">No logins on the router.</p>`}</div>
    <p class="stfoot stsecure ${s.secure_sharing ? "on" : "off"}">${ico(s.secure_sharing ? "lock" : "alert")}<span>${s.secure_sharing
      ? "Secure sharing is on - only these logins can open the shares."
      : "Secure sharing is off - anyone on the home network can open the shares."}</span></p>`);

  const tm = s.time_machine;
  const tmOpts = tm.partitions.map((p) => `<option value="${esc(p.uuid)}" data-label="${esc(p.label)}"${p.uuid === tm.uuid ? " selected" : ""}>${esc(p.label)} · ${esc(gb(p.free))} free</option>`).join("");
  const media = card("play", "Media and Backups", `
    <ul class="stlines">
      <li class="stline${s.media_sharing ? "" : " off"}"><div class="stline-t"><strong>Media sharing (DLNA)</strong><span class="muted small">TVs and players see the disk's photos, music and videos</span></div>
        ${swBtn(s.media_sharing, "st-media", "", `Turn media sharing ${s.media_sharing ? "off" : "on"}`)}</li>
      <li class="stline${tm.enabled ? "" : " off"}"><div class="stline-t"><strong>Time Machine</strong><span class="muted small">${tm.enabled ? `Macs back up to ${esc(tm.label || "the disk")}${tm.limit ? `, up to ${esc(gb(tm.limit))}` : ", no size limit"}` : "Macs can back up to the disk"}</span></div>
        ${swBtn(tm.enabled, "st-tm", tm.enabled || tm.partitions.length ? "" : "disabled", `Turn Time Machine ${tm.enabled ? "off" : "on"}`)}
        ${tm.enabled ? "" : `<div class="sttm">${tm.partitions.length ? `<select id="st-tm-part" aria-label="Time Machine partition">${tmOpts}</select>
          <label class="stlimit">Limit <input id="st-tm-limit" type="number" min="0" step="1" value="0" aria-label="Size limit in GB"> GB</label>` : `<span class="muted small">No partition available</span>`}</div>`}</li>
    </ul>
    ${tm.enabled ? "" : `<p class="hint stfoot">Limit 0 lets Time Machine use all the free space.</p>`}`);

  /* row 3: the sharing switches next to disk health */
  const svcRows = s.services.map((x) => `<li class="stline${x.enabled ? "" : " off"}">
      <div class="stline-t"><strong>${esc(SHARE_LABEL[x.protocol] || x.protocol)}</strong><span class="muted small">${esc(SHARE_NOTE[x.protocol] || "")}</span></div>
      <div class="stline-v">${x.link ? `<span class="mono small">${esc(x.link)}</span><button class="btn small icon" data-act="st-copy" data-v="${esc(x.link)}" title="Copy address" aria-label="Copy address">${ico("copy")}</button>` : ""}
        ${x.port_editable ? `<button class="btn small" data-act="st-port" data-port="${esc(x.port)}" title="Change the internet FTP port">${ico("edit")}Port ${esc(x.port)}</button>` : ""}
        ${/ex$/.test(x.protocol) && x.enabled ? `<span class="sttxt warn">${ico("alert")}open to the internet</span>` : ""}</div>
      ${swBtn(x.enabled, "st-svc", `data-proto="${esc(x.protocol)}" data-label="${esc(SHARE_LABEL[x.protocol] || x.protocol)}"`, `Turn ${SHARE_LABEL[x.protocol] || x.protocol} ${x.enabled ? "off" : "on"}`)}</li>`).join("");
  const sharing = card("server", "Sharing", `
    <ul class="stlines st3">
      ${svcRows}
      <li class="stline${s.secure_sharing ? "" : " off"}"><div class="stline-t"><strong>Secure sharing</strong><span class="muted small">${s.secure_sharing ? "Only the share logins can open the disk" : "Anyone on the home network can open the disk"}</span></div>
        <div class="stline-v">${s.secure_sharing ? "" : `<span class="sttxt warn">${ico("alert")}no password</span>`}</div>${swBtn(s.secure_sharing, "st-secure", "", `Turn secure sharing ${s.secure_sharing ? "off" : "on"}`)}</li>
    </ul>`,
    `<div class="row nowrap"><span class="mono small">\\\\${esc(s.server)}</span><button class="btn small" data-act="st-name" data-v="${esc(s.server)}" title="Rename the disk on the network">${ico("edit")}Rename</button></div>`);

  const hist = [...s.scan.history].sort((a, b) => b.t - a.t);
  const health = card("heart", "Disk Health", `
    ${s.scan.timeline.length ? `<div><h4>${s.scan.running ? "Running now" : "Last scan"}</h4><ol class="sttimeline">${s.scan.timeline.map((x) => `<li><span class="mono small muted">${esc(new Date(x.t * 1000).toLocaleTimeString())}</span>${esc(x.text)}</li>`).join("")}</ol></div>` : ""}
    <div><h4>History</h4>
    ${hist.length ? `<ul class="sthist">${hist.map((h) => `<li><span class="stdot ${h.healthy ? "ok" : "bad"}"></span><span>${esc(stDate(h.t))}</span><span class="muted small">${h.healthy ? "healthy" : "problems found"}${s.disks.length > 1 || hist.some((x) => x.disk !== hist[0].disk) ? ` · ${esc(h.disk)}` : ""}</span>
        <button class="btn small" data-act="st-scanlog" data-t="${h.t}">${ico("logs")}Details</button></li><li class="stscanlog" id="st-scanlog-${h.t}" hidden></li>`).join("")}</ul>` : `<p class="muted small">No scans yet.</p>`}</div>
    ${hist.length ? `<div class="stfoot"><button class="btn small danger" data-act="st-clear">${ico("trash")}Clear history</button></div>` : ""}`,
    `<div class="row nowrap"><span class="muted small">Auto scan</span><div class="seg small" role="group" aria-label="Automatic scan">${SCAN_FREQ.map(([v, l]) => `<button data-act="st-freq" data-v="${v}" aria-pressed="${s.scan.frequency === v}">${l}</button>`).join("")}</div></div>`);

  el.innerHTML = `${hero}
    ${exposed.length ? `<p class="hint mt stwarn">${ico("alert")} ${esc(exposed.map((x) => SHARE_LABEL[x.protocol]).join(" and "))} ${exposed.length === 1 ? "is" : "are"} reachable from the internet.</p>` : ""}
    <div class="g3 mt stgrid">${disks}${access}${media}</div>
    <div class="g2 mt stgrid">${sharing}${health}</div>
    ${storageLogs(s)}`;
  applyMeters(el);
}
function storageLogs(s) {
  const acts = state.storageActs || [];
  const tone = (l) => ({ ok: "ok", error: "bad", warn: "warn", ERROR: "bad", WARNING: "warn", info: "info", NOTICE: "info" }[l] || "neutral");
  return `<div class="g2 mt stgrid">
    ${card("logs", "TP-Link Storage Log", table(["Time", "Level", "Message"], s.log.slice(0, 200).map((x) => `<tr>${td(x.time, "nowrap")}${tdh(chip(tone(x.level), x.level))}${td(x.message.replace(/^\[\d+\]\s*/, ""))}</tr>`),
      "No USB entries in the router's system log"), `<span class="muted small">${s.log.length} entries</span>`, "stlog")}
    ${card("activity", "Changes Made in RouterDash", table(["Time", "Result", "Action", "Detail"], acts.slice(0, 200).map((e) => `<tr>${td(new Date(e.time * 1000).toLocaleString(), "nowrap")}${tdh(chip(tone(e.level), e.level))}${td(e.action.replace(/^Storage:\s*/, ""))}${td(e.detail)}</tr>`),
      "Nothing changed from here yet"), `<span class="muted small">${acts.length} entries</span>`, "stlog")}
  </div>`;
}

/* a revealed password goes back to dots after 30 s or on the second press */
function stHidePw(box, btn) {
  clearTimeout(box._t); box.classList.remove("shown"); box.innerHTML = `<span class="mono">••••••••</span>`;
  if (btn && btn.isConnected) { btn.dataset.tip = "Show password"; btn.innerHTML = ico("eye"); }
}
async function storageAction(b) {
  const a = b.dataset.act, s = state.storage, run = (fn) => busy(b, fn);
  const parts = (s?.disks || []).flatMap((d) => d.partitions);
  switch (a) {
    case "st-reload": run(() => loadStorage()); break;
    case "st-copy": try { await navigator.clipboard.writeText(b.dataset.v); toast(b.closest(".stpw") ? "Password copied" : "Address copied"); } catch (_) { toast("Copy failed - select it instead", true); } break;
    case "st-svc": { const on = b.dataset.on === "true", p = b.dataset.proto;
      const risky = !on && /ex$/.test(p);
      if (risky && !(await confirmBox(`Turn on ${b.dataset.label}`, "This opens the disk to the internet. FTP sends logins and files unencrypted - use WireGuard to reach the disk from outside instead, if you can.", "Turn on", true))) break;
      if (on && !(await confirmBox(`Turn off ${b.dataset.label}`, "Devices using this address lose access to the disk until it is turned on again.", "Turn off", true))) break;
      run(async () => { storageSet(await api("/api/storage/services", { enabled: { [p]: !on } })); toast(`${b.dataset.label} ${on ? "off" : "on"}`); }); break; }
    case "st-secure": { const on = b.dataset.on === "true";
      if (on && !(await confirmBox("Turn off secure sharing", "Anyone on the home network will be able to open the disk without a password.", "Turn off", true))) break;
      run(async () => { storageSet(await api("/api/storage/secure", { on: !on })); toast(`Secure sharing ${on ? "off" : "on"}`); }); break; }
    case "st-media": { const on = b.dataset.on === "true";
      run(async () => { storageSet(await api("/api/storage/media", { on: !on })); toast(`Media sharing ${on ? "off" : "on"}`); }); break; }
    case "st-tm": { const on = b.dataset.on === "true";
      if (on) { if (await confirmBox("Turn off Time Machine", "Macs stop backing up to the disk. Backups already there are kept.", "Turn off", true))
        run(async () => { storageSet(await api("/api/storage/timemachine", { on: false })); toast("Time Machine off"); }); break; }
      const sel = $("#st-tm-part"), lim = Number($("#st-tm-limit")?.value || 0);
      if (!sel) break;
      run(async () => { storageSet(await api("/api/storage/timemachine", { on: true, uuid: sel.value, label: sel.selectedOptions[0]?.dataset.label || "", limit_gb: lim })); toast("Time Machine on"); }); break; }
    case "st-name":
      formDialog({ title: "Network Name", ok: "Rename", small: true, body: `<label>Name <input name="server" required maxlength="15" pattern="[A-Za-z0-9\\-]+" value="${esc(b.dataset.v)}"></label>
        <p class="hint">Letters, digits and -. Devices open the disk as \\\\name.</p>`,
        onSubmit: async (d) => { storageSet(await api("/api/storage/services", { server: d.server.trim() })); return "Network name saved"; } }); break;
    case "st-port":
      formDialog({ title: "Internet FTP Port", ok: "Save", small: true, body: `<label>Port <input name="port" class="stport" type="number" required min="21" max="65535" value="${esc(b.dataset.port)}"></label>
        <p class="hint">21, or 1024-65535.</p>`,
        onSubmit: async (d) => { storageSet(await api("/api/storage/services", { ftpex_port: Number(d.port) })); return "Port saved"; } }); break;
    case "st-scan": if (await confirmBox("Scan the disk", `Check ${b.dataset.label} for errors? The disk stays shared while it runs; it takes a few seconds to several minutes.`, "Scan now"))
      run(async () => { state.storageFollow = { t: Date.now(), kind: "scan" }; storageSet(await api("/api/storage/scan", { serial: b.dataset.serial, label: b.dataset.label })); toast("Scan started"); }); break;
    case "st-freq": run(async () => { storageSet(await api("/api/storage/scan", { frequency: b.dataset.v })); toast(`Automatic scan: ${(SCAN_FREQ.find(([v]) => v === b.dataset.v) || [])[1]}`); }); break;
    case "st-clear": if (await confirmBox("Clear scan history", "Remove the list of past scans and their logs from the router?", "Clear", true))
      run(async () => { storageSet(await api("/api/storage/scan", { clear: true })); toast("Scan history cleared"); }); break;
    case "st-scanlog": { const box = $(`#st-scanlog-${b.dataset.t}`); if (!box) break;
      if (!box.hidden) { box.hidden = true; break; }
      run(async () => { const r = await api(`/api/storage/scan/${b.dataset.t}`);
        box.innerHTML = r.entries.length ? `<ol class="sttimeline">${r.entries.map((x) => `<li><span class="mono small muted">${x.t ? esc(new Date(x.t * 1000).toLocaleTimeString()) : ""}</span>${esc(x.text)}</li>`).join("")}</ol>` : `<p class="muted small">The router kept no details for this scan.</p>`;
        box.hidden = false; }); break; }
    case "st-format": {
      const d = s.disks.find((x) => x.serial === b.dataset.serial); if (!d) break;
      const types = s.format.types.length ? s.format.types : ["exFAT"];
      formDialog({ title: "Format Partition", ok: "Format", danger: true,
        body: `<p class="stdanger">${ico("alert")}<span><strong>Everything on the partition is erased.</strong> Shares, media and Time Machine backups on it are lost. This cannot be undone.</span></p>
          <label>Partition <select name="uuid" id="st-fmt-part">${d.partitions.map((p) => `<option value="${esc(p.uuid)}" data-name="${esc(p.volume)}">${esc(p.volume)} · ${esc(gb(p.used))} used</option>`).join("")}</select></label>
          <label>File system <select name="type">${types.map((x) => `<option${x === "exFAT" ? " selected" : ""}>${esc(x)}</option>`).join("")}</select></label>
          <p class="hint">exFAT works with Windows, macOS, TVs and phones. NTFS suits Windows; HFS+ suits Macs.</p>
          <label><span>Type <strong class="mono stfmtname" id="st-fmt-name"></strong> to confirm</span><input name="confirm" id="st-fmt-confirm" autocomplete="off" spellcheck="false" required></label>`,
        onSubmit: async (f) => { state.storageFollow = { t: Date.now(), kind: "format" }; storageSet(await api("/api/storage/format", { serial: d.serial, uuid: f.uuid, type: f.type, confirm: f.confirm, label: d.name }));
          return "Formatting started"; } });
      /* Format stays disabled until the exact partition name is typed (the server checks it again) */
      const sel = $("#st-fmt-part"), inp = $("#st-fmt-confirm"), ok = $("#formdlg-ok");
      const sync = () => { const name = sel.selectedOptions[0]?.dataset.name || ""; $("#st-fmt-name").textContent = name; ok.disabled = inp.value !== name; };
      $("#formdlg-form").oninput = sync; $("#formdlg-form").onchange = sync; sync(); inp.focus();
      break; }
    case "st-folders": run(async () => {
      /* every partition's top level plus anything already shared deeper down, as one tick list */
      const trees = await Promise.all(parts.filter((p) => p.uuid).map((p) => api(`/api/storage/tree?uuid=${encodeURIComponent(p.uuid)}`).catch(() => null)));
      const chosen = new Set(s.folders), shown = new Set();
      const box = (path, label, sub) => { shown.add(path); return `<label class="stcheck${sub ? " sub" : ""}"><input type="checkbox" name="f" value="${esc(path)}"${chosen.has(path) ? " checked" : ""}><span>${esc(label)}</span></label>`; };
      const html = trees.filter(Boolean).map((t) => `<div class="sttree">${box(t.path, `${t.name || t.path} (whole partition)`, false)}<div class="stsubs">${t.folders.filter((f) => !ST_HIDDEN.test(f.name)).map((f) => box(f.path, f.name, true)).join("")}</div></div>`).join("");
      const extra = s.folders.filter((f) => !shown.has(f)).map((f) => box(f, f, true)).join("");
      formDialog({ title: "Shared Folders", ok: "Save",
        body: `<p class="stlead">Devices on the network only see the folders ticked here.</p><div class="sttrees">${html}${extra}</div>`,
        onSubmit: async (_d, f) => { const paths = $$('input[name="f"]:checked', f).map((x) => x.value);
          if (!paths.length) throw new Error("Tick at least one folder");
          storageSet(await api("/api/storage/folders", { paths })); return "Shared folders saved"; } });
    }); break;
    case "st-pw": { const u = b.dataset.user, box = $(`.stpw[data-user="${CSS.escape(u)}"]`); if (!box) break;
      if (box.classList.contains("shown")) { stHidePw(box, b); break; }
      run(async () => { const r = await api("/api/storage/logins/reveal", { username: u });
        box.innerHTML = `<span class="mono">${esc(r.password || "(none)")}</span><button class="btn small icon" data-act="st-copy" data-v="${esc(r.password)}" data-tip="Copy password" aria-label="Copy password">${ico("copy")}</button>`;
        box.classList.add("shown"); b.dataset.tip = "Hide password"; b.innerHTML = ico("eyeOff");
        clearTimeout(box._t); box._t = setTimeout(() => stHidePw(box, b), 30000); }); break; }
    case "st-login": { const u = b.dataset.user;
      formDialog({ title: "Share Login", ok: "Save", small: true,
        body: `<label>User name <input name="username" required maxlength="15" pattern="[A-Za-z0-9_\\-]+" value="${esc(u)}" autocomplete="off"></label>
          <label>New password <input name="password" type="password" minlength="6" maxlength="32" pattern="[!-~]+" placeholder="leave blank to keep" autocomplete="new-password"></label>
          <p class="hint">6-32 characters, no spaces. Devices using this login need the new details.</p>`,
        onSubmit: async (d) => { storageSet(await api("/api/storage/logins", { old: u, username: d.username.trim(), password: d.password }));
          return d.username.trim() !== u ? `Renamed to ${d.username.trim()}` : "Login saved"; } }); break; }
    case "st-remove": if (await confirmBox("Eject the disk", `Safely remove ${b.dataset.label}? Its shares, media sharing and Time Machine stop until you unplug it and plug it back in.`, "Eject", true))
      run(async () => { storageSet(await api("/api/storage/remove", { serial: b.dataset.serial, label: b.dataset.label })); toast("Disk ejected - you can unplug it now"); }); break;
    default: return false;
  }
  return true;
}

/* Logs > Firmware: what each row is. */
const FW_KINDS = { changed: ["Firmware Changed", "warn"], first: ["First Seen", "info"], refused: ["Page Hidden", "warn"], error: ["New Error", "bad"] };
async function loadLogs() {
  const L = state.logs;
  $("#tab-logs").innerHTML = logsShell(true);
  try { L.entries = (await api(`/api/logs?source=${L.source}&limit=1000`)).entries; } catch (e) { toast(e.message, true); L.entries = []; }
  renderLogs();
}
function logsShell(loading) {
  const L = state.logs;
  return `<div class="toolbar"><div class="seg" role="group">${[["activity", "RouterDash activity"], ["tplink", "TP-Link system log"], ["firmware", "Firmware"]].map(([k, l]) => `<button data-act="logsrc" data-src="${k}" aria-pressed="${k === L.source}">${l}</button>`).join("")}</div>
    <div class="row"><input id="log-filter" placeholder="Filter…" value="${esc(L.filter)}"><select id="log-level"><option value="">${L.source === "firmware" ? "Everything" : "All levels"}</option>${L.source === "firmware"
      ? Object.entries(FW_KINDS).map(([k, [l]]) => `<option value="${k}"${L.level === k ? " selected" : ""}>${l}</option>`).join("")
      : (L.source === "activity" ? ["ok", "warn", "error", "info"] : ["ERROR", "WARNING", "NOTICE", "INFO", "DEBUG"]).map((l) => `<option${L.level === l ? " selected" : ""}>${l}</option>`).join("")}</select>
    <button class="btn small" data-act="logs-reload">${ico("refresh")}Reload</button>${L.source === "activity" ? `<button class="btn small danger" data-act="logs-clear">${ico("trash")}Clear</button>` : ""}</div></div>
    <div class="mt" id="log-body">${loading ? `<div class="empty">Loading…</div>` : ""}</div>`;
}
function renderLogs() {
  const L = state.logs; const el = $("#tab-logs");
  if (!$("#log-body", el)) el.innerHTML = logsShell(false);
  const f = L.filter.toLowerCase();
  const rows = L.entries.filter((e) => (!L.level || (L.source === "firmware" ? e.kind : e.level) === L.level) && (!f || JSON.stringify(e).toLowerCase().includes(f)));
  const tone = (l) => ({ ok: "ok", error: "bad", warn: "warn", ERROR: "bad", WARNING: "warn", info: "info", NOTICE: "info" }[l] || "neutral");
  if (L.source === "firmware") {
    const body = table(["Time", "Where", "Firmware", "What Happened", "Detail"], rows.map((e) => { const [l, tone] = FW_KINDS[e.kind] || [e.kind, "neutral"];
      return `<tr>${td(new Date(e.time * 1000).toLocaleString())}${td({ tplink: "TP-Link", jio: "Jio" }[e.router] || e.router)}${tdh(`<span class="mono">${esc(e.version)}</span>`)}${tdh(chip(tone, l))}${td(e.detail)}</tr>`; }),
      "No firmware recorded yet - RouterDash notes each router's version on its next read");
    $("#log-body", el).innerHTML = card("logs", `${rows.length} of ${L.entries.length} entries`, body
      + `<p class="hint">Kept apart from the activity log, so Clear there doesn't remove it. After a firmware change, RouterDash records each new kind of read error here for 7 days, and any page the new firmware stops showing.</p>`);
    return;
  }
  const body = L.source === "activity"
    ? table(["Time", "Result", "Where", "Action", "Detail"], rows.map((e) => `<tr>${td(new Date(e.time * 1000).toLocaleString())}${tdh(chip(tone(e.level), e.level))}${td({ tplink: "TP-Link", jio: "Jio", app: "App" }[e.router] || e.router)}${td(e.action)}${td(e.detail)}</tr>`), "No activity recorded yet")
    : table(["Time", "Level", "Type", "Message"], rows.map((e) => `<tr>${td(e.time)}${tdh(chip(tone(e.level), e.level))}${td(e.type)}${td(e.message)}</tr>`), "The router log is empty");
  $("#log-body", el).innerHTML = card("logs", `${rows.length} of ${L.entries.length} entries`, body);
}
$("#tab-logs").addEventListener("input", (e) => {
  if (e.target.id === "log-filter") { state.logs.filter = e.target.value; renderLogs(); }
  if (e.target.id === "log-level") { state.logs.level = e.target.value; renderLogs(); }
});

// ---- Settings ------------------------------------------------------------------------------------
const NAMES = { tplink: "TP-Link Router", jio: "Jio Gateway" };
/* "Password last changed" - recorded whenever a password is saved or changed in RouterDash (never the password). */
function pwAgeLine(s, r) {
  const t = s[r].password_set;
  const where = s.server ? "RouterDash's encrypted vault" : "Windows Credential Manager";
  if (!s[r].has_password) return `<p class="pwage muted small">${ico("lock")}No password saved yet</p>`;
  if (!t) return `<p class="pwage muted small">${ico("lock")}Saved in ${where} · last change not recorded yet (it is from the next change on)</p>`;
  const days = Math.floor((Date.now() / 1000 - t) / 86400);
  const ago = days < 1 ? "today" : days === 1 ? "1 day ago" : days < 60 ? `${days} days ago` : `${Math.round(days / 30)} months ago`;
  const max = s.password_days || 45, left = max - days;
  const due = left < 0 ? `<span class="pwdue bad">Overdue by ${-left} day${-left === 1 ? "" : "s"}</span>`
    : left <= 7 ? `<span class="pwdue warn">Due ${left === 0 ? "today" : `in ${left} day${left === 1 ? "" : "s"}`}</span>`
    : `<span class="pwdue ok">Next change in ${left} days</span>`;
  return `<p class="pwage small">${ico("lock")}<span>Saved in ${where} · <strong>last changed ${esc(new Date(t * 1000).toLocaleString([], { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }))}</strong> <span class="muted">(${ago})</span> ${due}</span></p>`;
}
async function loadSettings() {
  try {
    const s = await api("/api/settings");
    $("#tab-settings").innerHTML = `${setTabsBar()}<div class="set-pane" data-pane="routers"><div class="g2">${["jio", "tplink"].map((r) => card(r === "tplink" ? "router" : "fiber", NAMES[r], `
      <form class="form" data-form="save" data-router="${r}">
        <label>Address <input name="host" value="${esc(s[r].host)}" required></label>
        ${r === "jio" ? `<label>Username <input name="username" value="${esc(s[r].username)}" required></label>` : ""}
        <label>Password <input name="password" type="password" autocomplete="off" placeholder="${s[r].has_password ? "•••••••• (leave blank to keep)" : "router admin password"}"></label>
        <div class="row"><button class="btn primary" type="submit">${ico("check")}Save &amp; test</button><button class="btn" type="button" data-act="test" data-router="${r}">${ico("power")}Test login</button></div>
      </form>
      ${pwAgeLine(s, r)}
      <h3 class="mt">Change router password</h3>
      <form class="form" data-form="password" data-router="${r}">
        <div class="two"><label>New password <input name="new" type="password" autocomplete="new-password" required></label>
        <label>Confirm <input name="confirm" type="password" autocomplete="new-password" required></label></div>
        ${pwGenPanel(r)}
        <p class="hint">${r === "jio" ? "8-32 characters; no spaces, quotes, | or ;." : "6-32 characters."} Changes it on the router itself, then saves it here.</p>
        <div class="row"><button class="btn danger" type="submit">${ico("lock")}Change on router</button></div>
      </form>`, chip(s[r].has_password ? "ok" : "warn", s[r].has_password ? "saved" : "no password"))).join("")}</div>
      <div class="mt">${card("shield", "Password Policy", `<form class="form pwpol" data-form="pw-days">
        <p class="muted">Security flags a router's admin password once it's older than this, and shows Change Now. RouterDash records the date each time the password changes here, or when you save a different one after changing it on the router.</p>
        <div class="pwpol-row"><label>Change every <span class="pwpol-in"><input name="days" type="number" min="15" max="365" step="1" value="${esc(s.password_days || 45)}" required><span>days</span></span></label>
        <button class="btn primary" type="submit">${ico("check")}Save</button></div></form>`)}</div>
      </div>
      <div class="set-pane" data-pane="signin" id="auth-settings"></div>
      <div class="set-pane" data-pane="securedns" id="ag-settings"></div>
      <div class="set-pane" data-pane="speed" id="st-settings"></div>
      <div class="set-pane" data-pane="netmap" id="nd-settings"></div>
      <div class="set-pane" data-pane="storage">${card("info", "Where things are stored", s.server
        ? kv([["Database", s.config_path, 1], ["Passwords", "RouterDash's encrypted vault (AES-256-GCM)"], ["Vault key", s.vault, 1],
              ["Collects", "around the clock, from start-up - the round button at the top stops and starts it"]])
        : kv([["Hosts", s.config_path, 1], ["Activity log", s.activity_path, 1], ["Passwords", "Windows Credential Manager, service “RouterDash”"]]))}</div>`;
    setTabShow(); fillIcons($(".set-tabs"));
    wirePwGen($("#tab-settings"));
    loadAuthSettings();
    loadSpeedSettings();
    loadAgSettings();
    loadNmDist().then(renderDistSettings);
  } catch (e) { $("#tab-settings").innerHTML = errCard(e.message); }
}

// ---- Settings tabs ------------------------------------------------------------------------------------
const SET_TABS = [["routers", "Routers", "router"], ["signin", "Sign-In", "lock"], ["securedns", "SecureDNS", "dns"],
  ["speed", "Speed Test", "zap"], ["netmap", "Network Map", "radar"], ["storage", "Storage", "info"]];
function setTabCur() {
  if (!state.setTab) { try { state.setTab = localStorage.getItem("rd-set-tab"); } catch (_) {} }
  if (!SET_TABS.some((t) => t[0] === state.setTab)) state.setTab = "routers";
  return state.setTab;
}
const setTabsBar = () => `<nav class="set-tabs" role="tablist" aria-label="Settings">${SET_TABS.map(([id, label, icon]) =>
  `<button type="button" role="tab" data-act="set-tab" data-v="${id}" aria-selected="${id === setTabCur()}">${ico(icon)}${label}</button>`).join("")}</nav>`;
function setTabShow() {
  const cur = setTabCur();
  $$("#tab-settings .set-tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.v === cur)));
  $$("#tab-settings .set-pane").forEach((p) => { p.hidden = p.dataset.pane !== cur; });
}

// ---- App Sign-In (Settings) ---------------------------------------------------------------------------
async function loadAuthState() {
  try { state.auth = await api("/api/auth"); } catch (_) { state.auth = null; }
  const f = $("#head-out"), want = !!state.auth?.enabled, box = $(".head-right");
  if (!!f !== want && box) {
    f?.remove();
    if (want) { box.insertAdjacentHTML("beforeend", authOutBtn()); fillIcons(box); $("#head-out").addEventListener("click", signOut); }
  }
  demoMode();
}
/* Sign Out: the header sits outside #content, so its button has its own click handler. Goes to the sign-in page even
   if the request fails (the session may already have ended). */
async function signOut() {
  try { await api("/api/auth/logout", {}); } catch (_) { /* already signed out */ }
  location.replace("/login");
}
/* How many demo turns have run so far (kept across restarts), with when the last one started in its tooltip. */
const demoCount = (st) => {
  const n = +(st?.count || 0);
  const tip = n ? `Last demo started ${new Date(st.last * 1000).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : "No demo has run yet";
  return `<span class="au-count" data-tip="${esc(tip)}"><b>${n.toLocaleString()}</b><span>${n === 1 ? "Demo" : "Demos"} So Far</span></span>`;
};
const authOutBtn = () => (state.auth?.enabled ? `<button class="btn icon head-out" id="head-out" type="button" data-act="auth-out" aria-label="Sign Out" data-tip="Sign Out">${ico("signout")}</button>` : "");

/* Demo accounts: simulated data only (the server never runs a real handler for them). Settings is hidden, and a banner
   says the data is simulated and counts down the visitor's 5 minutes. */
let demoTimer = null;
function demoMode() {
  const me = state.auth?.me, on = me?.role === "demo";
  document.body.classList.toggle("is-demo", on);
  if (!on) { $("#demo-bar")?.remove(); clearInterval(demoTimer); return; }
  if (state.tab === "settings") showTab("overview");
  let left = state.auth.demo?.left ?? 300;
  if (!$("#demo-bar")) {
    $("#content").insertAdjacentHTML("afterbegin", `<div class="demo-bar" id="demo-bar" role="status">
      <span class="demo-ic">${ico("info")}</span>
      <p><b>Live demo with simulated data.</b> Every device, address and number here is made up. Nothing can be changed.</p>
      ${state.auth.demo_count ? `<span class="au-count demo-count" data-tip="Demo turns since RouterDash's demo opened"><b>${(+state.auth.demo_count).toLocaleString()}</b><span>${+state.auth.demo_count === 1 ? "Demo" : "Demos"} So Far</span></span>` : ""}
      <span class="demo-left"><span id="demo-left"></span> left</span></div>`);
    fillIcons($("#demo-bar"));
  }
  const show = () => { const s = Math.max(0, left); $("#demo-left").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  show(); clearInterval(demoTimer);
  demoTimer = setInterval(() => { left -= 1; show(); if (left <= 0) { clearInterval(demoTimer); location.replace("/login"); } }, 1000);
}

const auDate = (t) => (t ? new Date(t * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");
async function loadAuthSettings() {
  const host = $("#auth-settings"); if (!host) return;
  await loadAuthState();
  const a = state.auth;
  if (!a) { host.innerHTML = ""; return; }
  const seen = a.seen ? `<p class="au-seen">${ico(a.seen.home ? "home" : "globe")}This browser reaches RouterDash from <b class="mono">${esc(a.seen.ip)}</b>,
    which counts as ${a.seen.home ? "your home network or VPN" : "<b>the internet</b>"}.</p>` : "";
  if (!a.enabled) {
    host.innerHTML = card("lock", "Sign-In", `
      <div class="au">
        <div class="au-state off"><span class="au-mark">${ico("lock")}</span>
          <div><b>Off</b><span>Anyone who can open RouterDash's address can use it</span></div></div>
        <p class="hint au-lede">Create an Admin account to ask for a username and password in every browser. Passwords are kept
          only as scrypt hashes, sign-ins are signed with HMAC-SHA256, and ${a.max_fails} failed tries in a row lock that
          address for ${a.lock_min} min. Every refused attempt is logged in the console.</p>
        ${seen}
        <div class="row au-acts"><button class="btn primary" type="button" data-act="auth-add">${ico("lock")}Create Admin Account</button></div>
      </div>`, chip("", "off"));
    fillIcons(host); return;
  }
  const me = a.me || {}, d = a.demo || {};
  const rows = (a.users || []).map((u) => {
    const isMe = u.name.toLowerCase() === (me.name || "").toLowerCase();
    return `<tr><td><b>${esc(u.name)}</b>${isMe ? ` <span class="muted">(you)</span>` : ""}</td>
      <td>${u.role === "admin" ? chip("ok", "Admin") : chip("", "Demo")}</td>
      <td>${u.role === "admin" ? (u.totp ? `<span class="au-ok">${ico("check")}On</span>` : `<span class="muted">Off</span>`) : `<span class="muted">Not used</span>`}</td>
      <td class="muted">${esc(auDate(u.since))}</td>
      <td class="au-row-acts"><button class="btn icon small" type="button" data-act="auth-pw" data-v="${esc(u.name)}" aria-label="Change ${esc(u.name)}'s password" data-tip="Change password">${ico("key")}</button>
        ${isMe ? "" : `<button class="btn icon small danger" type="button" data-act="auth-del" data-v="${esc(u.name)}" aria-label="Delete ${esc(u.name)}" data-tip="Delete account">${ico("trash")}</button>`}</td></tr>`;
  }).join("");
  const demoNow = d.active ? `A visitor is exploring the demo: <b>${Math.ceil((d.left || 0) / 60)} min</b> left${d.waiting ? `, <b>${d.waiting}</b> waiting` : ""}.`
    : d.waiting ? `<b>${d.waiting}</b> waiting.` : "Nobody is using the demo right now.";
  const hasDemo = (a.users || []).some((u) => u.role === "demo");
  host.innerHTML = card("lock", "Sign-In", `
    <div class="au">
      <div class="au-state on"><span class="au-mark">${ico("lock")}</span>
        <div><b>On</b><span>Signed in as <b>${esc(me.name || "?")}</b> · every browser needs a username and password</span></div></div>
      ${seen}
      <div class="au-tbl"><table class="au-users"><thead><tr><th>Username</th><th>Role</th><th>Authenticator</th><th>Added</th><th></th></tr></thead>
        <tbody>${rows}</tbody></table></div>
      <div class="row au-acts"><button class="btn primary" type="button" data-act="auth-add">${ico("plus")}Add Account</button>
        ${me.totp ? `<button class="btn" type="button" data-act="auth-totp-off">${ico("x")}Remove My Authenticator</button>`
                  : `<button class="btn" type="button" data-act="auth-totp">${ico("key")}Set Up My Authenticator</button>`}
        <button class="btn" type="button" data-act="auth-out">${ico("signout")}Sign Out</button>
        <button class="btn danger" type="button" data-act="auth-off">${ico("x")}Turn Off Sign-In</button></div>
      <div class="au-sec">
        <div class="au-sec-head"><div><h4>Admin Sign-In From the Internet</h4>
          <p>${a.remote_admin ? "On. Admin accounts can sign in from anywhere, with their password <b>and</b> a code from their authenticator app."
            : "Off. Admin accounts sign in only from your home network or VPN, even with the right password."}</p></div>
          <button class="btn${a.remote_admin ? "" : " primary"}" type="button" data-act="auth-remote" data-v="${a.remote_admin ? "0" : "1"}"${!a.remote_admin && !me.totp ? " disabled" : ""}>${a.remote_admin ? "Turn Off" : "Turn On"}</button></div>
        ${!a.remote_admin && !me.totp ? `<p class="hint">Set up your authenticator first: it's required for every Admin sign-in from outside.</p>` : ""}
      </div>
      <div class="au-sec">
        <div class="au-sec-head"><div><h4>Demo Accounts</h4>
          <p>Demo accounts see a complete dashboard with <b>simulated data only</b>, never your real network, and can't change anything.
            One visitor at a time for ${a.demo_minutes} minutes, first come first served; then that address waits ${a.demo_wait_hours} hours.</p></div>
          ${demoCount(a.demo_stats)}</div>
        <p class="au-demo-now">${hasDemo ? demoNow : "Add an account with the Demo role to share the demo."}</p>
      </div>
      <dl class="au-facts">
        <div><dt>Passwords</dt><dd>Kept only as scrypt hashes. They can't be read back, even by you.</dd></div>
        <div><dt>Sign-ins</dt><dd>Admin sign-ins last ${a.lifetime_days} days per browser. Changing a password signs that account out everywhere.</dd></div>
        <div><dt>Failed tries</dt><dd>${a.max_fails} in a row lock that address for ${a.lock_min} min. Every refused attempt is logged in the console.</dd></div>
      </dl>
    </div>`, chip("ok", "on"));
  fillIcons(host);
}
const auPw = (name, label, ac) => `<label>${label} <input name="${name}" type="password" autocomplete="${ac}" minlength="${name === "current" ? 1 : (state.auth?.min_len || 10)}" maxlength="128" required></label>`;
const auWarn = `<div class="au-warn">${ico("alert")}<div><b>There's no way to recover a password.</b>
    If the only Admin password is forgotten, you're locked out of RouterDash. Keep it in a password manager.</div></div>
  <label class="checkline"><input type="checkbox" name="ack" required> <span>I'll keep it safe. I understand there's no recovery.</span></label>`;
function authDialog(kind, name) {
  const a = state.auth || {}, min = a.min_len || 10, after = async () => { await loadAuthSettings(); };
  const yours = auPw("current", "Your current password", "current-password");
  if (kind === "add" && !a.enabled) formDialog({ title: "Create Admin Account", ok: "Create and Turn On",
    body: `<label>Username <input name="name" autocomplete="username" maxlength="32" pattern="[A-Za-z0-9][A-Za-z0-9._\\-]{1,31}" required></label>
      ${auPw("password", "Password", "new-password")}${auPw("confirm", "Confirm password", "new-password")}
      <p class="hint">At least ${min} characters. Admin accounts sign in only from your home network or VPN unless you allow the internet later.</p>${auWarn}`,
    onSubmit: async (d) => {
      if (d.password !== d.confirm) throw new Error("The two passwords don't match.");
      await api("/api/auth/users", { action: "add", name: d.name, password: d.password, confirm: d.confirm }); await after();
      return "Sign-in is on. Other browsers now need a username and password";
    } });
  else if (kind === "add") formDialog({ title: "Add Account", ok: "Add",
    body: `<label>Username <input name="name" autocomplete="off" maxlength="32" pattern="[A-Za-z0-9][A-Za-z0-9._\\-]{1,31}" required></label>
      <label>Role <select name="role"><option value="demo">Demo: simulated data only, read-only, 5-minute turns</option><option value="admin">Admin: full access</option></select></label>
      ${auPw("password", "Password", "new-password")}${auPw("confirm", "Confirm password", "new-password")}${yours}
      <p class="hint">Letters, digits, dots, dashes or underscores. At least ${min} characters for the password.</p>${auWarn}`,
    onSubmit: async (d) => {
      if (d.password !== d.confirm) throw new Error("The two passwords don't match.");
      await api("/api/auth/users", { action: "add", name: d.name, role: d.role, password: d.password, confirm: d.confirm, current: d.current }); await after();
      return `Account ${d.name} added`;
    } });
  else if (kind === "pw") formDialog({ title: `Change Password for ${name}`, ok: "Change",
    body: `${auPw("password", "New password", "new-password")}${auPw("confirm", "Confirm new password", "new-password")}${yours}
      <p class="hint">At least ${min} characters. ${esc(name)} is signed out everywhere.</p>${auWarn}`,
    onSubmit: async (d) => {
      if (d.password !== d.confirm) throw new Error("The two new passwords don't match.");
      await api("/api/auth/users", { action: "password", name, password: d.password, confirm: d.confirm, current: d.current }); await after();
      return "Password changed";
    } });
  else if (kind === "del") formDialog({ title: `Delete ${name}`, ok: "Delete", danger: true, small: true,
    body: `${yours}<p class="hint">${esc(name)} is signed out at once and can't sign in again.</p>`,
    onSubmit: async (d) => { await api("/api/auth/users", { action: "delete", name, current: d.current }); await after(); return `${name} deleted`; } });
  else if (kind === "remote") {
    const on = name === "1";
    formDialog({ title: on ? "Allow Admin Sign-In From the Internet" : "Admin Sign-In From Home Only", ok: on ? "Turn On" : "Turn Off", small: true,
      body: `${yours}<p class="hint">${on ? "Admin accounts will be able to sign in from anywhere, always with their password and a code from their authenticator app. Admins without an authenticator still can't sign in from outside."
        : "Admin browsers outside your home network or VPN are signed out at once."}</p>`,
      onSubmit: async (d) => { await api("/api/auth/remote", { on, current: d.current }); await after(); return on ? "Admin sign-in from the internet is on" : "Admin sign-in is home-only"; } });
  } else if (kind === "totp-off") formDialog({ title: "Remove My Authenticator", ok: "Remove", danger: true, small: true,
    body: `${yours}<p class="hint">You won't be able to sign in from outside your home network until you set one up again.</p>`,
    onSubmit: async (d) => { await api("/api/auth/totp/off", { current: d.current }); await after(); return "Authenticator removed"; } });
  else if (kind === "totp") formDialog({ title: "Set Up My Authenticator", ok: "Continue", small: true,
    body: `${yours}<p class="hint">Next you'll scan a QR code with an authenticator app such as Microsoft Authenticator, Google Authenticator or 1Password.</p>`,
    onSubmit: async (d) => {
      const t = await api("/api/auth/totp/start", { current: d.current });
      setTimeout(() => totpScan(t), 0);
      return "";
    } });
}
function totpScan(t) {
  formDialog({ title: "Scan With Your Authenticator App", ok: "Confirm",
    body: `<div class="au-qr"><img alt="QR code for your authenticator app" src="data:image/svg+xml;utf8,${encodeURIComponent(t.qr)}">
        <div><p>Scan this code in your authenticator app, then type the 6-digit code it shows.</p>
          <p class="hint">Can't scan? Add an account by hand with this key:</p><p class="mono au-key">${esc(t.secret)}</p></div></div>
      <label>Code from the app <input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" pattern="[0-9 ]{6,7}" required></label>`,
    onSubmit: async (d) => { await api("/api/auth/totp/confirm", { code: d.code }); await loadAuthSettings(); return "Authenticator set up"; } });
}

/* Password generator in each "Change router password" form. Made in the browser (crypto.getRandomValues), shown only;
   Copy & fill copies it and fills New password + Confirm. Always upper + lower + digit + one of the symbols the Jio
   Gateway accepts (it needs one, and refuses spaces, quotes, | and ;); no look-alike characters (O 0 I l 1). */
const PWG = { U: "ABCDEFGHJKLMNPQRSTUVWXYZ", L: "abcdefghijkmnpqrstuvwxyz", D: "23456789", S: "@#$!%*-_+=?" };
function pwGenerate(len) {
  const rnd = (k) => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % k; };
  const pick = (s) => s[rnd(s.length)], all = PWG.U + PWG.L + PWG.D + PWG.S;
  const c = [pick(PWG.U), pick(PWG.L), pick(PWG.D), pick(PWG.S)];
  while (c.length < len) c.push(pick(all));
  for (let i = c.length - 1; i > 0; i--) { const j = rnd(i + 1); [c[i], c[j]] = [c[j], c[i]]; }
  return c.join("");
}
function pwGenPanel(r) {
  return `<div class="pwgen" data-router="${r}">
    <div class="pwg-top">${ico("sparkle")}<span>Password generator</span><span class="pwg-pill" hidden></span></div>
    <div class="pwg-disp">
      <span class="pwg-empty">Create a strong password for this router</span>
      <span class="pwg-pw" hidden></span>
      <button type="button" class="btn small pwg-go">${ico("wand")}Generate</button>
      <button type="button" class="pwg-ib pwg-new" data-tip="New password" aria-label="New password" hidden>${ico("refresh")}</button>
      <button type="button" class="pwg-ib pwg-fill" data-tip="Copy &amp; fill both boxes" aria-label="Copy and fill both boxes" hidden>${ico("clip")}</button>
    </div>
    <div class="pwg-len"><span>Length</span><input type="range" class="pwg-range" min="12" max="32" step="1" value="16" aria-label="Password length"><span class="pwg-badge">16</span></div>
    <div class="pwg-meter"><i></i><i></i><i></i><i></i></div>
    <p class="pwg-note">Upper and lower case, digits and symbols · no look-alike characters</p>
  </div>`;
}
function wirePwGen(root) {
  $$(".pwgen", root).forEach((g) => {
    const form = g.closest("form"), range = $(".pwg-range", g), q = (c) => $(c, g);
    let cur = "";
    const n = () => Number(range.value);
    const slider = () => { range.style.setProperty("--p", `${((n() - 12) / 20) * 100}%`); q(".pwg-badge").textContent = n(); };
    const paint = (p) => [...p].map((ch) => PWG.D.includes(ch) ? `<span class="d">${ch}</span>` : PWG.S.includes(ch) ? `<span class="s">${esc(ch)}</span>` : ch).join("");
    const strength = () => {
      const s = n() >= 16 ? 4 : 3;
      $$(".pwg-meter i", g).forEach((x, i) => x.classList.toggle("on", !!cur && i < s));
      const pill = q(".pwg-pill"); pill.hidden = !cur; pill.textContent = n() >= 20 ? "Very strong" : n() >= 16 ? "Strong" : "Good";
    };
    const note = (text, done = false) => { const p = q(".pwg-note"); p.textContent = text; p.classList.toggle("done", done); };
    const fillBtn = q(".pwg-fill");
    const resetFill = () => { fillBtn.classList.remove("done"); fillBtn.dataset.tip = "Copy & fill both boxes"; fillBtn.innerHTML = ico("clip"); };
    const run = () => {
      cur = pwGenerate(n());
      q(".pwg-pw").innerHTML = paint(cur);
      q(".pwg-empty").hidden = q(".pwg-go").hidden = true;
      q(".pwg-pw").hidden = q(".pwg-new").hidden = fillBtn.hidden = false;
      resetFill(); strength(); note(`${n()} characters · upper and lower case, digits and symbols`);
    };
    range.addEventListener("input", () => { slider(); if (cur) run(); else strength(); });
    q(".pwg-go").addEventListener("click", run);
    q(".pwg-new").addEventListener("click", run);
    fillBtn.addEventListener("click", async () => {
      const boxes = [form.elements.new, form.elements.confirm];
      boxes.forEach((x) => { x.value = cur; x.classList.remove("pwg-flash"); void x.offsetWidth; x.classList.add("pwg-flash"); });
      let copied = true;
      try { await navigator.clipboard.writeText(cur); } catch (_) { copied = false; }
      fillBtn.classList.add("done"); fillBtn.innerHTML = ico("check");
      fillBtn.dataset.tip = copied ? "Copied & filled" : "Filled - copy was blocked";
      note(copied ? "Copied and filled in both boxes - keep it somewhere safe" : "Filled in both boxes - select the password above to copy it", copied);
    });
    slider(); strength();
  });
}

// ---- actions (one delegated handler for every button) ----------------------------------------------
$("#content").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]"); if (!b || b.tagName === "SELECT") return;
  const a = b.dataset.act, s = state.summary;
  const run = (fn) => busy(b, fn);
  if (a.startsWith("st-") && await storageAction(b)) return;
  if ((a.startsWith("dv-") || a === "app-open") && await deviceAction(b)) return;
  if (a.startsWith("iso-") && await isolationAction(b)) return;
  if (a.startsWith("pc-") && await parentalAction(b)) return;
  switch (a) {
    case "fix": if (await confirmBox("Allow WireGuard in", "Add an inbound IPv6 allow rule for the WireGuard port on the Jio Gateway?", "Add rule")) run(async () => { await api(`/api/fix/${b.dataset.fix}`, {}); toast("Rule added"); await loadSummary(true); }); break;
    case "period": loadTraffic(b.dataset.period); break;
    case "live-rate": run(async () => { const r = await api("/api/live/rate", { rate: Number(b.dataset.s) }); live.rate = r.rate;
      renderTraffic(); live.lastPoll = 0; toast(`Capturing every ${r.rate} s`); }); break;
    case "metrics-hours": try { localStorage.setItem("rd-metrics-hours", b.dataset.h); } catch (_) { /* this visit only */ }
      { const el = $("#metrics-card"); if (el) el.innerHTML = metricsCard(); } loadMetrics(true); break;
    case "live-window": try { localStorage.setItem("rd-live-window", b.dataset.m); } catch (_) { /* this visit only */ }
      renderTraffic(); live.lastPoll = 0; break;
    case "tview": state.traffic.view = b.dataset.view; renderTraffic();
      if (b.dataset.view === "apps" && (!state.traffic.apps || Date.now() - state.traffic.appsT > 60000)) loadTrafficApps(); break;
    case "fwtab": state.fwTab = b.dataset.fw; renderFirewall(); break;
    case "fw-reload": run(reloadFirewall); break;
    case "rule-toggle": { const on = b.dataset.on === "true"; run(async () => { const r = await api(`/api/jio/rules/${state.fwTab}/${encodeURIComponent(b.dataset.id)}/${on ? "disable" : "enable"}`, { label: b.dataset.label }); toast(on ? "Rule disabled" : "Rule enabled"); await reloadFirewall(r); }); break; }
    case "rule-del": if (await confirmBox("Delete firewall rule", `Delete "${b.dataset.label}" from the Jio Gateway?`, "Delete", true)) run(async () => { const r = await api(`/api/jio/rules/${state.fwTab}/${encodeURIComponent(b.dataset.id)}/delete`, { label: b.dataset.label }); toast("Rule deleted"); await reloadFirewall(r); }); break;
    case "svc-del": if (await confirmBox("Delete custom service", `Delete service "${b.dataset.name}"?${Number(b.dataset.used) ? ` ${b.dataset.used} rule(s) still use it.` : ""}`, "Delete", true)) run(async () => { const r = await api(`/api/jio/services/${encodeURIComponent(b.dataset.id)}/delete`, { label: b.dataset.name }); toast("Service deleted"); await reloadFirewall(r); }); break;
    case "rule-new": formDialog({ title: `New ${state.fwTab === "ipv6" ? "IPv6" : "IPv4"} rule`, body: ruleForm(state.fwTab), ok: "Add rule",
      onSubmit: async (d) => { const r = await api("/api/jio/rules", d); await reloadFirewall(r); return "Rule added"; } }); break;
    case "rule-edit": { const fam = state.fwTab; const r = (fam === "ipv6" ? s.jio.ipv6_rules : s.jio.ipv4_rules).find((x) => x.id === b.dataset.id);
      if (!r) break;
      formDialog({ title: `Edit ${fam === "ipv6" ? "IPv6" : "IPv4"} rule`, body: ruleForm(fam, r), ok: "Save changes",
        onSubmit: async (d) => { const x = await api(`/api/jio/rules/${fam}/${encodeURIComponent(r.id)}/edit`, d); await reloadFirewall(x); return "Rule updated"; } }); break; }
    case "svc-new": formDialog({ title: "New custom service", body: serviceForm(), ok: "Add service",
      onSubmit: async (d) => { const r = await api("/api/jio/services", d); await reloadFirewall(r); return "Service added"; } }); break;
    case "sec-reload": loadSecurity(true); break;
    case "sec-ack": {
      const on = b.dataset.on === "1";
      run(async () => { state.security = await api("/api/security/ack", { key: b.dataset.key, on }); renderSecurity(); renderNav();
        toast(on ? "Acknowledged - it comes back if it changes" : "Flagged again"); });
      break;
    }
    case "sec-ok-toggle": { const a = b.dataset.area; state.secOkOpen[a] = b.getAttribute("aria-expanded") !== "true"; renderSecurity(); break; }
    case "backup-now": run(async () => { const r = await api("/api/backup/tplink", {}); state.backups = r.backups; renderBackups(); toast("Backup saved"); }); break;
    case "diag-tool": { const d = diagReadForm(b.dataset.r); d.tool = b.dataset.tool; d.out = ""; renderDiag(); break; }
    case "diag-pick": { const i = $(`#diag-${b.dataset.r}-target`); if (i) { i.value = b.dataset.v; diagState(b.dataset.r).target = b.dataset.v; } break; }
    case "diag-run": diagRun(b.dataset.r); break;
    case "diag-stop": diagState(b.dataset.r).running = false; break;
    case "wd-toggle": run(async () => { state.wd = { ...state.wd, ...(await api("/api/wg/watchdog", { enabled: !state.wd.enabled })) }; drawWatchdog();
      toast(state.wd.enabled ? `Watchdog on - first restart in ${state.wd.hours} h` : "Watchdog off"); }); break;
    case "wd-hours": run(async () => { state.wd = { ...state.wd, ...(await api("/api/wg/watchdog", { hours: Number(b.dataset.h) })) }; drawWatchdog(); }); break;
    case "wd-restart": {
      const go = async (force) => {
        state.wd = { ...state.wd, busy: true, step: "Restarting the WireGuard server" }; drawWatchdog();
        const poll = setInterval(async () => {          // live progress while the restart runs
          try { const s = await api("/api/wg/watchdog"); if (s.busy && state.wd.busy) { state.wd = { ...state.wd, step: s.step }; drawWatchdog(); } } catch (_) { /* next tick */ }
        }, 2000);
        try { state.wd = { ...(await api("/api/wg/watchdog/restart", { force })), openFirst: true };
          toast(state.wd.entry?.ok ? "WireGuard restarted and confirmed working" : "Restarted - one step needs a look (see the watchdog log)", !state.wd.entry?.ok); }
        catch (e) {
          clearInterval(poll);
          if (/connected/.test(e.message) && !force) { state.wd.busy = false; drawWatchdog();
            if (await confirmBox("Restart WireGuard server", "A device is connected right now. Restarting drops its tunnel for a few seconds; the WireGuard app reconnects by itself.", "Restart anyway", true)) return go(true);
            return; }
          state.wd.busy = false; toast(e.message, true);
        }
        clearInterval(poll);
        drawWatchdog(); loadRemote();      // the restart already ran the remote-access check: show its result
      };
      if (await confirmBox("Restart WireGuard server", "Switch the WireGuard server off and on now? It takes a few seconds and changes no settings.", "Restart")) go(false);
      break;
    }
    case "ag-server": { const a = agState(); if (a.server === b.dataset.v) break;
      a.server = b.dataset.v; a.open = null; a.items = null; agSegPressed(); b.blur();
      $("#ag-tiles")?.classList.add("stale"); drawAgRows(); loadAgOverview(); agPoll(true); break; }
    case "ag-every": agSave("rd-ag-every", b.dataset.v); renderDnsShell(); agPoll(true); break;
    case "ov-tr": { try { localStorage.setItem("rd-ov-traffic", b.dataset.v); } catch (_) { /* this session only */ }
      const t = $("#live-traffic"); if (t) { t.outerHTML = trafficTile(state.summary?.tplink?.traffic || {}); trBars(); } break; }
    case "ag-topmode": { const a = agState(); a.topMode = b.dataset.v; if (a.overview?.stats) agTops(a.overview.stats); fillIcons($("#ag-tops")); break; }
    case "ag-pick": { const a = agState(), inp = $("#ag-search"); if (!inp) break;
      a.search = inp.value = b.dataset.v; a.open = null; a.items = null;
      const clear = $("#ag-clear"); if (clear) clear.hidden = false;
      agPoll(true); inp.closest(".card")?.scrollIntoView({ behavior: "smooth", block: "start" }); break; }
    case "ag-pause": { const a = agState(); a.paused = !a.paused; if (a.paused) agStreamClose(); renderDnsShell(); if (!a.paused) agPoll(true); break; }
    case "ag-prot": agProtect(b); break;
    case "ag-retry": agRetry(b); break;
    case "ag-clear": { const a = agState(); a.status = "all"; a.reason = "all"; a.search = ""; a.open = null; a.items = null;
      $("#ag-status").value = "all"; $("#ag-reason").value = "all"; $("#ag-search").value = ""; agPoll(true); break; }
    case "ag-row": { const a = agState(); a.open = a.open === b.dataset.k ? null : b.dataset.k; drawAgRows(); break; }
    case "ag-settings": showTab("settings"); break;
    case "ag-edit": run(async () => { const s = (await api("/api/adguard/servers")).servers.find((x) => x.id === b.dataset.id); if (s) agDialog(s); }); break;
    case "ag-add": agDialog(); break;
    case "ag-cancel": state.agEdit = null; loadAgSettings(); break;
    case "ag-del": if (await confirmBox("Remove AdGuard Home server", `Remove ${b.dataset.name} from RouterDash? Nothing changes on the server itself.`, "Remove", true))
      run(async () => { await api("/api/adguard/servers/delete", { id: b.dataset.id }); state.ag = null; toast("Removed"); loadAgSettings(); }); break;
    case "ag-test": { const f = b.closest("form"); run(async () => { const r = await api("/api/adguard/test", Object.fromEntries(new FormData(f)));
      toast(`Connected · AdGuard Home v${String(r.status.version || "").replace(/^v/, "")} · protection ${r.status.protection ? "on" : "off"}`); }); break; }
    case "act-filter": state.activityFilter = b.dataset.f; state.actPage = 1; renderActivity(); break;
    case "tl-page": state.actPage = Number(b.dataset.p); renderActivity(); $("#tab-activity .timeline")?.closest(".card")?.scrollIntoView({ block: "nearest" }); break;
    case "dev-page": state.devPage = Number(b.dataset.p); renderActivity(); $("#tab-activity .act-two > .card:last-child")?.scrollIntoView({ block: "nearest" }); break;
    case "act-notify": try { await Notification.requestPermission(); } catch (_) {} renderActivity(); break;
    case "act-trust": run(async () => { const r = await api("/api/activity/ack", { mac: b.dataset.mac, trust: true }); state.alertCount = r.alerts.length; await loadActivity(); toast(b.dataset.mac ? "Device trusted" : "All marked as known"); }); break;
    case "act-block": { const jio = b.dataset.router === "jio";
      if (await confirmBox("Block device", jio ? `${b.dataset.name} will be blocked by the Jio Gateway's Client Access Control until you allow it again (Jio Gateway page).`
        : `${b.dataset.name} will stay on Wi-Fi but lose internet access until you unblock it (TP-Link Router page).`, "Block", true))
      run(async () => { if (jio) await api("/api/jio/access/block", { mac: b.dataset.mac, blocked: true });
        else await api("/api/tplink/clients/block", { mac: b.dataset.mac, name: b.dataset.name, ip: b.dataset.ip, blocked: true });
        await api("/api/activity/ack", { mac: b.dataset.mac }); await loadActivity(); toast("Blocked"); }); break; }
    case "sec-pw": { const r = b.dataset.router;             // Settings > Routers, at that router's Change Password form
      state.setTab = "routers"; showTab("settings");
      for (let i = 0; i < 40; i++) {
        const f = $(`#tab-settings form[data-form="password"][data-router="${r}"]`);
        if (f && f.offsetParent) { f.scrollIntoView({ block: "center", behavior: "smooth" }); f.classList.add("pw-flash"); setTimeout(() => f.classList.remove("pw-flash"), 2400);
          f.querySelector('input[name="new"]')?.focus({ preventScroll: true }); break; }
        await new Promise((res) => setTimeout(res, 150));
      }
      break; }
    case "sec-go": { const [tab, view] = b.dataset.tab.split(":"); if (view) state.lanView = view; showTab(tab); break; }
    case "sec-fix": if (await confirmBox(`${b.dataset.label}: ${b.dataset.title}`, b.dataset.confirm, b.dataset.label))
      run(async () => { await api(b.dataset.fix.startsWith("jio-") ? "/api/security/fix-jio" : "/api/security/fix", { fix: b.dataset.fix });
        toast("Done - checking again"); await loadSecurity(true); }); break;
    case "route-tab": state.routeTab = b.dataset.tab; lanOpen(); break;
    case "lan-view": state.lanView = b.dataset.view; lanOpen(); break;
    case "wx-help": state.wxHelp = state.wxHelp === b.dataset.k ? null : b.dataset.k; drawWx(); break;
    case "wx-sw": { const k = b.dataset.k; state.wxEdit = state.wxEdit || {}; state.wxEdit[k] = !wxVal(k); drawWx(); break; }
    case "wx-reset": state.wxEdit = {}; drawWx(); break;
    case "wx-reload": state.wx = null; drawWx(); loadWifiExtra(); break;
    case "wx-save": saveWx(b); break;
    case "fwd-reload": loadLanView(); break;
    case "res-reload": loadTpReservations(); break;
    case "jres-new": jioResForm(); break;
    case "jres-edit": jioResForm((state.jioRes?.reservations || []).find((x) => x.id === b.dataset.id)); break;
    case "jres-keep": if (await confirmBox("Keep this address", `${b.dataset.name || b.dataset.mac} will always get ${b.dataset.ip} from the Jio Gateway.`, "Keep"))
      run(async () => { state.jioRes = await api("/api/jio/reservations", { mac: b.dataset.mac, ip: b.dataset.ip, name: (b.dataset.name || "Device").slice(0, 32), id: "-1" });
        renderAddresses(); if (state.tab === "jio") renderJioClients(); toast("Fixed address added"); }); break;
    case "jres-del": if (await confirmBox("Remove fixed address", `${b.dataset.label}: the device keeps its address until its lease ends, then may get another one.`, "Remove", true))
      run(async () => { state.jioRes = await api("/api/jio/reservations/delete", { id: b.dataset.id }); renderAddresses(); toast("Fixed address removed"); }); break;
    case "jio-block": if (await confirmBox("Block device", `${b.dataset.name} will be blocked by the Jio Gateway's Client Access Control until you allow it again.`, "Block", true))
      run(async () => { await api("/api/jio/access/block", { mac: b.dataset.mac, blocked: true }); await loadJioClients(); toast("Blocked"); }); break;
    case "jio-allow": run(async () => { await api("/api/jio/access/block", { mac: b.dataset.mac, blocked: false }); await loadJioClients(); toast("Allowed again"); }); break;
    case "res-keep": if (await confirmBox("Keep this address", `${b.dataset.name || b.dataset.mac} will always get ${b.dataset.ip} from the TP-Link Router.`, "Keep"))
      run(async () => { state.tpRes = await api("/api/tplink/reservations", { mac: b.dataset.mac, ip: b.dataset.ip, name: b.dataset.name }); renderAddresses(); toast("Fixed address added"); }); break;
    case "res-del": if (await confirmBox("Remove fixed address", `${b.dataset.label}: the device keeps its address until its lease ends, then may get another one.`, "Remove", true))
      run(async () => { state.tpRes = await api("/api/tplink/reservations/delete", { mac: b.dataset.mac, name: b.dataset.label }); renderAddresses(); toast("Fixed address removed"); }); break;
    case "res-new": formDialog({ title: "New fixed address · TP-Link Router", ok: "Add", body: `
      <label>Device MAC <input name="mac" required list="res-macs" placeholder="AA:BB:CC:11:22:33" autocomplete="off"></label>
      <datalist id="res-macs">${(state.summary?.tplink?.clients || []).map((c) => `<option value="${esc(String(c.mac).toUpperCase().replace(/-/g, ":"))}">${esc(c.name || "")}</option>`).join("")}</datalist>
      <div class="two"><label>Address <input name="ip" required placeholder="192.168.0.x"></label><label>Name <input name="name" maxlength="32" placeholder="e.g. NAS"></label></div>
      <p class="hint">Any free address on 192.168.0.x. The device moves to it at its next DHCP renewal.</p>`,
      onSubmit: async (d) => { state.tpRes = await api("/api/tplink/reservations", d); renderAddresses(); return "Fixed address added"; } }); break;
    case "fwd-new": if (state.routeTab === "jio") newJioForward(); else newTpForward(); break;
    case "fwd-del": if (await confirmBox("Delete port forward", `Delete "${b.dataset.label}" on the ${state.routeTab === "jio" ? "Jio Gateway" : "TP-Link Router"}?`, "Delete", true))
      run(async () => { const jio = state.routeTab === "jio";
        const r = await api(jio ? `/api/jio/forwards/${encodeURIComponent(b.dataset.id)}/delete` : `/api/tplink/forwards/${b.dataset.id}/delete`, { name: b.dataset.name, label: b.dataset.label });
        if (jio) { state.jioFwd = r; renderJioForwards(); } else { state.tpFwd = r; renderTpForwards(); }
        toast("Port forward deleted"); }); break;
    case "fwd-toggle": { const on = b.dataset.on === "true";
      run(async () => { state.tpFwd = await api(`/api/tplink/forwards/${b.dataset.id}/${on ? "disable" : "enable"}`, { name: b.dataset.name });
        renderTpForwards(); toast(on ? "Port forward off" : "Port forward on"); }); break; }
    case "jio-routing-reload": loadJioRouting(); break;
    case "jio-route-new": formDialog({ title: "New static route · Jio Gateway", body: jioRouteForm(), ok: "Add route",
      onSubmit: async (d) => { const r = await api("/api/jio/routes", { ...d, active: d.active === "on", metric: Number(d.metric || 2) });
        state.jioRouting = r.routing; renderJioRouting(); return "Route added on the Jio Gateway"; } }); break;
    case "jio-route-edit": { const v = state.jioRouting?.static4?.find((x) => x.id === b.dataset.id); if (!v) break;
      formDialog({ title: `Edit static route · ${v.name}`, body: jioRouteForm(v), ok: "Save route",
        onSubmit: async (d) => { const r = await api(`/api/jio/routes/${encodeURIComponent(v.id)}`, { ...d, active: d.active === "on", metric: Number(d.metric || 2) });
          state.jioRouting = r.routing; renderJioRouting(); return d.active === "on" ? `${d.name} saved · active` : `${d.name} saved · inactive`; } }); break; }
    case "jio-route-del": if (await confirmBox("Delete static route", `Delete route "${b.dataset.label}" on the Jio Gateway?`, "Delete", true))
      run(async () => { const r = await api(`/api/jio/routes/${encodeURIComponent(b.dataset.id)}/delete`, { label: b.dataset.label });
        state.jioRouting = r.routing; renderJioRouting(); toast("Route deleted"); }); break;
    case "route-new": formDialog({ title: "New static route", body: routeForm(), ok: "Add route",
      onSubmit: async (d) => { await api("/api/tplink/routes", d); renderRouting(await api("/api/tplink/routes")); return "Route added"; } }); break;
    // ---- VPN Merge
    case "vpn-reload": run(async () => { await loadVpn(); await loadVw(); }); break;
    case "vw-toggle": { const on = b.dataset.on !== "true";
      run(async () => { state.vw = await api(`/api/vpn/watchdog/tunnel/${encodeURIComponent(b.dataset.key)}`, { enabled: on }); drawVw();
        toast(on ? `${b.dataset.label}: watchdog on` : `${b.dataset.label}: watchdog off`); }); break; }
    case "vpn-follow": { const on = b.dataset.on !== "true";
      run(async () => { state.vw = await api("/api/vpn/follow", { enabled: on }); drawVw();
        toast(on ? "Follow by Name is on: devices back with a new private address rejoin their tunnel" : "Follow by Name is off"); }); break; }
    case "vf-help": state.vfHelp = !state.vfHelp; drawVf(); break;
    case "vw-reset": run(async () => { state.vw = await api(`/api/vpn/watchdog/reset/${encodeURIComponent(b.dataset.key)}`, {}); drawVw(); toast(`${b.dataset.label}: the watchdog acts on it again`); }); break;
    case "vw-keepalive":
      if (!(await confirmBox(`Keepalive for ${b.dataset.label}`, "Sets Persistent Keepalive to 25 s in this WireGuard profile, so the router sends a tiny packet every 25 s and the tunnel doesn't go stale. Saving the profile makes the router reconnect the tunnel once (a few seconds without VPN for its devices).", "Set 25 s"))) break;
      run(async () => { state.vw = await api(`/api/vpn/watchdog/keepalive/${encodeURIComponent(b.dataset.key)}`, {}); drawVw(); toast(`${b.dataset.label}: keepalive 25 s`); }); break;
    case "vpn-enable": { const on = b.dataset.on === "true";
      if (await confirmBox(on ? "Turn VPN Merge off" : "Turn VPN Merge on", on ? "Devices that use a VPN will go back to the normal internet connection." : "Devices assigned below will start going out through their VPN.", on ? "Turn off" : "Turn on", on))
        run(async () => { state.vpn = (await api("/api/vpn/enable", { on: !on })).vpn; renderVpn(); toast(`VPN Merge ${on ? "off" : "on"}`); }); break; }
    case "vpn-prof-toggle": { const on = b.dataset.on === "true";
      run(async () => { state.vpn = (await api(`/api/vpn/profiles/${encodeURIComponent(b.dataset.key)}/${on ? "disable" : "enable"}`, { label: b.dataset.label })).vpn; renderVpn(); toast(`${b.dataset.label} ${on ? "disconnected" : "connecting…"}`); }); break; }
    case "vpn-prof-del": if (await confirmBox("Delete VPN profile", `Delete "${b.dataset.label}"? Devices that use it will need another profile.`, "Delete", true))
      run(async () => { state.vpn = (await api(`/api/vpn/profiles/${encodeURIComponent(b.dataset.key)}/delete`, { label: b.dataset.label })).vpn; renderVpn(); toast("Profile deleted"); }); break;
    case "vpn-prof-new": state.vpnEditing = null;
      formDialog({ title: "New VPN Profile", body: vpnProfileForm(null), ok: "Create profile",
        onSubmit: async (d) => { state.vpn = (await api("/api/vpn/profiles", await vpnProfilePayload(d))).vpn; renderVpn(); return "Profile created"; } }); break;
    case "vpn-prof-edit": { const p = state.vpn.profiles.find((x) => x.key === b.dataset.key); if (!p) break; state.vpnEditing = p;
      formDialog({ title: `Edit ${p.name}`, body: vpnProfileForm(p), ok: "Save changes",
        onSubmit: async (d) => { state.vpn = (await api(`/api/vpn/profiles/${encodeURIComponent(p.key)}`, await vpnProfilePayload(d))).vpn; renderVpn(); return "Profile saved"; } }); break; }
    case "vpn-mode-change": { const v = state.vpn, cur = v.mode === "all" ? "all" : "custom";
      if (!v.profiles.length && cur !== "all") {           // the router asks for a VPN server first
        if (await confirmBox("Change Mode", "Add a VPN server in Server List first.", "Add server")) b.closest("#tab-vpn")?.querySelector('[data-act="vpn-prof-new"]')?.click();
        break; }
      const radio = (val, label, detail) => `<label class="checkline vpradio"><input type="radio" name="mode" value="${val}"${cur === val ? " checked" : ""}>
        <span><strong>${label}</strong><span class="muted small">${detail}</span></span></label>`;
      formDialog({ title: "Change Mode", ok: "Change",
        body: `<div class="vpmodes" role="radiogroup" aria-label="Mode">${radio("all", "All Clients Mode", "In this mode, all clients will be connected to the selected VPN server.")}
          ${radio("custom", "Custom Mode", "In this mode, you can assign different VPN servers to your clients individually.")}</div>
          <label id="vpm-server" hidden>Connected Server <select name="server_key"><option value="">- Please Select -</option>${v.profiles.map((p) => `<option value="${esc(p.key)}">${esc(p.name)}${p.status === "connected" ? "" : " (not connected)"}</option>`).join("")}</select></label>
          <p class="hint" id="vpm-note" hidden><strong>Note:</strong> Enabling All Clients Mode will stop the router from working as a VPN Server.</p>`,
        onSubmit: async (d) => {
          if (d.mode === cur) throw new Error("Nothing to change.");
          if (d.mode === "all") {
            const p = v.profiles.find((x) => x.key === d.server_key);
            if (!p) throw new Error("Select the server all clients should connect to.");
            state.vpn = (await api("/api/vpn/mode", { mode: "all", server_key: p.key, label: p.name })).vpn; state.vpnT = Date.now(); renderVpn(); return `All Clients Mode · ${p.name}`;
          }
          state.vpn = (await api("/api/vpn/mode", { mode: "custom" })).vpn; state.vpnT = Date.now(); renderVpn(); return "Custom Mode";
        } });
      const f = $("#formdlg-form"), sync = () => {
        const m = f.querySelector('input[name="mode"]:checked')?.value, toAll = m === "all" && cur !== "all";
        $("#vpm-server").hidden = !toAll; f.querySelector('[name="server_key"]').required = toAll;
        $("#vpm-note").hidden = m !== "all";
        $("#formdlg-ok").disabled = m === cur;               // like the router: CHANGE only when the mode changes
      };
      f.onchange = sync; sync(); break; }
    case "vpn-assign-toggle": { const on = b.dataset.on === "true";
      run(async () => { state.vpn = (await api(`/api/vpn/assign/${encodeURIComponent(b.dataset.mac)}/update`, { enabled: !on, label: b.dataset.label })).vpn; renderVpn(); toast(`${b.dataset.label}: VPN ${on ? "off" : "on"}`); }); break; }
    case "vpn-unassign": if (await confirmBox("Remove from VPN Merge", `${b.dataset.label} will use the normal internet connection.`, "Remove", true))
      run(async () => { state.vpn = (await api(`/api/vpn/assign/${encodeURIComponent(b.dataset.mac)}/delete`, { label: b.dataset.label })).vpn; renderVpn(); toast("Removed"); }); break;
    case "vpn-assign-new": { const v = state.vpn, taken = new Set(v.assigned.map((a) => a.mac));
      const cands = v.candidates.filter((c) => !taken.has(c.mac));
      formDialog({ title: "Add Devices to VPN Merge", ok: "Add devices",
        body: `<label>VPN profile <select name="server_key">${v.profiles.map((p) => `<option value="${esc(p.key)}">${esc(p.name)}${p.enabled ? "" : " (off)"}</option>`).join("")}</select></label>
          <div class="devpick">${cands.map((c, i) => `<label class="checkline"><input type="checkbox" name="dev${i}" value="${i}"> <span><strong>${esc(c.name || c.mac)}</strong>
            <span class="muted small">${esc([c.type, c.ip, c.mac].filter(Boolean).join(" · "))}${c.online ? "" : " · offline"}</span></span></label>`).join("") || `<div class="empty">Every device is already listed</div>`}</div>`,
        onSubmit: async (d) => { const picked = Object.keys(d).filter((k) => k.startsWith("dev")).map((k) => cands[Number(d[k])]);
          if (!picked.length) throw new Error("Tick at least one device.");
          const p = v.profiles.find((x) => x.key === d.server_key);
          state.vpn = (await api("/api/vpn/assign", { devices: picked, server_key: d.server_key, label: p?.name })).vpn; renderVpn(); return `${picked.length} device(s) added`; } }); break; }
    // ---- TP-Link Router clients
    case "client-rename": formDialog({ title: "Rename Device", ok: "Rename",
      body: `<label>Name <input name="name" required maxlength="32" pattern="[A-Za-z0-9_\\-]+" value="${esc(b.dataset.name)}"></label>
        <p class="hint">Letters, digits, - and _ only (the TP-Link Router's rule). Shown everywhere this device appears.</p>`,
      onSubmit: async (d) => { await api("/api/tplink/clients/rename", { mac: b.dataset.mac, name: d.name, old: b.dataset.name }); applyRename(b.dataset.mac, d.name); return `Renamed to ${d.name}`; } }); break;
    case "client-block": if (await confirmBox("Block device", `${b.dataset.name || b.dataset.mac} will stay on Wi-Fi but lose internet access until you unblock it.`, "Block", true))
      run(async () => { const r = await api("/api/tplink/clients/block", { mac: b.dataset.mac, name: b.dataset.name, ip: b.dataset.ip, blocked: true }); state.access = r.access; loadBlocked(); toast(`${b.dataset.name} blocked`); }); break;
    case "client-unblock": run(async () => { const r = await api("/api/tplink/clients/block", { mac: b.dataset.mac, name: b.dataset.name, blocked: false }); state.access = r.access; loadBlocked(); toast(`${b.dataset.name} unblocked`); }); break;
    case "routes-reload": run(async () => renderRouting(await api("/api/tplink/routes"))); break;
    case "route-del": if (await confirmBox("Delete static route", `Delete route "${b.dataset.label}"?`, "Delete", true)) run(async () => { await api(`/api/tplink/routes/${b.dataset.index}/delete`, { label: b.dataset.label }); toast("Route deleted"); renderRouting(await api("/api/tplink/routes")); }); break;
    case "wg-reload": run(loadWg); break;
    case "remote-run": loadRemote(true); break;
    case "remote-fix": {
      const fix = b.dataset.fix;
      if (fix.startsWith("qr:")) {   // device config: show its QR (records it as issued)
        run(async () => { showConf(await api(`/api/wg/peers/${encodeURIComponent(fix.slice(3))}/config`, { endpoint: "" })); toast("Scan this QR in the WireGuard app (replace the old tunnel)"); await loadRemote(true); });
        break;
      }
      const labels = { "wg-start": "Turn on the WireGuard server", "wg-restart": "Restart the WireGuard server", "jio-wireguard-rule": "Allow WireGuard through the Jio Gateway" };
      // re-check first: the list on screen can be minutes old, and the problem may have gone (or changed) since
      let still = true;
      await run(async () => { state.remote = await api("/api/remote/check?fresh=1"); drawRemote(); renderNav();
        still = (state.remote.checks || []).some((c) => c.fix === fix && c.level !== "ok"); });
      if (!still) { toast("Checked again: this is fine now - nothing to fix"); break; }
      if (await confirmBox(labels[fix] || "Apply fix", fix === "wg-restart" ? "Connected devices drop for a few seconds and reconnect by themselves."
          : fix === "jio-wireguard-rule" ? "RouterDash reads the gateway's rules again first. If an old WireGuard rule is there (disabled, or for an earlier address), it adds a new rule, then deletes the old one, and tells you which. Then it re-checks."
          : "RouterDash will make this change and re-check.", "Fix it"))
        run(async () => { const r = await api(`/api/remote/fix/${encodeURIComponent(fix)}`, {}); state.remote = r.check; drawRemote(); renderNav(); toast(r.message); await loadWg(); });
      break; }
    case "tp-wifi-toggle": toggleTpWifi(b.dataset.id, b); break;
    case "tp-wifi-guest-all": toggleTpWifiGuestAll(b); break;
    case "tp-wifi-reload": loadTpWifi(); break;
    case "wg-server-toggle": { const on = b.dataset.on === "true";
      if (!on && !state.wg?.server?.peers?.length) { toast("Create a device first - the server needs at least one device.", true); break; }
      if (await confirmBox(on ? "Turn off the WireGuard server" : "Turn on the WireGuard server",
        on ? "Remote access to your home network stops for every device until you turn it back on." : "Devices with a WireGuard config can connect to your home network again.", on ? "Turn off" : "Turn on", on))
        run(async () => { await api("/api/wg/server", { enable: !on }); toast(`WireGuard server ${on ? "off" : "on"}`); await loadWg(); });
      break; }
    case "jio-details-reload": run(() => loadJioDetails(true)); break;
    case "jio-clients-reload": loadJioClients(); break;
    case "internet-reload": loadInternet(); break;
    case "internet-ipv4": { const v = state.internet.ipv4, m = v.manual_dns;
      formDialog({ title: "IPv4 Internet Settings", ok: "Save",
        body: `<label>DNS <select name="dns_mode">${opts(DNS_MODE, v.dns_mode)}</select></label>
          <div class="two"><label>Primary DNS <input name="dns1" value="${esc(m[0] || "")}" placeholder="e.g. 192.168.29.1"></label><label>Secondary DNS <input name="dns2" value="${esc(m[1] || "")}" placeholder="optional"></label></div>
          <div class="two"><label>MTU <input name="mtu" value="${esc(v.mtu)}" inputmode="numeric"></label><label>Host name <input name="hostname" value="${esc(v.hostname)}"></label></div>
          <p class="hint">Automatic uses the DNS the Jio Gateway hands out${v.auto_dns.length ? ` (${esc(v.auto_dns.join(", "))})` : ""}. These are the servers the router itself uses; your devices use Secure DNS. Saving makes the router reconnect its internet for a few seconds.</p>`,
        onSubmit: (d) => internetSave("/api/tplink/internet/ipv4", { dns_mode: d.dns_mode, dns: [d.dns1.trim(), d.dns2.trim()], mtu: d.mtu.trim(), hostname: d.hostname.trim() }) }); break; }
    case "internet-ipv6": { const v = state.internet.ipv6, m = v.manual_dns;
      formDialog({ title: "IPv6 Settings", ok: "Save",
        body: `<label>Address mode <select name="ip_mode">${opts(V6_MODE, v.ip_mode)}</select></label>
          <label>Assignment <select name="ip_config">${opts(V6_CONFIG, v.ip_config)}</select></label>
          <label>DNS <select name="dns_mode">${opts(DNS_MODE, v.dns_mode)}</select></label>
          <div class="two"><label>Primary IPv6 DNS <input name="dns1" value="${esc(m[0] || "")}" placeholder="2405:…"></label><label>Secondary IPv6 DNS <input name="dns2" value="${esc(m[1] || "")}" placeholder="optional"></label></div>
          <p class="hint">Keep <b>Non-temporary address</b> to leave home devices IPv4-only (prefix delegation gives them public IPv6). Remote access uses this IPv6 - the router reconnects IPv6 when you save.</p>`,
        onSubmit: (d) => internetSave("/api/tplink/internet/ipv6", { ip_mode: d.ip_mode, ip_config: d.ip_config, dns_mode: d.dns_mode, dns: [d.dns1.trim(), d.dns2.trim()] }) }); break; }
    case "internet-dot": { const v = state.internet.secure_dns, sv = v.servers, pre = v.presets || {};
      formDialog({ title: "Secure DNS", ok: "Save",
        body: `<div class="two"><label>Protocol <select name="privacy">${opts(DOT_NAME, v.privacy)}</select></label><label>Mode <select name="mode">${opts({ strict: "Strict - never fall back", default: "Default - fall back to plain DNS" }, v.mode)}</select></label></div>
          ${[0, 1, 2].map((i) => `<label>Server ${i + 1}<div class="dot-row"><input name="s${i}" value="${esc(sv[i] || "")}" list="dot-presets" autocomplete="off"><span class="dot-st" data-i="${i}"></span></div></label>`).join("")}
          <datalist id="dot-presets"></datalist>
          <div class="dot-detect"><button type="button" class="btn small" id="dot-detect">${ico("activity")}Detect</button><span class="small" id="dot-msg"></span></div>
          <p class="hint">Strict means DNS stops working if no secure server answers - that is why Save only turns on after every server passes Detect.</p>`,
        onSubmit: (d) => internetSave("/api/tplink/internet/secure-dns", { privacy: d.privacy, mode: d.mode, servers: [d.s0, d.s1, d.s2].map((x) => x.trim()) }) });
      secureDnsDialog(pre); break; }
    case "internet-mac": { const v = state.internet.mac;
      formDialog({ title: "WAN MAC Address", ok: "Save",
        body: `<label>Use <select name="type">${opts(MAC_NAME, v.type)}</select></label>
          <label>Custom MAC <input name="custom" value="${esc(v.custom || "")}" placeholder="AA-BB-CC-11-22-33"></label>
          <p class="hint">The Jio Gateway gives out the router's address by this MAC, so changing it can change the router's IPv4 / IPv6 and break remote access until configs are re-issued.</p>`,
        onSubmit: (d) => internetSave("/api/tplink/internet/mac", { type: d.type, custom: d.custom.trim() }) }); break; }
    case "jio-client-name": if (b.dataset.gw === "1") { formDialog({ title: "Rename device", ok: "Save",
        body: `<label>Name <input name="name" required maxlength="64" value="${esc(b.dataset.name)}" placeholder="e.g. Living room TV"></label>
          <p class="hint">${esc(b.dataset.mac)} · saved on the Jio Gateway (its client list), so it shows there too. Letters, digits, spaces, - and .</p>`,
        onSubmit: async (d) => { const a = await api("/api/jio/access/rename", { mac: b.dataset.mac, name: d.name });
          if (state.jioClients) state.jioClients.access = a; await loadJioClients(); return `Renamed ${d.name.trim()}`; } }); break; }
      formDialog({ title: "Name Device", ok: "Save",
      body: `<label>Name <input name="name" maxlength="40" value="${esc(b.dataset.name)}" placeholder="e.g. Living room TV"></label>
        <p class="hint">${esc(b.dataset.mac)} · not in the Jio Gateway's client list yet, so the name is kept by RouterDash. Leave empty to clear.</p>`,
      onSubmit: async (d) => { await api("/api/jio/clients/name", { mac: b.dataset.mac, name: d.name });
        const c = state.jioClients?.clients.find((x) => x.mac === b.dataset.mac); if (c) { c.name = d.name.trim(); c.auto_name = false; }
        renderJioClients(); return d.name.trim() ? `Named ${d.name.trim()}` : "Name cleared"; } }); break;
    case "wg-kick": if (await confirmBox("Disconnect device", `Disconnect ${b.dataset.user} (${b.dataset.endpoint})? It can reconnect straight away; delete the device to block it.`, "Disconnect", true)) run(async () => { await api("/api/wg/connections/disconnect", { key: b.dataset.key, index: Number(b.dataset.index), user: b.dataset.user, endpoint: b.dataset.endpoint }); toast("Disconnected"); await loadWg(); }); break;
    case "wg-qr": run(async () => showConf(await api(`/api/wg/peers/${encodeURIComponent(b.dataset.key)}/config`, { endpoint: state.wg?.suggested_endpoint || "" }))); break;
    case "wg-add-open": wgAddDialog(); break;
    case "wg-copykey": navigator.clipboard?.writeText(state.wg?.server?.public_key || "").then(() => toast("Public key copied"), () => toast("Couldn't copy", true)); break;
    case "wg-del": {
      const sv = state.wg?.server, last = sv && sv.enabled && sv.peers.length === 1;
      const ok = last
        ? await confirmBox("Delete the last WireGuard device", `"${b.dataset.name}" is the only device left. The TP-Link Router only allows deleting it with the WireGuard server off, so this turns the server off and then deletes it. Remote access stops until you add a device and turn the server back on.`, "Turn off & delete", true)
        : await confirmBox("Delete WireGuard device", `Delete "${b.dataset.name}"? It will no longer be able to connect.`, "Delete", true);
      if (ok) run(async () => { const r = await api(`/api/wg/peers/${encodeURIComponent(b.dataset.key)}/delete`, { disable_server: !!last }); toast(r.server_off ? "Device deleted - WireGuard server is now off" : "Device deleted"); state.lastConf = null; await loadWg(); });
      break; }
    case "wg-hide": state.lastConf = null; $("#wg-output").innerHTML = ""; break;
    case "wg-copy": try { await navigator.clipboard.writeText(state.lastConf?.conf || ""); toast("Copied"); } catch (_) { toast("Copy failed", true); } break;
    case "wg-download": { if (!state.lastConf) break; const l = document.createElement("a"); l.href = URL.createObjectURL(new Blob([state.lastConf.conf], { type: "text/plain" })); l.download = state.lastConf.filename; l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 1000); break; }
    case "logsrc": state.logs.source = b.dataset.src; state.logs.level = ""; loadLogs(); break;
    case "logs-reload": run(loadLogs); break;
    case "logs-clear": if (await confirmBox("Clear activity log", "Remove all RouterDash activity entries?", "Clear", true)) run(async () => { await api("/api/logs/clear", {}); await loadLogs(); }); break;
    case "test": run(async () => { const r = await api("/api/test", { router: b.dataset.router }); toast(r.ok ? "Login works" : r.message, !r.ok); }); break;
    case "set-tab": state.setTab = b.dataset.v; try { localStorage.setItem("rd-set-tab", state.setTab); } catch (_) {} setTabShow(); break;
    case "auth-add": authDialog("add"); break;
    case "auth-pw": authDialog("pw", b.dataset.v); break;
    case "auth-del": authDialog("del", b.dataset.v); break;
    case "auth-remote": authDialog("remote", b.dataset.v); break;
    case "auth-totp": authDialog("totp"); break;
    case "auth-totp-off": authDialog("totp-off"); break;
    case "auth-off": formDialog({ title: "Turn Off Sign-In", ok: "Turn Off", danger: true, small: true,
      body: `${auPw("current", "Your current password", "current-password")}<p class="hint">Every account is deleted, and anyone who can open RouterDash's address will be able to use it again.</p>`,
      onSubmit: async (d) => { await api("/api/auth/off", { current: d.current }); await loadAuthSettings(); return "Sign-in is off"; } }); break;
    case "auth-out": signOut(); break;
  }
});
document.addEventListener("change", (e) => {
  const act = e.target.dataset.act;
  if (act === "pcg-set" && state.pcg) {
    const box = $("#pc-guest"), profile = $('select[name="profile"]', box)?.value || "", keep = Number($('input[name="keep_days"]', box)?.value || 14);
    if (!state.pcg.on) { state.pcg = { ...state.pcg, profile, keep_days: keep }; return; }      // used when it is switched on
    api("/api/parental/guest", { on: true, profile, keep_days: keep }).then((g) => { state.pcg = g; drawPcg(); toast("Guest Wi-Fi: saved"); })
      .catch((err) => { toast(err.message, true); loadPcg(); });
  }
  if (act === "wd-jio") {
    const on = e.target.checked;
    api("/api/wg/watchdog", { jio_rule: on }).then((s) => { state.wd = { ...state.wd, ...s }; toast(on ? "Restarts also refresh the Jio rule" : "Restarts leave the Jio rule alone"); })
      .catch((err) => { e.target.checked = !on; toast(err.message, true); });
  }
  if (act === "auto-repair") {
    const on = e.target.checked;
    api("/api/remote/auto-repair", { on }).then(() => { if (state.remote) state.remote.auto_repair = on; toast(`Auto-repair ${on ? "on" : "off"}`); })
      .catch((err) => { e.target.checked = !on; toast(err.message, true); });
  }
  if (act === "addrtype") {
    const p = e.target.name.replace("_type", ""); const box = $(`[data-addr="${p}"]`, e.target.form); const v = e.target.value;
    box.hidden = v === "0"; $(`[name="${p}_end"]`, box).disabled = v !== "2";
  }
  if (act === "vpntype") { $("#vpn-type-fields").innerHTML = vpnFieldsHtml(e.target.value, {}, false); fillIcons($("#vpn-type-fields")); }
  if (act === "vpn-assign-profile" && e.target.value) {
    const sel = e.target, p = state.vpn.profiles.find((x) => x.key === sel.value); sel.disabled = true;
    api(`/api/vpn/assign/${encodeURIComponent(sel.dataset.mac)}/update`, { server_key: sel.value, label: `${sel.dataset.label} -> ${p?.name}` })
      .then((r) => { state.vpn = r.vpn; renderVpn(); toast(`${sel.dataset.label} → ${p?.name}`); })
      .catch((err) => { toast(err.message, true); sel.disabled = false; });
  }
});
// buttons inside the form popup (outside #content)
$("#formdlg").addEventListener("click", (e) => {
  const b = e.target.closest('[data-act="wg-parse"]'); if (!b) return;
  const f = b.closest("form"), cfg = parseWgConf($("#wg-paste", f).value || "");
  Object.entries(cfg).forEach(([k, val]) => { const el = $(`[name="${k}"]`, f); if (el && val) el.value = val; });
  toast(cfg.private_key ? "Filled from the config" : "No [Interface] PrivateKey found in that text", !cfg.private_key);
});
$("#content").addEventListener("submit", async (e) => {
  const f = e.target.closest("form[data-form]"); if (!f) return; e.preventDefault();
  const d = Object.fromEntries(new FormData(f)); const btn = e.submitter || $("button[type=submit]", f);
  switch (f.dataset.form) {
    case "ag-save": busy(btn, () => agSaveForm(f)); break;
    case "wg-add":
      if (d.mode === "all" && !(await confirmBox("All-traffic device", "This switches the WireGuard server to 'Home network + internet' access. Continue?"))) return;
      busy(btn, async () => { showConf(await api("/api/wg/peers", d)); toast("Device created"); const keep = state.lastConf; await loadWg(); showConf(keep); }); break;
    case "wg-access": busy(btn, async () => { await api("/api/wg/server", { access: d.access }); toast("Saved"); await loadWg(); }); break;
    case "wg-hostname": busy(btn, async () => {
      const r = await api("/api/wg/hostname", { hostname: d.hostname });
      toast(r.hostname ? `New QR codes use ${r.hostname}` : "New QR codes use the router's IPv6 literal");
      await loadWg(); loadRemote(true);
    }); break;
    case "save": busy(btn, async () => { const r = await api("/api/settings", { router: f.dataset.router, ...d }); toast(r.test.ok ? "Saved - login works" : "Saved, but login failed: " + r.test.message, !r.test.ok); loadSettings(); loadSummary(true); }); break;
    case "pw-days": busy(btn, async () => { const r = await api("/api/settings/password-days", { days: Number(d.days) });
      toast(`Admin passwords: a new one every ${r.days} days`); state.security = null; loadSettings(); }); break;
    case "password":
      if (d.new !== d.confirm) { toast("Passwords do not match", true); return; }
      if (!(await confirmBox("Change router password", `Change the admin password on the ${NAMES[f.dataset.router]}? You'll need the new one for its own web page too.`, "Change password", true))) return;
      busy(btn, async () => { const r = await api("/api/password", { router: f.dataset.router, ...d }); toast(r.test.ok ? "Password changed and saved" : "Changed, but re-login failed: " + r.test.message, !r.test.ok); f.reset(); loadSettings(); }); break;
  }
});

// ---- live TP-Link status ---------------------------------------------------------------------------------
// The server samples the TP-Link every 5 s in the background while this page keeps asking.
const live = { samples: [], since: 0, timer: null, error: null, trafficT: 0 };
/* RouterDash's capture pace (a server setting, 2 s by default); the page polls at it on the Traffic page, else 5 s. */
function liveRate() { return live.rate === 5 ? 5 : 2; }
/* ---- Smooth live playback ----------------------------------------------------------------------------------------
   The TP-Link is read every 2 s. Instead of jumping to each reading, the page plays the readings back PB_DELAY seconds
   behind capture and glides between the two real readings around the play position, ~60 times a second. The in-between
   values are for drawing only: nothing in-between is stored, counted in totals or used for averages. */
const PB_DELAY = 3;
const pb = { skew: null, cl: new Map(), clT: 0, raf: 0, lastDom: 0, order: null, orderT: 0, tKey: "", chartT: 0 };
function pbNote(r) {
  const now = Date.now() / 1000, last = live.samples[live.samples.length - 1];
  // how far behind this browser's clock the newest reading is: the lowest seen, slowly forgotten (clocks drift)
  if (last) { const lag = now - last.t; pb.skew = pb.skew == null || lag < pb.skew ? lag : pb.skew + 0.005; }
  if (r && r.clients && r.clients_t && r.clients_t !== pb.clT) {
    pb.clT = r.clients_t;
    for (const c of r.clients) { const k = macKey(c.mac), h = pb.cl.get(k) || [];
      h.push([r.clients_t, c.down_bps || 0, c.up_bps || 0]); while (h.length > 40) h.shift(); pb.cl.set(k, h); }
  }
}
/* The play position runs like a video player's: at normal speed while about PB_DELAY s of readings are waiting,
   slower as the buffer runs low (some TP-Link reads take 8-10 s), holding at the newest reading if nothing new has
   come, and a little faster to catch up once readings arrive again. It never jumps, so nothing on screen jumps. */
function pbHead() {
  const now = performance.now() / 1000, newest = live.samples.length ? live.samples[live.samples.length - 1].t : null;
  if (newest == null) return Date.now() / 1000;
  if (pb.head == null || newest - pb.head > 20) pb.head = newest - PB_DELAY;          // first reading, or back after a long pause
  const dt = pb.at ? Math.min(0.5, now - pb.at) : 0; pb.at = now;
  const buf = newest - pb.head, speed = Math.max(0, Math.min(3, buf / PB_DELAY));
  pb.head = Math.min(newest, pb.head + dt * speed);
  return pb.head;
}
function pbLerp(arr, t, tf, vf) {       // arr oldest first: straight line between the two readings around t
  const n = arr.length; if (!n) return null;
  if (t <= tf(arr[0])) return vf(arr[0]);
  if (t >= tf(arr[n - 1])) return vf(arr[n - 1]);
  let lo = 0, hi = n - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (tf(arr[mid]) <= t) lo = mid; else hi = mid; }
  const ta = tf(arr[lo]), tb = tf(arr[hi]), va = vf(arr[lo]), vb = vf(arr[hi]);
  return va + (vb - va) * ((t - ta) / Math.max(1e-6, tb - ta));
}
const pbTot = (key) => pbLerp(live.samples, pbHead(), (x) => x.t, (x) => x[key] || 0) ?? 0;
const pbCl = (mac, i) => { const h = pb.cl.get(macKey(mac)); return h && h.length ? pbLerp(h, pbHead(), (x) => x[0], (x) => x[i]) : null; };
const pbAvg = (mac) => { const h = pb.cl.get(macKey(mac)) || [], end = h.length ? h[h.length - 1][0] : 0, w = h.filter((x) => x[0] >= end - 10);
  return w.length ? w.reduce((a, x) => a + x[1] + x[2], 0) / w.length : 0; };
/* Traffic rows keep their places; they are re-sorted by the last 10 s at most every 10 s, and slide to their new places. */
function pbOrder(rows) {
  const by = new Map(rows.map((c) => [c.mac, c])), now = Date.now();
  if (!pb.order || now - pb.orderT > 10000) { pb.order = rows.map((c) => c.mac).sort((a, b) => pbAvg(b) - pbAvg(a)); pb.orderT = now; }
  else { pb.order = pb.order.filter((m) => by.has(m)); rows.forEach((c) => { if (!pb.order.includes(c.mac)) pb.order.push(c.mac); }); }
  return pb.order.map((m) => by.get(m));
}
const PB_TABS = new Set(["traffic", "overview", "tplink", "jio", "vpn"]);     // the Network Map runs its own animation loop
function pbStart() { if (!pb.raf && PB_TABS.has(state.tab)) pb.raf = requestAnimationFrame(pbTick); }
function pbTick() { pb.raf = 0; if (!PB_TABS.has(state.tab) || document.hidden) return; pbPaint(); pb.raf = requestAnimationFrame(pbTick); }
/* A value that only changes now and then (the Jio Gateway's CPU / memory, read every 15 s) glides to each new reading
   over about a second. Nothing is made up between readings: it holds the reading until the next one arrives. */
function pbEase(key, target) {
  if (target == null) { pb.ez?.delete(key); return null; }
  pb.ez ||= new Map(); const now = performance.now() / 1000, e = pb.ez.get(key);
  if (!e) { pb.ez.set(key, { v: target, at: now }); return target; }
  const dt = Math.min(0.5, now - e.at); e.at = now; e.v += (target - e.v) * (1 - Math.exp(-dt / 0.35));
  if (Math.abs(target - e.v) < 0.05) e.v = target;
  return e.v;
}
/* TP-Link CPU and memory are read every 5 s; the 2 s speed samples repeat the last reading. Only real readings are
   used (marked "full" by RouterDash; older copies: where a value changed), so the line flows instead of stepping. */
function pbLoadPts() {
  const n = live.samples.length, last = live.samples[n - 1];
  if (pb.ldKey === `${n}|${last?.t}`) return pb.ld;
  const marked = live.samples.some((x) => x.full);
  pb.ld = live.samples.filter((x, i, a) => marked ? x.full : i === 0 || x.cpu !== a[i - 1].cpu || x.mem !== a[i - 1].mem);
  pb.ldKey = `${n}|${last?.t}`; return pb.ld;
}
const pbLoad = (k) => pbEase("tp" + k, pbLerp(pbLoadPts(), pbHead(), (x) => x.t, (x) => x[k] || 0) ?? 0);
/* The readings up to the play position plus one in-between point at it, so a chart scrolls smoothly. win: seconds. */
function pbWin(win, load = false) {
  const head = pbHead(), arr = (load ? pbLoadPts() : live.samples).filter((x) => x.t <= head && x.t >= head - win - 6);
  if (arr.length) arr.push({ ...arr[arr.length - 1], t: head, down_bps: pbTot("down_bps"), up_bps: pbTot("up_bps"), cpu: pbLoad("cpu"), mem: pbLoad("mem") });
  const full = arr.length > 1 && head - arr[0].t >= win;
  return { arr, w: full ? win : 0 };
}
// text, bars and charts: about 8 times a second is smooth to the eye and cheap
function pbPaint(force = false) {
  const now = performance.now(); if (!force && now - pb.lastDom < 120) return; pb.lastDom = now;
  if (state.tab === "netmap") pbMap(); else if (state.tab === "traffic") pbTraffic();
  else if (state.tab === "overview") pbOverview(); else if (state.tab === "tplink") pbTplink(); else if (state.tab === "jio") pbJio();
  else if (state.tab === "vpn") pbVpnTab();
}
/* The Jio Gateway is read about every 25-30 s (a read takes a while), so its line is played back about that far
   behind: there is then always a next reading to run towards, and it flows like the TP-Link's instead of stepping. */
const JIO_PB_DELAY = 32;
const pbJioHead = () => { const h = state.jioLoad?.history || [], newest = h.length ? h[h.length - 1].t : null, t = pbHead() - JIO_PB_DELAY;
  return newest != null ? Math.min(t, newest) : t; };
function pbJioLoad() {
  const d = state.jioLoad?.data, h = state.jioLoad?.history || [], head = pbJioHead();
  const at = (k, now) => (h.length ? pbLerp(h, head, (x) => x.t, (x) => x[k]) : now);
  return { cpu: pbEase("jcpu", d ? at("cpu", d.cpu) : null), mem: pbEase("jmem", d ? at("mem", d.mem_used) : null) };
}
// Live Throughput: the total (download + upload) with the Network Path's blue ↓ and orange ↑ beside it
const tputHtml = (bps) => `<span class="tput-n">${esc(fmtMbps(bps))}</span><span class="unit">Mbps</span><span class="tput-k" title="Download + upload"><i class="dk dn">${ico("down")}</i><i class="dk up">${ico("up")}</i></span>`;
function pbOverview() {
  if (!live.samples.length) return;
  const dn = pbTot("down_bps"), up = pbTot("up_bps"), t = $("#live-tput");
  if (t) { const v = $(".value", t), n = $(".tput-n", v), tx = fmtMbps(dn + up); if (!n) v.innerHTML = tputHtml(dn + up); else if (n.textContent !== tx) n.textContent = tx; }
  const sp = $("#spark"); if (sp && !sp.matches(":hover")) { const { arr, w } = pbWin(600); sparkline(sp, arr, "thru", w); }
  const cpu = pbLoad("cpu"), mem = pbLoad("mem"), j = pbJioLoad();
  setLoadHalf("live-cpu-tp", cpu); setLoadHalf("live-mem-tp", mem);
  setLoadHalf("live-cpu-jio", j.cpu); setLoadHalf("live-mem-jio", j.mem);
  const fl = $("#flow-load"); if (fl) { const tx = `CPU ${Math.round(cpu)}% · Mem ${Math.round(mem)}%`; if (fl.textContent !== tx) fl.textContent = tx; }
  flowPace(dn, up);
  if ($("#spark-cpu")) drawLoadSparks(true);
  metricsLive();
}
function pbTplink() {
  if (!live.samples.length) return;
  const set = (id, html) => { const el = document.getElementById(id); if (el && el.innerHTML !== html) el.innerHTML = html; };
  set("live-down", tileValue(fmtMbps(pbTot("down_bps")), "Mbps")); set("live-up", tileValue(fmtMbps(pbTot("up_bps")), "Mbps"));
  const cpu = pbLoad("cpu"), mem = pbLoad("mem");
  for (const [k, v, name] of [["cpu", cpu, "CPU"], ["mem", mem, "Memory"]]) {
    const bar = $(`#live-${k}`); if (!bar) continue;
    bar.style.width = `${v.toFixed(2)}%`; const tx = `${name} ${Math.round(v)}%`, te = $(`#live-${k}-t`); if (te.textContent !== tx) te.textContent = tx;
  }
  for (const [id, kind] of [["spark-tp", "thru"], ["spark-load", "load"]]) {
    const el = $("#" + id); if (el && !el.matches(":hover")) { const { arr, w } = pbWin(600, kind === "load"); sparkline(el, arr, kind, w); }
  }
  tptPaint();
}
/* TP-Link page, Live Throughput: peak and average of each direction over the graph's 10 minutes, and its scale. */
function tptPaint() {
  const foot = $("#live-tp-hint"); if (!foot) return;
  const last = live.samples[live.samples.length - 1]; if (!last) return;
  const arr = live.samples.filter((x) => x.t >= last.t - 600);
  const st = (k) => { const v = arr.map((x) => x[k] || 0); return { peak: Math.max(...v), avg: v.reduce((a, b) => a + b, 0) / v.length }; };
  const dn = st("down_bps"), up = st("up_bps"), mins = Math.max(1, Math.round((last.t - arr[0].t) / 60));
  const put = (id, t) => { const e = document.getElementById(id); if (e && e.textContent !== t) e.textContent = t; };
  put("tpt-dn", `Peak ${fmtMbps(dn.peak)} · Avg ${fmtMbps(dn.avg)}`);
  put("tpt-up", `Peak ${fmtMbps(up.peak)} · Avg ${fmtMbps(up.avg)}`);
  put("live-tp-hint", `Last ${mins} min · scale 0–${fmtMbps(Math.max(dn.peak, up.peak, 524288))} Mbps`);
}
function pbJio() {
  if ($("#jio-wan-now") && live.samples.length) for (const [id, k] of [["#jwn-dn", "down_bps"], ["#jwn-up", "up_bps"]]) { const e = $(id), tx = fmtMbps(pbTot(k)); if (e && e.textContent !== tx) e.textContent = tx; }
  const j = pbJioLoad(), head = pbJioHead(), hist = (state.jioLoad?.history || []).filter((x) => x.t <= head);
  for (const [k, v] of [["cpu", j.cpu], ["mem", j.mem]]) {
    const el = $(`#jio-${k}-tile`); if (!el || v == null) continue;
    const h = tileValue(Math.round(v), "%"), ve = $(".value", el); if (ve.innerHTML !== h) ve.innerHTML = h;
    const m = $(".meter > i", el); if (m) m.style.width = `${v.toFixed(2)}%`;
    const sp = $(`#spark-jio-${k}`);           // the chart runs up to the play position, so it scrolls too
    if (sp && !sp.matches(":hover") && hist.length) sparkline(sp, [...hist.map((x) => ({ t: x.t, [k]: x[k] })), { t: head, [k]: v }], k);
  }
}
const pbMbps = (dn, up) => `↓ ${fmtMbps(dn)} · ↑ ${fmtMbps(up)} Mbps`;
/* VPN Merge tunnel speeds. The live stream carries them in each reading ("vpn": {profile key: [down, up, status]})
   while a page is open; with an older RouterDash that doesn't, they are read every 2 s instead. Either way they play
   back on the same clock as every other live number, so they flow instead of stepping. */
function vpnSeries() {
  const s = live.samples, last = s[s.length - 1];
  if (last && last.vpn) {
    const k = `${s.length}|${last.t}`;
    if (pb.vsKey !== k) { pb.vsKey = k; pb.vs = s.filter((x) => x.vpn).map((x) => ({ t: x.t, v: x.vpn })); }
    return pb.vs;
  }
  return pb.vpn || [];
}
const vpnNow = (key) => { const a = vpnSeries(); return a.length ? a[a.length - 1].v[key] || null : null; };
const pbVpn = (key, i) => { const a = vpnSeries(); return a.length ? pbLerp(a, pbHead(), (x) => x.t, (x) => (x.v[key] || [0, 0])[i] || 0) : null; };
const vpnActive = (v = state.vpn) => !!v?.enabled && (v.profiles || []).some((p) => p.enabled || p.status === "connected");
function vpnPollMaybe() {
  if (!["netmap", "vpn"].includes(state.tab) || document.hidden || !vpnActive()) return;
  const last = live.samples[live.samples.length - 1];
  if (last && last.vpn) return;                                       // the live stream carries them
  if (pb.vpBusy || Date.now() - (pb.vpT || 0) < 2000) return;
  pb.vpBusy = true; pb.vpT = Date.now();
  api("/api/vpn/speeds").then((r) => {
    const v = Object.fromEntries((r.profiles || []).map((x) => [x.key, [x.down_bps || 0, x.up_bps || 0, x.status]]));
    pb.vpn = [...(pb.vpn || []), { t: r.t, v }].filter((x) => x.t >= r.t - 900);
  }).catch(() => { pb.vpT = Date.now() + 28000; })                     // router busy: try again in 30 s
    .finally(() => { pb.vpBusy = false; });
}
// a tunnel's speeds over the last 2 minutes, up to the play position, for its chart
function vpnWin(keys, win = 120) {
  const head = pbHead(), sum = (x, i) => keys.reduce((a, k) => a + ((x.v[k] || [0, 0])[i] || 0), 0);
  const arr = vpnSeries().filter((x) => x.t <= head && x.t >= head - win - 4).map((x) => ({ t: x.t, down_bps: sum(x, 0), up_bps: sum(x, 1) }));
  if (arr.length) arr.push({ t: head, down_bps: keys.reduce((a, k) => a + (pbVpn(k, 0) || 0), 0), up_bps: keys.reduce((a, k) => a + (pbVpn(k, 1) || 0), 0) });
  return { arr, w: arr.length > 1 && head - arr[0].t >= win ? win : 0 };
}
function vpnRouteSvg(v) {
  const all = v.mode === "all", W = 260, H = 112, TOP = 26;
  const tuns = all ? v.profiles.filter((p) => p.key === v.mode_server_key)
    : v.profiles.filter((p) => v.assigned.some((a) => a.server_key === p.key));
  const ti = (a) => tuns.findIndex((p) => p.key === a.server_key);   // grouped by tunnel, so no two lines cross
  const devs = all ? Array.from({ length: 6 }, () => null) : v.assigned.filter((a) => ti(a) >= 0).sort((a, b) => ti(a) - ti(b));
  if (!tuns.length || !devs.length) return `<div class="vpk-route none">${all ? "Pick a tunnel for every device" : "No device has a tunnel yet"}</div>`;
  const y = (i, n) => (n === 1 ? (TOP + H - 8) / 2 : TOP + (i * (H - 8 - TOP)) / (n - 1)), TX = 150;
  const lines = devs.map((a, i) => { const k = all ? v.mode_server_key : a.server_key, ti = tuns.findIndex((p) => p.key === k), y0 = y(i, devs.length), y1 = y(ti, tuns.length);
    const live1 = v.enabled && (all || a.enabled) && vpnOn(tuns[ti]);
    return `<path class="${live1 ? "on" : all || a.enabled ? "idle" : "off"}" d="M16,${y0.toFixed(1)} C82,${y0.toFixed(1)} 86,${y1.toFixed(1)} ${TX - 8},${y1.toFixed(1)}"/>
      <circle class="dev${live1 ? " on" : all || a.enabled ? "" : " off"}" cx="10" cy="${y0.toFixed(1)}" r="4.5"${a ? ` title="${esc(`${a.name || a.mac} → ${tuns[ti].name}${a.enabled ? "" : " (VPN Access off)"}`)}"` : ""}/>`; }).join("");
  const nodes = tuns.map((p, i) => { const yy = y(i, tuns.length);
    return `<circle class="tun${v.enabled && vpnOn(p) ? " on" : ""}" cx="${TX}" cy="${yy.toFixed(1)}" r="7"/><text x="${TX + 14}" y="${(yy + 4).toFixed(1)}">${esc(nmCut(p.name, 12))}</text>`; }).join("");
  const heads = `<text class="hd" x="4" y="10">${all ? "Every device" : `${devs.length} ${devs.length === 1 ? "device" : "devices"}`}</text><text class="hd" x="${TX - 7}" y="10">${tuns.length === 1 ? "Tunnel" : `${tuns.length} tunnels`}</text>`;
  return `<svg class="vpk-route" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(all ? `Every device goes through ${v.mode_server_des || "one tunnel"}` : `${devs.length} devices across ${tuns.length} tunnels`)}">${heads}${lines}${nodes}</svg>`;
}
function pbVpnTab() {
  const v = state.vpn; if (!v) return;
  vpnPollMaybe();
  const set = (el, t) => { if (el && el.textContent !== t) el.textContent = t; };
  const on = v.profiles.filter((p) => vpnOn(p)), keys = on.map((p) => p.key);
  const dn = keys.reduce((a, k) => a + (pbVpn(k, 0) || 0), 0), up = keys.reduce((a, k) => a + (pbVpn(k, 1) || 0), 0);
  const tile = $("#vpn-speed");
  if (tile) { set($(".tput-n", tile), fmtMbps(dn + up)); set($("#vpn-k-dn"), fmtMbps(dn)); set($("#vpn-k-up"), fmtMbps(up));
    const sp = $("#spark-vpn"); if (sp && !sp.matches(":hover") && keys.length) { const { arr, w } = vpnWin(keys, 600); sparkline(sp, arr, "thru", w); } }
  v.profiles.forEach((p, i) => {
    const row = $(`#tab-vpn [data-vpt="${i}"]`); if (!row) return;
    const live1 = vpnOn(p);
    row.classList.toggle("on", live1);
    set($(".vpt-dn", row), live1 ? fmtMbps(pbVpn(p.key, 0) || 0) : "—"); set($(".vpt-up", row), live1 ? fmtMbps(pbVpn(p.key, 1) || 0) : "—");
    const sp = $(".vpt-spark", row); if (sp && live1 && !sp.matches(":hover")) { const { arr, w } = vpnWin([p.key]); sparkline(sp, arr, "thru", w); }
  });
  const online = new Set((live.clients || []).map((c) => macKey(c.mac)));
  $$("#tab-vpn [data-vpc]").forEach((r) => { const mac = r.dataset.vpc, d = pbCl(mac, 1), u = pbCl(mac, 2), box = $(".vpc-now", r);
    const gone = !!live.clients && !online.has(macKey(mac)); if (box && box.classList.contains("gone") !== gone) box.classList.toggle("gone", gone);
    set($(".vpc-dn", r), d == null ? "—" : fmtMbps(d)); set($(".vpc-up", r), u == null ? "—" : fmtMbps(u)); });
}
// connected now: the newest reading's status when there is one, else the last VPN Merge read
const vpnStatus = (p) => vpnNow(p.key)?.[2] || p.status;
const vpnOn = (p) => !!state.vpn?.enabled && vpnStatus(p) === "connected";
function pbMap() {
  $$("#nm-map tspan[data-pb]").forEach((e) => {
    const k = e.dataset.pb; let t = null;
    if (k === "h") t = pbMbps(pbTot("down_bps"), pbTot("up_bps"));
    else if (k.startsWith("n|")) {        // a device's speed while it moves data, else its idle line; the ring pulses with it
      const x = (nm.model?.devs || []).find((q) => q.mac === k.slice(2));
      if (x) { const on = nmActive(x), g = e.closest(".nm-node"); if (g && g.classList.contains("act") !== on) g.classList.toggle("act", on);
        t = on ? pbMbps(pbCl(x.mac, 1) ?? x.down, pbCl(x.mac, 2) ?? x.up) : x.dist ? `${x.dist.short} · idle` : x.sig != null ? `${x.sig} dBm · idle` : "idle"; } }
    else if (k.startsWith("i|")) { const x = (nm.model?.devs || []).find((q) => q.mac === k.slice(2)); if (x) t = x.dist ? `${x.dist.short} · idle` : x.sig != null ? `${x.sig} dBm · idle` : "idle"; }
    else if (k.startsWith("z|")) { const x = (nm.model?.devs || []).find((q) => q.mac === k.slice(2)); if (x?.dist) t = `${x.dist.short} · ${x.dist.word}`; }
    else if (k.startsWith("g|")) { const x = (nm.model?.devs || []).find((q) => q.mac === k.slice(2)); if (x && x.sig != null) t = `${x.sig} dBm`; }
    else if (k.startsWith("d|")) { const dn = pbCl(k.slice(2), 1), up = pbCl(k.slice(2), 2); if (dn != null) t = pbMbps(dn, up); }
    else if (k.startsWith("s|")) { const b = k.slice(2), dn = (nm.model?.devs || []).filter((x) => x.net.k === b).reduce((a, x) => a + (pbCl(x.mac, 1) ?? x.down), 0); t = `↓ ${fmtMbps(dn)} Mbps`; }
    else if (k.startsWith("v|")) { const x = (nm.model?.vm || []).find((q) => q.p.key === k.slice(2)); if (x?.on) t = pbMbps(pbVpn(x.p.key, 0) ?? x.down, pbVpn(x.p.key, 1) ?? x.up); }
    if (t != null && e.textContent !== t) e.textContent = t;
  });
  const vt = $("#nm-side .nm-vmtot"), vms = (nm.model?.vm || []).filter((q) => q.on);
  if (vt && vms.length) { const h = pbMbps(vms.reduce((a, q) => a + (pbVpn(q.p.key, 0) ?? q.down), 0), vms.reduce((a, q) => a + (pbVpn(q.p.key, 1) ?? q.up), 0)); if (vt.textContent !== h) vt.textContent = h; }
  // the small hover tooltip keeps playing too
  const tip = $("#nm-tip"); if (tip && !tip.hidden && nm.tipId) { const q = nmFind(nm.tipId); if (q) { const h = nmTipText(q); if (tip.innerHTML !== h) tip.innerHTML = h; } }
  const hv = (sel, v) => { const e = $(sel); if (e) { const h = `${fmtMbps(v)}<small>Mbps</small>`; if (e.innerHTML !== h) e.innerHTML = h; } };
  hv("#nm-hud .nm-hs.dn .v", pbTot("down_bps")); hv("#nm-hud .nm-hs.up .v", pbTot("up_bps"));
  const up2 = $("#nm-up2"); if (up2) up2.setAttribute("stroke-width", (2 + Math.min(8, Math.log2(1 + pbTot("down_bps") / 1048576))).toFixed(2));
  const d = nm.sel && nmFind(nm.sel);
  if (d && d.kind === "tp") { const dn = pbCl(d.mac, 1), up = pbCl(d.mac, 2); if (dn != null) { hv("#nm-p-now .dn .v", dn); hv("#nm-p-now .up .v", up); } }
  if (d && d.kind === "vm" && d.on) { const dn = pbVpn(d.p.key, 0), up = pbVpn(d.p.key, 1); if (dn != null) { hv("#nm-p-now .dn .v", dn); hv("#nm-p-now .up .v", up); } }
}
function pbTraffic() {
  if (state.dev) { pbDevNow(); return; }
  const box = $("#live-clients-body"), tb = box && $("table.clients-live tbody", box), rows = live.clients || [];
  if (tb && tb.rows.length === rows.length) {
    const v = rows.map((c) => [pbCl(c.mac, 1) ?? c.down_bps, pbCl(c.mac, 2) ?? c.up_bps]), max = Math.max(1, ...v.flat());
    rows.forEach((c, i) => { const tr = tb.rows[i], [dn, up] = v[i];
      [[2, dn], [3, up]].forEach(([ci, val]) => { const cell = tr.cells[ci], sp = cell && $(".rate span", cell), bar = cell && $(".rbar", cell); if (!sp) return;
        const t = fmtRate(val); if (sp.textContent !== t) sp.textContent = t; bar.style.width = `${Math.max(val > 0 ? 2 : 0, (val / max) * 100).toFixed(2)}%`; });
      tr.classList.toggle("idle", dn + up < 1); });
    const h = $("p.hint", box), td = v.reduce((a, x) => a + x[0], 0), tu = v.reduce((a, x) => a + x[1], 0);
    if (h) h.textContent = `${rows.length} online · ${v.filter((x) => x[0] + x[1] >= 1).length} moving data · total ${fmtRate(td)} ↓ / ${fmtRate(tu)} ↑ · bars share one scale (0–${fmtRate(max)})`;
  }
  ltPaint(pbTot("down_bps"), pbTot("up_bps"));
  const el = $("#spark-traffic");
  if (el && !el.matches(":hover")) {          // the chart scrolls with the play position; it holds still while you read it
    const w = liveWindow() * 60, f = thFill(pbWin(Math.min(w, 3700)).arr, w);
    sparkline(el, f.arr, "thru", f.w);
  }
}
/* Traffic's headline: download and upload right now, big, each with its line's colour (it is the chart's legend),
   with the peak and average over the chosen window underneath. Built once, then only the numbers change. */
function ltStats() {
  const w = liveWindow() * 60, last = live.samples[live.samples.length - 1], key = `${w}|${live.samples.length}|${last?.t}|${TH.t}`;
  if (pb.ltKey === key) return pb.lt;
  const arr = thFill(last ? live.samples.filter((x) => x.t >= last.t - w) : [], w).arr;
  const st = (k) => { const v = arr.map((x) => (x[k] || 0) / 1048576); return v.length ? { peak: Math.max(...v), avg: v.reduce((a, b) => a + b, 0) / v.length } : null; };
  pb.ltKey = key; pb.lt = { dn: st("down_bps"), up: st("up_bps"), mins: Math.max(1, Math.round(Math.min(w, last ? last.t - (arr[0]?.t ?? last.t) : 0) / 60)) };
  return pb.lt;
}
function ltPaint(dn, up) {
  const box = $("#live-thru-now"); if (!box) return;
  if (!box.firstElementChild) box.innerHTML = [["dn", "s1", "Download"], ["up", "s2", "Upload"]].map(([k, cls, name]) =>
    `<div class="lt-fig"><div class="lt-k"><i class="sw ${cls}"></i>${name}</div><div class="lt-v"><b data-lt="${k}">—</b><small>Mbps</small></div><div class="lt-sub" data-lt="${k}s"></div></div>`).join("")
    + `<div class="lt-scale" data-lt="sc"></div>`;
  const st = ltStats(), f = (v) => fmtMbps(v * 1048576);
  const put = (k, t) => { const e = $(`[data-lt="${k}"]`, box); if (e && e.textContent !== t) e.textContent = t; };
  put("dn", fmtMbps(dn)); put("up", fmtMbps(up));
  put("dns", st.dn ? `Peak ${f(st.dn.peak)} · Avg ${f(st.dn.avg)}` : ""); put("ups", st.up ? `Peak ${f(st.up.peak)} · Avg ${f(st.up.avg)}` : "");
  put("sc", st.dn ? `Last ${winWord(st.mins)}${st.mins > 60 ? " · one point a minute" : ""} · scale 0–${f(Math.max(st.dn.peak, st.up.peak, 0.5))} Mbps` : "");
}
function liveEvery() { return ["traffic", "netmap", "overview", "tplink", "vpn"].includes(state.tab) && liveRate() === 2 && !(live.es && live.esOk) ? 1 : 5; }
/* Network Map and Traffic: RouterDash pushes each TP-Link reading the moment it has it (one open connection), and the
   page plays them back smoothly. The poll still runs every 5 s for the rest (device history, Jio, Remote Access);
   if the stream can't be opened the page polls every second as before and tries the stream again 30 s later. */
function liveStreamSync() {
  const want = ["traffic", "netmap", "overview", "tplink", "vpn"].includes(state.tab) && liveRate() === 2 && !state.collect?.paused && document.visibilityState === "visible";
  if (!want) { if (live.es) { live.es.close(); live.es = null; live.esOk = false; } return; }
  if (live.es || Date.now() < (live.esRetry || 0) || typeof EventSource === "undefined") return;
  const es = live.es = new EventSource(`/api/live/stream?since=${live.since || 0}`); live.esOk = false;
  es.onmessage = (ev) => { let m; try { m = JSON.parse(ev.data); } catch (_) { return; } live.esOk = true; liveTake(m); applyLive(); };
  es.onerror = () => {                       // closed for good, or never opened: poll every second, retry in 30 s
    if (es.readyState === EventSource.CLOSED || !live.esOk) { es.close(); if (live.es === es) { live.es = null; live.esOk = false; } live.esRetry = Date.now() + 30000; }
  };
}
/* Take in one reading (from the stream or a poll): new samples, and the devices' rates when they are newer. */
function liveTake(r) {
  if (r.rate && r.rate !== live.rate) { live.rate = r.rate; if (state.tab === "traffic") renderTraffic(); }
  if ("error" in r) live.error = r.error;
  const newer = (r.samples || []).filter((s) => s.t > live.since);       // never a sample we already have
  if (newer.length) {
    live.samples.push(...newer);
    const keepFrom = live.samples[live.samples.length - 1].t - 3660;            // the last hour (Traffic shows up to 60 min)
    live.samples = live.samples.filter((x) => x.t >= keepFrom).slice(-2000);
    live.since = live.samples[live.samples.length - 1].t;
  }
  live.histBy ||= new Map();
  if (r.clients) for (const c of r.clients) if (c.hist) live.histBy.set(macKey(c.mac), c.hist);   // only the poll carries history
  pbNote(r);
  if (r.clients && (r.clients_t || 0) > (live.clT || 0) - (r.clients[0]?.hist ? 0.001 : 0)) {
    live.clT = r.clients_t;
    live.clients = pbOrder(r.clients.map((c) => (c.hist ? c : { ...c, hist: live.histBy.get(macKey(c.mac)) || [] })));
    renderLiveClients(); nmRender();
  }
  pbStart();
}
async function pollLive() {
  // one poll at a time: coming back to the page fires one from visibilitychange while the timer's may be running,
  // and two polls with the same "since" used to add the same samples twice (the chart then went back in time)
  if (document.visibilityState !== "visible" || live.polling) return;
  live.polling = true; live.lastPoll = Date.now();
  try {
    const wantClients = ["traffic", "netmap", "vpn"].includes(state.tab);     // the map's popups show the last 10 minutes
    if (state.tab === "traffic") thLoad();
    const r = await api(`/api/live?since=${live.since}&traffic_since=${live.trafficT}${wantClients ? `&clients=1&window=${state.tab === "netmap" ? 10 : liveWindow()}` : ""}`);
    live.jio = r.jio; live.tp = r.tplink;
    if (r.remote && r.remote.t !== live.remote?.t) {   // a background Remote Access check finished
      live.remote = r.remote;
      if (state.remote && r.remote.t > state.remote.t) { if (state.tab === "wireguard") loadRemote(); else state.remote = null; }
      renderNav();
    }
    liveTake(r);
    if (r.traffic) applyLiveTraffic(r.traffic);
    applyLive();
  } catch (e) { live.error = e.message; applyLive(); }
  finally { live.polling = false; }
}
/* One renderer for every live line chart. All series in a chart share ONE axis (never dual-axis):
   throughput = download (series 1) + upload (series 2) in Mbps; CPU / memory in %. */
const LIVE_CHARTS = {
  thru: { series: [{ key: "down_bps", label: "Download", cls: "s1" }, { key: "up_bps", label: "Upload", cls: "s2" }],
          val: (s, k) => (s[k] || 0) / 1048576, fmt: (v) => (v >= 100 ? v.toFixed(0) : v.toFixed(1)), unit: "Mbps", min: 0.5 },
  load: { series: [{ key: "cpu", label: "CPU", cls: "s1" }, { key: "mem", label: "Memory", cls: "s2" }],
          val: (s, k) => s[k] || 0, fmt: (v) => Math.round(v), unit: "%", fixed: 100 },
  cpu:  { series: [{ key: "cpu", label: "CPU", cls: "s1" }], val: (s, k) => s[k] || 0, fmt: (v) => Math.round(v), unit: "%", fixed: 100 },
  mem:  { series: [{ key: "mem", label: "Memory", cls: "s1" }], val: (s, k) => s[k] || 0, fmt: (v) => Math.round(v), unit: "%", fixed: 100 },
  // Overview: both routers (TP-Link = series 1, Jio Gateway = series 2), same 0-100 % axis
  cpu2: { series: [{ key: "cpu", label: "TP-Link", cls: "s1" }, { key: "jcpu", label: "Jio Gateway", cls: "s2" }],
          val: (s, k) => s[k] || 0, fmt: (v) => Math.round(v), unit: "%", fixed: 100 },
  mem2: { series: [{ key: "mem", label: "TP-Link", cls: "s1" }, { key: "jmem", label: "Jio Gateway", cls: "s2" }],
          val: (s, k) => s[k] || 0, fmt: (v) => Math.round(v), unit: "%", fixed: 100 },
};
const liveMins = (s = live.samples) => (s.length > 1 ? Math.max(1, Math.round((s[s.length - 1].t - s[0].t) / 60)) : 1);
/* The samples of the last `mins` minutes. Overview charts use 10; the Traffic page uses its 10 / 15 / 30 / 60 switch. */
function recent(mins) {
  const s = live.samples; if (!s.length) return s;
  const from = s[s.length - 1].t - mins * 60;
  return s.filter((x) => x.t >= from);
}
function liveWindow() { let v = 30; try { v = Number(localStorage.getItem("rd-live-window")) || 30; } catch (_) { /* default */ } return LIVE_WINS.includes(v) ? v : 30; }
const LIVE_WINS = [10, 15, 30, 60, 360, 1440];
const winWord = (m) => (m >= 60 ? `${Math.round(m / 60)} h` : `${m} min`);
/* Traffic history: the home's download / upload one point a minute for the last 24 hours, saved by RouterDash whether
   or not a page is open. It draws the 6 h and 24 h views and fills the shorter ones after a restart (the live readings
   in memory only reach back to when RouterDash last started). Read again once a minute while Traffic is open. */
const TH = { pts: [], t: 0, busy: false };
function thLoad() {
  if (TH.busy || Date.now() - TH.t < 60000 || state.tab !== "traffic") return;
  TH.busy = true;
  api("/api/traffic/history?hours=24").then((r) => {
    TH.pts = (r.points || []).map(([t, d, u]) => ({ t, down_bps: d, up_bps: u })); TH.t = Date.now(); pb.ltKey = null;
    if (state.tab === "traffic" && !pb.raf) applyLive();
  }).catch(() => { TH.t = Date.now() - 45000; }).finally(() => { TH.busy = false; });
}
/* The points to draw for a window: saved minutes from before the live readings begin, then the live readings. Views
   longer than an hour show the live part as one-minute averages too, so the line has the same grain throughout. */
function thFill(arr, win) {
  const end = arr.length ? arr[arr.length - 1].t : Date.now() / 1000, first = arr.length ? arr[0].t : end;
  const old = TH.pts.filter((p) => p.t >= end - win && p.t < first - 30);
  let cur = arr;
  if (win > 3600 && arr.length > 2) {
    const by = new Map();
    for (const x of arr.slice(0, -1)) { const m = Math.floor(x.t / 60), b = by.get(m) || { t: m * 60 + 30, down_bps: 0, up_bps: 0, n: 0 }; b.down_bps += x.down_bps || 0; b.up_bps += x.up_bps || 0; b.n += 1; by.set(m, b); }
    cur = [...by.values()].map((b) => ({ t: b.t, down_bps: b.down_bps / b.n, up_bps: b.up_bps / b.n })).concat(arr.slice(-1));
  }
  const out = old.concat(cur);
  return { arr: out, w: out.length > 1 && end - out[0].t >= win - 120 ? win : 0 };
}
/* windowSec > 0: a fixed time axis of that many seconds ending at the newest sample (Traffic page: 10 / 15 / 30 /
   60 min) - data fills in from the right; otherwise the axis spans the data there is. */
function sparkline(el, samples, kind = "thru", windowSec = 0) {
  if (!el) return;
  // "nolegend": the tile names its series itself (swatch next to each router's value)
  const C = LIVE_CHARTS[kind], tall = el.classList.contains("tall"), mini = el.classList.contains("mini"),
    multi = C.series.length > 1 && !mini && !el.classList.contains("nolegend");
  if (samples.length < 2) { el.innerHTML = `<span class="muted">${mini ? "…" : "collecting samples…"}</span>`; return; }
  const xl = el.classList.contains("xl");
  const W = 300, H = xl ? 150 : tall ? 84 : mini ? 24 : 40, top = xl ? 8 : mini ? 2 : 4, bottom = mini ? 2 : 3;
  // Placed by time (samples come every 5 s while the page is in view, every 30 s otherwise) and kept inside the plot:
  // only points later than the one before are drawn. Samples without a time (a device's own short history) are
  // spaced evenly, as they are taken at a steady rate.
  const timed = samples.every((s) => typeof s.t === "number");
  if (timed) { let hi = -Infinity; samples = samples.filter((s) => (s.t > hi ? ((hi = s.t), true) : false)); }
  const fixedAxis = timed && windowSec > 0 && samples.length > 0;
  if (fixedAxis) { const end = samples[samples.length - 1].t; samples = samples.filter((s) => s.t >= end - windowSec); }
  if (samples.length < 2) { el.innerHTML = `<span class="muted">${mini ? "…" : "collecting samples…"}</span>`; return; }
  const max = C.fixed || Math.max(C.min || 1, ...samples.flatMap((s) => C.series.map((t) => C.val(s, t.key))));   // of what is shown
  const last = samples[samples.length - 1];
  const t0 = fixedAxis ? last.t - windowSec : timed ? samples[0].t : 0, span = fixedAxis ? windowSec : timed ? Math.max(1, last.t - t0) : 1;
  const x = (i) => Math.min(W, Math.max(0, timed ? ((samples[i].t - t0) / span) * W : (i / (samples.length - 1)) * W));
  const y = (v) => top + (H - top - bottom) * (1 - Math.min(v, max) / max);
  const paths = C.series.map((t) => {
    const line = (xl || (C.fixed === 100 && timed && !mini)) ? sptCurve(samples.map((s, i) => [x(i), y(C.val(s, t.key))])) : samples.map((s, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(C.val(s, t.key)).toFixed(1)}`).join(" ");
    if (xl) return `<path class="spark-area ${t.cls}" d="${line} L${x(samples.length - 1).toFixed(1)},${H} L${x(0).toFixed(1)},${H} Z"/><path class="spark-line ${t.cls}" d="${line}"/>`;
    return `${t.cls === "s1" ? `<path class="spark-area" d="${line} L${x(samples.length - 1).toFixed(1)},${H} L${x(0).toFixed(1)},${H} Z"/>` : ""}<path class="spark-line ${t.cls}" d="${line}"/>
      <circle class="spark-dot ${t.cls}" cx="${W}" cy="${y(C.val(last, t.key)).toFixed(1)}" r="3"/>`;
  }).join("");
  const mins = Math.max(1, Math.round(span / 60));
  // a legend only when there is more than one series (a single series is named by its tile)
  const legend = multi ? `<div class="legend">${C.series.map((t) => `<span><i class="sw ${t.cls}"></i>${t.label} <b>${C.fmt(C.val(last, t.key))}</b> ${C.unit}</span>`).join("")}
    ${tall ? `<span class="muted">${C.fixed ? `0–${C.fixed}${C.unit}` : `scale 0–${C.fmt(max)} ${C.unit}`} · last ${mins} min</span>` : ""}</div>` : "";
  // xl: faint dashed gridlines at a quarter, half and three quarters, their values on the left, and a glowing dot on
  // each line where it is now (HTML, so it stays round in the stretched chart)
  const grid = xl ? [0.25, 0.5, 0.75].map((f) => `<line class="spark-grid" x1="0" x2="${W}" y1="${y(max * f).toFixed(1)}" y2="${y(max * f).toFixed(1)}"/>`).join("") : "";
  const yl = xl ? `<div class="spark-y">${[1, 0.5, 0].map((f) => `<span>${C.fmt(max * f)}</span>`).join("")}</div>` : "";
  const heads = xl ? C.series.map((t) => `<i class="spark-head ${t.cls}" data-x="${(x(samples.length - 1) / W * 100).toFixed(2)}" data-y="${(y(C.val(last, t.key)) / H * 100).toFixed(2)}"></i>`).join("") : "";
  el.innerHTML = `${legend}<div class="spark-plot">${yl}<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img"
    aria-label="${C.series.map((t) => t.label).join(" and ")}, last ${mins} minutes">${grid}${paths}${tall ? `<line class="spark-x" x1="0" x2="0" y1="0" y2="${H}" hidden/>` : ""}</svg>${heads}</div>`;
  $$(".spark-head", el).forEach((h) => { h.style.left = h.dataset.x + "%"; h.style.top = h.dataset.y + "%"; });
  if (!tall) return;
  const plot = $(".spark-plot", el), cross = $(".spark-x", el), tip = $("#tooltip");
  plot.onmousemove = (e) => {
    const r = plot.getBoundingClientRect(), tx = t0 + ((e.clientX - r.left) / r.width) * span;
    let i = 0; samples.forEach((s, k) => { if (Math.abs(s.t - tx) < Math.abs(samples[i].t - tx)) i = k; });
    const s = samples[i]; cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.removeAttribute("hidden");
    tip.innerHTML = `<b>${new Date(s.t * 1000).toLocaleTimeString()}</b>${C.series.map((t) => `<div><i class="sw ${t.cls}"></i>${t.label}: ${C.fmt(C.val(s, t.key))} ${C.unit}</div>`).join("")}`;
    tip.hidden = false; tip.style.left = Math.min(e.clientX + 14, innerWidth - 220) + "px"; tip.style.top = e.clientY + 14 + "px";
  };
  plot.onmouseleave = () => { tip.hidden = true; cross.setAttribute("hidden", ""); };
}
/* Jio Gateway WAN health. Its byte counters are not usable as totals: they are 32-bit (wrap at 4 GB)
   and, measured against the live WAN speed, miss ~90% of traffic (hardware fast path). Packet drop and
   error counts and the link uptime are still meaningful, so that is what this tile shows. */
function wanHealthTile(wan) {
  if (!wan) return tile({ icon: "fiber", label: "Jio Gateway WAN Health", value: "—", meta: "Jio Gateway not read" });
  const drops = (wan.drop_rx || 0) + (wan.drop_tx || 0), errs = (wan.err_rx || 0) + (wan.err_tx || 0), bad = drops + errs > 0;
  const up = (wan.uptime || "").replace(/ Days? /, "d ").replace(/:(\d\d):\d\d$/, "h $1m");
  return tile({ icon: "fiber", label: "Jio Gateway WAN Health", tone: bad ? "warn" : "ok",
    valueHtml: `<span class="status-line"><span class="pulse ${bad ? "bad" : "ok"}"></span>${bad ? "Issues" : "Healthy"}</span>`,
    meta: `${drops} dropped · ${errs} errors · link up ${esc(up)}` });
}
/* Per-client real-time rates (the TP-Link app's client list), same 5 s sampling, same session. */
const fmtRate = (bps) => { if (!bps) return "0"; return bps < 1048576 ? `${(bps / 1024).toFixed(bps < 10240 ? 1 : 0)} Kbps` : `${(bps / 1048576).toFixed(bps < 104857600 ? 1 : 0)} Mbps`; };
// fixed-width badges (class "fixed-*") so 5 s updates never shift the table columns
const signalChip = (dbm) => dbm == null ? `<span class="chip neutral fixed-sig">—</span>` : chip(`${dbm >= -60 ? "ok" : dbm >= -70 ? "info" : "warn"} fixed-sig`, `${dbm} dBm`);
/* A rename shows at once in the TP-Link Router clients card, the live table and the overview - no full refresh. */
const macKey = (m) => (m || "").toUpperCase().replace(/-/g, ":");
function applyRename(mac, name) {
  const k = macKey(mac), fix = (list) => (list || []).forEach((c) => { if (macKey(c.mac) === k) c.name = name; });
  fix(state.summary?.tplink?.clients); fix(live.clients);
  const dd = state.dev?.data; if (dd) { if (dd.names) dd.names[k] = name; if (state.dev.mac === k && dd.controls) dd.controls.name = name; }
  renderAll(); renderLiveClients();
}
function liveClientsTable() {
  const rows = live.clients;
  if (!rows) return `<div class="empty">Waiting for the first sample…</div>`;
  if (!rows.length) return `<div class="empty">No clients online</div>`;
  const max = Math.max(1, ...rows.flatMap((c) => [c.down_bps, c.up_bps]));
  const active = rows.filter((c) => c.down_bps + c.up_bps > 0).length;
  const totDown = rows.reduce((a, c) => a + c.down_bps, 0), totUp = rows.reduce((a, c) => a + c.up_bps, 0);
  const bar = (v, cls) => `<div class="rate"><span>${esc(fmtRate(v))}</span><i class="rbar ${cls}" data-w="${(v / max) * 100}"></i></div>`;
  return `<p class="hint">${rows.length} online · ${active} moving data · total ${esc(fmtRate(totDown))} ↓ / ${esc(fmtRate(totUp))} ↑ · bars share one scale (0–${esc(fmtRate(max))})</p>
    <div class="tablewrap"><table class="clients-live"><thead><tr><th>Device</th><th>Band</th><th><i class="sw s1"></i> Download</th><th><i class="sw s2"></i> Upload</th><th>Last ${winWord(liveWindow())}</th><th>Link</th><th>Online</th><th>Used</th></tr></thead><tbody>
    ${rows.map((c, i) => `<tr class="${c.down_bps + c.up_bps ? "" : "idle"}" data-mac="${esc(c.mac)}">
      <td><div class="devname"><div class="dev"><strong>${esc(c.name)}</strong><span class="muted small">${esc([c.type, c.ip].filter(Boolean).join(" · "))}${c.guest ? " · guest" : ""}</span></div>
        <button class="btn small ghost icon" data-act="client-rename" data-mac="${esc(c.mac)}" data-name="${esc(c.name)}" title="Rename ${esc(c.name)}" aria-label="Rename ${esc(c.name)}">${ico("edit")}</button>
        <button class="btn small dvbtn" data-act="dv-open" data-mac="${esc(c.mac)}" title="Usage, apps and controls for ${esc(c.name)}">${ico("chart")}Details</button></div></td>
      <td><div class="row nowrap">${chip(`${c.band === "Wired" ? "neutral" : /5|6|MLO/.test(c.band) ? "info" : "neutral"} fixed-band`, c.band || "?")}${signalChip(c.signal)}</div></td>
      <td>${bar(c.down_bps, "s1")}</td><td>${bar(c.up_bps, "s2")}</td>
      <td><div class="spark mini" data-ci="${i}"></div></td>
      <td class="muted small">${c.link_rx_mbps || c.link_tx_mbps ? `${c.link_rx_mbps ?? "?"}/${c.link_tx_mbps ?? "?"} Mbps` : "—"}</td>
      <td class="small">${esc(fmtUptime(c.online_s))}</td><td class="small">${esc(fmtBytes(c.usage))}</td></tr>`).join("")}
    </tbody></table></div>`;
}
function renderLiveClients() {
  updateDeviceNow();
  const box = $("#live-clients-body"); if (!box) return;
  const rows = live.clients || [], key = `${liveWindow()}#` + rows.map((c) => [c.mac, c.name, c.type, c.ip, c.guest].join("|")).sort().join(";");
  const tb = $("table.clients-live tbody", box);
  if (tb && key === pb.tKey && tb.rows.length === rows.length) {
    const want = rows.map((c) => c.mac), have = [...tb.rows].map((tr) => tr.dataset.mac);
    if (want.join() !== have.join()) {           // re-sorted: rows slide to their new places
      const top = new Map([...tb.rows].map((tr) => [tr.dataset.mac, tr.getBoundingClientRect().top]));
      const byMac = new Map([...tb.rows].map((tr) => [tr.dataset.mac, tr]));
      want.forEach((m) => tb.appendChild(byMac.get(m)));
      [...tb.rows].forEach((tr) => { const dy = top.get(tr.dataset.mac) - tr.getBoundingClientRect().top; if (!dy) return;
        tr.style.transition = "none"; tr.style.transform = `translateY(${dy}px)`; tr.getBoundingClientRect();
        tr.style.transition = "transform .5s cubic-bezier(.2,.7,.2,1)"; tr.style.transform = ""; });
    }
    rows.forEach((c, i) => { const cells = tb.rows[i].cells;
      cells[1].innerHTML = `<div class="row nowrap">${chip(`${c.band === "Wired" ? "neutral" : /5|6|MLO/.test(c.band) ? "info" : "neutral"} fixed-band`, c.band || "?")}${signalChip(c.signal)}</div>`;
      $(".spark.mini", cells[4]).dataset.ci = i;
      cells[5].textContent = c.link_rx_mbps || c.link_tx_mbps ? `${c.link_rx_mbps ?? "?"}/${c.link_tx_mbps ?? "?"} Mbps` : "—";
      cells[6].textContent = fmtUptime(c.online_s); cells[7].textContent = fmtBytes(c.usage); });
  } else {
    pb.tKey = key; box.innerHTML = liveClientsTable();
    $$(".rbar[data-w]", box).forEach((b) => { b.style.width = `${Math.max(b.dataset.w > 0 ? 2 : 0, b.dataset.w)}%`; });
  }
  $$(".spark.mini[data-ci]", box).forEach((el) => {
    const c = live.clients[el.dataset.ci];
    sparkline(el, (c.hist || []).map(([d, u, t]) => ({ down_bps: d, up_bps: u, t })), "thru", liveWindow() * 60);
  });
  pbPaint(true);
}
/* ---- Overview: Traffic tile. Today comes with the live samples (every 30 s); 7 and 30 days are read when picked and
   kept 5 minutes. The week's daily average is read once in the background, so today can be set against a typical day. */
const TR_P = [["today", "Today"], ["week", "7 Days"], ["month", "30 Days"]];
function trPeriod() { let v = "today"; try { v = localStorage.getItem("rd-ov-traffic") || "today"; } catch (_) { /* default */ } return TR_P.some(([k]) => k === v) ? v : "today"; }
function trFetch(period) {
  const c = state.ovTr = state.ovTr || {};
  const e = c[period]; if (e && (e.busy || Date.now() - e.t < 300000)) return;
  c[period] = { ...(e || {}), busy: true, t: e?.t || 0 };
  api(`/api/traffic?period=${period}`).then((r) => { c[period] = { data: r, t: Date.now() }; })
    .catch((err) => { c[period] = { ...(c[period] || {}), busy: false, error: err.message, t: Date.now() - 240000 }; })
    .finally(() => { const t = $("#live-traffic"); if (t) { t.outerHTML = trafficTile(state.summary?.tplink?.traffic || {}); trBars(); } });
}
function trBars() { $$("#live-traffic .trt-bars i[data-h]").forEach((x) => { x.style.height = `${Math.max(x.classList.contains("zero") ? 0 : 4, Number(x.dataset.h))}%`; delete x.dataset.h; }); }
function trafficTile(today) {
  const period = trPeriod(), c = state.ovTr = state.ovTr || {};
  if (period !== "today") trFetch(period);
  if (!c.week?.data) trFetch("week");                       // for "a typical day"
  const tr = period === "today" ? today : c[period]?.data;
  const seg = `<div class="seg tiny trt-seg" role="group" aria-label="Traffic period">${TR_P.map(([k, l]) =>
    `<button data-act="ov-tr" data-v="${k}" aria-pressed="${k === period}">${l}</button>`).join("")}</div>`;
  const head = `<div class="top"><span class="label">Traffic</span>${seg}</div>`;
  if (!tr || !tr.buckets) return `<div class="card tile trt stale" id="live-traffic">${head}<div class="value">…</div><div class="meta">${esc(c[period]?.error || "Reading the TP-Link Router…")}</div></div>`;
  if (tr.enabled === false) return `<div class="card tile trt" id="live-traffic">${head}<div class="value small">Off</div><div class="meta">Traffic statistics are off on the TP-Link Router</div></div>`;
  const v = splitBytes(tr.total), b = tr.buckets || [], n = b.length, now = new Date();
  const cur = period === "today" ? now.getHours() : n - 1, max = Math.max(1, ...b.map((x) => x.total || 0));
  const perDay = c.week?.data ? c.week.data.total / 7 : 0;
  let cmp = "";
  if (period === "today" && perDay) cmp = `<b>${Math.round((tr.total / perDay) * 100)}%</b> of a typical day (${esc(fmtBytes(perDay))})`;
  else if (period !== "today") cmp = `About <b>${esc(fmtBytes(tr.total / Math.max(1, b.filter((x) => x.total).length)))}</b> a day`;
  const top = (tr.top_devices || [])[0];
  const lbl = period === "today" ? ["12 AM", "6 AM", "12 PM", "6 PM", ""]
    : period === "week" ? b.map((_, i) => { const dt = new Date(now); dt.setDate(dt.getDate() - (n - 1 - i)); return i === n - 1 ? "Today" : dt.toLocaleDateString([], { weekday: "short" }); })
    : [(() => { const dt = new Date(now); dt.setDate(dt.getDate() - (n - 1)); return dt.toLocaleDateString([], { day: "numeric", month: "short" }); })(), "", "", "", "Today"];
  c.cur = { period, b, n };
  return `<div class="card tile trt" id="live-traffic">${head}
    <div class="trt-num"><div class="value">${tileValue(v.v, v.u)}</div>${cmp ? `<div class="trt-cmp">${cmp}</div>` : ""}</div>
    <div class="trt-bars ${period}">${b.map((x, i) => `<i data-i="${i}" class="${i === cur ? "now" : i > cur ? "later" : ""}${x.total ? "" : " zero"}" data-h="${((x.total || 0) / max) * 100}"></i>`).join("")}</div>
    <div class="trt-axis ${period}">${lbl.map((t) => `<span>${esc(t)}</span>`).join("")}</div>
    <div class="meta">${top ? `Top: <b>${esc(top.name)}</b> · ${tr.total ? Math.round((top.bytes / tr.total) * 100) : 0}% · ${esc(fmtBytes(top.bytes))}` : "No device traffic yet"}</div></div>`;
}
document.addEventListener("mousemove", (e) => {
  const bar = e.target.closest?.(".trt-bars i[data-i]"), tip = $("#tooltip");
  if (!bar) { if (tip?.dataset.trt) { tip.hidden = true; delete tip.dataset.trt; } return; }
  const c = state.ovTr?.cur; if (!c) return;
  const i = Number(bar.dataset.i), x = c.b[i] || {}, now = new Date();
  let when;
  if (c.period === "today") { const a = new Date(now); a.setHours(i, 0, 0, 0); const z = new Date(a.getTime() + 3600e3), f = (d) => d.toLocaleTimeString([], { hour: "numeric" });
    when = `${f(a)}–${f(z)}${i === now.getHours() ? " · so far" : ""}`; }
  else { const dt = new Date(now); dt.setDate(dt.getDate() - (c.n - 1 - i)); when = i === c.n - 1 ? "Today so far" : dt.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" }); }
  const tops = (x.top || []).filter((t) => t.bytes && t.name && t.name !== "unknow");
  tip.innerHTML = `<div class="tiprow head"><span>${esc(when)}</span><b>${esc(fmtBytes(x.total || 0))}</b></div>`
    + tops.map((t) => `<div class="tiprow"><span>${esc(t.name)}</span><b>${esc(fmtBytes(t.bytes))}</b></div>`).join("")
    + (x.other ? `<div class="tiprow"><span class="muted">Everything else</span><b>${esc(fmtBytes(x.other))}</b></div>` : "");
  tip.dataset.trt = "1"; tip.hidden = false;
  tip.style.left = Math.min(e.clientX + 14, innerWidth - 240) + "px"; tip.style.top = e.clientY + 14 + "px";
});
/* Today's traffic arrives every 30 s with the live samples (same TP-Link session). */
function applyLiveTraffic(tr) {
  live.trafficT = tr.t;
  if (state.summary?.tplink && !state.summary.tplink.error) state.summary.tplink.traffic = tr;
  const t = $("#live-traffic");
  if (t && trPeriod() === "today") { t.outerHTML = trafficTile(tr); trBars(); }
  if (state.traffic.period === "today") { state.traffic.data = tr; if (state.tab === "traffic") renderTraffic(); }
  // the Apps view of today keeps up too, but at most once a minute (it is a separate read)
  if (state.tab === "traffic" && state.traffic.view === "apps" && state.traffic.period === "today" && Date.now() - state.traffic.appsT > 60000) loadTrafficApps("today");
}
const stat = (arr) => ({ avg: arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0, peak: arr.length ? Math.max(...arr) : 0 });
function applyLive() {
  const s = live.samples[live.samples.length - 1];
  const badge = $("#live-badge");
  badge.className = "rchip " + (live.error ? "error" : s ? "done live" : "reading");
  badge.innerHTML = `<span class="dot"></span><span class="rc-text">${live.error ? "live: error" : s ? "Live" : "Live…"}</span>`;
  const jioState = live.jio?.alive === true ? `Jio Gateway session kept alive (checked ${timeAgo(live.jio.last)})`
    : live.jio?.alive === false ? "Jio Gateway keep-alive failed - next action logs in again" : "Jio Gateway: connecting";
  badge.title = (live.error || (s ? `TP-Link sampled every 5 s - last ${new Date(s.t * 1000).toLocaleTimeString()}` : "Waiting for the first TP-Link sample")) + "\n" + jioState;
  if (!s) return;
  const ov = recent(10);                       // Overview tiles: the last 10 minutes
  const down = ov.map((x) => ((x.down_bps || 0) + (x.up_bps || 0)) / 1048576);       // Live Throughput: download + upload
  const set = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };
  const t = $("#live-tput");
  if (t) { if (!pb.raf) $(".value", t).innerHTML = tputHtml((s.down_bps || 0) + (s.up_bps || 0)); $(".meta", t).textContent = `Peak ${Math.max(...down).toFixed(1)} Mbps down + up in the last ${liveMins(ov)} min`; }
  if (!pb.raf) { sparkline($("#spark"), ov); sparkline($("#spark-tp"), ov); }
  if (!pb.raf) { const f = thFill(recent(Math.min(liveWindow(), 61)), liveWindow() * 60); sparkline($("#spark-traffic"), f.arr, "thru", f.w); }   // Traffic: drawn by the playback while it runs
  if (!pb.raf) sparkline($("#spark-load"), ov, "load");
  for (const k of ["cpu", "mem"]) {
    const el = $(`#live-${k}-tile`); if (!el) continue;
    const st = stat(ov.map((x) => x[k] || 0));
    if (!pb.raf) setLoadHalf(`live-${k}-tp`, s[k]);        // only the TP-Link half: the Jio half changes when its reading does
    $(".meta", el).textContent = `TP-Link avg ${Math.round(st.avg)}% · peak ${st.peak}% · last ${liveMins(ov)} min`;
  }
  if (!pb.raf) drawLoadSparks();
  const set2 = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  if (!pb.raf) set2("flow-load", `CPU ${s.cpu ?? "?"}% · Mem ${s.mem ?? "?"}%`); set2("flow-clients", s.clients); set2("flow-wg", s.wg_connected.length); { const t = document.getElementById("flow-total"); if (t) { const d = npDevices(undefined, undefined, s.clients); if (t.textContent !== String(d.n)) t.textContent = d.n; t.title = d.title; } }
  if (!pb.raf) ltPaint(s.down_bps, s.up_bps);
  const c = $("#live-clients");
  if (c) {
    $(".value", c).innerHTML = tileValue(s.clients, "on Home Network");
    const old = $(".bandbar", c); if (old) { old.nextElementSibling?.remove(); old.remove(); }
    $(".meta", c).insertAdjacentHTML("beforebegin", bandBar(s.clients_5g, s.clients_24g, s.clients)); attachCharts(c);
  }
  const w = $("#live-wg");
  if (w && state.summary?.tplink?.wireguard?.enabled) {
    $(".value", w).innerHTML = wgValue(s.wg_connected.length);
    // the device rows and bar follow the same live list as the count (they were only drawn with the summary)
    const names = new Set(s.wg_connected.map((c) => c.user));
    $$("[data-peer]", w).forEach((p) => { const on = names.has(p.dataset.peer); p.classList.toggle("on", on); const st = $(".wgp-st", p); if (st) st.textContent = on ? "online" : "offline"; });
    state.summary.tplink.wireguard.connected = s.wg_connected;
  }
  if (!pb.raf) { set("live-down", tileValue(fmtMbps(s.down_bps), "Mbps")); set("live-up", tileValue(fmtMbps(s.up_bps), "Mbps")); }
  const cpu = pb.raf ? null : $("#live-cpu"), mem = pb.raf ? null : $("#live-mem");
  if (cpu) { cpu.style.width = `${s.cpu || 0}%`; $("#live-cpu-t").textContent = `CPU ${s.cpu ?? "?"}%`; }
  if (mem) { mem.style.width = `${s.mem || 0}%`; $("#live-mem-t").textContent = `Memory ${s.mem ?? "?"}%`; }
  tptPaint();
  // keep the WireGuard tab's "connected now" tile current without re-rendering its forms
  applyLiveWg(s.wg_connected);
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") pollLive(); });

// ---- Apps: icons (Simple Icons, CC0 - appicons.js) and the TP-Link Router's own app categories ---------------
const APP_CAT = {
  app_stores: ["App stores", "download", "App and update downloads"], chat_messaging: ["Chat & messaging", "chat", "Messaging, email and calls"],
  education: ["Education", "book", "Learning and school sites"], file_sharing: ["File sharing", "folder", "Cloud storage, downloads and peer-to-peer"],
  gaming: ["Gaming", "gamepad", "Online games, game stores and consoles"], health_fitness: ["Health & fitness", "heart", "Health and fitness apps"],
  information_reading: ["News & reading", "book", "News, reference and reading"], online_shopping: ["Online shopping", "cart", "Shops and marketplaces"],
  others: ["Other", "apps", "Not in one of the router's groups"], productivity_finance: ["Productivity & finance", "briefcase", "Work, office and banking"],
  social: ["Social", "users", "Social networks and communities"], streaming_media: ["Streaming media", "film", "Video and music streaming"],
  utilities: ["Utilities", "wand", "Tools, system and background services"], online_conferences: ["Online meetings", "video", "Video calls and meetings"],
};
const appKey = (n) => String(n || "").toLowerCase().replace(/&/g, "and").replace(/\+/g, "plus").replace(/[^a-z0-9]/g, "");
const appBrand = (name) => (typeof APP_ICONS !== "undefined" && APP_ICONS[appKey(name)]) || null;
/* An app's icon:
   - its official logo (Simple Icons) in the brand's own colour - the text colour when that is too dark or too light;
   - for brands with no logo there (Microsoft, Amazon, Adobe ...), a tile in the brand's colour with its initials;
   - for every other app, a tile with its initials in a colour of its own (the same app always gets the same one). */
const APP_TILE = ["4F46E5", "0F766E", "B45309", "BE185D", "1D4ED8", "7C3AED", "15803D", "C2410C", "0E7490", "A21CAF", "475569", "B91C1C"];
const hexLum = (h) => { const n = parseInt(h, 16); return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; };
function appInitials(name) {
  const w = String(name || "?").replace(/[^\p{L}\p{N} ]+/gu, " ").split(" ").filter((x) => x && !/^(the|services?|group|inc|app|online|of|for|and)$/i.test(x));
  const ws = w.length ? w : [String(name || "?")];
  return (ws.length > 1 ? ws[0][0] + ws[1][0] : ws[0].slice(0, 1)).toUpperCase();
}
function appTile(hex, name) {
  const ini = appInitials(name), fg = hexLum(hex) > 0.6 ? "#0e1525" : "#ffffff";
  return `<span class="appico initials"><svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#${hex}"/>`
    + `<text x="12" y="12" dy=".36em" text-anchor="middle" font-size="${ini.length > 1 ? 10.5 : 13}" font-weight="700" fill="${fg}">${esc(ini)}</text></svg></span>`;
}
function appIcon(a) {
  const hit = appBrand(a.name);
  if (hit && /^[0-9A-F]{6}$/i.test(hit[0])) {
    if (!hit[1]) return appTile(hit[0].toUpperCase(), hit[2] || a.name);
    const lum = hexLum(hit[0]), fill = lum < 0.2 || lum > 0.85 ? "currentColor" : `#${hit[0]}`;
    return `<span class="appico"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="${fill}" d="${esc(hit[1])}"/></svg></span>`;
  }
  let h = 0; for (const ch of appKey(a.name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return appTile(APP_TILE[h % APP_TILE.length], a.name);
}
const appCats = (a) => (a.categories || []).map((c) => APP_CAT[c]?.[0] || c).join(" · ");
const pctOf = (v, t) => { if (!t) return ""; const p = (v / t) * 100; return p >= 10 ? `${Math.round(p)}%` : p >= 1 ? `${p.toFixed(1)}%` : "<1%"; };
const splitBar = (x, max) => `<div class="bar split" data-w="${(x.bytes / max) * 100}" title="${esc(`down ${fmtBytes(x.down)} · up ${fmtBytes(x.up)}`)}"><i class="dn" data-w="${x.bytes ? (x.down / x.bytes) * 100 : 0}"></i></div>`;
/* One row per app: icon, name (opens "which devices used it"), the router's group for it, share of the total, bar. */
function appRows(list, total) {
  const max = Math.max(1, ...list.map((a) => a.bytes));
  return list.map((a) => `<div class="hbar app"><span class="name"><button class="linkbtn" data-act="app-open" data-appid="${esc(a.appid)}" data-name="${esc(a.name)}" title="Which devices used ${esc(a.name)}">${appIcon(a)}<span class="nm">${esc(a.name)}</span></button>
    ${a.categories?.length ? `<span class="muted small cat">${esc(appCats(a))}</span>` : ""}<span class="share">${pctOf(a.bytes, total)}</span></span>
    <div class="track">${splitBar(a, max)}<span class="val">${fmtBytes(a.bytes)}</span></div></div>`).join("");
}
const unknownRow = (unk, total) => unk.bytes ? `<div class="unkrow"><span><i class="sw su"></i>Not recognised</span><span class="muted small">${pctOf(unk.bytes, total)} of the total</span><b>${fmtBytes(unk.bytes)}</b></div>
    <p class="hint">The router couldn't name this traffic. It's often VPNs, QUIC or other encrypted connections.</p>` : "";
const downUpKey = `<span class="muted small"><i class="sw s1"></i> down <i class="sw s1 up"></i> up</span>`;
function topAppsCard(ap) {
  if (!ap) return card("apps", "Top apps", `<p class="muted">Reading app statistics…</p>`, "", "stale");
  const all = ap.top_apps || [], list = all.slice(0, 5), unk = ap.unknown || { bytes: 0 };
  return card("apps", "Top apps", list.length || unk.bytes
    ? `<div class="hbars">${appRows(list, ap.total)}</div><p class="hint">${all.length > 5 || unk.bytes ? "The top 5. All Apps lists the rest. " : ""}Click an app to see which devices used it.</p>`
    : `<div class="empty">No app data for this period yet</div>`, list.length ? `${downUpKey}${allBtn("apps")}` : "");
}
function topDevicesCard(tr) {
  if (!tr?.top_exact) {          // older reading: built from each period's top two devices
    const list = (tr?.top_devices || []).filter((d) => d.name && d.name !== "unknow");
    const max = Math.max(1, ...list.map((d) => d.bytes));
    return card("users", "Top devices", list.length ? `<div class="hbars">${list.map((d) => `<div class="hbar"><span class="name" title="${esc(d.name)}">${esc(d.name)}</span>
      <div class="track"><div class="bar" data-w="${(d.bytes / max) * 100}"></div><span class="val">${fmtBytes(d.bytes)}</span></div></div>`).join("")}</div>
      <p class="hint">Built from each period's top two devices, so smaller users are under-counted.</p>` : `<div class="empty">No per-device data yet</div>`);
  }
  const list = tr.top_devices, max = Math.max(1, ...list.map((d) => d.bytes));
  return card("users", "Top devices", list.length ? `<div class="hbars">${list.map((d) => `<div class="hbar app"><span class="name">
      <button class="linkbtn" data-act="dv-open" data-mac="${esc(d.mac)}" title="Details for ${esc(d.name || d.mac)}"><span class="nm">${esc(d.name || d.mac)}</span></button>
      ${d.type ? `<span class="muted small cat">${esc(d.type)}</span>` : ""}<span class="share">${pctOf(d.bytes, tr.total)}</span></span>
      <div class="track">${splitBar(d, max)}<span class="val">${fmtBytes(d.bytes)}</span></div></div>`).join("")}</div>
      <p class="hint">The router lists its top ${list.length}. Click a device for its usage, apps and controls.</p>` : `<div class="empty">No per-device data yet</div>`,
    list.length ? `${downUpKey}${allBtn("devices")}` : allBtn("devices"));
}
/* Which devices used one app (the router lists its top 5) - opened from an app's name. */
function openApp(appid, name) {          // the usage report, opened on this app's devices; Back shows All apps
  openReport({ view: "apps", period: state.dev ? state.dev.period : state.traffic.period, q: "", stack: [{ kind: "app", appid: String(appid), name }] });
}

// ---- Traffic > one device: usage, apps, speed limit, priority, isolation, internet access ----------------------
/* Opened with "Details" (live clients, top devices, an app's devices). Everything comes from the TP-Link Router's
   own Traffic Statistics, Clients, QoS, Device Isolation and Access Control; changes go through the same requests
   its web page sends. Speed limit and priority need the device to be connected (the router keeps them per client). */
let devSeq = 0;
function openDevice(mac, period, from) {      // from "netmap" / "report": its back button returns there
  state.dev = { mac: macKey(mac), period: period || state.dev?.period || state.traffic.period || "today", data: null, error: null, from: from || "" };
  if (state.tab !== "traffic") showTab("traffic"); else { renderTraffic(); window.scrollTo({ top: 0 }); }
  loadDevice();
}
async function loadDevice() {
  const dv = state.dev; if (!dv) return;
  const seq = ++devSeq; dv.loading = true; renderTraffic();
  try {
    const r = await api(`/api/tplink/device?mac=${encodeURIComponent(dv.mac)}&period=${dv.period}`);
    if (seq === devSeq && state.dev === dv) { dv.data = r; dv.error = null; }
  } catch (e) { if (seq === devSeq && state.dev === dv) dv.error = e.message; }
  finally { if (seq === devSeq && state.dev === dv) { dv.loading = false; if (state.tab === "traffic") renderTraffic(); } }
}
const liveOf = (mac) => (live.clients || []).find((c) => macKey(c.mac) === mac);
const devName = (dv) => liveOf(dv.mac)?.name || dv.data?.controls?.name || dv.data?.names?.[dv.mac] || dv.mac;
const kbps = (v) => v == null || v < 0 ? "No limit" : v >= 1024 ? `${+(v / 1024).toFixed(2)} Mbps` : `${v} Kbps`;
function devNow() {
  const c = liveOf(state.dev?.mac || "");
  return c ? devNowHtml(fmtMbps(c.down_bps), fmtMbps(c.up_bps)) : tileValue("Offline");
}
// "↓ 61.8 Mbps  ↑ 101 Mbps": bold arrows in the Network Path lanes' blue and orange
const devNowHtml = (d = "", u = "") => `<i class="dk dn" title="Download">${ico("down")}</i><span class="dvn-d">${esc(d)}</span><span class="unit">Mbps</span>`
  + `<i class="dk up" title="Upload">${ico("up")}</i><span class="dvn-u">${esc(u)}</span><span class="unit">Mbps</span>`;
function updateDeviceNow() { if (pb.raf) return; const el = $("#dv-now .value"); if (el) el.innerHTML = devNow(); }   // playback draws it while running
/* Device page "Right Now": the device's own speeds from the live stream, played back with the Traffic chart. */
function pbDevNow() {
  const mac = state.dev?.mac, el = $("#dv-now .value"); if (!mac || !el) return;
  const c = liveOf(mac); if (!c) { if (el.dataset.off !== "1") { el.innerHTML = tileValue("Offline"); el.dataset.off = "1"; } return; }
  const dn = pbCl(mac, 1) ?? c.down_bps, up = pbCl(mac, 2) ?? c.up_bps;
  if (el.dataset.off !== "0" || !$(".dvn-d", el)) { el.innerHTML = devNowHtml(); el.dataset.off = "0"; }
  const d = $(".dvn-d", el), u = $(".dvn-u", el), td = fmtMbps(dn), tu = fmtMbps(up);
  if (d && d.textContent !== td) d.textContent = td; if (u && u.textContent !== tu) u.textContent = tu;
}
// the Network Map's distance estimate for one device (TP-Link Wi-Fi only), e.g. "≈ 6–11 m from the router · next room"
function devDistTxt(c) {
  if (!c.online || typeof c.signal !== "number" || !nmDmCfg().on) return "";
  const x = nmDist({ kind: "tp", sig: c.signal, net: nmNet(c.band), mac: macKey(c.mac || "") });
  return x ? `${x.range} from the router · ${x.word}` : "";
}
function renderDevice() {
  const el = $("#tab-traffic"), dv = state.dev, r = dv.data, name = devName(dv);
  // top bar: back on the left, this device's name in the middle, the period on the right (no device picker:
  // another device is one click away from wherever you came from)
  const seg = `<div class="seg" role="group" aria-label="Period">${["today", "week", "month"].map((p) => `<button data-act="dv-period" data-period="${p}" aria-pressed="${p === dv.period}">${p[0].toUpperCase() + p.slice(1)}</button>`).join("")}</div>`;
  const dvLive = liveOf(dv.mac), type = dvLive?.type || r?.controls?.type || "";
  const head = `<div class="dvbar"><button class="btn small ghost" data-act="dv-back">${ico("reply")}${dv.from === "netmap" ? "Network Map" : dv.from === "report" ? "Usage report" : "All traffic"}</button>
    <div class="dvtitle"><strong>${esc(name)}</strong><span class="muted small">${esc([type, dvLive ? "online" : "offline"].filter(Boolean).join(" · "))}</span></div>
    <div class="dvright">${dv.loading ? `<span class="muted small">Reading from the TP-Link Router…</span>` : ""}${seg}</div></div>`;
  if (!r) { el.innerHTML = head + (dv.error ? `<div class="mt">${errCard(dv.error)}</div>` : `<div class="empty mt">Reading ${esc(name)} from the TP-Link Router…</div>`); return; }
  const u = r.usage, c = r.controls, stale = dv.loading ? "stale" : "";
  const down = u.buckets.reduce((a, b) => a + b.down, 0), up = u.buckets.reduce((a, b) => a + b.up, 0);
  const labels = bucketLabels(dv.period, u.buckets.length);
  const data = u.buckets.map((b, i) => ({ label: labels[i], value: b.total,
    range: dv.period === "today" ? `${String(i).padStart(2, "0")}:00 – ${String((i + 1) % 24).padStart(2, "0")}:00` : labels[i],
    segs: [{ name: "Upload", label: "Upload", group: true, bytes: b.up, cls: "s2" }, { name: "Download", label: "Download", group: true, bytes: b.down, cls: "s1" }] }));
  const per = dv.period === "today" ? "hour" : "day", T = splitBytes(u.total), D = splitBytes(down), U = splitBytes(up);
  const lc = liveOf(dv.mac);
  const info = kv([["Name", name], ["IP", c.ip || lc?.ip, 1], ["MAC", dv.mac, 1], ["Type", c.type || lc?.type],
    ["Connection", c.online ? [c.band, c.guest ? "guest network" : ""].filter(Boolean).join(" · ") : "not connected"],
    ["Signal", c.signal != null ? `${c.signal} dBm · ${nmSigWord(c.signal)}` : ""], ["Distance", devDistTxt({ ...c, mac: dv.mac })], ["Link rate", c.link_rx_mbps || c.link_tx_mbps ? `${c.link_rx_mbps ?? "?"} / ${c.link_tx_mbps ?? "?"} Mbps` : ""],
    ["Online for", c.online ? fmtUptime(c.online_s) : ""], ["Used since joining", c.online ? fmtBytes(c.usage) : ""]]);
  const apps = r.apps || { apps: [], unknown: { bytes: 0 } };
  el.innerHTML = `${head}
    <div class="g4 mt ${stale}">
      ${tile({ icon: "chart", label: `Total · ${{ today: "Today", week: "Last 7 Days", month: "Last 30 Days" }[dv.period]}`, value: T.v, unit: T.u, tone: "violet", meta: `average ${fmtBytes(u.average)} per ${per}` })}
      ${tile({ icon: "down", label: "Downloaded", value: D.v, unit: D.u, meta: u.total ? `${pctOf(down, u.total)} of this device's traffic` : "" })}
      ${tile({ icon: "up", label: "Uploaded", value: U.v, unit: U.u, meta: u.total ? `${pctOf(up, u.total)} of this device's traffic` : "" })}
      ${tile({ icon: "activity", label: "Right Now", valueHtml: devNow(), id: "dv-now", meta: lc ? "live" : c.online ? "connected" : "not connected right now" })}
    </div>
    <div class="g3 mt ${stale}">
      ${card("chart", `${name} · ${{ today: "today by hour", week: "this week by day", month: "this month by day" }[dv.period]}`, u.total
        ? `<div class="chart" data-chart='${esc(JSON.stringify(data))}'></div>` : `<div class="empty">No traffic from this device in this period</div>`,
        `<span class="muted">${fmtBytes(u.total)} total</span>`, "span2")}
      ${card("info", "Device", info, c.online ? `<button class="btn small ghost" data-act="client-rename" data-mac="${esc(dv.mac)}" data-name="${esc(name)}">${ico("edit")}Rename</button>` : "")}
    </div>
    <div class="g3 mt ${stale}">
      ${card("apps", "Apps Used", apps.apps.length || apps.unknown.bytes
        ? `<div class="hbars">${appRows(apps.apps, u.total)}</div>${unknownRow(apps.unknown, u.total)}<p class="hint">The router's top ${apps.apps.length} for this period. All Apps lists every app it named for this device, hour by hour.</p>`
        : `<div class="empty">No app data for this device in this period</div>`,
        apps.apps.length ? `${downUpKey}<button class="btn small" data-act="dv-apps-all" title="Every app ${esc(name)} used, for today, 7 or 30 days">${ico("apps")}All Apps</button>` : "")}
      ${devLimitCard(r)}
      ${devAccessCard(r)}
    </div>`;
  attachCharts(el); applyMeters(el);
}
function devLimitCard(r) {
  const c = r.controls, l = c.limit;
  if (!c.online || !l) return card("zap", "Speed Limit", `<p class="muted">Not connected right now. The router sets a speed limit only on a connected device.</p>`);
  const cap = c.limit_max_kbps || {};
  // One panel per direction: a ring showing the cap against the most the router allows (a full, faint ring when there
  // is no limit), the cap in figures under it, and what that means
  const side = (dir, label, v, max) => {
    const set = l.on && v != null && v >= 0;
    const pct = set && max ? Math.max(1, Math.min(100, (v / max) * 100)) : 100;
    const C = 2 * Math.PI * 44;
    return `<div class="lim ${dir}${set ? " set" : ""}"><span class="k">${ico(dir === "d" ? "down" : "up")}${label}</span>
      <svg class="ring" viewBox="0 0 110 110" aria-hidden="true"><circle class="tr" cx="55" cy="55" r="44"/>
        <circle class="ar" cx="55" cy="55" r="44" stroke-dasharray="${((pct / 100) * C).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 55 55)"/>
        <text x="55" y="${set ? 60 : 67}" text-anchor="middle" class="${set ? "pc" : "inf"}">${set ? `${Math.round(pct)}%` : "∞"}</text></svg>
      <span class="v">${set ? esc(kbps(v)) : "No Limit"}</span>
      <span class="n">${set ? `of ${esc(kbps(max))} possible` : `Full speed, up to ${esc(kbps(max))}`}</span></div>`;
  };
  return card("zap", "Speed Limit", `<div class="lims">${side("d", "Download", l.down_kbps, cap.down)}${side("u", "Upload", l.up_kbps, cap.up)}</div>
    <div class="lim-foot"><p class="hint">${l.on ? "On" : "Off"} · ${c.limits_in_use} of ${c.limit_rules_max} devices have a limit.</p>
      <button class="btn small" data-act="dv-limit-edit">${ico("edit")}${l.on ? "Change limits" : "Set limits"}</button></div>`,
    swBtn(l.on, "dv-limit-toggle", "", l.on ? "Turn the speed limit off" : "Turn the speed limit on"), "lim-card");
}
function devAccessCard(r) {
  const c = r.controls, iso = r.isolation, acc = r.access, p = c.priority;
  const row = (title, state_, text, ctrl) => `<div class="dvrow"><div><strong>${esc(title)}</strong> <span class="muted">· ${esc(state_)}</span><p class="hint">${text}</p></div><div class="dvctl">${ctrl}</div></div>`;
  const prio = !c.online || !p ? row("Priority", "not connected", "Set on a connected device.", "")
    : r.qos && !r.qos.enabled && !p.on ? `<div class="dvrow dim"><div><strong>Priority</strong> <span class="muted">· needs QoS</span><p class="hint">Priority works through QoS. ${r.qos.set_up ? "Turn QoS on" : "Set up QoS"} first, in Internet Config.</p></div>
        <div class="dvctl"><button class="btn small" data-act="dv-goto-qos">${ico("gauge")}${r.qos.set_up ? "Turn On QoS" : "Set Up QoS"}</button>${swBtn(false, "dv-prio-toggle", "disabled", "QoS is off")}</div></div>`
    : row("Priority", p.on ? (p.period === "-1" ? "on, always" : `on for ${PRIO_LASTS[p.period] || p.period}${p.remain_s ? ` · ${fmtUptime(p.remain_s).replace(/^0h /, "")} left` : ""}`) : "off",
      "Gets bandwidth first when the connection is busy.", swBtn(p.on, "dv-prio-toggle", "", p.on ? "Turn priority off" : "Give this device priority"));
  const isoRow = iso.host ? row("Isolation", "not available", "This is the computer running RouterDash.", "")
    : !iso.enabled ? row("Isolation", "off on the router", "Turn Device Isolation on in the TP-Link Router page first.", `<button class="btn small ghost" data-act="dv-goto-iso">${ico("router")}Open</button>`)
    : iso.isolated ? row("Isolation", "isolated", "Reaches the internet only, not other home devices.", `<button class="btn small" data-act="dv-iso-remove">${ico("unplug")}Stop</button>`)
    : iso.can ? row("Isolation", "not isolated", "Isolate it to keep it away from other home devices.", `<button class="btn small" data-act="dv-iso-add">${ico("lock")}Isolate</button>`)
    : row("Isolation", "not offered", "The router doesn't list this device for isolation.", "");
  const accRow = acc.enabled && acc.mode === "white" ? row("Internet", "allow list", "Access Control runs as an allow list on this router.", "")
    : acc.blocked ? row("Internet", "blocked", "Stays on Wi-Fi with no internet.", `<button class="btn small" data-act="dv-unblock">${ico("check")}Unblock</button>`)
    : row("Internet", "allowed", "Block it to cut its internet; it stays on Wi-Fi.", `<button class="btn small danger" data-act="dv-block">${ico("x")}Block</button>`);
  return card("shield", "Access", `<div class="dvrows">${prio}${isoRow}${accRow}</div>`);
}
const PRIO_LASTS = { 1: "1 hour", 2: "2 hours", 4: "4 hours", "-1": "always" };
function devLimitDialog(r) {
  const c = r.controls, l = c.limit, cap = c.limit_max_kbps || {};
  const field = (k, label, v, presets) => {
    const mb = v > 0 && v % 1024 === 0, val = v > 0 ? (mb ? v / 1024 : v) : "";
    return `<fieldset class="limitset"><legend>${label}</legend><div class="two"><label>Limit <input name="${k}" type="number" min="1" step="any" value="${esc(val)}" placeholder="no limit"></label>
      <label>Unit <select name="${k}_unit"><option value="mbps"${mb || !(v > 0) ? " selected" : ""}>Mbps</option><option value="kbps"${v > 0 && !mb ? " selected" : ""}>Kbps</option></select></label></div>
      <p class="hint">Leave it empty for no limit. The router's choices: ${presets}. Up to ${esc(kbps(cap[k]))}.</p></fieldset>`; };
  const dev = devName(state.dev);
  formDialog({ title: `Speed Limit · ${dev}`, ok: "Save and turn on",
    body: `${field("down", "Download", l.down_kbps, "1 Mbps or 10 Mbps")}${field("up", "Upload", l.up_kbps, "200 Kbps or 2 Mbps")}`,
    onSubmit: async (d) => {
      const get = (k) => { if (String(d[k] ?? "").trim() === "") return -1; const n = Number(d[k]); if (!(n > 0)) throw new Error("A limit is a number above 0, or empty for no limit.");
        const v = Math.round(d[`${k}_unit`] === "kbps" ? n : n * 1024); if (v > (cap[k] || Infinity)) throw new Error(`The router allows up to ${kbps(cap[k])}.`); return Math.max(1, v); };
      const down = get("down"), up = get("up");
      if (down === -1 && up === -1) throw new Error("Set a download or an upload limit (or turn the limit off with the switch).");
      state.dev.data = await api("/api/tplink/device/limit", { mac: state.dev.mac, on: true, down_kbps: down, up_kbps: up, name: dev, period: state.dev.period });
      renderTraffic(); return `${dev}: speed limit on`;
    } });
}
/* Traffic > All apps / All devices: everything the router knows for the period, not only its top 5. */
const allBtn = (kind) => `<button class="btn small" data-act="dv-all" data-kind="${kind}" title="Every ${kind === "apps" ? "app" : "device"} the router has figures for in this period">${ico(kind === "apps" ? "apps" : "users")}All ${kind}</button>`;
const PERIOD_LABEL = { today: "Today", week: "Last 7 Days", month: "Last 30 Days" };
/* The usage report (Traffic > All devices / All apps, and any app's "which devices used it"): one popup with
   Devices and Apps for Today / 7 / 30 days, a headline, a share bar and a ranked list. A row opens its breakdown
   in the same popup (an app's devices, a device's apps); Back goes up one level, Close is the only way out.
   The full lists come from /api/traffic/all (one read per device, a few seconds; the server keeps it 5 min) and the
   loading bar follows /api/traffic/all/progress. Breakdowns are the same reads the device and app pages use. */
const uar = { view: "devices", period: "today", sort: "bytes", q: "", online: false, stack: [], scroll: 0,
  data: {}, err: {}, busy: {}, drill: {}, poll: null, t0: 0 };
const UAR_PER = { today: ["Today", "today"], week: ["Last 7 days", "in the last 7 days"], month: ["Last 30 days", "in the last 30 days"] };
const uarTop = () => uar.stack[uar.stack.length - 1] || null;
const uarWidths = (root) => requestAnimationFrame(() => $$("[data-w]", root).forEach((el) => { el.style.width = `${Math.max(0, Math.min(100, parseFloat(el.dataset.w) || 0))}%`; delete el.dataset.w; }));
const uarOnline = (mac) => (live.clients || []).some((c) => macKey(c.mac) === macKey(mac));
const uarGroup = (a) => (a.categories || []).map((c) => APP_CAT[c]?.[0] || c)[0] || "Other";
/* one icon per brand: "Google", "Google APIs" and "Google Search" draw the same logo, so it shows once */
function uarIcons(names, n = 4) {
  const seen = new Map();
  for (const nm of names) { const hit = appBrand(nm), k = hit ? hit[2] || hit[0] : appKey(nm); if (!seen.has(k)) seen.set(k, nm); }
  const shown = [...seen.values()].slice(0, n), more = seen.size - shown.length;
  return `${shown.map((nm) => appIcon({ name: nm })).join("")}${more > 0 ? `<span class="more">+${more}</span>` : ""}`;
}
/* The popup is made here, not in index.html: a RouterDash that is still running an older page template (Flask keeps
   the one it read first) then still gets it, and the buttons never point at a popup that isn't there. */
function uarEnsure() {
  if ($("#uarep")) return $("#uarep");
  document.body.insertAdjacentHTML("beforeend", `<dialog id="uarep" class="dialog uarep" aria-labelledby="uar-t">
  <header class="uar-head">
    <div><h3 id="uar-t">Usage report</h3><div class="uar-sub" id="uar-sub"></div></div>
    <button type="button" class="btn ghost icon" data-uar="close" aria-label="Close"><span class="ico" data-icon="x"></span></button>
  </header>
  <nav class="uar-switch">
    <div class="uar-tabs" id="uar-view"><button type="button" data-v="devices">Devices</button><button type="button" data-v="apps">Apps</button></div>
    <div class="uar-tabs small" id="uar-per"><button type="button" data-p="today">Today</button><button type="button" data-p="week">Last 7 days</button><button type="button" data-p="month">Last 30 days</button></div>
    <span class="sp"></span>
    <button type="button" class="uar-ib" data-uar="csv" title="Download this list as a CSV file"><span class="ico" data-icon="download"></span>Export CSV</button>
  </nav>
  <div class="uar-body" id="uar-body"></div>
  <footer class="uar-foot"><p id="uar-note"></p><button type="button" class="btn primary" data-uar="close">Close</button></footer>
</dialog>`);
  uarWire();
  return $("#uarep");
}
function openReport(opts = {}) {
  uar.root = "";
  Object.assign(uar, opts);
  const d = uarEnsure();
  if (!d.open) { fillIcons(d); d.showModal(); }
  uarRender();
  if (!uarTop() || opts.fresh) uarLoad(uar.period, !!opts.fresh);
}
async function uarLoad(period, fresh) {
  if (uar.busy[period] && !fresh) return;
  if (!fresh && uar.data[period] && Date.now() / 1000 - uar.data[period].t < 300) return;
  const seq = (uar.busy[period] = (uar.busy[period] || 0) + 1); uar.err[period] = null; uar.t0 = Date.now();
  if (fresh) { delete uar.data[period]; Object.keys(uar.drill).filter((k) => k.endsWith(`:${period}`)).forEach((k) => delete uar.drill[k]); }
  uarRender(); uarPoll();
  try { const r = await api(`/api/traffic/all?period=${period}${fresh ? "&fresh=1" : ""}`); if (uar.busy[period] === seq) uar.data[period] = r; }
  catch (e) { if (uar.busy[period] === seq) uar.err[period] = e.message; }
  finally { if (uar.busy[period] === seq) uar.busy[period] = 0; }
  if ($("#uarep").open && uar.period === period) uarRender();
}
function uarPoll() {          // the loading bar: how far the server has got, every half second
  clearInterval(uar.poll);
  uar.poll = setInterval(async () => {
    const p = uar.period;
    if (!$("#uarep").open || !uar.busy[p]) { clearInterval(uar.poll); return; }
    try { const g = await api(`/api/traffic/all/progress?period=${p}`); uarProgress(g); } catch (_) { /* keep the last figure */ }
  }, 500);
}
function uarProgress(g) {
  const s = Math.round((Date.now() - uar.t0) / 1000), c = $("#uar-ld-c"), bar = $("#uar-ld-p"), now = $("#uar-ld-now");
  if (!c) return;
  c.textContent = g && g.total ? `device ${Math.min(g.done + 1, g.total)} of ${g.total} · ${s} s` : `${s} s`;
  if (bar) bar.style.width = `${g && g.total ? (Math.min(g.done + 1, g.total) / g.total) * 100 : 3}%`;
  if (now) now.textContent = g && g.name ? `Usage and top apps for ${g.name}…` : "Asking for the device list…";
}
function uarRender() {
  const r = uar.data[uar.period], top = uarTop();
  $$("#uar-view button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === uar.view)));
  $("#uar-view").hidden = !!uarTop();                      // one device's apps or one app's devices: no Devices / Apps switch
  $("#uar-t").textContent = uarTop() ? `Usage report for ${uarTop().name}` : "Usage report";
  $$("#uar-per button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.p === uar.period)));
  $("#uar-sub").innerHTML = uar.busy[uar.period] ? `${UAR_PER[uar.period][0]} · reading the TP-Link Router…`
    : `${UAR_PER[uar.period][0]} · ${r ? `read ${Date.now() / 1000 - r.t < 20 ? "just now" : esc(timeAgo(r.t))} from the TP-Link Router · ` : ""}<button type="button" class="linkbtn" data-uar="again">Read again</button>`;
  $("#uar-note").textContent = top ? (top.kind === "app" ? "The router lists the top 5 devices for each app."
      : `Every app the router named in any ${uar.period === "today" ? "hour" : "day"}. Its top 5 are exact; “at least” marks apps outside them, counted only for the ${uar.period === "today" ? "hours" : "days"} they made the top 5.`)
    : uar.view === "devices" ? "Click a device to see its apps. The icons are each device's top apps."
    : "The router names each device's top 5 apps only, so these totals are a minimum. Click an app to see which devices used it.";
  if (top) { uarDrill(top); return; }
  const box = $("#uar-body");
  if (uar.err[uar.period]) { box.innerHTML = `<div class="uar-pad">${errCard(uar.err[uar.period])}</div>`; return; }
  if (!r) { uarLoading(box); return; }
  const kind = uar.view, all = kind === "devices" ? r.devices : r.apps, used = all.filter((x) => x.bytes);
  box.innerHTML = `${uarHero(used, kind, r.devices.length)}
    <div class="uar-tools"><input type="search" id="uar-q" placeholder="Filter ${kind === "devices" ? "devices or apps" : "apps or groups"}" value="${esc(uar.q)}" aria-label="Filter">
      ${kind === "devices" ? `<label><input type="checkbox" id="uar-onl"${uar.online ? " checked" : ""}> Online now</label>` : ""}
      <select id="uar-sort" aria-label="Sort by">${[["bytes", "Most data"], ["down", "Most download"], ["up", "Most upload"], ["name", "Name A-Z"]].map(([k, l]) => `<option value="${k}"${uar.sort === k ? " selected" : ""}>${l}</option>`).join("")}</select></div>
    ${uarCols(kind === "devices" ? ["Device", "Top apps"] : ["App", "Used on"])}
    <div id="uar-list"></div>
    ${kind === "devices" && all.length > used.length ? `<details class="uar-idle"><summary>${all.length - used.length} ${all.length - used.length === 1 ? "device" : "devices"} used no internet ${UAR_PER[uar.period][1]}</summary>
      <p>${all.filter((x) => !x.bytes).map((x) => esc(x.name || x.mac)).join(" · ")}</p></details>` : ""}`;
  uarList();
  uarWidths(box);
  if (uar.scroll) { box.scrollTop = uar.scroll; uar.scroll = 0; }
}
function uarList() {           // the ranked list alone, so filtering and sorting keep the filter box focused
  const r = uar.data[uar.period], el = $("#uar-list"); if (!r || !el) return;
  const kind = uar.view, sorters = { bytes: (a, b) => b.bytes - a.bytes, down: (a, b) => b.down - a.down, up: (a, b) => b.up - a.up, name: (a, b) => (a.name || a.mac || "").localeCompare(b.name || b.mac || "") };
  const used = (kind === "devices" ? r.devices : r.apps).filter((x) => x.bytes), total = used.reduce((s, x) => s + x.bytes, 0);
  let list = used.slice().sort(sorters[uar.sort] || sorters.bytes);
  if (kind === "devices" && uar.online) list = list.filter((x) => x.online);
  if (uar.q) list = list.filter((x) => (kind === "devices" ? `${x.name} ${x.mac} ${x.type} ${x.apps.join(" ")}` : `${x.name} ${(x.categories || []).map((c) => APP_CAT[c]?.[0] || c).join(" ")}`).toLowerCase().includes(uar.q));
  el.innerHTML = list.length ? uarRows(list, kind === "devices" ? "dev" : "app", total) : `<div class="uar-empty">Nothing matches “${esc(uar.q)}”.</div>`;
  uarWidths(el);
}
const uarCols = ([a, b]) => `<div class="uar-cols"><span></span><span>${a}</span><span class="c-mid">${b}</span><span class="c-bar">Download / upload</span><span class="rt">Total</span></div>`;
/* rows: kind "dev" (report devices), "app" (report apps), "appdev" (an app's devices), "devapp" (a device's apps) */
function uarRows(list, kind, total) {
  const max = Math.max(1, ...list.map((x) => x.bytes));
  return list.map((x, i) => {
    const w = (x.bytes / max) * 100, dw = x.bytes ? w * (x.down / x.bytes) : 0, isDev = kind === "dev" || kind === "appdev";
    const online = kind === "dev" ? x.online : uarOnline(x.mac), name = x.name || x.mac;
    const who = isDev ? `<div class="nm">${esc(name)}</div><div class="meta">${kind === "dev" && x.type ? `${esc(x.type)} · ` : ""}${online ? `<span class="on">online</span>` : "offline"}</div>`
      : `<div class="nm">${appIcon(x)}<span>${esc(x.name)}</span></div>${kind === "app" ? `<div class="meta">${esc(uarGroup(x))}</div>` : ""}`;
    const mid = kind === "dev" ? `<div class="apps" title="${esc(x.apps.join(", "))}">${uarIcons(x.apps)}</div>`
      : kind === "app" ? `<div class="mid">on ${x.devices} ${x.devices === 1 ? "device" : "devices"}</div>`
      : kind === "appdev" ? `<div class="mid">${esc(x.type || "")}</div>` : `<div class="mid">${esc(uarGroup(x))}</div>`;
    const data = isDev ? `data-mac="${esc(x.mac)}" data-name="${esc(name)}"` : `data-appid="${esc(x.appid)}" data-name="${esc(x.name)}"`;
    return `<div class="uar-r" role="button" tabindex="0" ${data} title="${esc(isDev ? `${name}: its apps` : `Which devices used ${x.name}`)}">
      <span class="rk">${i + 1}</span><div class="who">${who}</div>${mid}
      <div class="barc"><div class="bar"><i class="dn" data-w="${dw}"></i><i class="up" data-w="${w - dw}"></i></div><div class="dirs">↓ ${fmtBytes(x.down)} · ↑ ${fmtBytes(x.up)}</div></div>
      <div class="tot"><b>${fmtBytes(x.bytes)}</b><span>${x.min ? "at least" : pctOf(x.bytes, total) || ""}</span></div></div>`; }).join("");
}
function uarHero(used, kind, known) {
  const total = used.reduce((s, x) => s + x.bytes, 0), down = used.reduce((s, x) => s + x.down, 0), up = used.reduce((s, x) => s + x.up, 0);
  if (!total) return `<section class="uar-hero"><div class="uar-empty">No ${kind} used the internet ${UAR_PER[uar.period][1]} yet.</div></section>`;
  const sorted = used.slice().sort((a, b) => b.bytes - a.bytes), b = splitBytes(total);
  let parts;
  if (kind === "devices") parts = sorted.slice(0, 4).map((x, i) => ({ label: x.name || x.mac, bytes: x.bytes, k: i + 1 }));
  else { const by = {}; for (const a of sorted) by[uarGroup(a)] = (by[uarGroup(a)] || 0) + a.bytes;
    parts = Object.entries(by).sort((p, q) => q[1] - p[1]).slice(0, 4).map(([label, bytes], i) => ({ label, bytes, k: i + 1 })); }
  const rest = total - parts.reduce((s, p) => s + p.bytes, 0), restN = kind === "devices" ? sorted.length - parts.length : null;
  if (rest > 0) parts.push({ label: kind === "devices" ? `${restN} ${restN === 1 ? "other" : "others"}` : "Other groups", bytes: rest, k: 0 });
  const lead = sorted[0], word = pctOf(lead.bytes, total);
  const insight = kind === "devices"
    ? `<em>${esc(lead.name || lead.mac)}</em> used ${word} of it${lead.apps[0] ? `, mostly <em>${esc(lead.apps[0])}</em>` : ""}.${sorted[1] ? ` Next is <em>${esc(sorted[1].name || sorted[1].mac)}</em> with ${fmtBytes(sorted[1].bytes)}.` : ""}`
    : `<em>${esc(lead.name)}</em> moved the most data: ${fmtBytes(lead.bytes)}, ${pctOf(lead.bytes, total)} of what the router could name.${parts[0] ? ` <em>${esc(parts[0].label)}</em> is the biggest group.` : ""}`;
  return `<section class="uar-hero">
    <div class="big"><span class="num">${b.v}<small>${b.u}</small></span><span class="what">${kind === "devices" ? `used ${UAR_PER[uar.period][1]} by ${used.length} of ${known} devices` : `${UAR_PER[uar.period][1]} across ${used.length} apps`}</span></div>
    <div class="dirs"><b>↓ ${fmtBytes(down)}</b> download · <b>↑ ${fmtBytes(up)}</b> upload</div>
    <div class="uar-strip" role="img" aria-label="${esc(parts.map((p) => `${p.label} ${pctOf(p.bytes, total)}`).join(", "))}">${parts.map((p) => `<i class="k${p.k}" data-w="${(p.bytes / total) * 100}" title="${esc(`${p.label}: ${fmtBytes(p.bytes)} (${pctOf(p.bytes, total)})`)}"></i>`).join("")}</div>
    <div class="uar-legend">${parts.map((p) => `<span><i class="k${p.k}"></i>${esc(p.label)} <b>${pctOf(p.bytes, total)}</b></span>`).join("")}</div>
    <p class="insight">${insight}</p></section>`;
}
function uarLoading(box) {
  const sk = `<div class="uar-skrow"><span class="sk a"></span><div><span class="sk b"></span><span class="sk c"></span></div><span class="sk d"></span><span class="sk e"></span><span class="sk f"></span></div>`;
  box.innerHTML = `<section class="uar-load"><div class="status"><b>Reading the TP-Link Router</b><span id="uar-ld-c"></span></div>
    <div class="uar-prog"><i id="uar-ld-p"></i></div><div class="now" id="uar-ld-now">Asking for the device list…</div>
    <span class="sk n"></span><span class="sk s"></span><span class="sk t"></span><div>${sk.repeat(5)}</div></section>`;
  uarProgress(null);
}
/* a breakdown: an app's devices, or a device's apps (read once per period, then kept while the popup lives) */
async function uarDrill(top) {
  const box = $("#uar-body"), period = uar.period, key = top.kind === "app" ? `app:${top.appid}:${period}` : `dev:${top.mac}:${period}`;
  const prev = uar.stack[uar.stack.length - 2], back = prev ? prev.name : uar.view === "apps" ? "All apps" : "All devices";
  const rep = uar.data[period], dv = top.kind === "dev" ? rep?.devices.find((x) => macKey(x.mac) === macKey(top.mac)) : null;
  const got = uar.drill[key];
  const head = top.kind === "app"
    ? `<div class="dh">${appIcon({ name: top.name })}<div><div class="dt">${esc(top.name)}</div><div class="meta">${esc([got?.categories?.length ? uarGroup(got) : "", got ? `used on ${got.devices.length} ${got.devices.length === 1 ? "device" : "devices"} ${UAR_PER[period][1]}` : ""].filter(Boolean).join(" · "))}</div></div></div>`
    : `<div class="dh"><div><div class="dt">${esc(top.name)}</div><div class="meta">${esc(dv?.type || "")}${dv?.type ? " · " : ""}${(dv ? dv.online : uarOnline(top.mac)) ? `<span class="on">online</span>` : "offline"}</div></div></div>`;
  const backBtn = uar.root === "device" ? "" : `<button type="button" class="uar-back" data-uar="back">${ico("chevL")}${esc(back)}</button>`;
  if (!got || got.error || got.pending) {
    box.innerHTML = `<section class="uar-hero drill">${backBtn}${head}${got?.error ? errCard(got.error) : `<p class="muted">${top.kind === "app" ? "Reading which devices used it…" : "Reading its top apps…"}</p><span class="sk s"></span>`}</section>`;
    fillIcons(box);
    if (!got) {
      uar.drill[key] = { pending: true };
      try { uar.drill[key] = top.kind === "app" ? await api(`/api/traffic/app?appid=${encodeURIComponent(top.appid)}&period=${period}`)
        : { ...await api(`/api/tplink/device/apps?mac=${encodeURIComponent(top.mac)}&period=${period}`), filling: true }; }
      catch (e) { uar.drill[key] = { error: e.message }; }
      if ($("#uarep").open && uarTop() === top && uar.period === period) uarRender();
      if (uar.drill[key]?.filling) uarFill(key, top, period);
    }
    return;
  }
  const list = top.kind === "app" ? got.devices || [] : got.apps || [], unk = top.kind === "dev" ? got.unknown || { bytes: 0 } : { bytes: 0 };
  const sum = (k) => list.reduce((s, x) => s + (x[k] || 0), 0) + (unk[k] || 0);
  const tot = dv ? { bytes: dv.bytes, down: dv.down, up: dv.up } : { bytes: sum("bytes"), down: sum("down"), up: sum("up") }, b = splitBytes(tot.bytes);
  box.innerHTML = `<section class="uar-hero drill">${backBtn}${head}
      <div class="big"><span class="num">${b.v}<small>${b.u}</small></span><span class="what">${top.kind === "app" ? `by its top ${list.length} ${list.length === 1 ? "device" : "devices"}, ${UAR_PER[period][1]}` : `${UAR_PER[period][1]} across ${list.length} ${list.length === 1 ? "app" : "apps"}`}</span></div>
      <div class="dirs"><b>↓ ${fmtBytes(tot.down)}</b> download · <b>↑ ${fmtBytes(tot.up)}</b> upload</div></section>
    ${list.length ? `${uarCols(top.kind === "app" ? ["Device", "Type"] : ["App", "Group"])}<div id="uar-drill">${uarRows(list, top.kind === "app" ? "appdev" : "devapp", tot.bytes)}
      ${unk.bytes ? `<div class="uar-r unk"><span class="rk"></span><div class="who"><div class="nm">Not recognised</div><div class="meta">VPNs, QUIC and other encrypted traffic</div></div><span></span><span></span><div class="tot"><b>${fmtBytes(unk.bytes)}</b><span>${pctOf(unk.bytes, tot.bytes)}</span></div></div>` : ""}</div>`
      : `<div class="uar-empty">${top.kind === "app" ? "No device used it" : "No app data for this device"} ${UAR_PER[period][1]}.</div>`}
    ${got.filling ? `<div class="uar-fill"><i></i>Looking for more apps in each ${period === "today" ? "hour" : "day"} of the period…</div>`
      : got.fillErr ? `<div class="uar-fill err">Couldn't read the other apps: ${esc(got.fillErr)}</div>` : ""}
    ${top.kind === "dev" && uar.root !== "device" ? `<div class="uar-dfoot"><button type="button" class="btn small" data-uar="device">${ico("router")}Open device page</button><span class="muted small">Speed limit, priority, isolation and blocking are there.</span></div>` : ""}`;
  fillIcons(box); uarWidths(box); box.scrollTop = 0;
}
async function uarFill(key, top, period) {
  try { uar.drill[key] = await api(`/api/tplink/device/apps?mac=${encodeURIComponent(top.mac)}&period=${period}&full=1`); }
  catch (e) { uar.drill[key] = { ...uar.drill[key], filling: false, fillErr: e.message }; }
  if ($("#uarep").open && uarTop() === top && uar.period === period) uarRender();
}
function uarCsv() {
  const top = uarTop(), line = (r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",");
  let head, rows, name;
  if (top) {
    const got = uar.drill[top.kind === "app" ? `app:${top.appid}:${uar.period}` : `dev:${top.mac}:${uar.period}`]; if (!got || got.error) return;
    name = `${top.kind === "app" ? "app" : "device"}-${top.name}`;
    head = top.kind === "app" ? ["Device", "MAC", "Type", "Download bytes", "Upload bytes", "Total bytes"] : ["App", "Group", "Download bytes", "Upload bytes", "Total bytes"];
    rows = top.kind === "app" ? (got.devices || []).map((x) => [x.name, x.mac, x.type, x.down, x.up, x.bytes]) : (got.apps || []).map((x) => [x.name, uarGroup(x), x.down, x.up, x.bytes]);
  } else {
    const r = uar.data[uar.period]; if (!r) return;
    name = uar.view;
    head = uar.view === "devices" ? ["Device", "MAC", "Type", "Online", "Download bytes", "Upload bytes", "Total bytes", "Top apps"] : ["App", "Group", "Devices", "Download bytes", "Upload bytes", "Total bytes"];
    rows = uar.view === "devices" ? r.devices.map((x) => [x.name, x.mac, x.type, x.online ? "yes" : "no", x.down, x.up, x.bytes, x.apps.join("; ")])
      : r.apps.map((x) => [x.name, uarGroup(x), x.devices, x.down, x.up, x.bytes]);
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([[head, ...rows].map(line).join("\r\n")], { type: "text/csv" }));
  a.download = `routerdash-${name.replace(/[^\w.-]+/g, "_")}-${uar.period}.csv`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function uarOpenRow(r) {
  if (!uarTop()) uar.scroll = $("#uar-body").scrollTop;
  uar.stack.push(r.dataset.mac ? { kind: "dev", mac: r.dataset.mac, name: r.dataset.name } : { kind: "app", appid: r.dataset.appid, name: r.dataset.name });
  uarRender();
}
function uarBack() { uar.stack.pop(); uarRender(); if (!uarTop()) uarLoad(uar.period); }
function uarWire() {
  const d = $("#uarep");
  d.addEventListener("click", (e) => {
    const b = e.target.closest("[data-uar], #uar-view button, #uar-per button, .uar-r[data-name]"); if (!b) return;
    if (b.matches(".uar-r")) { uarOpenRow(b); return; }
    if (b.dataset.v) { if (b.dataset.v !== uar.view || uar.stack.length) { uar.view = b.dataset.v; uar.q = ""; uar.sort = "bytes"; uar.stack = []; uarRender(); uarLoad(uar.period); } return; }
    if (b.dataset.p) { if (b.dataset.p !== uar.period) { uar.period = b.dataset.p; uarRender(); if (!uarTop()) uarLoad(uar.period); } return; }
    const a = b.dataset.uar;
    if (a === "close") d.close();
    else if (a === "back") uarBack();
    else if (a === "again") { const top = uarTop(); if (top) { delete uar.drill[top.kind === "app" ? `app:${top.appid}:${uar.period}` : `dev:${top.mac}:${uar.period}`]; uarRender(); } else uarLoad(uar.period, true); }
    else if (a === "csv") uarCsv();
    else if (a === "device") { const top = uarTop(); d.close(); openDevice(top.mac, uar.period, "report"); }
  });
  d.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && e.target.matches(".uar-r[data-name]")) { e.preventDefault(); uarOpenRow(e.target); }
    else if (e.key === "Backspace" && uarTop() && !e.target.matches("input, select")) { e.preventDefault(); uarBack(); }
  });
  d.addEventListener("input", (e) => { if (e.target.id === "uar-q") { uar.q = e.target.value.trim().toLowerCase(); uarList(); } });
  d.addEventListener("change", (e) => {
    if (e.target.id === "uar-sort") { uar.sort = e.target.value; uarList(); }
    else if (e.target.id === "uar-onl") { uar.online = e.target.checked; uarList(); }
  });
  d.addEventListener("close", () => clearInterval(uar.poll));
}

async function deviceAction(b) {
  const a = b.dataset.act, dv = state.dev;
  const run = (fn) => busy(b, fn);
  if (a === "dv-open") { openDevice(b.dataset.mac); return true; }
  if (a === "app-open") { openApp(b.dataset.appid, b.dataset.name); return true; }
  if (a === "dv-all") { openReport({ view: b.dataset.kind, period: state.traffic.period, q: "", stack: [] }); return true; }
  if (!dv) return false;
  const r = dv.data, name = devName(dv);
  const apply = (x) => { if (state.dev === dv) { dv.data = x; renderTraffic(); } };
  switch (a) {
    case "dv-back": state.dev = null; devSeq++; if (dv.from === "netmap") { showTab("netmap"); return true; } if (dv.from === "report") { renderTraffic(); openReport({}); return true; } renderTraffic(); window.scrollTo({ top: 0 }); return true;
    case "dv-apps-all": openReport({ view: "devices", period: dv.period, q: "", root: "device", stack: [{ kind: "dev", mac: dv.mac, name }] }); return true;
    case "dv-period": dv.period = b.dataset.period; dv.data && (dv.loading = true); loadDevice(); return true;
    case "dv-limit-edit": if (r) devLimitDialog(r); return true;
    case "dv-limit-toggle": { const l = r.controls.limit;
      if (!l.on) { devLimitDialog(r); return true; }          // turning on: always show the limits it will use
      run(async () => { apply(await api("/api/tplink/device/limit", { mac: dv.mac, on: !l.on, down_kbps: l.down_kbps, up_kbps: l.up_kbps, name, period: dv.period }));
        toast(`${name}: speed limit ${l.on ? "off" : "on"}`); }); return true; }
    case "dv-prio-toggle": { const p = r.controls.priority;
      if (p.on) { run(async () => { apply(await api("/api/tplink/device/priority", { mac: dv.mac, on: false, lasts: p.period, name, period: dv.period })); toast(`${name}: priority off`); }); return true; }
      formDialog({ title: `Priority · ${name}`, ok: "Turn on", small: true,
        body: `<label>Lasts <select name="lasts">${Object.entries(PRIO_LASTS).map(([k, v]) => `<option value="${k}"${k === "-1" ? " selected" : ""}>${v[0].toUpperCase() + v.slice(1)}</option>`).join("")}</select></label>
          <p class="hint">While the connection is busy, this device's traffic goes first. After the time runs out the router turns it off by itself.</p>`,
        onSubmit: async (d) => { apply(await api("/api/tplink/device/priority", { mac: dv.mac, on: true, lasts: d.lasts, name, period: dv.period })); return `${name}: priority on`; } });
      return true; }
    case "dv-goto-qos": state.dev = null; showTab("internet"); setTimeout(() => $(".qos-card")?.scrollIntoView({ block: "center", behavior: "smooth" }), 600); return true;
    case "dv-goto-iso": state.dev = null; showTab("tplink"); setTimeout(() => $("#tp-iso")?.scrollIntoView({ block: "center" }), 300); return true;
    case "dv-iso-add": if (await confirmBox("Isolate device", `${name} will reach the internet but no other device on the home network (printers, NAS, casting). Stop isolating it any time.`, "Isolate"))
      run(async () => { state.iso = await api("/api/tplink/isolation/add", { macs: [dv.mac], names: [name] }); await loadDevice(); toast(`${name} isolated`); }); return true;
    case "dv-iso-remove": run(async () => { state.iso = await api("/api/tplink/isolation/remove", { mac: dv.mac, name }); await loadDevice(); toast(`${name} is no longer isolated`); }); return true;
    case "dv-block": if (await confirmBox("Block device", `${name} will stay on Wi-Fi but lose internet access until you unblock it.`, "Block", true))
      run(async () => { const x = await api("/api/tplink/clients/block", { mac: dv.mac, name, ip: r.controls.ip || "", blocked: true }); state.access = x.access; await loadDevice(); toast(`${name} blocked`); }); return true;
    case "dv-unblock": run(async () => { const x = await api("/api/tplink/clients/block", { mac: dv.mac, name, blocked: false }); state.access = x.access; await loadDevice(); toast(`${name} unblocked`); }); return true;
  }
  return false;
}

// ---- TP-Link Router > Device Isolation -----------------------------------------------------------------------
async function loadIsolation() {
  try { state.iso = await api("/api/tplink/isolation"); state.isoError = null; } catch (e) { state.isoError = e.message; }
  drawIsolation();
}
function drawIsolation() { const el = $("#tp-iso"); if (el) { el.innerHTML = isolationCard(); fillIcons(el); } }
/* Wi-Fi > Additional Settings: the router's own advanced radio settings, each with a "?" that explains it.
   Edits stay on the page until Save (one save, one Wi-Fi restart, after a confirm). */
const WX = [
  { k: "wmm", short: "Puts calls and video ahead of downloads.", label: "WMM", kind: "sw", locked: true,
    help: "Wi-Fi Multimedia. It sends voice and video calls ahead of big downloads so they don't stutter. Wi-Fi 6 and Wi-Fi 7 need it, so the router keeps it on." },
  { k: "isolate", short: "Wi-Fi devices can't see each other.", label: "AP Isolation", kind: "sw",
    help: "Stops devices on your Wi-Fi from talking to each other: each one can reach the internet but nothing else on Wi-Fi. Useful for a shop or a hostel. At home keep it off, or casting to a TV, Wi-Fi printers, smart speakers and file sharing stop working." },
  { k: "airtime_fairness", short: "Slow devices can't hold back fast ones.", label: "Airtime Fairness", kind: "sw",
    help: "Gives every device an equal share of the radio's time instead of an equal share of data. A slow device far from the router then can't hold back the fast ones near it. Best left on." },
  { k: "zerowait_dfs", short: "No 5 GHz gap while it checks for radar.", label: "Zero Wait DFS", kind: "sw",
    help: "Some 5 GHz channels (DFS channels) are shared with weather and airport radar. Before using one the router must listen for radar for about a minute, and leave it if radar shows up. With Zero Wait DFS your 5 GHz Wi-Fi keeps running on another channel while it listens, so there's no minute without 5 GHz." },
  { k: "shortgi", short: "About 10% more speed.", label: "Short GI", kind: "sw",
    help: "A shorter pause (guard interval) between pieces of data, for about 10% more speed. Turn it off only if a device far away keeps dropping." },
  { k: "beacon_int", short: "How often the Wi-Fi names are announced.", label: "Beacon Interval", kind: "num", unit: "ms", min: 40, max: 1000, def: 100,
    help: "How often the router announces its Wi-Fi networks, in milliseconds (40-1000). 100 is the standard. Lower helps devices find the network a bit faster but uses more airtime; higher saves a little phone battery but can make moving between rooms less smooth." },
  { k: "rts", short: "Packet size that asks before sending.", label: "RTS Threshold", kind: "num", unit: "bytes", min: 1, max: 2346, def: 2346,
    help: "Packets bigger than this (1-2346 bytes) first ask permission to send. That avoids collisions when two devices can't hear each other, at the cost of some speed. 2346 means it's effectively off, which suits most homes." },
  { k: "dtim_period", short: "How often sleeping devices wake up.", label: "DTIM Interval", kind: "num", unit: "beacons", min: 1, max: 15, def: 1,
    help: "How many announcements pass before sleeping devices are woken for broadcast traffic (1-15). 1 is the quickest. Higher numbers save phone and smart-home batteries but can delay notifications and devices finding each other to cast." },
  { k: "wpa_group_rekey", short: "How often the shared key changes. 0 = never.", label: "Group Key Update", kind: "num", unit: "s", min: 0, max: 86400, def: 0,
    help: "How often the router changes the key that protects traffic sent to every device at once, in seconds. 0 never changes it; otherwise 30-86400. Changing it now and then (3600 is common) adds a little security; very short periods can briefly drop older devices." },
];
async function loadWifiExtra() {
  try { const r = await api("/api/tplink/wifi-extra"); state.wx = r.settings; state.wxError = null; }
  catch (e) { state.wxError = e.message; }
  state.wxEdit = {}; drawWx();
}
function drawWx() { const el = $("#tp-extra"); if (el) { el.innerHTML = wxCard(); fillIcons?.(el); } }
const wxVal = (k) => (k in (state.wxEdit || {}) ? state.wxEdit[k] : state.wx?.[k]);
const wxDirty = () => Object.entries(state.wxEdit || {}).filter(([k, v]) => String(v) !== String(state.wx?.[k]));
function wxBad(f, v) {
  if (f.kind !== "num") return "";
  const n = Number(v);
  if (!/^\d+$/.test(String(v).trim()) || n < f.min || n > f.max) return f.k === "wpa_group_rekey" ? "0, or 30-86400" : `${f.min}-${f.max}`;
  if (f.k === "wpa_group_rekey" && n > 0 && n < 30) return "0, or 30-86400";
  return "";
}
function wxCell(f) {
  const v = wxVal(f.k), open = state.wxHelp === f.k, id = `wx-${f.k}`, bad = wxBad(f, v);
  const changed = String(v) !== String(state.wx?.[f.k]);
  const ctl = f.kind === "sw"
    ? `<button class="switch${v ? " on" : ""}" role="switch" aria-checked="${!!v}" data-act="wx-sw" data-k="${f.k}" aria-label="${esc(f.label)}"${f.locked ? " disabled" : ""}><i></i></button>`
    : `<label class="wx-num${bad ? " bad" : ""}"><input id="${id}" inputmode="numeric" data-wx="${f.k}" value="${esc(String(v ?? ""))}" aria-label="${esc(f.label)}"><span>${f.unit}</span></label>`;
  const was = state.wx?.[f.k], wasTxt = f.kind === "sw" ? (was ? "On" : "Off") : `${was} ${f.unit}`;
  const foot = f.locked ? `<span class="wx-tag">Always On</span>`
    : bad ? `<span class="wx-err">Use ${bad}</span>`
    : changed ? `<span class="wx-chg">Changed · Was ${wasTxt}</span>`
    : f.kind === "num" ? `<span class="wx-def${Number(v) !== f.def ? " off" : ""}">Default ${f.def} ${f.unit}</span>`
    : `<span class="wx-state">${v ? "On" : "Off"}</span>`;
  return `<div class="wx-cell${changed ? " dirty" : ""}${open ? " open" : ""}" data-cell="${f.k}">
      <div class="wx-top">
        <span class="wx-name">${esc(f.label)}<button type="button" class="wx-q${open ? " on" : ""}" data-act="wx-help" data-k="${f.k}" aria-expanded="${open}" aria-controls="${id}-help" aria-label="What is ${esc(f.label)}?">?</button></span>
        ${ctl}
      </div>
      <p class="wx-what">${esc(f.short)}</p>
      <div class="wx-foot">${foot}</div>
      ${open ? `<div class="wx-pop" id="${id}-help" role="note"><b>${esc(f.label)}</b>${esc(f.help)}</div>` : ""}
    </div>`;
}
function wxActions() {
  const num = WX.filter((f) => f.kind === "num" && state.wx && f.k in state.wx);
  const dirty = wxDirty(), bad = num.some((f) => wxBad(f, wxVal(f.k)));
  return `<span class="wx-act">${dirty.length ? `<span class="wx-count">${dirty.length} unsaved</span><button class="btn small ghost" data-act="wx-reset">Undo</button><button class="btn small primary" data-act="wx-save"${bad ? " disabled" : ""}>${ico("check")}Save</button>` : ""}<button class="btn small ghost icon" data-act="wx-reload" data-tip="Read again from the router" aria-label="Read again">${ico("refresh")}</button></span>`;
}
function wxCard() {
  const w = state.wx;
  if (!w) return card("gear", "Additional Settings", state.wxError ? `<p class="err">${esc(state.wxError)}</p>` : `<div class="empty">Reading…</div>`);
  const have = WX.filter((f) => f.k in w);
  const sw = have.filter((f) => f.kind === "sw"), num = have.filter((f) => f.kind === "num");
  return card("gear", "Additional Settings", `<div class="wx-grid">${[...sw, ...num].map(wxCell).join("")}</div>
    <p class="wx-note-all">These apply to every Wi-Fi network on the router. Saving restarts its Wi-Fi once.</p>`, wxActions());
}
async function saveWx(btn) {
  const dirty = wxDirty(); if (!dirty.length) return;
  const name = (k) => WX.find((f) => f.k === k).label, show = (k, v) => (typeof v === "boolean" ? (v ? "On" : "Off") : `${v} ${WX.find((f) => f.k === k).unit}`);
  const list = dirty.map(([k, v]) => `${name(k)}: ${show(k, state.wx[k])} → ${show(k, v)}`).join("\n");
  if (!(await confirmBox("Save Wi-Fi Settings", `${list}\n\nThe router restarts all of its Wi-Fi to apply this, so every Wi-Fi device drops for a short while and then reconnects by itself.`, "Save"))) return;
  busy(btn, async () => {
    const changes = Object.fromEntries(dirty.map(([k, v]) => [k, typeof v === "boolean" ? v : Number(v)]));
    const r = await api("/api/tplink/wifi-extra", { changes, confirm: true });
    state.wx = r.settings; state.wxEdit = {}; drawWx(); toast("Wi-Fi settings saved");
  });
}
function isolationCard() {
  const s = state.iso;
  if (!s) return card("lock", "Device Isolation", state.isoError ? `<p class="err">${esc(state.isoError)}</p>` : `<div class="empty">Reading…</div>`);
  const body = !s.enabled ? `<p class="muted">Off. Turn it on, then choose the devices to keep apart from the rest of the home network.</p>`
    : table(["Device", "MAC", ""], s.isolated.map((x) => `<tr><td><strong>${esc(x.name || x.mac)}</strong>${x.online === false ? ` <span class="muted small">offline</span>` : ""}</td><td class="mono">${esc(x.mac)}</td>
      <td class="actions"><button class="btn small" data-act="iso-remove" data-mac="${esc(x.mac)}" data-name="${esc(x.name)}">${ico("unplug")}Stop</button></td></tr>`), "No device is isolated");
  return card("lock", "Device Isolation", `${body}${s.enabled ? `<div class="row mt"><button class="btn small primary" data-act="iso-add">${ico("plus")}Isolate devices</button></div>` : ""}
    <p class="hint">Isolated devices reach the internet but not other home devices - good for cameras, smart plugs and visitors' gadgets.</p>`,
    swBtn(s.enabled, "iso-toggle", "", s.enabled ? "Turn Device Isolation off" : "Turn Device Isolation on"));
}
async function isolationAction(b) {
  const a = b.dataset.act, s = state.iso, run = (fn) => busy(b, fn);
  switch (a) {
    case "iso-toggle": {
      if (s.enabled && s.isolated.length && !(await confirmBox("Turn off Device Isolation", `The ${s.isolated.length} isolated device(s) can reach the rest of the home network again. The list is kept for when you turn it back on.`, "Turn off", true))) return true;
      run(async () => { state.iso = await api("/api/tplink/isolation", { on: !s.enabled }); drawIsolation(); toast(`Device Isolation ${state.iso.enabled ? "on" : "off"}`); }); return true; }
    case "iso-remove": run(async () => { state.iso = await api("/api/tplink/isolation/remove", { mac: b.dataset.mac, name: b.dataset.name }); drawIsolation(); toast(`${b.dataset.name || b.dataset.mac} is no longer isolated`); }); return true;
    case "iso-add": {
      const taken = new Set(s.isolated.map((x) => x.mac)), cands = s.candidates.filter((c) => !taken.has(c.mac));
      formDialog({ title: "Isolate Devices", ok: "Isolate",
        body: `<div class="devpick">${cands.map((c, i) => `<label class="checkline"><input type="checkbox" name="dev${i}" value="${i}"> <span><strong>${esc(c.name || c.mac)}</strong>
          <span class="muted small">${esc([c.type, c.mac, c.network === "iot" ? "IoT network" : ""].filter(Boolean).join(" · "))}${c.online === false ? " · offline" : ""}</span></span></label>`).join("") || `<div class="empty">No other device to isolate</div>`}</div>
          <p class="hint">The computer running RouterDash isn't listed: isolating it would cut this dashboard off.</p>`,
        onSubmit: async (d) => { const picked = Object.keys(d).filter((k) => k.startsWith("dev")).map((k) => cands[Number(d[k])]);
          if (!picked.length) throw new Error("Tick at least one device.");
          state.iso = await api("/api/tplink/isolation/add", { macs: picked.map((x) => x.mac), names: picked.map((x) => x.name || x.mac) }); drawIsolation();
          return `${picked.length} device(s) isolated`; } });
      return true; }
  }
  return false;
}

// ---- Parental Controls (the TP-Link Router's HomeShield, free tier) ---------------------------------------------
const PC_CATS = [
  ["mature_content", "Mature content", "Violent, illicit and adult sites"], ["chat_messaging", "Chat & messaging", "Email, chat and messaging"],
  ["social", "Social", "Social networks and dating"], ["online_shopping", "Online shopping", "Shops and marketplaces"],
  ["streaming_media", "Streaming media", "Video, music and films"], ["file_sharing", "File sharing", "File sharing and peer-to-peer"],
  ["gaming", "Gaming", "Online, console and browser games"]];
/* What the router's own page fills in when an age is picked (content filters and an every-day bedtime). */
function pcPreset(age) {
  if (age >= 1 && age <= 5) return { cats: PC_CATS.map((c) => c[0]), bed: ["19:00", "09:00"] };
  if (age >= 6 && age <= 10) return { cats: ["mature_content", "chat_messaging", "social", "online_shopping", "file_sharing"], bed: ["20:00", "07:00"] };
  if (age >= 11 && age <= 13) return { cats: ["mature_content", "chat_messaging", "online_shopping"], bed: null };
  if (age >= 14 && age <= 17) return { cats: ["mature_content", "chat_messaging"], bed: null };
  return { cats: [], bed: null };
}
const pcAge = (a) => a === 0 ? "age not given" : a >= 18 ? "18+" : `${a} years`;
async function loadParental() {
  if (!state.pc) $("#tab-parental").innerHTML = `<div class="empty">Reading Parental Controls from the TP-Link Router…</div>`;
  try { state.pc = await api("/api/parental"); state.pcError = null; } catch (e) { state.pcError = e.message; }
  renderParental();
  loadPcg();
  loadPcf();
}
/* ---- Follow by Name: a device in a profile that comes back with a new private address joins the same profile again ---- */
async function loadPcf() {
  try { state.pcf = await api("/api/parental/follow"); } catch { state.pcf = null; }
  drawPcf();
}
function drawPcf() {
  const c = $("#pcf-ctl"); if (c) { c.innerHTML = pcfCtl(); fillIcons(c); }
  const l = $("#pcf-log"); if (l) { const open = l.querySelector("details")?.open; l.innerHTML = pcfLog(open); fillIcons(l); }
}
setInterval(() => { if (state.tab === "parental" && !document.hidden && state.pcf) loadPcf(); }, 20000);
function pcfCtl() {
  const f = state.pcf; if (!f) return "";
  return `<button class="switch${f.on ? " on" : ""}" role="switch" aria-checked="${f.on}" aria-label="Follow Devices by Name" data-act="pc-follow" data-on="${f.on}"><i></i></button>
    <span class="vf-lbl">Follow by Name</span><button type="button" class="wx-q${state.pcfHelp ? " on" : ""}" data-act="pc-follow-help" aria-expanded="${!!state.pcfHelp}" aria-controls="pcf-pop" aria-label="What is Follow by Name?">?</button>
    ${state.pcfHelp ? `<div class="wx-pop vf-pop" id="pcf-pop" role="note"><b>Follow Devices by Name</b>
      Phones, tablets and many newer devices join with a private (random) address, sometimes a new one for each Wi-Fi network.
      A profile lists devices by address, so a new one slips out of the profile's filters, bedtime and pause.
      <span class="vf-p">When a device in a profile comes back with a new private address, the same name and the same type, RouterDash
      adds it to that profile within about 20 s.</span>
      <span class="vf-p">One address is kept for each Wi-Fi network the device uses. An address is removed 10 min after the device starts
      using a newer one on the same network, or when a name has more than 3 addresses (the one unused longest goes).</span>
      <span class="vf-p">Real hardware addresses, blank or "Unknown" names, devices already in another profile and any address you take out
      of a profile yourself are left alone. The guest profile is filled by the Guest Network Profile below.</span></div>` : ""}`;
}
function pcfLog(open = false) {
  const f = state.pcf; if (!f || !f.history?.length) return "";
  const tone = { ok: "ok", error: "bad", warn: "warn" };
  return `<details class="pcf-log"${open ? " open" : ""}><summary>${ico("clock")}Follow by Name Log <span class="muted">· ${f.history.length} recent</span></summary>
    <ul>${f.history.map((h) => `<li class="${tone[h.level] || ""}"><span class="muted small">${esc(vwAgo(h.t))}</span><span>${esc(h.text)}</span></li>`).join("")}</ul></details>`;
}
/* ---- Guest Wi-Fi: the router filters by device, not network, so RouterDash keeps one profile filled with everyone
   on the guest Wi-Fi. ---- */
async function loadPcg() {
  try { state.pcg = await api("/api/parental/guest"); state.pcgError = ""; } catch (e) { state.pcgError = e.message; }
  drawPcg();
}
function drawPcg() { const el = $("#pc-guest"); if (!el) return; const lg = el.querySelector("details")?.open; el.innerHTML = pcgCard(lg); fillIcons(el); }
setInterval(() => { if (state.tab === "parental" && !document.hidden && state.pcg) loadPcg(); }, 20000);
function pcgCard(logOpen = false) {
  const g = state.pcg, ps = state.pc?.profiles || [], TITLE = "Guest Network Profile";
  if (!g) return card("users", TITLE, state.pcgError ? `<p class="err">${esc(state.pcgError)}</p>` : `<p class="muted">Reading…</p>`);
  const prof = g.profile_name || ps.find((p) => p.id === g.profile)?.name || "";
  const opts = `${g.profile ? "" : `<option value="" selected>Pick a profile</option>`}${ps.map((p) => `<option value="${esc(p.id)}"${p.id === g.profile ? " selected" : ""}>${esc(p.name)}</option>`).join("")}`;
  const sw = swBtn(g.on, "pc-guest-toggle", "", g.on ? "Stop adding guest devices to the profile" : "Put everyone on the guest network into the profile");
  const ago = (t) => { const m = Math.round((Date.now() / 1000 - t) / 60); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  // the guest networks themselves (from the TP-Link Router's Wi-Fi list)
  const nets = (state.summary?.tplink?.wifi || []).filter((w) => /^guest/i.test(w.band || ""));
  const anyOn = nets.some((w) => w.enabled);
  const netList = nets.length ? `<ul class="pcg-nets">${nets.map((w) => `<li class="${w.enabled ? "on" : "off"}"><i></i><span class="nm">${esc(w.ssid)}</span>
      <span class="muted small">${esc((w.band || "").replace(/^guest\s*/i, ""))}</span><span class="pcg-b ${w.enabled ? "ok" : ""}">${w.enabled ? "On" : "Off"}</span></li>`).join("")}</ul>
    ${anyOn ? "" : `<p class="pcg-warn">${ico("alert")}<span>Guest networks are off, so nobody can join them right now.</span>
      <button class="btn small" data-act="pc-guest-wifi">${ico("wifi")}Wi-Fi Networks</button></p>`}` : "";
  // devices on the guest network now, then the ones seen there before
  const ST = { in: ["ok", () => `In ${prof}`], adding: ["info", () => "Being added"], unlisted: ["", () => "Waiting for the router"], other: ["", (x) => `In ${x.other}`] };
  const rows = g.guests.map((x) => { const [tone, word] = ST[x.state] || ST.adding;
    return `<li><span class="pcg-dot live"></span><div class="dev"><strong>${esc(x.name)}</strong><span class="mono muted small">${esc(x.mac)}</span></div>
      <span class="pcg-b ${tone}" title="${esc(x.state === "unlisted" ? "Parental Controls lists a device a little after it joins; it's added then" : x.state === "other" ? "A device belongs to one profile, so it stays where you put it" : x.added ? `Added ${ago(x.added)}` : "")}">${esc(word(x))}</span></li>`; }).join("");
  const away = (g.away || []).map((x) => {
    const left = Math.ceil(g.keep_days - (Date.now() / 1000 - x.last) / 86400);
    const [tone, word, tip] = x.in ? ["", `In ${prof}`, left > 0 ? `RouterDash removes it from ${prof} in ${left} day${left === 1 ? "" : "s"} unless it comes back - sooner if it turns up on your main Wi-Fi` : "Removed on the next check"]
      : x.other ? ["", `In ${x.other}`, "A device belongs to one profile, so it stays where you put it"] : ["", "Not in a profile", ""];
    return `<li class="away"><span class="pcg-dot"></span><div class="dev"><strong>${esc(x.name)}</strong><span class="muted small">seen ${esc(ago(x.last))}</span></div>
      <span class="pcg-b ${tone}"${tip ? ` title="${esc(tip)}"` : ""}>${esc(word)}</span></li>`; }).join("");
  const inN = g.guests.filter((x) => x.state === "in").length;
  const now = !g.on ? `<p class="pcg-now muted">Off. Guest devices are filtered only if you put them in a profile yourself.</p>`
    : `<p class="pcg-now"><b>${g.guests.length}</b> on the guest network now · <b>${inN}</b> in ${esc(prof)}</p>`;
  const LV = { ok: ["ok", "check"], error: ["bad", "x"], warn: ["warn", "alert"], info: ["info", "info"] };
  const day = (t) => new Date(t * 1000).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const log = (g.history || []).map((h) => { const [c, i] = LV[h.level] || LV.info; return `<li class="${c}">${ico(i)}<time>${esc(day(h.t))}</time><span>${esc(h.text)}</span></li>`; }).join("");
  return card("users", TITLE, `
    <div class="pcg">
      <div class="pcg-side">
        <p class="muted">Links the guest network to one profile: everyone who joins it gets that profile's filters, bedtime and pause. The router filters by device, not by network, so RouterDash adds each guest device about ${g.every} s after it joins, and removes the ones it added once they move to your main Wi-Fi or have been away for ${esc(g.keep_days)} days.</p>
        ${netList}
        <div class="pcg-ctl">
          <label>Profile <select data-act="pcg-set" name="profile">${opts}</select></label>
          <label>Remove after <span class="pcg-in"><input type="number" data-act="pcg-set" name="keep_days" min="1" max="90" value="${esc(g.keep_days)}"><span>days away</span></span></label>
        </div>
      </div>
      <div class="pcg-main">${now}
        ${g.guests.length ? `<ul class="pcg-list">${rows}</ul>` : `<div class="empty">${anyOn || !nets.length ? "No device on the guest network right now." : "Nobody can be on the guest network while it's off."}</div>`}
        ${away ? `<h4 class="pcg-sub">Seen Before <span class="muted">on the guest network, not there now</span></h4><ul class="pcg-list">${away}</ul>` : ""}
        <details class="pcg-logbox"${logOpen ? " open" : ""}><summary>${ico("logs")}Log <span class="muted">${(g.history || []).length ? "every add and remove" : "nothing yet"}</span></summary>
          ${log ? `<ol class="pcg-log">${log}</ol>` : ""}</details>
      </div>
    </div>`, sw);
}
function renderParental() {
  const el = $("#tab-parental"), s = state.pc; if (!el) return;
  if (!s) { el.innerHTML = errCard(state.pcError || "No data"); return; }
  const L = s.limits, ps = s.profiles;
  if (!ps.some((p) => p.id === state.pcSel)) state.pcSel = ps[0]?.id || null;
  const sel = ps.find((p) => p.id === state.pcSel);
  const rows = ps.map((p) => `<tr>
    <td><button class="linkbtn" data-act="pc-sel" data-id="${esc(p.id)}"><span class="nm"><strong>${esc(p.name)}</strong></span></button> <span class="muted small">${esc(pcAge(p.age))}</span></td>
    <td>${p.devices.length}${p.online_count ? ` <span class="muted small">· ${p.online_count} online</span>` : ""}</td>
    <td>${p.categories.length ? `${p.categories.length} of ${PC_CATS.length}` : "none"}</td>
    <td class="nowrap">${p.bedtime.on ? `${esc(p.bedtime.from)} – ${esc(p.bedtime.to)}` : "off"}</td>
    <td>${swBtn(!p.blocked, "pc-block", `data-id="${esc(p.id)}" data-name="${esc(p.name)}"`, p.blocked ? "Internet paused - turn it back on" : "Pause the internet for this profile")}</td>
    <td class="actions"><button class="btn small" data-act="pc-det" data-id="${esc(p.id)}" title="Websites visited and blocked today">${ico("activity")}Details</button>
      <button class="btn small icon" data-act="pc-edit" data-id="${esc(p.id)}" title="Edit ${esc(p.name)}" aria-label="Edit ${esc(p.name)}">${ico("edit")}</button>
      <button class="btn small icon danger" data-act="pc-del" data-id="${esc(p.id)}" data-name="${esc(p.name)}" title="Delete ${esc(p.name)}" aria-label="Delete ${esc(p.name)}">${ico("trash")}</button></td></tr>`);
  const reload = `<button class="btn small ghost" data-act="pc-reload">${ico("refresh")}Reload</button>`;
  const add = `<button class="btn small primary" data-act="pc-new"${ps.length >= L.profiles ? ` disabled title="The router keeps ${L.profiles} profiles at most"` : ""}>${ico("plus")}New profile</button>`;
  const about = card("info", "How It Works", `<p class="muted">A profile groups one person's devices. The router then filters what those devices can open, pauses their internet at bedtime, and lets you pause it any time.</p>
    ${kv([["Plan", s.state === "free" ? "HomeShield Basic (free)" : s.state || "—"], ["Profiles", `${ps.length} of ${L.profiles}`], ["Devices per profile", `up to ${L.devices}`],
      ["Blocked websites", `up to ${L.websites} per profile`], ["Always allowed", `up to ${L.allowed} per profile`]])}
    <p class="hint">Daily time limits and per-app limits aren't in the router's web interface (they need the TP-Link Tether app and HomeShield Pro), so they aren't here.</p>`);
  el.innerHTML = `<div class="g3">
      ${card("users", "Profiles", table(["Profile", "Devices", "Content filters", "Bedtime", "Internet", ""], rows, "No profiles yet - add one for each person whose devices you want to manage")
        + `<div id="pcf-log">${pcfLog()}</div>`,
        `<span class="row"><span class="vf-ctl" id="pcf-ctl">${pcfCtl()}</span>${reload}${add}</span>`, "span2")}
      ${about}
    </div><div class="mt" id="pc-guest">${pcgCard()}</div><div class="pcp-list">${ps.map((p) => `<div class="pcp-slot" id="pcp-${esc(p.id)}">${pcPanel(p)}</div>`).join("")}</div>`;
  applyMeters(el); pcWire(el); pcLoadReports();
}
/* A profile's activity today, as the router's own HomeShield page shows it: time online, websites visited and the
   blocked history (read only). Left: the profile at a glance; right: one list, Websites or Blocked. The router keeps
   today only - week and month reports are TP-Link cloud features of the Tether app (HomeShield Pro). */
const pcMin = (m) => { m = Math.round(m || 0); return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`; };
const pcDet = { id: null, r: null, tab: "w" };
function pcDetEnsure() {
  if ($("#pcdet")) return $("#pcdet");
  document.body.insertAdjacentHTML("beforeend", `<dialog id="pcdet" class="dialog pcdet" aria-labelledby="pcdet-t">
  <header class="pcd-head"><span class="pcd-av" id="pcdet-av"></span><div><h3 id="pcdet-t"></h3><p id="pcdet-sub"></p></div><span class="sp"></span>
    <button type="button" class="btn small ghost" data-pcd="reload"><span class="ico" data-icon="refresh"></span>Read again</button>
    <button type="button" class="btn ghost icon" data-pcd="close" aria-label="Close"><span class="ico" data-icon="x"></span></button></header>
  <div class="pcd-grid"><aside class="pcd-rail" id="pcdet-rail"></aside>
    <section class="pcd-main"><div class="pcd-seg" id="pcdet-seg"><button type="button" data-t="w">Websites<b id="pcdet-nw"></b></button><button type="button" data-t="b">Blocked<b id="pcdet-nb"></b></button></div>
      <div id="pcdet-list"></div></section></div>
  <footer class="pcd-foot"><p>Today only. Week and month reports need HomeShield Pro in the Tether app.</p><button type="button" class="btn primary" data-pcd="close">Close</button></footer>
</dialog>`);
  const d = $("#pcdet");
  d.addEventListener("click", (e) => {
    const t = e.target.closest("[data-t]"); if (t) { pcDet.tab = t.dataset.t; pcDetList(); return; }
    const b = e.target.closest("[data-pcd]"); if (!b) return;
    if (b.dataset.pcd === "close") d.close(); else busy(b, () => pcDetLoad(pcDet.id));
  });
  d.addEventListener("close", () => { const t = $("#toast"); if (d.contains(t)) document.body.appendChild(t); });
  fillIcons(d);
  return d;
}
async function pcDetails(p, tab = "w") {
  const d = pcDetEnsure(); pcDet.id = p.id; pcDet.r = pcRep.get(p.id)?.r?.sites ? pcRep.get(p.id).r : null; pcDet.tab = tab;
  $("#pcdet-av").textContent = (p.name || "?").trim().slice(0, 1).toUpperCase();
  $("#pcdet-t").textContent = p.name;
  $("#pcdet-sub").textContent = `${pcAge(p.age)} · ${p.devices.length} ${p.devices.length === 1 ? "device" : "devices"} · today`;
  pcDetRail(); pcDetList();
  if (!d.open) { d.showModal(); $(`.pcd-seg [data-t=${tab}]`, d)?.focus(); }
  await pcDetLoad(p.id); pcPanelRedraw(p.id);
}
async function pcDetLoad(id) {
  let r;
  try { r = await api(`/api/parental/${encodeURIComponent(id)}/details`); }
  catch (e) { if (pcDet.id === id) { pcDet.r = { error: e.message }; pcDetRail(); pcDetList(); } return; }
  pcDigest(r); pcRep.set(id, { r, t: Date.now() });
  if (pcDet.id !== id) return;                       // another profile was opened meanwhile
  pcDet.r = r; pcDetRail(); pcDetList();
}
const pcWhy = (c) => (PC_CATS.find(([k]) => k === c) || [])[1] || (c ? c.replace(/_/g, " ") : "Your blocked-website list");
function pcDetRail() {
  const p = state.pc?.profiles.find((x) => x.id === pcDet.id), r = pcDet.r, el = $("#pcdet-rail"); if (!p || !el) return;
  const ok = r && !r.error, reasons = new Map();
  if (ok) for (const h of r.blocked) reasons.set(pcWhy(h.category), (reasons.get(pcWhy(h.category)) || 0) + 1);
  const top = [...reasons].sort((a, b) => b[1] - a[1])[0];
  const limit = ok && r.allow_min > 0 && r.allow_min < 1440 ? `of ${pcMin(r.allow_min)} allowed` : "No daily limit";
  const devs = p.devices.map((m) => state.pc.devices.find((x) => x.mac === m) || { mac: m });
  el.innerHTML = `<div><div class="pcd-k">Online today</div><div class="pcd-v">${ok ? pcMin(r.online_min) : "—"}</div><div class="pcd-n">${ok ? esc(limit) : "&nbsp;"}</div></div>
    <div><div class="pcd-k">Blocked today</div><div class="pcd-v${ok && r.blocked.length ? " bad" : ""}">${ok ? r.blocked.length : "—"}</div>
      <div class="pcd-n">${ok ? esc(top ? `${top[0]}${reasons.size > 1 ? ` and ${reasons.size - 1} more` : ""}` : "Nothing blocked") : "&nbsp;"}</div></div>
    <div class="pcd-sec"><div class="pcd-k">Devices</div>${devs.length ? devs.map((x) => `<div class="pcd-dev"><span>${esc(x.name || x.mac)}</span><span class="${x.online ? "on" : "off"}">${x.online ? "online" : "offline"}</span></div>`).join("") : `<span class="pcd-n">No devices in this profile</span>`}</div>
    <div class="pcd-sec"><div class="pcd-k">Rules</div><span>${p.blocked ? "Internet paused now" : "Internet on"}</span>
      <span>${p.bedtime.on ? `Bedtime ${esc(p.bedtime.from)} – ${esc(p.bedtime.to)}` : "No bedtime"}</span>
      <span>${p.categories.length} of ${PC_CATS.length} content filters on</span></div>`;
}
function pcDetList() {
  const r = pcDet.r, el = $("#pcdet-list"); if (!el) return;
  $$("#pcdet-seg [data-t]").forEach((b) => b.classList.toggle("sel", b.dataset.t === pcDet.tab));
  $("#pcdet-nw").textContent = r?.sites ? r.sites.length : ""; $("#pcdet-nb").textContent = r?.tries ? r.blocked.length : "";
  if (!r) { el.innerHTML = `<p class="pcd-empty">Reading today's activity from the TP-Link Router…</p>`; return; }
  if (r.error) { el.innerHTML = `<p class="err">${esc(r.error)}</p>`; return; }
  const when = (t) => t ? new Date(t * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "—";
  const errs = r.errors.length ? `<p class="err">${r.errors.map(esc).join("<br>")}</p>` : "";
  if (pcDet.tab === "w") {
    const top = Math.max(1, ...r.sites.map((g) => g.minutes));
    const sub = (g) => { const h = g.hosts.filter((x) => x !== g.site).map((x) => x.endsWith(`.${g.site}`) ? x.slice(0, -g.site.length - 1) : x);
      return h.length ? `${h.slice(0, 3).join(", ")}${h.length > 3 ? ` +${h.length - 3}` : ""}` : ""; };
    el.innerHTML = errs + (r.sites.length ? `<div class="pcd-row h"><span></span><span>Site</span><span>Share of time</span><span class="r">Time</span><span class="r">Visits</span></div>`
      + r.sites.map((g) => `<div class="pcd-row">${pcFav(g.site)}<span class="pcd-nm"><b>${esc(g.site)}</b><small>${esc(sub(g))}${g.blocked ? `${sub(g) ? " · " : ""}<em>blocked</em>` : ""}</small></span>
        <span class="pcd-bar"><i data-w="${Math.max(3, (g.minutes / top) * 100).toFixed(1)}"></i></span><span class="r">${pcMin(g.minutes)}</span><span class="r mu">${g.count}</span></div>`).join("")
      : `<p class="pcd-empty">No websites visited today.</p>`);
  } else {
    el.innerHTML = errs + (r.tries.length ? `<div class="pcd-row h b"><span></span><span>Address</span><span>Why</span><span class="r">Last try</span></div>`
      + r.tries.map((h) => `<div class="pcd-row b">${pcFav(pcSite(h.url))}<span class="pcd-nm"><b>${esc(h.url)}</b><small>${h.n === 1 ? "1 try" : `${h.n} tries`}</small></span>
        <span class="pcd-why">${esc(pcWhy(h.category))}</span><span class="r">${esc(when(h.last))}</span></div>`).join("")
      : `<p class="pcd-empty">Nothing blocked today.</p>`);
  }
  $$(".pcd-bar > i[data-w]", el).forEach((x) => { x.style.width = `${x.dataset.w}%`; delete x.dataset.w; });
  $$("img[data-fav]", el).forEach((img) => {        // the site's own icon over its letter; gone if it has none
    const ok = () => img.classList.add("ok");
    img.addEventListener("load", ok); img.addEventListener("error", () => img.remove());
    if (img.complete) { if (img.naturalWidth) ok(); else img.remove(); }
  });
}
/* Today's report for every profile, read from the router one profile at a time (about a second each) and kept for
   90 s; the Details popup and the panels share it. */
const pcRep = new Map();
function pcDigest(r) {
  if (!r || r.error || r.sites) return r;
  const sites = new Map();                     // visited hostnames grouped by site (play.googleapis.com -> googleapis.com)
  for (const v of r.visited) { const b = pcSite(v.url), g = sites.get(b) || { site: b, minutes: 0, count: 0, hosts: [], blocked: false };
    g.minutes += v.minutes; g.count += v.count; g.blocked ||= v.blocked; if (v.url && !g.hosts.includes(v.url)) g.hosts.push(v.url); sites.set(b, g); }
  r.sites = [...sites.values()].sort((a, b) => b.minutes - a.minutes || b.count - a.count || a.site.localeCompare(b.site));
  const bl = new Map();                        // blocked tries grouped by address and reason, newest first
  for (const h of r.blocked) { const k = `${h.url}|${h.category}`, g = bl.get(k) || { url: h.url, category: h.category, n: 0, last: 0 };
    g.n++; g.last = Math.max(g.last, h.at); bl.set(k, g); }
  r.tries = [...bl.values()].sort((a, b) => b.last - a.last);
  return r;
}
let pcLoading = false;
async function pcLoadReports(force = false) {
  if (pcLoading || !state.pc) return; pcLoading = true;
  try {
    for (const p of state.pc.profiles) {
      const c = pcRep.get(p.id); if (!force && c && Date.now() - c.t < 90000) continue;
      try { const r = await api(`/api/parental/${encodeURIComponent(p.id)}/details`); pcRep.set(p.id, { r: pcDigest(r), t: Date.now() }); }
      catch (e) { pcRep.set(p.id, { r: { error: e.message }, t: Date.now() }); }
      pcPanelRedraw(p.id);
    }
  } finally { pcLoading = false; }
}
setInterval(() => { if (state.tab === "parental" && !document.hidden) { pcLoadReports(); $$(".pcp-slot").forEach((x) => pcPanelRedraw(x.id.slice(4))); } }, 30000);
function pcPanelRedraw(id) {
  const slot = document.getElementById(`pcp-${id}`), p = state.pc?.profiles.find((x) => x.id === id);
  if (slot && p) { slot.innerHTML = pcPanel(p); pcWire(slot); }
}
function pcWire(root) {
  $$("[data-pl]", root).forEach((x) => { x.style.left = `${x.dataset.pl}%`; delete x.dataset.pl; });
  $$("[data-pw]", root).forEach((x) => { x.style.width = `${x.dataset.pw}%`; delete x.dataset.pw; });
  $$("img[data-fav]", root).forEach((img) => {
    const ok = () => img.classList.add("ok");
    img.addEventListener("load", ok); img.addEventListener("error", () => img.remove());
    if (img.complete) { if (img.naturalWidth) ok(); else img.remove(); }
  });
}
const pcHm = (t) => { const [h, m] = String(t || "0:0").split(":").map(Number); return (h || 0) * 60 + (m || 0); };
/* Where the profile stands right now: paused by hand, in bedtime, or on (and how long until bedtime). */
function pcNow(p) {
  const d = new Date(), now = d.getHours() * 60 + d.getMinutes();
  if (p.blocked) return { cls: "bad", head: "Internet paused", note: "Paused by hand, until you turn it back on" };
  if (!p.bedtime.on) return { cls: "ok", head: "Internet on", note: "No bedtime set" };
  const f = pcHm(p.bedtime.from), t = pcHm(p.bedtime.to), inBed = f < t ? now >= f && now < t : now >= f || now < t;
  if (inBed) return { cls: "bed", head: "Bedtime now", note: `Internet back at ${p.bedtime.to}` };
  const left = (f - now + 1440) % 1440;
  return { cls: "ok", head: "Internet on", note: `Bedtime in ${pcMin(left)}, at ${p.bedtime.from}` };
}
function pcPanel(p) {
  const s = state.pc, c = pcRep.get(p.id), r = c?.r, ok = r && !r.error && r.sites, st = pcNow(p);
  const devs = p.devices.map((m) => s.devices.find((x) => x.mac === m) || { mac: m });
  const dnow = new Date(), nowMin = dnow.getHours() * 60 + dnow.getMinutes(), mid = new Date(dnow); mid.setHours(0, 0, 0, 0);
  // the day: bedtime shaded, blocked tries as ticks, a line at now
  let rib = "";
  if (p.bedtime.on) { const f = pcHm(p.bedtime.from), t = pcHm(p.bedtime.to);
    (f < t ? [[f, t]] : [[f, 1440], [0, t]]).forEach(([a, b]) => { rib += `<i class="pcp-bed" data-pl="${(a / 14.4).toFixed(2)}" data-pw="${((b - a) / 14.4).toFixed(2)}"></i>`; }); }
  if (ok) for (const h of r.blocked) { const m = (h.at * 1000 - mid.getTime()) / 60000; if (m >= 0 && m < 1440)
    rib += `<i class="pcp-tick" data-pl="${(m / 14.4).toFixed(2)}" title="${esc(`${new Date(h.at * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} · ${h.url} · ${pcWhy(h.category)}`)}"></i>`; }
  rib += `<i class="pcp-now" data-pl="${(nowMin / 14.4).toFixed(2)}"></i>`;
  const hrs = ["00", "06", "12", "18", "24"].map((h, i) => `<span data-pl="${i * 25}">${h}</span>`).join("");
  // most time today
  const sites = ok ? r.sites.slice(0, 5) : [], top = Math.max(1, ...sites.map((g) => g.minutes));
  const time = !r ? `<p class="pcp-wait">Reading today's websites…</p>` : r.error ? `<p class="err">${esc(r.error)}</p>`
    : !r.sites.length ? `<p class="pcp-wait">No websites visited today.</p>`
    : `<ol class="pcp-sites">${sites.map((g) => `<li>${pcFav(g.site)}<span class="pcp-sn">${esc(g.site)}</span><span class="pcp-bar"><i data-pw="${Math.max(4, (g.minutes / top) * 100).toFixed(1)}"></i></span><span class="pcp-sm">${pcMin(g.minutes)}</span></li>`).join("")}</ol>
      ${r.sites.length > 5 ? `<button class="linkbtn pcp-more" data-act="pc-det" data-id="${esc(p.id)}" data-tab="w">All ${r.sites.length} websites</button>` : ""}`;
  // blocked today, by filter
  const per = new Map(); if (ok) for (const h of r.blocked) per.set(h.category || "", (per.get(h.category || "") || 0) + 1);
  const rows = PC_CATS.map(([k, l]) => { const on = p.categories.includes(k), n = per.get(k) || 0;
    return `<li class="${on ? "on" : "off"}${n ? " hit" : ""}"><span class="pcp-mk">${on ? ico("check") : ""}</span><span class="pcp-fn">${esc(l)}</span><span class="pcp-ct">${on ? (ok ? (n ? `${n} ${n === 1 ? "try" : "tries"}` : "—") : "") : "off"}</span></li>`; });
  const own = ok ? r.blocked.filter((h) => !PC_CATS.some(([k]) => k === h.category)).length : 0;
  if (own) rows.push(`<li class="on hit"><span class="pcp-mk">${ico("check")}</span><span class="pcp-fn">Your blocked list</span><span class="pcp-ct">${own} ${own === 1 ? "try" : "tries"}</span></li>`);
  const nb = ok ? r.blocked.length : null;
  // website lists
  const lst = (arr) => arr.length ? `<span class="pcp-urls">${arr.slice(0, 6).map((w) => `<span class="mono">${esc(w)}</span>`).join("")}${arr.length > 6 ? `<span class="muted">+${arr.length - 6} more</span>` : ""}</span>` : `<span class="muted">none</span>`;
  const open = pcOpen().includes(p.id), nSites = ok ? r.sites.length : null, nLists = p.websites.length + p.allowed.length;
  const sum = [nSites == null ? "" : nSites ? `${nSites} ${nSites === 1 ? "website" : "websites"} today` : "No websites today",
    `${p.categories.length} of ${PC_CATS.length} filters on`, nLists ? `${nLists} listed ${nLists === 1 ? "website" : "websites"}` : "No website lists"].filter(Boolean);
  return `<section class="card pcp${open ? " open" : ""}">
    <header class="pcp-head">
      <div class="pcp-who"><h3>${esc(p.name)}</h3><span>${esc(pcAge(p.age))}</span></div>
      <div class="pcp-devs">${devs.map((x) => `<span class="${x.online ? "on" : ""}"><i></i>${esc(x.name || x.mac)}</span>`).join("") || `<span class="muted">No devices yet</span>`}</div>
      <div class="pcp-act"><label class="pcp-sw">${swBtn(!p.blocked, "pc-block", `data-id="${esc(p.id)}" data-name="${esc(p.name)}"`, p.blocked ? "Internet paused - turn it back on" : "Pause the internet for this profile")}Internet</label>
        <button class="btn small" data-act="pc-det" data-id="${esc(p.id)}">${ico("activity")}Details</button>
        <button class="btn small" data-act="pc-edit" data-id="${esc(p.id)}">${ico("edit")}Edit</button></div>
    </header>
    <div class="pcp-day">
      <div class="pcp-fig"><div class="pcp-k">Online Today</div><div class="pcp-v">${ok ? pcMin(r.online_min) : "—"}</div>
        <div class="pcp-n">${ok ? (r.allow_min > 0 && r.allow_min < 1440 ? `of ${pcMin(r.allow_min)} allowed` : "No daily limit") : "&nbsp;"}</div></div>
      <div class="pcp-fig"><div class="pcp-k">Blocked Today</div><div class="pcp-v${nb ? " bad" : ""}">${nb ?? "—"}</div>
        <div class="pcp-n">${ok ? (nb ? `${r.tries.length} ${r.tries.length === 1 ? "address" : "addresses"}` : "Nothing blocked") : "&nbsp;"}</div></div>
      <div class="pcp-rib">
        <div class="pcp-state ${st.cls}"><b>${esc(st.head)}</b><span>${esc(st.note)}</span></div>
        <div class="pcp-track">${rib}</div><div class="pcp-hrs">${hrs}</div>
        <div class="pcp-legend">${p.bedtime.on ? `<span><i class="bed"></i>Bedtime ${esc(p.bedtime.from)} – ${esc(p.bedtime.to)}</span>` : ""}<span><i class="tk"></i>Blocked try</span><span><i class="nw"></i>Now</span></div>
      </div>
    </div>
    <button class="pcp-fold" type="button" data-act="pc-fold" data-id="${esc(p.id)}" aria-expanded="${open}">
      <span class="pcp-fold-t">Websites, Filters & Lists</span>
      <span class="pcp-fold-s">${sum.map((x) => `<span>${esc(x)}</span>`).join("")}</span>
      <span class="pcp-fold-ic">${ico("chev")}</span></button>
    <div class="pcp-body"><div class="pcp-cols">
      <div class="pcp-col"><h4>Most Time Today</h4>${time}</div>
      <div class="pcp-col"><h4>Content Filters <span>${p.categories.length} of ${PC_CATS.length} on</span></h4><ul class="pcp-filters">${rows.join("")}</ul>
        ${nb ? `<button class="linkbtn pcp-more" data-act="pc-det" data-id="${esc(p.id)}" data-tab="b">See what was blocked</button>` : ""}</div>
      <div class="pcp-col"><h4>Website Lists</h4>${p.websites.length || p.allowed.length ? `
        <div class="pcp-wl"><div class="pcp-k">Always Blocked</div>${lst(p.websites)}</div>
        <div class="pcp-wl"><div class="pcp-k">Always Allowed</div>${lst(p.allowed)}</div>` : `<p class="pcp-wait">No website is always blocked or always allowed for ${esc(p.name)}.</p>
        <button class="linkbtn pcp-more" data-act="pc-edit" data-id="${esc(p.id)}">Add websites</button>`}
        <p class="pcp-hint">A blocked entry matches any address containing it. Allowed ones skip the content filters.</p></div>
    </div></div>
  </section>`;
}
/* the site a hostname belongs to: the last two labels, or three for co.uk / com.au style endings */
function pcSite(h) {
  const l = String(h || "").toLowerCase().replace(/\.$/, "").split(".");
  if (l.length <= 2 || /^\d+$/.test(l[l.length - 1])) return l.join(".");
  const sl = l[l.length - 2], k = l[l.length - 1].length === 2 && /^(co|com|net|org|gov|edu|ac|or|ne|go)$/.test(sl) ? 3 : 2;
  return l.slice(-k).join(".");
}
const pcFav = (site) => `<span class="pcd-ic"><span>${esc(site.slice(0, 1).toUpperCase())}</span><img alt="" data-fav loading="lazy" src="/api/favicon?d=${encodeURIComponent(site)}"></span>`;
function pcDialog(p) {
  const s = state.pc, isNew = !p, L = s.limits;
  p = p || { id: "-1", name: "", age: 0, blocked: false, devices: [], categories: [], websites: [], allowed: [], bedtime: { on: false, from: "21:00", to: "07:00" } };
  const owner = (id) => s.profiles.find((x) => x.id === id)?.name;
  const devs = s.devices.slice().sort((a, b) => (a.name || "~").localeCompare(b.name || "~"));
  const ages = [[0, "Prefer not to say"], ...Array.from({ length: 17 }, (_, i) => [i + 1, String(i + 1)]), [18, "18+"]];
  formDialog({ title: isNew ? "New Profile" : `Edit Profile · ${p.name}`, ok: isNew ? "Add profile" : "Save changes",
    body: `<div class="two"><label>Name <input name="name" required maxlength="64" value="${esc(p.name)}" placeholder="e.g. Riya"></label>
      <label>Age <select name="age" data-pc-age>${ages.map(([v, l]) => `<option value="${v}"${v === p.age ? " selected" : ""}>${l}</option>`).join("")}</select></label></div>
      <p class="hint">Picking an age fills in the filters and bedtime the router suggests for it; change them as you like.</p>
      <fieldset><legend>Devices</legend><div class="devpick">${devs.map((d) => { const other = d.owner && d.owner !== "-1" && d.owner !== p.id && owner(d.owner);
        return `<label class="checkline"><input type="checkbox" name="dev_${esc(d.mac)}"${p.devices.includes(d.mac) ? " checked" : ""}${other ? " disabled" : ""}> <span><strong>${esc(d.name || d.mac)}</strong>
        <span class="muted small">${esc([d.type, d.mac].filter(Boolean).join(" · "))}${d.online ? "" : " · offline"}${other ? ` · in ${esc(other)}'s profile` : ""}</span></span></label>`; }).join("") || `<div class="empty">The router lists no devices</div>`}</div>
        <p class="hint">Up to ${L.devices} devices. A device belongs to one profile.</p></fieldset>
      <fieldset><legend>Content filters</legend><div class="pccats">${PC_CATS.map(([k, l, t]) => `<label class="checkline"><input type="checkbox" name="cat_${k}"${p.categories.includes(k) ? " checked" : ""}> <span><strong>${esc(l)}</strong><span class="muted small">${esc(t)}</span></span></label>`).join("")}</div></fieldset>
      <fieldset><legend>Bedtime</legend><label class="checkline"><input type="checkbox" name="bed_on"${p.bedtime.on ? " checked" : ""}> Pause the internet every day</label>
        <div class="two"><label>From <input type="time" name="bed_from" value="${esc(p.bedtime.from)}" required></label><label>To <input type="time" name="bed_to" value="${esc(p.bedtime.to)}" required></label></div></fieldset>
      <fieldset><legend>Websites</legend><div class="two"><label>Blocked <textarea name="websites" rows="4" placeholder="one per line, e.g. example.com">${esc(p.websites.join("\n"))}</textarea></label>
        <label>Always allowed <textarea name="allowed" rows="4" placeholder="one per line">${esc(p.allowed.join("\n"))}</textarea></label></div>
        <p class="hint">A website or a keyword, no spaces or commas, up to 64 characters each. Up to ${L.websites} blocked and ${L.allowed} allowed.</p></fieldset>`,
    onSubmit: async (d) => {
      const list = (v) => String(v || "").split(/\n/).map((x) => x.trim()).filter(Boolean);
      for (const x of [...list(d.websites), ...list(d.allowed)]) if (x.length > 64 || /[\s,]/.test(x)) throw new Error(`Not a website or keyword: ${x}`);
      const devices = Object.keys(d).filter((k) => k.startsWith("dev_")).map((k) => k.slice(4));
      if (devices.length > L.devices) throw new Error(`A profile holds ${L.devices} devices at most.`);
      const prof = { id: p.id, name: d.name.trim(), age: Number(d.age), blocked: p.blocked, devices,
        categories: PC_CATS.map((c) => c[0]).filter((k) => d[`cat_${k}`]), websites: list(d.websites), allowed: list(d.allowed),
        bedtime: { on: !!d.bed_on, from: d.bed_from, to: d.bed_to } };
      if (!prof.name) throw new Error("Give the profile a name.");
      const before = new Set(s.profiles.map((x) => x.id));
      state.pc = await api("/api/parental/save", { profile: prof });
      state.pcSel = isNew ? (state.pc.profiles.find((x) => !before.has(x.id))?.id || state.pcSel) : p.id;
      renderParental(); return isNew ? `Profile ${prof.name} added` : `${prof.name} saved`;
    } });
  // the router's age presets, applied when the age is changed
  const f = $("#formdlg-form");
  f.onchange = (e) => {
    if (!e.target.matches("[data-pc-age]")) return;
    const pre = pcPreset(Number(e.target.value));
    PC_CATS.forEach(([k]) => { const c = f.elements[`cat_${k}`]; if (c) c.checked = pre.cats.includes(k); });
    f.elements.bed_on.checked = !!pre.bed;
    if (pre.bed) { f.elements.bed_from.value = pre.bed[0]; f.elements.bed_to.value = pre.bed[1]; }
  };
}
/* which profile cards have their lower part open (folded by default, remembered in this browser) */
function pcOpen() { try { const v = JSON.parse(localStorage.getItem("rd-pc-open") || "[]"); return Array.isArray(v) ? v.map(String) : []; } catch (_) { return []; } }
async function parentalAction(b) {
  const a = b.dataset.act, s = state.pc, run = (fn) => busy(b, fn);
  const prof = s?.profiles.find((x) => x.id === b.dataset.id);
  switch (a) {
    case "pc-guest-wifi": { showTab("tplink"); let n = 0;
      const go = () => { const w = $("#tp-wifi"); if (w?.querySelector(".wifigroups")) { w.scrollIntoView({ behavior: "smooth", block: "start" }); w.classList.add("pw-flash"); setTimeout(() => w.classList.remove("pw-flash"), 1600); } else if (++n < 40) setTimeout(go, 250); };
      setTimeout(go, 300); return true; }
    case "pc-guest-toggle": { const on = b.dataset.on !== "true", g = state.pcg || {};
      const box = $("#pc-guest"), profile = $('select[name="profile"]', box)?.value || g.profile || "", keep = Number($('input[name="keep_days"]', box)?.value || g.keep_days || 14);
      if (on && !profile) { toast("Pick a profile first", true); return true; }
      const pname = state.pc?.profiles?.find((p) => p.id === profile)?.name || "the profile";
      if (on && !(await confirmBox("Guest Wi-Fi parental controls", `Every device that joins the guest Wi-Fi is added to ${pname}, so its filters, bedtime and pause apply. Each add and remove is a save on the TP-Link Router, and each is logged. Devices RouterDash added are removed after ${keep} days away.`, "Turn on"))) return true;
      run(async () => { state.pcg = await api("/api/parental/guest", { on, profile, keep_days: keep }); drawPcg(); toast(on ? `Guest Wi-Fi goes into ${pname}` : "Guest Wi-Fi: off"); }); return true; }
    case "pc-reload": run(async () => { await loadParental(); await pcLoadReports(true); }); return true;
    case "pc-follow": { const on = b.dataset.on !== "true";
      run(async () => { state.pcf = await api("/api/parental/follow", { on }); drawPcf();
        toast(on ? "Follow by Name is on: devices back with a new private address rejoin their profile" : "Follow by Name is off"); }); return true; }
    case "pc-follow-help": state.pcfHelp = !state.pcfHelp; drawPcf(); return true;
    case "pc-sel": $(`#pcp-${b.dataset.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); return true;
    case "pc-new": pcDialog(null); return true;
    case "pc-edit": if (prof) pcDialog(prof); return true;
    case "pc-det": if (prof) pcDetails(prof, b.dataset.tab || "w"); return true;
    case "pc-fold": { const card = b.closest(".pcp"), open = !card.classList.contains("open");
      card.classList.toggle("open", open); b.setAttribute("aria-expanded", String(open));
      const ids = pcOpen().filter((x) => x !== b.dataset.id); if (open) ids.push(b.dataset.id);
      try { localStorage.setItem("rd-pc-open", JSON.stringify(ids)); } catch (_) { /* private window: just don't remember */ }
      return true; }
    case "pc-block": { const blocked = b.dataset.on === "true";     // the switch shows "internet on"
      run(async () => { state.pc = await api("/api/parental/block", { id: b.dataset.id, blocked, name: b.dataset.name }); renderParental();
        toast(`${b.dataset.name}: internet ${blocked ? "paused" : "back on"}`); }); return true; }
    case "pc-del": if (await confirmBox("Delete profile", `Delete ${b.dataset.name}'s profile? Its devices go back to normal internet with no filters or bedtime.`, "Delete", true))
      run(async () => { state.pc = await api("/api/parental/delete", { id: b.dataset.id, name: b.dataset.name }); renderParental(); toast("Profile deleted"); }); return true;
  }
  return false;
}

// ---- Network Map: a signal radar of both routers and every device on them ----------------------------------------
/* Distance from the TP-Link Router = the device's Wi-Fi signal (closer = stronger), size = data today, moving dots =
   live traffic (download in the network's colour, upload in the upload colour). Everything comes from what RouterDash
   already reads: the live per-device rates (every 2 s), the summary (Wi-Fi names, WireGuard peers) and the Jio
   Gateway's client list. Zoom and pan move the SVG viewBox; the popup sits beside the device it describes. */
const NM = { X: -200, W: 2040, H: 1040, Y: -30, C: [820, 490], J: [220, 250], JI: [220, 100] };   // the fitted view; nmFit() picks it so the radar (C) stays in the middle
const nm = { vb: { x: NM.X, y: NM.Y, w: NM.W, h: NM.H }, sel: null, side: null, raf: 0, tw: 0, parts: [], drag: null, moved: false,
  ptrs: new Map(), pinch: null, apps: {}, hovering: false, model: null, built: false };
const NM_NET = { MLO: ["mlo", "MLO", "MLO"], "5G": ["g5", "5 GHz", "5 GHz"], "2.4G": ["g24", "2.4 GHz", "2.4 GHz"], Wired: ["wired", "Wired", ""] };
const nmNet = (band) => { const n = NM_NET[band]; return n ? { k: n[0], label: n[1], wifi: n[2] } : { k: "wired", label: band || "Other", wifi: "" }; };
const NM_ORDER = ["mlo", "g5", "g24", "wired"];
const NM_IC = {
  Laptop: "M4 5h16v10H4zM2 19h20", Mobile: "M7 2h10v20H7zM11 18h2", Tablet: "M5 3h14v18H5zM11 17h2",
  "Voice Control": "M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3",
  "Smart Plug": "M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4", Camera: "M3 7h12v10H3zM15 11l6-3v8l-6-3",
  "Smart Washer": "M5 2h14v20H5zM5 7h14M12 10a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM8 4.5h.01",
  "Air Conditioner": "M3 5h18v8H3zM6 9h12M8 17l-1 3M12 17v3M16 17l1 3", TV: "M3 5h18v12H3zM8 21h8",
  PC: "M3 4h18v12H3zM8 20h8M12 16v4", Printer: "M6 9V3h12v6M6 17H4v-6h16v6h-2M7 14h10v7H7z",
  chip: "M6 6h12v12H6zM9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4",
  lock: "M5 11h14v10H5zM8 11V7a4 4 0 1 1 8 0v4", wifi: "M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01M2 9a15 15 0 0 1 20 0",
  link: "M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7",
};
const nmIcon = (t) => NM_IC[t] || (/phone|mobile/i.test(t) ? NM_IC.Mobile : /laptop|notebook/i.test(t) ? NM_IC.Laptop : /tv/i.test(t) ? NM_IC.TV
  : /camera/i.test(t) ? NM_IC.Camera : /computer|pc|desktop/i.test(t) ? NM_IC.PC : NM_IC.chip);
const nmGlyph = (d, x, y, s) => `<path class="nm-ico" transform="translate(${(x - s / 2).toFixed(1)},${(y - s / 2).toFixed(1)}) scale(${s / 24})" d="${d}"/>`;
const nmR = (sig) => 70 + (Math.min(-30, Math.max(-92, sig)) * -1 - 30) * 6.3;          // -30 dBm = 70 from the router, -90 = 448
/* Distance from the TP-Link Router, estimated from Wi-Fi signal. Signal fades with distance at a rate that depends on the band:
   signal = (signal at 1 m) - 10 x fall-off x log10(metres). 2.4 GHz and 5 GHz each get their own pair; MLO (2.4 + 5 GHz links on the
   BE400) uses the 5 GHz pair. Settings > Network Map Distance can replace the typical values with readings from this home. */
const NM_DM = { g24: { ref: -35, n: 3.0 }, g5: { ref: -42, n: 3.3 } }, NM_DMIN = 0.7, NM_DMAX = 30;
const nmDmCfg = () => state.nmDist || { on: true, ...NM_DM };
async function loadNmDist() { try { state.nmDist = (await api("/api/netmap/distance")).settings; } catch { /* typical values until it can be read */ } }
const nmBandOf = (k) => (k === "g24" ? "g24" : "g5");
const nmMeters = (sig, k, cfg = nmDmCfg()) => { const m = cfg[nmBandOf(k)]; return Math.max(0.5, 10 ** ((m.ref - sig) / (10 * m.n))); };
const nmRd = (m) => 70 + (Math.log10(Math.min(NM_DMAX, Math.max(NM_DMIN, m)) / NM_DMIN) / Math.log10(NM_DMAX / NM_DMIN)) * 378;   // 0.7 m = 70, 30 m = 448 (the old -90 dBm edge)
const nmDistWord = (m) => (m < 2 ? "next to the router" : m < 5 ? "same room" : m < 10 ? "next room" : m < 20 ? "far end of the home" : "far or behind walls");
const nmFmtM = (v) => (v < 1.5 ? "1" : String(Math.round(v)));
// the signal wobbles by a few dB on its own: use the median of the last minute so devices don't jump about
const nmSigMed = (d) => { const h = nm.sh?.get(d.mac); if (!h || !h.length) return d.sig; const v = h.map((x) => x[1]).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; };
function nmDist(d) {
  if (d.kind !== "tp" || d.sig == null || d.net.k === "wired") return null;
  const cfg = nmDmCfg(), s = nmSigMed(d), m = nmMeters(s, d.net.k, cfg), lo = nmMeters(s + 4, d.net.k, cfg), hi = nmMeters(s - 4, d.net.k, cfg);
  return { m, lo, hi, sig: s, word: nmDistWord(m), far: m >= 20,
    short: m >= 20 ? "20 m+" : `≈ ${nmFmtM(m)} m`, range: m >= 20 ? "over 20 m" : nmFmtM(lo) === nmFmtM(hi) ? `about ${nmFmtM(m)} m` : `${nmFmtM(lo)}–${nmFmtM(hi)} m` };
}
const nmSigWord = (s) => s == null ? "" : s >= -55 ? "excellent" : s >= -65 ? "good" : s >= -75 ? "fair" : "weak";
const nmLvl = (s) => s == null ? 0 : s >= -55 ? 4 : s >= -65 ? 3 : s >= -75 ? 2 : 1;
const nmCut = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const nmBusy = (d) => d.down + d.up >= 3072;                        // ≥ 3 KB/s is "moving data"; below is background chatter
const nmId = (s) => String(s || "").replace(/[^A-Za-z0-9]/g, "");
const nmDur = (s) => { s = Math.round(s || 0); const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`; };

// what is on the map, from the data RouterDash already has
function nmModel() {
  const s = state.summary || {}, tp = s.tplink && !s.tplink.error ? s.tplink : {}, jio = s.jio && !s.jio.error ? s.jio : {};
  const last = live.samples[live.samples.length - 1] || {}, wifi = tp.wifi || [];
  const ssid = (b) => (wifi.find((w) => w.band === b) || {}).ssid || "";
  const devs = (live.clients || []).map((c) => { const net = nmNet(c.band);
    return { kind: "tp", id: "tp" + nmId(c.mac), c, mac: macKey(c.mac), name: c.name || c.mac, type: c.type || "Device", net, ssid: net.wifi ? ssid(net.wifi) : "",
      sig: typeof c.signal === "number" ? c.signal : null, ip: c.ip || "", down: c.down_bps || 0, up: c.up_bps || 0, used: c.usage || 0 }; })
    .sort((a, b) => a.mac.localeCompare(b.mac));
  nm.sh ||= new Map(); const now = Date.now();
  devs.forEach((d) => { if (d.sig == null) return; const h = nm.sh.get(d.mac) || []; if (!h.length || now - h[h.length - 1][0] > 1500) h.push([now, d.sig]);
    while (h.length && now - h[0][0] > 60000) h.shift(); nm.sh.set(d.mac, h); });
  devs.forEach((d) => { d.dist = nmDmCfg().on ? nmDist(d) : null; });
  const conn = last.wg_connected || tp.wireguard?.connected || [];
  const peers = (tp.wireguard?.peers || []).map((p, i) => { const on = conn.find((x) => (p.key && x.key === p.key) || x.user === p.name);
    return { kind: "wg", id: "wg" + (nmId(p.key) || i), name: p.name || `Peer ${i + 1}`, type: "WireGuard peer", address: (p.address || "").split(",")[0], on: !!on, conn: on || null, down: 0, up: 0 }; });
  const jc = ((state.jioClients || {}).clients || []).filter((c) => !jioIsTp(c)).map((c) => ({ kind: "jio", id: "jio" + nmId(c.mac), c, mac: c.mac,
    name: c.name || "Unnamed device", type: c.link === "wifi" ? "Wi-Fi device" : "Wired / DHCP lease", ip: c.ipv4 || "", down: 0, up: 0 }));
  const v = state.vpn, vmOn = !!v?.enabled;
  const vm = (v?.profiles || []).filter((p) => p.enabled || p.status === "connected").map((p) => {
    const users = v.mode === "all" ? null : (v.assigned || []).filter((a) => a.server_key === p.key);
    const using = users ? users.filter((a) => a.enabled).length : null;
    const st = vpnStatus(p), on = vmOn && st === "connected";
    return { kind: "vm", id: "vm" + nmId(p.key), p, name: p.name, type: "VPN Merge", on, status: vmOn ? st : "off",
      users, using, all: v.mode === "all" && v.mode_server_key === p.key,
      down: on ? pbVpn(p.key, 0) ?? p.down_bps ?? 0 : 0, up: on ? pbVpn(p.key, 1) ?? p.up_bps ?? 0 : 0 }; });
  return { tp, jio, last, devs, peers, jc, vm, vmRead: !!v, down: last.down_bps || 0, up: last.up_bps || 0, jioRead: !!state.jioClients };
}
// where everything goes: TP-Link devices in one sector per network around the router, spaced by signal
function nmLayout(m) {
  const pos = {}, { C, J } = NM;
  const groups = NM_ORDER.map((k) => ({ k, list: m.devs.filter((d) => d.net.k === k) })).filter((g) => g.list.length);
  const A0 = -130, A1 = 178, gap = 10, avail = A1 - A0 - gap * Math.max(0, groups.length - 1), total = m.devs.length || 1;
  let spans = groups.map((g) => Math.max(28, (avail * g.list.length) / total)); const f = avail / (spans.reduce((a, b) => a + b, 0) || 1); spans = spans.map((x) => x * f);
  let a = A0; const sect = {};
  groups.forEach((g, i) => {
    const a0 = a, a1 = a + spans[i]; sect[g.k] = [a0, a1, g.list[0].net.label, g.list]; a = a1 + gap;
    // a steady order (by name), so devices don't swap places when signals change by a dB or two
    g.list.slice().sort((x, y) => x.name.localeCompare(y.name) || x.mac.localeCompare(y.mac)).forEach((d, j, l) => {
      const ang = (a0 + ((j + 0.5) / l.length) * (a1 - a0)) * Math.PI / 180, r0 = d.dist ? nmRd(d.dist.m) : d.sig == null ? 120 : nmR(d.sig);
      nm.rpos ||= new Map(); const was = nm.rpos.get(d.id), r = was != null && Math.abs(was - r0) < 20 ? was : r0; nm.rpos.set(d.id, r);
      pos[d.id] = [C[0] + r * Math.cos(ang), C[1] + r * Math.sin(ang), ang]; });
  });
  m.peers.forEach((d, j) => { const ang = (186 + j * Math.min(12, 36 / Math.max(1, m.peers.length - 1))) * Math.PI / 180;
    pos[d.id] = [C[0] + 455 * Math.cos(ang), C[1] + 455 * Math.sin(ang), ang]; });
  const vmN = Math.min(5, m.vm.length), vmTop = NM.JI[1] - 4 - Math.min(110, (vmN - 1) * 25);
  m.vm.forEach((d, j) => { pos[d.id] = [NM.JI[0] + 175 + Math.floor(j / 5) * 170, vmTop + (j % 5) * 50, 0]; });
  m.jc.forEach((d, j, l) => { const ang = (l.length === 1 ? 190 : 150 + (j / (l.length - 1)) * 80) * Math.PI / 180;
    pos[d.id] = [J[0] + 88 * Math.cos(ang), J[1] + 88 * Math.sin(ang), ang]; });
  return { pos, sect };
}
/* The Jio Gateway's Wi-Fi names. It doesn't say which are switched on, so its untouched default slots
   ("Jio_2", "Jio_5" …) are left out unless a device is actually connected to one. */
function nmJioNets(m) {
  const used = new Set(m.jc.filter((d) => d.c.link === "wifi" && d.c.ssid).map((d) => d.c.ssid));
  return [...new Set([...(m.jio.wifi || []).map((w) => w.ssid), ...used])].filter((s) => s && (used.has(s) || !/^Jio_\d+$/.test(s)));
}
// "moving data" holds for 6 s after the last busy reading, so a device that pauses for a moment doesn't flicker
nm.actT = new Map();
const nmActive = (d) => { const now = Date.now(); if (nmBusy(d)) nm.actT.set(d.id, now); return now - (nm.actT.get(d.id) || 0) < 6000; };
const nmNodeR = (d) => 11 + Math.round(Math.min(9, Math.sqrt((d.used || 0) / 1073741824) * 6));
function nmScene(m) {
  const { C, J, JI } = NM, { pos, sect } = nmLayout(m), R90 = nmR(-90), mbps = (v) => v / 1048576;
  nm.parts = [];
  const flow = (path, rate, cls, dir, src = null) => nm.parts.push({ path, rate, cls, dir, src, els: [], p: null, len: 0 });
  const rings = nmDmCfg().on ? [[2, "2 m"], [5, "5 m"], [10, "10 m"], [20, "20 m"], [30, "far or behind walls"]].map(([mt, t]) => { const r = nmRd(mt);
    return `<circle class="nm-ring${mt === 30 ? " edge" : ""}" cx="${C[0]}" cy="${C[1]}" r="${r.toFixed(1)}"/>
      <text class="nm-sm" x="${(C[0] + r * Math.cos(-0.3) + 4).toFixed(1)}" y="${(C[1] + r * Math.sin(-0.3) + 4).toFixed(1)}">${t}</text>`; }).join("")
    : [-50, -60, -70, -80, -90].map((s) => { const r = nmR(s);
    return `<circle class="nm-ring${s === -90 ? " edge" : ""}" cx="${C[0]}" cy="${C[1]}" r="${r}"/>
      <text class="nm-sm" x="${(C[0] + r * Math.cos(-0.3) + 4).toFixed(1)}" y="${(C[1] + r * Math.sin(-0.3) + 4).toFixed(1)}">${s} dBm${{ "-50": " · excellent", "-60": " · good", "-70": " · fair", "-80": " · weak" }[s] || ""}</text>`; }).join("");
  const pt = (r, a) => `${(C[0] + r * Math.cos(a)).toFixed(1)},${(C[1] + r * Math.sin(a)).toFixed(1)}`;
  const sectors = Object.entries(sect).map(([k, [a0, a1, label, list]]) => {
    const A0 = a0 * Math.PI / 180, A1 = a1 * Math.PI / 180, rr = R90 + 18, mid = (A0 + A1) / 2, big = A1 - A0 > Math.PI ? 1 : 0;
    const lx = C[0] + (rr + 28) * Math.cos(mid), ly = C[1] + (rr + 28) * Math.sin(mid), dn = list.reduce((x, d) => x + d.down, 0);
    const anc = Math.cos(mid) > 0.35 ? "start" : Math.cos(mid) < -0.35 ? "end" : "middle";
    // the Wi-Fi network's own name (SSID) leads; the band and device count sit under it
    const names = [...new Set(list.map((d) => d.ssid).filter(Boolean))], head = names.length ? nmCut(names.join(" · "), 34) : label;
    return `<g class="nm-n-${k}"><path class="nm-wedge" d="M${C[0]},${C[1]} L${pt(R90, A0)} A${R90},${R90} 0 ${big} 1 ${pt(R90, A1)} Z"/>
      <path class="nm-arc" d="M${pt(rr, A0)} A${rr},${rr} 0 ${big} 1 ${pt(rr, A1)}"/>
      <text class="nm-lab big" x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anc}">${esc(head)}</text>
      <text class="nm-sm lod" x="${lx.toFixed(1)}" y="${(ly + 16).toFixed(1)}" text-anchor="${anc}">${names.length ? `${esc(label)} · ` : ""}${list.length} ${list.length === 1 ? "device" : "devices"} · <tspan data-pb="s|${k}">↓ ${fmtMbps(dn)} Mbps</tspan></text></g>`; }).join("");
  const beam = (d, from, cls) => { const [x, y] = pos[d.id];
    return `<path id="nm-bm-${d.id}" class="nm-beam dimmable ${cls}" data-for="${d.id}" d="M${from[0]},${from[1]} L${x.toFixed(1)},${y.toFixed(1)}"/>`; };
  const beams = m.devs.map((d) => { flow(`nm-bm-${d.id}`, mbps(d.down), `nm-n-${d.net.k} dn`, 1, [d.mac, 1]); flow(`nm-bm-${d.id}`, mbps(d.up), "up", -1, [d.mac, 2]); return `<g class="nm-n-${d.net.k}">${beam(d, C, "")}</g>`; }).join("")
    + m.peers.map((d) => `<g class="nm-n-vpn">${beam(d, C, "dash")}</g>`).join("")
    + m.vm.map((d) => { flow(`nm-bm-${d.id}`, mbps(d.down), "nm-n-vpn dn", -1, ["vpn", d.p.key, 0]); flow(`nm-bm-${d.id}`, mbps(d.up), "up", 1, ["vpn", d.p.key, 1]);
      return `<g class="nm-n-vpn${d.on ? "" : " off"}">${beam(d, [JI[0] + 26, JI[1]], "dash")}</g>`; }).join("") + m.jc.map((d) => `<g class="nm-n-jio">${beam(d, J, "")}</g>`).join("");
  flow("nm-up1", mbps(m.down), "uplink dn", 1, ["*", "down_bps"]); flow("nm-up1", mbps(m.up), "up", -1, ["*", "up_bps"]);
  flow("nm-up2", mbps(m.down), "uplink dn", 1, ["*", "down_bps"]); flow("nm-up2", mbps(m.up), "up", -1, ["*", "up_bps"]);
  const node = (d, cls) => { const [x, y, a] = pos[d.id], r = d.kind === "tp" ? nmNodeR(d) : 12, act = d.kind === "tp" && nmActive(d);
    const right = Math.cos(a) >= -0.05, lx = (x + (right ? r + 9 : -r - 9)).toFixed(1), anc = right ? "start" : "end";
    const sub = d.kind === "tp" ? (act ? `↓ ${fmtMbps(d.down)} · ↑ ${fmtMbps(d.up)} Mbps` : d.dist ? `${d.dist.short} · idle` : d.sig != null ? `${d.sig} dBm · idle` : "idle")
      : d.kind === "wg" ? (d.on ? "connected now" : "not connected")
      : d.kind === "vm" ? (d.on ? `↓ ${fmtMbps(d.down)} · ↑ ${fmtMbps(d.up)} Mbps` : `VPN Merge · ${d.status === "connecting" ? "connecting…" : d.status === "off" ? "VPN Merge off" : "not connected"}`)
      : (d.c.link === "wifi" ? `${d.c.band || "Wi-Fi"} · Jio Wi-Fi` : "wired / lease");
    const xs = d.kind === "tp" ? [d.type, d.ip, d.sig != null ? `${d.sig} dBm` : "", d.dist ? `${d.dist.short} · ${d.dist.word}` : ""] : d.kind === "wg" ? [d.address]
      : d.kind === "vm" ? [d.on ? `VPN Merge · ${d.p.type_label}` : d.p.type_label, nmVmUse(d)] : [d.ip, d.mac];
    const ic = d.kind === "wg" || d.kind === "vm" ? NM_IC.lock : d.kind === "jio" ? (d.c.link === "wifi" ? NM_IC.wifi : NM_IC.link) : nmIcon(d.type);
    const X = x.toFixed(1), Y = y.toFixed(1);
    return `<g class="nm-node hit dimmable ${cls}${act ? " act" : ""}${(d.kind === "wg" || d.kind === "vm") && !d.on ? " off" : ""}" data-dev="${d.id}" tabindex="0" role="button" aria-label="${esc(d.name)}">
      ${d.kind === "tp" ? `<circle class="nm-ping" cx="${X}" cy="${Y}" r="${r.toFixed(1)}"/><circle class="nm-glow" cx="${X}" cy="${Y}" r="${(r + 4).toFixed(1)}"/>` : ""}
      <circle class="body" cx="${X}" cy="${Y}" r="${r.toFixed(1)}"/><circle class="nm-focus" cx="${X}" cy="${Y}" r="${(r + 5).toFixed(1)}"/>${nmGlyph(ic, x, y, 13)}
      <text class="nm-lab" x="${lx}" y="${(y - 2).toFixed(1)}" text-anchor="${anc}">${esc(nmCut(d.name, 22))}</text>
      <text class="nm-sm lod" x="${lx}" y="${(y + 13).toFixed(1)}" text-anchor="${anc}">${d.kind === "tp" ? `<tspan data-pb="n|${esc(d.mac)}">${esc(sub)}</tspan>` : d.kind === "vm" ? `<tspan data-pb="v|${esc(d.p.key)}">${esc(sub)}</tspan>` : esc(sub)}</text>
      <text class="nm-xs" x="${lx}" y="${(y + 26).toFixed(1)}" text-anchor="${anc}">${d.kind === "tp" ? `${esc([d.type, d.ip].filter(Boolean).join(" · "))}${d.sig != null ? ` · <tspan data-pb="g|${esc(d.mac)}">${d.sig} dBm</tspan>` : ""}${d.dist ? ` · <tspan data-pb="z|${esc(d.mac)}">${esc(`${d.dist.short} · ${d.dist.word}`)}</tspan>` : ""}` : esc(xs.filter(Boolean).join(" · "))}</text></g>`; };
  const nodes = m.devs.map((d) => node(d, `nm-n-${d.net.k}`)).join("") + m.peers.map((d) => node(d, "nm-n-vpn")).join("") + m.vm.map((d) => node(d, "nm-n-vpn")).join("") + m.jc.map((d) => node(d, "nm-n-jio")).join("");
  // labels go under the hub; "above" puts them over it instead (the Internet hub, whose uplink runs down from it)
  const hub = (id, x, y, r, icon, t1, t2, t3, above = false) => { const ys = above ? [y - r - (t3 ? 46 : 31), y - r - (t3 ? 30 : 15), y - r - 15] : [y + r + 24, y + r + 40, y + r + 55];
    return `<g class="nm-hub hit" data-dev="${id}" tabindex="0" role="button" aria-label="${esc(t1)}">
    <circle class="nm-core" cx="${x}" cy="${y}" r="${r * 2.6}"/><circle class="body" cx="${x}" cy="${y}" r="${r}"/><circle class="nm-focus" cx="${x}" cy="${y}" r="${r + 5}"/>
    <path class="nm-ico" transform="translate(${x - r * 0.45},${y - r * 0.45}) scale(${(r * 0.9) / 24})" d="${P[icon]}"/>
    <text class="nm-lab xl" x="${x}" y="${ys[0]}" text-anchor="middle">${esc(t1)}</text>
    <text class="nm-sm lod" x="${x}" y="${ys[1]}" text-anchor="middle">${t2.startsWith("<tspan") ? t2 : esc(t2)}</text>${t3 ? `<text class="nm-sm lod" x="${x}" y="${ys[2]}" text-anchor="middle">${esc(t3)}</text>` : ""}</g>`; };
  const jw = m.jio.wan || {}, online = m.devs.length;
  const jioNets = nmJioNets(m);
  const upw = (2 + Math.min(8, Math.round(Math.log2(1 + mbps(m.down))))).toFixed(1);   // whole steps, so a small change doesn't redraw the map
  return `<defs><linearGradient id="nm-sw" x1="0" y1="0" x2="1" y2="0"><stop offset="0" class="nm-stop0"/><stop offset="1" class="nm-stop1"/></linearGradient>
      <radialGradient id="nm-core"><stop offset="0" class="nm-cstop0"/><stop offset="1" class="nm-cstop1"/></radialGradient>
      <filter id="nm-blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5"/></filter></defs>
    <g id="nm-scene"><g class="nm-sweep"><path d="M${C[0]},${C[1]} L${C[0] + R90},${C[1]} A${R90},${R90} 0 0 0 ${pt(R90, -0.5)} Z"/></g>${rings}${sectors}
    ${m.jc.length || m.jioRead ? `<circle class="nm-ring edge" cx="${J[0]}" cy="${J[1]}" r="104"/>` : ""}
    ${jioNets.length ? `<g class="nm-n-jio nm-jnets"><text class="nm-lab" x="${J[0]}" y="${J[1] + 126}" text-anchor="middle">${esc(nmCut(jioNets.join(" · "), 40))}</text>
      <text class="nm-sm lod" x="${J[0]}" y="${J[1] + 141}" text-anchor="middle">Jio Gateway Wi-Fi</text></g>` : ""}
    <path id="nm-up1" class="nm-uplink" d="M${JI[0]},${JI[1] + 30} L${J[0]},${J[1] - 34}"/>
    <path id="nm-up2" class="nm-uplink wide" stroke-width="${upw}" d="M${J[0] + 34},${J[1]} C${J[0] + 260},${J[1]} ${C[0] - 300},${C[1]} ${C[0] - 46},${C[1]}"/>
    ${beams}<g id="nm-particles"></g>
    ${hub("hub-net", JI[0], JI[1], 24, "globe", "Internet", "Jio Fibre", jw.cgnat ? "shared IPv4 (CGNAT) · IPv6" : "", true)}
    ${hub("hub-jio", J[0], J[1], 30, "fiber", "Jio Gateway", `<tspan data-pb="h">${pbMbps(m.down, m.up)}</tspan>`, m.jio.model || "Main gateway")}
    ${hub("hub-tp", C[0], C[1], 40, "router", "TP-Link Router", `<tspan data-pb="h">${pbMbps(m.down, m.up)}</tspan>`, `${online} ${online === 1 ? "device" : "devices"} online`)}
    ${m.peers.length ? `<text class="nm-cap" x="${C[0] - 455}" y="${C[1] + 40}" text-anchor="middle">Remote · WireGuard</text>` : ""}${nodes}</g>`;
}

// ---- the stage (built once), the view and its zoom / pan ----------------------------------------------------------
function nmBuild() {
  const el = $("#tab-netmap");
  el.innerHTML = `<div class="nm-wrap" id="nm-wrap"><div class="nm-stage" id="nm-stage">
      <svg id="nm-map" role="img" aria-label="Network map: both routers and every device" preserveAspectRatio="xMidYMid meet" viewBox="${NM.X} ${NM.Y} ${NM.W} ${NM.H}"></svg>
      <div class="nm-hud" id="nm-hud"></div>
      <div class="nm-keys"><b>${nmDmCfg().on ? "Distance ≈ estimated from Wi-Fi signal" : "Distance = Wi-Fi signal"}</b><span>${nmDmCfg().on ? "2.4 GHz and 5 GHz / MLO each use their own model · bigger = more data today" : "closer to the router = stronger · bigger = more data today"}</span>
        <span class="nm-kline"><span class="nm-kdots"><i class="nm-n-mlo"></i><i class="nm-n-g5"></i><i class="nm-n-g24"></i></span><span class="nm-klong">download: dots travel out to the device, in its network's colour</span><span class="nm-kshort">Download</span></span>
        <span class="nm-kline"><span class="nm-kdots"><i class="up"></i></span><span class="nm-klong">upload: orange dots travel back to the router</span><span class="nm-kshort">Upload</span></span>
        <span class="hint">Scroll to zoom · drag to move · <kbd>+</kbd> <kbd>−</kbd> <kbd>0</kbd> · <kbd>F</kbd> full screen · zoom in for IPs and types</span></div>
      <div class="nm-zoom" role="group" aria-label="Zoom">
        <button type="button" id="nm-zout" title="Zoom out (−)" aria-label="Zoom out"><svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg></button>
        <span class="pct" id="nm-pct">100%</span>
        <button type="button" id="nm-zin" title="Zoom in (+)" aria-label="Zoom in"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>
        <span class="sep"></span>
        <button type="button" id="nm-zfit" title="Fit the whole map (0)" aria-label="Fit the whole map"><svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 12h.01"/></svg></button>
        <span class="sep"></span>
        <button type="button" id="nm-full" title="Show the map on the whole screen (F)" aria-label="Full screen"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button>
      </div>
      <aside class="nm-pop" id="nm-pop" aria-live="polite"><span class="arrow"></span><div id="nm-popbody"></div></aside>
      <div class="nm-tip" id="nm-tip" hidden></div>
    </div><aside class="nm-side" id="nm-side" aria-label="Network summary"></aside></div>`;
  const svg = $("#nm-map"), stage = $("#nm-stage"), centre = () => { const r = stage.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  stage.addEventListener("wheel", (e) => { if (e.target.closest(".nm-side")) return; e.preventDefault(); nmZoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0018))); }, { passive: false });
  $("#nm-zin").onclick = () => nmZoomAt(...centre(), 1.5, true);
  $("#nm-zout").onclick = () => nmZoomAt(...centre(), 1 / 1.5, true);
  $("#nm-zfit").onclick = () => nmTween({ x: NM.X, y: NM.Y, w: NM.W, h: NM.H });
  $("#nm-full").onclick = nmFullscreen;
  $("#nm-side").addEventListener("click", (e) => { const r = e.target.closest("[data-dev]"); if (r) nmOpenPop(r.dataset.dev); });
  document.addEventListener("fullscreenchange", () => {
    const on = document.fullscreenElement === $("#nm-wrap"), b = $("#nm-full");
    b.title = on ? "Back to the normal page (F or Esc)" : "Show the map on the whole screen (F)"; b.setAttribute("aria-label", on ? "Exit full screen" : "Full screen");
    $("path", b).setAttribute("d", on ? "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" : "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5");
    requestAnimationFrame(nmApply);                     // the stage changed size: overview frame and popup follow
  });
  svg.addEventListener("dblclick", (e) => { if (!e.target.closest("[data-dev]")) nmZoomAt(e.clientX, e.clientY, 2, true); });
  // drag to pan, two fingers to pinch. The pointer is captured only once a drag has really started: captured on
  // press, Chrome would send the click to the stage instead of the device.
  stage.addEventListener("pointerdown", (e) => {
    if (e.button > 0 || e.target.closest(".nm-zoom, .nm-pop, .nm-keys, .nm-fs, .nm-side, .nm-hud")) return;
    nm.ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (nm.ptrs.size === 1) { nm.drag = { x: e.clientX, y: e.clientY, vb: { ...nm.vb } }; nm.moved = false; }
    if (nm.ptrs.size === 2) { for (const id of nm.ptrs.keys()) { try { stage.setPointerCapture(id); } catch (_) { /* gone */ } }
      const [a, b] = [...nm.ptrs.values()]; nm.pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), vb: { ...nm.vb } }; }
  });
  stage.addEventListener("pointermove", (e) => {
    if (!nm.ptrs.has(e.pointerId)) return;
    nm.ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (nm.pinch && nm.ptrs.size === 2) { const [a, b] = [...nm.ptrs.values()]; nm.vb = { ...nm.pinch.vb }; nm.moved = true;
      nmZoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.hypot(a[0] - b[0], a[1] - b[1]) / nm.pinch.d); return; }
    if (!nm.drag) return;
    const dx = e.clientX - nm.drag.x, dy = e.clientY - nm.drag.y;
    if (!nm.moved && Math.hypot(dx, dy) < 4) return;
    if (!nm.moved) { try { stage.setPointerCapture(e.pointerId); } catch (_) { /* gone */ } }
    nm.moved = true; stage.classList.add("grabbing"); $("#nm-tip").hidden = true;
    const s = svg.getScreenCTM().a;
    nm.vb = nmClamp({ ...nm.drag.vb, x: nm.drag.vb.x - dx / s, y: nm.drag.vb.y - dy / s }); nmApply();
  });
  const end = (e) => { nm.ptrs.delete(e.pointerId); if (nm.ptrs.size < 2) nm.pinch = null;
    if (!nm.ptrs.size) { const was = nm.drag && nm.moved; nm.drag = null; stage.classList.remove("grabbing"); if (was) nmRender(); } };
  stage.addEventListener("pointerup", end); stage.addEventListener("pointercancel", end);
  // devices: hover highlights its link, click opens the popup beside it (delegated: the scene is redrawn every poll)
  svg.addEventListener("click", (e) => { if (nm.moved) return; const g = e.target.closest("[data-dev]");
    if (!g) { nmClose(); return; } nm.sel === g.dataset.dev ? nmClose() : nmOpenPop(g.dataset.dev); });
  svg.addEventListener("keydown", (e) => { const g = e.target.closest?.("[data-dev]"); if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); nmOpenPop(g.dataset.dev); } });
  svg.addEventListener("mouseover", (e) => { const g = e.target.closest("[data-dev]"); if (!g || (nm.drag && nm.moved) || g.classList.contains("nm-hub")) return;
    nm.hovering = true; svg.classList.add("hovering"); svg.querySelectorAll(".dimmable").forEach((x) => x.classList.toggle("on", x.dataset.dev === g.dataset.dev || x.dataset.for === g.dataset.dev)); });
  svg.addEventListener("mouseout", (e) => { const g = e.target.closest("[data-dev]"); if (!g || g.contains(e.relatedTarget)) return;
    nm.hovering = false; svg.classList.remove("hovering"); svg.querySelectorAll(".dimmable.on").forEach((x) => x.classList.remove("on")); $("#nm-tip").hidden = true; nm.tipId = null; });
  svg.addEventListener("mousemove", (e) => { const g = e.target.closest("[data-dev]"), tip = $("#nm-tip");
    if (!g || nm.sel === g.dataset.dev || (nm.drag && nm.moved)) { tip.hidden = true; return; }
    const d = nmFind(g.dataset.dev); if (!d) { tip.hidden = true; return; }
    nm.tipId = d.id || g.dataset.dev; tip.innerHTML = nmTipText(d); tip.hidden = false;
    const st = stage.getBoundingClientRect(); tip.style.left = `${Math.min(e.clientX - st.left + 16, st.width - 290)}px`; tip.style.top = `${e.clientY - st.top + 16}px`; });
  $("#nm-pop").addEventListener("click", (e) => { const b = e.target.closest("[data-nm]"); if (!b) return;
    const d = nmFind(nm.sel), a = b.dataset.nm;
    if (a === "close") { nmClose(); return; }
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});   // leaving the map: back to the normal page
    if (a === "dev" && d) openDevice(d.mac);            // opens under Traffic; its Back button returns to all traffic
    else if (a in { tplink: 1, jio: 1, wireguard: 1, vpn: 1 }) showTab(a); });
  addEventListener("resize", () => { if (state.tab === "netmap") nmApply(); });
  nm.built = true;
}
function nmFullscreen() {
  const st = $("#nm-wrap"); if (!st) return;   // the map and its side cards together
  if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; }
  if (!st.requestFullscreen) { toast("This browser can't show the map full screen", true); return; }
  st.requestFullscreen().catch((e) => toast(`Full screen was refused: ${e.message}`, true));
}
const nmZoom = () => NM.W / nm.vb.w;
/* The summary cards stand beside the map when the page is wide enough. The fitted view (100%) makes the radar as
   big as the map allows: it grows until it would run under the stats panel, the key, the zoom buttons or Full
   screen, or off the edge. It stays in the middle when it can; if the Jio Gateway's corner gets in the way of the
   stats panel it may sit up to 8% of the width to one side rather than shrink. The stats panel goes down the left
   edge or across the top, whichever leaves the bigger radar. */
function nmFit() {
  const wrap = $("#nm-wrap"), stage = $("#nm-stage"); if (!wrap || !stage) return;
  const cards = wrap.clientWidth >= 1000;
  if (cards !== wrap.classList.contains("with-side")) { wrap.classList.toggle("with-side", cards); if (cards) nmSide(); }
  const W = stage.clientWidth, H = stage.clientHeight; if (!W || !H) return;
  const key = `${W}x${H}|${nm.fitVer || 0}`;
  if (key !== nm.fitKey || !nm.fit) { nm.fitKey = key; nm.fit = nmBestFit(stage, W, H); }
  stage.classList.toggle("hud-side", nm.fit.side);
  const { s, dx } = nm.fit, w = W / s, h = H / s;
  const b = { X: NM.C[0] - (W / 2 + dx) / s, Y: NM.C[1] - h / 2, W: w, H: h };
  if (Math.abs(b.X - NM.X) + Math.abs(b.Y - NM.Y) + Math.abs(b.W - NM.W) + Math.abs(b.H - NM.H) < 0.5) return;
  const v = nm.vb, fitted = Math.abs(v.x - NM.X) + Math.abs(v.y - NM.Y) + Math.abs(v.w - NM.W) + Math.abs(v.h - NM.H) < 1;
  Object.assign(NM, b);
  if (fitted) { cancelAnimationFrame(nm.tw); nm.vb = { x: NM.X, y: NM.Y, w: NM.W, h: NM.H }; }
}
function nmBestFit(stage, W, H) {
  const sr = stage.getBoundingClientRect();
  const rel = (el, pad = 8) => { const r = el?.getBoundingClientRect(); return r && r.width ? { l: r.left - sr.left - pad, t: r.top - sr.top - pad, r: r.right - sr.left + pad, b: r.bottom - sr.top + pad } : null; };
  const fixed = [rel($(".nm-keys", stage)), rel($(".nm-zoom", stage))].filter(Boolean);
  const was = stage.classList.contains("hud-side");
  const tries = [true, false].map((side) => { stage.classList.toggle("hud-side", side); return { side, ...nmFitScale(W, H, [rel($("#nm-hud")), ...fixed].filter(Boolean)) }; });
  stage.classList.toggle("hud-side", was);
  return tries[0].s >= tries[1].s * 0.9 ? tries[0] : tries[1];   // stats down the left unless across the top is clearly bigger
}
const NM_EXT = { L: -35, R: 1427, T: -18, B: 1001 };   // what the scene spans, in map units
function nmFitScale(W, H, ob) {
  const [cx, cy] = NM.C, ring = nmR(-90) + 22, items = nm.fitBoxes || [], E = NM_EXT;
  const ok = (s, dx) => {
    const ox = W / 2 + dx, oy = H / 2, X = (x) => ox + (x - cx) * s, Y = (y) => oy + (y - cy) * s;
    if (X(E.L) < 4 || X(E.R) > W - 4 || Y(E.T) < 4 || Y(E.B) > H - 4) return false;
    for (const o of ob) {
      for (const b of items) if (X(b.x) < o.r && X(b.x + b.width) > o.l && Y(b.y) < o.b && Y(b.y + b.height) > o.t) return false;
      const px = Math.max(o.l, Math.min(ox, o.r)), py = Math.max(o.t, Math.min(oy, o.b));   // the radar's outer arcs
      if (Math.hypot(px - ox, py - oy) < ring * s) return false;
    }
    return true;
  };
  const maxDx = W * 0.08, step = Math.max(4, W * 0.01);
  for (let s = Math.min((W - 8) / (E.R - E.L), (H - 8) / (2 * Math.max(cy - E.T, E.B - cy))); s > 0.12; s *= 0.985)
    for (let dx = 0; dx <= maxDx; dx += step) { if (ok(s, dx)) return { s, dx }; if (dx && ok(s, -dx)) return { s, dx: -dx }; }
  return { s: 0.12, dx: 0 };
}
function nmApply() {
  const svg = $("#nm-map"), stage = $("#nm-stage"); if (!svg || !stage) return;
  nmFit();
  const v = nm.vb, z = nmZoom();
  svg.setAttribute("viewBox", `${v.x.toFixed(2)} ${v.y.toFixed(2)} ${v.w.toFixed(2)} ${v.h.toFixed(2)}`);
  $("#nm-pct").textContent = `${Math.round(z * 100)}%`;
  svg.classList.toggle("far", z < 0.85); svg.classList.toggle("near", z >= 1.6);
  nmPlace();
}
function nmClamp(v) {
  const z = NM.W / v.w;
  if (z < 0.6 || z > 6) { const w = NM.W / Math.min(6, Math.max(0.6, z)), h = (w * NM.H) / NM.W; v = { x: v.x + (v.w - w) / 2, y: v.y + (v.h - h) / 2, w, h }; }
  v.x = Math.min(NM.X + NM.W - v.w * 0.3, Math.max(NM.X - NM.W * 0.35, v.x)); v.y = Math.min(NM.Y + NM.H - v.h * 0.3, Math.max(NM.Y - NM.H * 0.35, v.y));   // keep some of the map in view
  return v;
}
function nmZoomAt(cx, cy, f, smooth = false) {
  const svg = $("#nm-map"), p = svg.createSVGPoint(); p.x = cx; p.y = cy;
  const q = p.matrixTransform(svg.getScreenCTM().inverse()), v = nm.vb;
  const target = nmClamp({ x: q.x - (q.x - v.x) / f, y: q.y - (q.y - v.y) / f, w: v.w / f, h: v.h / f });
  if (smooth) nmTween(target); else { nm.vb = target; nmApply(); }
}
function nmTween(target, ms = 260) {
  cancelAnimationFrame(nm.tw); const from = { ...nm.vb }, t0 = performance.now();
  const step = (t) => { const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3);
    nm.vb = { x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e, w: from.w + (target.w - from.w) * e, h: from.h + (target.h - from.h) * e };
    nmApply(); if (k < 1) nm.tw = requestAnimationFrame(step); };
  nm.tw = requestAnimationFrame(step);
}

// ---- drawing: the scene redraws with each live poll (zoom, selection and popup stay) unless a device is pointed at --
const nmVmUse = (d) => d.all ? "all devices" : d.users ? `${d.using} of ${d.users.length} ${d.users.length === 1 ? "device" : "devices"} using it` : "";
// VPN Merge status for the map: read when the map opens, then at most once a minute while it stays open
function nmVpnMaybe() {
  if (state.tab !== "netmap" || nm.vpnBusy || (state.vpn && Date.now() - (state.vpnT || 0) < 60000)) return;
  nm.vpnBusy = true;
  api("/api/vpn").then((v) => { state.vpn = v; state.vpnT = Date.now(); nmRender(true); })
    .catch(() => { state.vpnT = Date.now(); })                        // try again in a minute
    .finally(() => { nm.vpnBusy = false; });
}
function nmVpnSpeedMaybe() { vpnPollMaybe(); }
function nmOpen() {
  if (!nm.built) nmBuild();
  nmRender(true);
  pollLive();
  const j = state.jioClients;
  if (!state.jioClientsLoading && (!j || Date.now() / 1000 - j.t > 120)) loadJioClients().then(() => state.tab === "netmap" && nmRender(true));
  if (!nm.raf) nm.raf = requestAnimationFrame(nmAnimate);
}
/* The four stats as small frosted cards stacked down the map's left edge (they stay in full screen). Where the
   numbers come from is in each card's tooltip; a read error shows as a fifth card. */
function nmHud(m = nm.model) {
  const el = $("#nm-hud"); if (!el || !m) return;
  const busy = m.devs.filter(nmBusy).length;
  const src = `Live from the TP-Link Router${state.jioClients ? ` · Jio Gateway clients read ${timeAgo(state.jioClients.t)}` : ""}`;
  el.innerHTML = `<div class="nm-hs on" title="${esc(`${m.devs.length} on the TP-Link Router, ${m.jc.length} on the Jio Gateway itself. ${src}`)}"><span class="k">Online</span><span class="v">${m.devs.length + m.jc.length}<small>devices</small></span></div>
    <div class="nm-hs mv" title="Devices moving at least 3 KB/s right now"><span class="k">Moving data</span><span class="v">${busy}<small>${busy === 1 ? "device" : "devices"}</small></span></div>
    <div class="nm-hs dn" title="${esc(`Internet download through the TP-Link Router - the same through the Jio Gateway. ${src}`)}"><span class="k">Download</span><span class="v">${fmtMbps(pbTot("down_bps"))}<small>Mbps</small></span></div>
    <div class="nm-hs up" title="${esc(`Internet upload through the TP-Link Router - the same through the Jio Gateway. ${src}`)}"><span class="k">Upload</span><span class="v">${fmtMbps(pbTot("up_bps"))}<small>Mbps</small></span></div>
    ${live.error ? `<div class="nm-hs err" title="${esc(live.error)}"><span class="k">Not live</span><span class="n">${esc(nmCut(live.error, 60))}</span></div>` : ""}`;
}
/* The right-hand summary: what the map shows, as figures - internet over the last 10 minutes, each Wi-Fi network,
   signal quality, who is busy now and what else is connected. A row opens that device's popup on the map. */
function nmSide(m = nm.model) {
  const el = $("#nm-side"); if (!el || !m || !$("#nm-wrap")?.classList.contains("with-side")) return;
  /* Each card has a fixed number of row slots (empty ones keep their space), so the cards never change size as
     the data changes. How many slots fit is worked out once for the map's height: the column is as tall as the
     map and never scrolls. */
  const key = `${el.clientWidth}x${el.clientHeight}`;
  if (nm.sideKey !== key) {
    nm.sideKey = key; nm.sideLim = null;
    for (const lim of [[3, 4, 0, 4], [2, 4, 0, 4], [2, 3, 0, 4], [2, 3, 0, 3], [1, 3, 0, 3], [1, 3, 1, 3], [1, 2, 1, 3], [0, 2, 1, 3], [0, 1, 1, 3], [0, 1, 2, 3], [0, 1, 3, 3]]) {
      nm.sideLim = lim; nmSideFill(el, m, ...lim); if (el.scrollHeight <= el.clientHeight + 1) return; }
    return;
  }
  nmSideFill(el, m, ...nm.sideLim);
}
function nmSideFill(el, m, nWeak, nBusy, cut = 0, nNet = 4) {   // row slots per card; cut: drop that many cards from the end
  const sp = (d) => d.down + d.up, plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const row = (id, name, right, sub = "") => `<button type="button" class="nm-sr" data-dev="${esc(id)}"><span class="nm-sn">${esc(name)}</span><b>${right}</b><span class="nm-ss">${sub || "&nbsp;"}</span></button>`;
  const note = (t) => `<div class="nm-sr note"><span class="nm-sn">${esc(t)}</span><b></b><span class="nm-ss">&nbsp;</span></div>`;
  const slots = (list, n, empty, fill) => Array.from({ length: n }, (_, i) => list[i] ? fill(list[i]) : i === 0 && !list.length ? note(empty) : `<div class="nm-sr ph" aria-hidden="true"><span class="nm-sn">&nbsp;</span><b></b><span class="nm-ss">&nbsp;</span></div>`).join("");
  const S = live.samples, tN = S.length ? S[S.length - 1].t : 0, hist = S.filter((x) => x.t >= tN - 600).map((x) => [x.down_bps || 0, x.up_bps || 0]);
  // Wi-Fi networks, in the map's order, with their share of the traffic moving now
  const nets = NM_ORDER.map((k) => { const l = m.devs.filter((d) => d.net.k === k); if (!l.length) return null;
    return { k, l, name: l[0].ssid || l[0].net.label, band: l[0].net.label, bps: l.reduce((a, d) => a + sp(d), 0), weak: l.filter((d) => d.sig != null && d.sig < -75).length }; }).filter(Boolean);
  const tot = nets.reduce((a, n) => a + n.bps, 0);
  const netHtml = Array.from({ length: nNet }, (_, i) => nets[i] || null).map((n, i) => !n ? `<div class="nm-net ph" aria-hidden="true"><div class="nm-nl"><span class="nm-sn">${i === 0 ? "Reading the TP-Link Router…" : "&nbsp;"}</span></div><div class="nm-nbar"></div><span class="nm-ss">&nbsp;</span></div>` : `<div class="nm-net nm-n-${n.k}"><div class="nm-nl"><span class="nm-sn">${esc(n.name)}</span><b>${fmtMbps(n.bps)}<small>Mbps</small></b></div>
    <div class="nm-nbar"><i data-w="${tot ? ((n.bps / tot) * 100).toFixed(1) : 0}"></i></div>
    <span class="nm-ss">${esc([n.band !== n.name ? n.band : "", plural(n.l.length, "device"), n.weak ? `${n.weak} weak` : ""].filter(Boolean).join(" · "))}</span></div>`).join("");
  // signal quality across the Wi-Fi devices
  const wifi = m.devs.filter((d) => d.sig != null), lv = [4, 3, 2, 1].map((k) => wifi.filter((d) => nmLvl(d.sig) === k).length);
  const LV = ["excellent", "good", "fair", "weak"];
  const weakest = wifi.filter((d) => d.sig < -75).sort((a, b) => a.sig - b.sig).slice(0, nWeak);
  const sigHtml = wifi.length ? `<div class="nm-sigbar">${lv.map((n, i) => n ? `<i class="q${4 - i}" data-w="${((n / wifi.length) * 100).toFixed(1)}" title="${n} ${LV[i]}"></i>` : "").join("")}</div>
    <div class="nm-siglg">${lv.map((n, i) => `<span class="q${4 - i}"><b>${n}</b> ${LV[i]}</span>`).join("")}</div>
    ${nWeak ? `<p class="nm-sh">Weakest</p>${slots(weakest, nWeak, "No device has a weak signal", (d) => row(d.id, d.name, `${d.sig} dBm`, esc(d.net.label)))}` : ""}`
    : `<p class="nm-sx-note">No Wi-Fi devices yet.</p>`;
  // busiest right now
  const busy = m.devs.filter(nmBusy).sort((a, b) => sp(b) - sp(a)).slice(0, nBusy);
  const busyHtml = slots(busy, nBusy, "Nothing is moving data now", (d) => row(d.id, d.name, `${fmtMbps(sp(d))}<small>Mbps</small>`, `↓ ${fmtMbps(d.down)} · ↑ ${fmtMbps(d.up)} · ${esc(d.net.label)}`));
  // also connected: WireGuard and the Jio Gateway's own devices
  const on = m.peers.filter((d) => d.on);
  const alsoHtml = `${row("hub-jio", "Jio Gateway", plural(m.jc.length, "device"), m.jioRead ? "connected to it directly" : "reading its client list…")}
    ${m.peers.length ? row(on[0]?.id || m.peers[0].id, "WireGuard", `${on.length} of ${m.peers.length}`, on.length ? esc(on.map((d) => d.name).join(", ")) : "no peer connected now") : note("No WireGuard peers")}
    ${m.vm.length ? row(m.vm[0].id, "VPN Merge", m.vm.some((d) => d.on) ? `<span class="nm-vmtot">↓ ${fmtMbps(m.vm.reduce((a, d) => a + d.down, 0))} · ↑ ${fmtMbps(m.vm.reduce((a, d) => a + d.up, 0))} Mbps</span>` : "not connected", esc(m.vm.map((d) => `${d.name} · ${nmVmUse(d)}`).join("; "))) : ""}`;
  el.innerHTML = [`<section class="nm-sx grow"><h4>Internet<span>last 10 min</span></h4><div class="nm-chart">${nmChart({ hist })}</div></section>`,
    `<section class="nm-sx"><h4>Wi-Fi networks<span>traffic now</span></h4>${netHtml}</section>`,
    `<section class="nm-sx"><h4>Signal<span>${plural(wifi.length, "device")}</span></h4>${sigHtml}</section>`,
    `<section class="nm-sx"><h4>Busiest now</h4>${busyHtml}</section>`,
    `<section class="nm-sx"><h4>Also connected</h4>${alsoHtml}</section>`].slice(0, 5 - cut).join("");
  $$("[data-w]", el).forEach((i) => { i.style.width = `${i.dataset.w}%`; delete i.dataset.w; });
}
function nmRender(force = false) {
  if (state.tab !== "netmap" || !nm.built) return;
  nmVpnMaybe(); nmVpnSpeedMaybe();
  const m = (nm.model = nmModel()), svg = $("#nm-map");
  nmHud(m); nmSide(m);
  if (!force && (nm.hovering || nm.drag)) { nmPopUpdate(); return; }
  if (!m.devs.length && !live.clients) { svg.innerHTML = `<text class="nm-lab" x="${NM.X + NM.W / 2}" y="${NM.Y + NM.H / 2}" text-anchor="middle">Reading the routers…</text>`; return; }
  // the picture is redrawn only when something in it changes (a device comes, goes, moves, starts or stops moving
  // data); the speeds in it are text that the playback updates in place
  const prev = nm.parts, scene = nmScene(m), key = scene.replace(/(<tspan data-pb="[^"]*">)[^<]*(<\/tspan>)/g, "$1$2").replace(/ stroke-width="[\d.]+"/g, "").replace(/ act"/g, '"');
  if (!force && key === nm.sceneKey && svg.querySelector("#nm-scene")) {
    nm.parts.forEach((q) => { const o = prev.find((x) => x.path === q.path && x.dir === q.dir); if (o && !o.src) o.rate = q.rate; });
    nm.parts = prev; nmPopUpdate(); return;
  }
  nm.sceneKey = key; svg.innerHTML = scene;
  // what nmFit keeps clear of the panels: the hubs and everything around the Jio Gateway and WireGuard
  const fb = [...svg.querySelectorAll(".nm-hub, .nm-n-vpn, .nm-jnets")].map((e) => { try { const b = e.getBBox(); return { x: b.x, y: b.y, width: b.width, height: b.height }; } catch { return null; } })
    .filter(Boolean).concat([{ x: NM.J[0] - 255, y: NM.J[1] - 85, width: 365, height: 190 },   // room kept for the Jio Gateway's own devices and their labels, read a few seconds later - so the map doesn't shrink when they arrive
      { x: NM.JI[0] + 160, y: NM.JI[1] - 22 - Math.min(110, (Math.min(5, m.vm.length) - 1) * 25), width: m.vm.length > 5 ? 400 : 230, height: 110 + 2 * Math.min(110, (Math.min(5, m.vm.length) - 1) * 25) }]);                     // and for the VPN Merge tunnel(s) beside the Internet hub, read after the map opens
  const fk = JSON.stringify(fb.map((b) => [b.x, b.y, b.width, b.height].map(Math.round)));
  if (fk !== nm.fitBoxKey) { nm.fitBoxKey = fk; nm.fitBoxes = fb; nm.fitVer = (nm.fitVer || 0) + 1; }
  // keep the animations' phase across redraws (a fresh element would restart them)
  const sec = performance.now() / 1000;
  svg.querySelectorAll(".nm-sweep").forEach((x) => (x.style.animationDelay = `-${(sec % 9).toFixed(2)}s`));
  svg.querySelectorAll(".nm-ping").forEach((x) => (x.style.animationDelay = `-${(sec % 1.8).toFixed(2)}s`));
  svg.querySelectorAll(".nm-core").forEach((x) => (x.style.animationDelay = `-${(sec % 3).toFixed(2)}s`));
  if (nm.sel) { if (nmFind(nm.sel)) svg.querySelector(`[data-dev="${nm.sel}"]`)?.classList.add("sel"); else nmClose(); }
  nmApply(); nmPopUpdate(); pbMap();
}
const NM_SLOTS = [0, 4, 2, 6, 1, 5, 3, 7, 8];          // which of 9 evenly spaced places the 1st, 2nd … dot takes
function nmAnimate(t) {
  nm.raf = 0;
  if (state.tab !== "netmap" || document.hidden) { nm.lastT = 0; return; }          // nmOpen() starts it again
  const g = $("#nm-particles"), dt = nm.lastT ? Math.min(0.1, (t - nm.lastT) / 1000) : 0; nm.lastT = t;
  nm.pph ||= new Map();
  if (g) {
    const dim = $("#nm-map").classList.contains("hovering");
    for (const pr of nm.parts) {
      if (!pr.p || !pr.p.isConnected) { pr.p = document.getElementById(pr.path); pr.els = []; if (!pr.p) continue; pr.len = pr.p.getTotalLength(); }
      if (pr.src) { const v = pr.src[0] === "*" ? pbTot(pr.src[1]) : pr.src[0] === "vpn" ? (state.vpn?.enabled ? pbVpn(pr.src[1], pr.src[2]) : 0) : pbCl(pr.src[0], pr.src[1]); if (v != null) pr.rate = v / 1048576; }
      const k = `${pr.path}|${pr.dir}`; let st = nm.pph.get(k); if (!st) { st = { ph: Math.random(), n: 0 }; nm.pph.set(k, st); }
      const want = pr.rate <= 0.003 ? 0 : Math.max(1, Math.min(9, 1 + Math.log2(1 + pr.rate) * 1.5));
      st.n += (want - st.n) * Math.min(1, dt * 2.5);                                // the number of dots eases too
      const sp = 55 + Math.min(130, pr.rate * 3); st.ph = (st.ph + (dt * sp) / Math.max(1, pr.len)) % 1;
      const n = Math.min(9, Math.ceil(st.n - 0.02)), on = !dim || pr.p.classList.contains("on");
      while (pr.els.length < n) { const e = document.createElementNS("http://www.w3.org/2000/svg", "circle"); e.setAttribute("class", `nm-p ${pr.cls}`); e.setAttribute("r", pr.dir < 0 ? 2 : 2.6); g.appendChild(e); pr.els.push(e); }
      pr.els.forEach((e, j) => {
        if (j >= n) { e.setAttribute("opacity", 0); return; }
        let f = (st.ph + NM_SLOTS[j] / 9 + (pr.dir < 0 ? 0.5 / 9 : 0)) % 1; if (pr.dir < 0) f = 1 - f;
        const q = pr.p.getPointAtLength(f * pr.len), fade = j < Math.floor(st.n) ? 1 : st.n - Math.floor(st.n);
        e.setAttribute("cx", q.x.toFixed(1)); e.setAttribute("cy", q.y.toFixed(1));
        e.setAttribute("opacity", ((on ? 0.95 : 0.1) * fade * Math.min(1, f * 8, (1 - f) * 8)).toFixed(2));
      });
    }
  }
  pbPaint();
  nm.raf = requestAnimationFrame(nmAnimate);
}

// ---- the popup beside the device --------------------------------------------------------------------------------
function nmFind(id) {
  const m = nm.model; if (!m || !id) return null;
  if (id.startsWith("hub-")) return { kind: "hub", id };
  return m.devs.find((d) => d.id === id) || m.peers.find((d) => d.id === id) || m.jc.find((d) => d.id === id) || m.vm.find((d) => d.id === id) || null;
}
function nmTipText(d) {
  if (d.kind === "hub") return `<b>${{ "hub-net": "Internet", "hub-jio": "Jio Gateway", "hub-tp": "TP-Link Router" }[d.id]}</b><br>Click for details`;
  if (d.kind === "tp") return `<b>${esc(d.name)}</b><br>${esc([d.type, d.net.label, d.sig != null ? `${d.sig} dBm (${nmSigWord(d.sig)})` : ""].filter(Boolean).join(" · "))}${d.dist ? `<br>${esc(d.dist.range)} from the router · ${esc(d.dist.word)}` : ""}<br>↓ ${fmtMbps(pbCl(d.mac, 1) ?? d.down)} · ↑ ${fmtMbps(pbCl(d.mac, 2) ?? d.up)} Mbps · ${fmtBytes(d.used)} today`;
  if (d.kind === "wg") return `<b>${esc(d.name)}</b><br>WireGuard peer · ${d.on ? "connected now" : "not connected"}`;
  if (d.kind === "vm") return `<b>${esc(d.name)}</b><br>VPN Merge · ${d.on ? `↓ ${fmtMbps(pbVpn(d.p.key, 0) ?? d.down)} · ↑ ${fmtMbps(pbVpn(d.p.key, 1) ?? d.up)} Mbps` : "not connected"} · ${esc(nmVmUse(d))}`;
  return `<b>${esc(d.name)}</b><br>On the Jio Gateway · ${esc(d.c.link === "wifi" ? `Wi-Fi ${d.c.ssid || ""}` : "wired / DHCP lease")}`;
}
const nmBars = (sig) => `<i class="bars">${[1, 2, 3, 4].map((k) => `<b class="b${k}${k <= nmLvl(sig) ? " on" : ""}"></b>`).join("")}</i>`;
function nmChart(c) {
  const hs = (c.hist || []).filter((v) => v && v.length >= 2), W = 300, H = 58;
  if (hs.length < 2) return `<p class="muted small">Collecting the last 10 minutes…</p>`;
  const mx = Math.max(2048, ...hs.map((v) => Math.max(v[0] || 0, v[1] || 0)));
  const area = (i) => `M0,${H} ` + hs.map((v, k) => `L${((k / (hs.length - 1)) * W).toFixed(1)},${(H - ((v[i] || 0) / mx) * (H - 4)).toFixed(1)}`).join(" ") + ` L${W},${H} Z`;
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="Download and upload, last 10 minutes"><path class="a1" d="${area(0)}"/><path class="a2" d="${area(1)}"/></svg>
    <div class="nm-axis"><span>10 min ago</span><span>peak ${fmtMbps(mx)} Mbps</span><span>now</span></div>`;
}
function nmApps(mac) {
  const a = nm.apps[mac];
  if (!a || a.loading) return `<p class="muted small">Reading today's apps…</p>`;
  if (a.error) return `<p class="muted small">${esc(a.error)}</p>`;
  const list = (a.data.apps || []).slice(0, 4);
  return list.length ? `<div class="nm-apps">${list.map((x) => `<div class="nm-app">${appIcon(x)}<span>${esc(x.name)}</span><b>${fmtBytes(x.bytes)}</b></div>`).join("")}</div>`
    : `<p class="muted small">No app data today</p>`;
}
async function nmLoadApps(mac) {
  const a = nm.apps[mac];
  if (a && (a.loading || Date.now() - a.t < 120000)) return;
  nm.apps[mac] = { loading: true, t: Date.now() };
  try { nm.apps[mac] = { data: await api(`/api/tplink/device/apps?mac=${encodeURIComponent(mac)}&period=today`), t: Date.now() }; }
  catch (e) { nm.apps[mac] = { error: e.paused ? "RouterDash is stopped" : "Couldn't read the apps", t: Date.now() - 90000 }; }
  const d = nmFind(nm.sel), el = $("#nm-p-apps"); if (d && d.mac === mac && el) el.innerHTML = nmApps(mac);
}
const nmNow = (d) => `<div class="dn"><span class="k">Download</span><span class="v">${fmtMbps(d.down)}<small>Mbps</small></span></div>
  <div class="up"><span class="k">Upload</span><span class="v">${fmtMbps(d.up)}<small>Mbps</small></span></div>`;
const nmSig = (d) => `${d.sig != null ? `${nmBars(d.sig)}<span>${d.sig} dBm · ${nmSigWord(d.sig)}</span>` : `<span>${esc(d.net.label)}</span>`}
  ${d.dist ? `<span class="nm-dist" title="Estimated from the ${d.net.k === "g24" ? "2.4 GHz" : "5 GHz"} signal over the last minute; walls and the device's own antenna can make it read farther">${ico("radar")}${esc(d.dist.range)} · ${esc(d.dist.word)}</span>` : ""}
  ${d.c.link_rx_mbps ? `<span>link ${d.c.link_rx_mbps} Mbps</span>` : ""}<span>${fmtBytes(d.used)} today</span>${d.c.online_s ? `<span>online ${nmDur(d.c.online_s)}</span>` : ""}`;
// The popup is drawn once when it opens; each poll then only refreshes its live parts (a redraw under the pointer could swallow a click).
/* CPU / memory as coloured bars: blue CPU, teal memory; amber above 75 %, red above 90 % (the Jio page's thresholds). */
const nmLv = (v) => (v == null ? "" : v > 90 ? " bad" : v > 75 ? " warn" : "");
const nmLoadRow = (label, v, cls) => `<div class="nm-lrow ${cls}" data-k="${cls}"><span>${label}</span><div class="meter${nmLv(v)}"><i data-w="${v == null ? 0 : Math.max(0, Math.min(100, v))}"></i></div><b>${v == null ? "—" : `${Math.round(v)}%`}</b></div>`;
const nmLoad = (cpu, mem, note) => `<div class="nm-load" id="nm-p-load">${nmLoadRow("CPU", cpu, "c")}${nmLoadRow("Memory", mem, "m")}${note ? `<p class="muted small" id="nm-p-loadnote">${esc(note)}</p>` : ""}</div>`;
function nmLoadVals(id) {
  if (id === "hub-tp") { const l = nm.model?.last || {}; return [l.cpu, l.mem, l.cpu == null ? "first reading in a few seconds" : ""]; }
  const r = state.jioLoad, L = r?.data;
  return [L?.cpu, L?.mem_used, L ? `user ${L.user}% · kernel ${L.kernel}% · ${L.mem_free}% memory free` : r?.error ? "not readable yet" : "first reading in a few seconds"];
}
function nmLoadSet(id) {   // in place, so the bar widths slide instead of jumping
  const box = $("#nm-p-load"); if (!box) return;
  const [cpu, mem, note] = nmLoadVals(id);
  for (const [k, v] of [["c", cpu], ["m", mem]]) {
    const row = $(`.nm-lrow[data-k="${k}"]`, box); if (!row) continue;
    const bar = $(".meter", row);
    bar.className = "meter" + nmLv(v); $("i", bar).style.width = `${v == null ? 0 : Math.max(0, Math.min(100, v))}%`;
    $("b", row).textContent = v == null ? "—" : `${Math.round(v)}%`;
  }
  const n = $("#nm-p-loadnote", box); if (n) n.textContent = note || "";
}
function nmPopBody(d) {
  const x =`<button type="button" class="nm-x" data-nm="close" aria-label="Close">${ico("x")}</button>`;
  const m = nm.model, tp = m.tp, jio = m.jio, jw = jio.wan || {}, kv2 = (rows) => `<dl class="nm-kv">${rows.filter((r) => r[1]).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>`;
  if (d.kind === "hub" && d.id === "hub-tp") return `${x}<div><h3>TP-Link Router</h3><div class="meta">${esc([tp.model, tp.lan_ip].filter(Boolean).join(" · "))}</div></div>
    <div class="nm-now" id="nm-p-now">${nmNow(m)}</div>
    ${nmLoad(...nmLoadVals("hub-tp"))}
    ${kv2([["Devices", `${m.devs.length} online`], ["Wi-Fi networks", (tp.wifi || []).filter((w) => w.enabled !== false && w.ssid).map((w) => `${w.ssid} (${nmNet(w.band).label})`).join(", ")],
      ["Internet address", tp.wan?.ipv4 ? `${tp.wan.ipv4} (from the Jio Gateway)` : ""],
      ["WireGuard", m.peers.length ? `${m.peers.filter((p) => p.on).length} of ${m.peers.length} peers connected` : ""]])}
    <button type="button" class="btn primary" data-nm="tplink">Open TP-Link Router</button>`;
  if (d.kind === "hub") return `${x}<div><h3>${d.id === "hub-net" ? "Internet" : "Jio Gateway"}</h3><div class="meta">${esc(d.id === "hub-net" ? "Jio Fibre" : [jio.model, "main gateway"].filter(Boolean).join(" · "))}</div></div>
    ${d.id === "hub-jio" ? `<div class="nm-now" id="nm-p-now">${nmNow(m)}</div>${nmLoad(...nmLoadVals("hub-jio"))}` : ""}
    ${kv2(d.id === "hub-net" ? [["Fibre link", jw.gpon ? `GPON ${jw.gpon}` : ""], ["IPv4", [jw.ipv4_state, jw.cgnat ? "shared address (CGNAT)" : jw.ipv4].filter(Boolean).join(" · ")], ["IPv6", [jw.ipv6_state, jw.ipv6_type].filter(Boolean).join(" · ")]]
      : [["Internet IPv4", jw.ipv4 ? `${jw.ipv4}${jw.cgnat ? " (CGNAT)" : ""}` : ""], ["Wi-Fi networks", nmJioNets(m).join(", ")], ["Own devices", m.jioRead ? `${m.jc.length} besides the TP-Link Router` : "reading…"], ["Speeds", "the TP-Link Router's internet traffic - next to nothing else is on the Jio Gateway, so this is all of it"]])}
    <button type="button" class="btn primary" data-nm="jio">Open Jio Gateway</button>`;
  if (d.kind === "wg") return `${x}<div><h3>${esc(d.name)}</h3><div class="meta">WireGuard peer · tunnel ${esc(d.address || "—")}</div></div>
    ${kv2([["Status", d.on ? "Connected now" : "Not connected"], ["From", d.conn?.endpoint || ""], ["Tunnel address", d.conn?.tunnel_ip || ""]])}
    <p class="muted small">Remote devices reach the home network through the TP-Link Router's WireGuard server.</p>
    <button type="button" class="btn primary" data-nm="wireguard">Open WireGuard Server</button>`;
  if (d.kind === "vm") return `${x}<div><h3>${esc(d.name)}</h3><div class="meta">VPN Merge · ${esc(d.p.type_label)} client on the TP-Link Router</div></div>
    ${d.on ? `<div class="nm-now" id="nm-p-now">${nmNow(d)}</div>` : ""}
    ${kv2([["Status", d.on ? "Connected" : d.status === "off" ? "VPN Merge is off" : d.status === "connecting" ? "Connecting…" : "Not connected"],
      ["Server", d.p.server ? `${d.p.server}${d.p.port ? `:${d.p.port}` : ""}` : ""], ["Devices", nmVmUse(d)],
      ["Using it", d.users?.filter((a) => a.enabled).map((a) => a.name || a.mac).join(", ") || ""], ["Kill switch", d.p.kill_switch == null ? "" : d.p.kill_switch ? "on" : "off"]])}
    <p class="muted small">Live tunnel speed from the TP-Link Router, streamed with the rest of the map. Devices sent through this tunnel reach the internet via ${esc(d.name)}.</p>
    <button type="button" class="btn primary" data-nm="vpn">Open VPN Merge</button>`;
  if (d.kind === "jio") return `${x}<div><h3>${esc(d.name)}</h3><div class="meta">On the Jio Gateway · ${esc(d.c.link === "wifi" ? "Wi-Fi" : "wired / DHCP lease")}</div></div>
    ${kv2([["Wi-Fi", d.c.link === "wifi" ? [d.c.ssid, d.c.band].filter(Boolean).join(" · ") : ""], ["IPv4", d.c.ipv4], ["MAC", d.c.mac + (d.c.private_mac ? " (private)" : "")], ["Connected", d.c.connected || ""]])}
    <p class="muted small">The Jio Gateway doesn't report speeds or apps per device.</p>
    <button type="button" class="btn primary" data-nm="jio">Open Jio Gateway clients</button>`;
  return `${x}<div><h3>${esc(d.name)}</h3><div class="meta">${esc([d.type, d.ssid ? `${d.net.label} · ${d.ssid}` : d.net.label, d.ip].filter(Boolean).join(" · "))}${d.c.guest ? " · guest network" : ""}</div></div>
    <div class="nm-now" id="nm-p-now">${nmNow(d)}</div>
    <div class="nm-chart"><div class="k2">Last 10 minutes</div><div id="nm-p-chart">${nmChart(d.c)}</div></div>
    <div class="nm-sig" id="nm-p-sig">${nmSig(d)}</div>
    <div><div class="k2">Top apps today</div><div id="nm-p-apps">${nmApps(d.mac)}</div></div>
    <button type="button" class="btn primary" data-nm="dev">Open device page</button>`;
}
function nmPopUpdate() {
  const d = nmFind(nm.sel); if (!d) return;
  if (d.kind === "tp") { const a = $("#nm-p-now"), b = $("#nm-p-chart"), c = $("#nm-p-sig"); if (a) a.innerHTML = nmNow(d); if (b) b.innerHTML = nmChart(d.c); if (c) c.innerHTML = nmSig(d); }
  else if (d.id === "hub-tp") { const a = $("#nm-p-now"); if (a) a.innerHTML = nmNow(nm.model); nmLoadSet("hub-tp"); }
  else if (d.id === "hub-jio") { const a = $("#nm-p-now"); if (a) a.innerHTML = nmNow(nm.model); nmLoadSet("hub-jio"); }
  else if (d.kind === "vm") { const a = $("#nm-p-now"); if (a) a.innerHTML = nmNow(d); }
  nmPlace();
}
function nmOpenPop(id) {
  const d = nmFind(id); if (!d) return;
  nm.sel = id; nm.side = null;
  const pop = $("#nm-pop"); $("#nm-popbody").innerHTML = nmPopBody(d); fillIcons(pop); applyMeters(pop);
  if (id === "hub-jio") pollJioLoad();
  $$("#nm-map .hit.sel").forEach((x) => x.classList.remove("sel")); $(`#nm-map [data-dev="${id}"]`)?.classList.add("sel");
  pop.classList.add("open"); $("#nm-tip").hidden = true; nmPlace();
  if (d.kind === "tp") nmLoadApps(d.mac);
}
function nmClose() { nm.sel = null; const p = $("#nm-pop"); if (p) p.className = "nm-pop"; $$("#nm-map .hit.sel").forEach((x) => x.classList.remove("sel")); }
/* Beside the device, on the side facing the nearer edge of the screen (right half → right, left half → left), so
   it never covers the router; the other side when that one has no room; above or below when neither has (a narrow
   window). The side is kept while panning and zooming until it runs out of room; the arrow points at the device. */
function nmPlace() {
  const pop = $("#nm-pop"); if (!nm.sel || !pop?.classList.contains("open")) return;
  const node = $(`#nm-map [data-dev="${nm.sel}"] .body`); if (!node) return;
  const st = $("#nm-stage").getBoundingClientRect(), n = node.getBoundingClientRect();
  const nx = n.left - st.left, ny = n.top - st.top, cx = nx + n.width / 2, cy = ny + n.height / 2;
  const visible = cx > -10 && cx < st.width + 10 && cy > -10 && cy < st.height + 10;
  const pw = pop.offsetWidth, ph = pop.offsetHeight, gap = 16, pad = 12;
  const fitsR = nx + n.width + gap + pw <= st.width - pad, fitsL = nx - gap - pw >= pad, pref = nm.side || (cx > st.width / 2 ? "right" : "left");
  const side = (pref === "right" ? fitsR : fitsL) ? pref : fitsR || fitsL ? (fitsR ? "right" : "left") : cy > st.height / 2 ? "above" : "below";
  let x, y;
  if (side === "right" || side === "left") { nm.side = side; x = side === "right" ? nx + n.width + gap : nx - gap - pw; y = Math.max(pad, Math.min(st.height - ph - pad, cy - ph / 2)); }
  else { x = Math.max(pad, Math.min(st.width - pw - pad, cx - pw / 2)); y = side === "below" ? ny + n.height + gap : ny - gap - ph; }
  pop.className = `nm-pop open ${side}${visible ? "" : " away"}`;
  pop.style.left = `${Math.round(x)}px`; pop.style.top = `${Math.round(y)}px`;
  const ar = pop.querySelector(".arrow"), side2 = side === "right" || side === "left";
  ar.style.top = side2 ? `${Math.round(Math.max(14, Math.min(ph - 28, cy - y - 7)))}px` : "";
  ar.style.left = side2 ? "" : `${Math.round(Math.max(14, Math.min(pw - 28, cx - x - 7)))}px`;
}
document.addEventListener("keydown", (e) => {
  if (state.tab !== "netmap" || $("dialog[open]") || e.target.closest?.("input, textarea, select, .cs-pop") || e.ctrlKey || e.metaKey || e.altKey) return;
  const st = $("#nm-stage"); if (!st) return;
  const r = st.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  if (e.key === "+" || e.key === "=") nmZoomAt(cx, cy, 1.5, true);
  else if (e.key === "-" || e.key === "_") nmZoomAt(cx, cy, 1 / 1.5, true);
  else if (e.key === "0") nmTween({ x: NM.X, y: NM.Y, w: NM.W, h: NM.H });
  else if (e.key === "f" || e.key === "F") nmFullscreen();
  else if (e.key === "Escape" && nm.sel) nmClose();
  else return;
  e.preventDefault();
});

// ---- light / dark toggle (theme.js applies it before first paint) ------------------------------------------
function syncThemeButton() {
  const dark = document.documentElement.getAttribute("data-theme") === "dark", b = $("#theme-toggle");
  $("#theme-icon").innerHTML = ico(dark ? "sun" : "moon").replace(/^<span class="ico ">|<\/span>$/g, "");
  const label = dark ? "Switch to light mode" : "Switch to dark mode";
  b.setAttribute("aria-label", label); b.title = label;
}
$("#theme-toggle").addEventListener("click", () => {
  const dark = document.documentElement.getAttribute("data-theme") === "dark";
  window.rdSetTheme(dark ? "light" : "dark"); syncThemeButton();  // charts use CSS variables, so no redraw needed
});
new MutationObserver(syncThemeButton).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

// ---- Speed Test ----------------------------------------------------------------------------------------
/* Scheduled speedtest.net tests run on the server. state.speed holds the settings and the last 62 days of
   results; the page, the Overview's Internet Speed tile and the Settings card all draw from it. */
const SPT = { range: "7d", prov: "all", page: 1, poll: null, loadT: 0, servers: null };
const SPT_PROV = { ookla: "speedtest.net", cloudflare: "Cloudflare" };
const SPT_SRC = { ookla: "speedtest.net", cloudflare: "Cloudflare", alternate: "speedtest.net and Cloudflare in turn" };
const sptSrc = () => SPT_SRC[state.speed?.settings?.source] || "speedtest.net";
const SPT_RANGES = { "24h": 86400e3, "7d": 7 * 86400e3, "30d": 30 * 86400e3 };
const SPT_RANGE_WORD = { "24h": "24 hours", "7d": "7 days", "30d": "30 days" };
const SPT_EVERY = { 30: "Every 30 minutes", 60: "Every hour", 120: "Every 2 hours", 180: "Every 3 hours", 360: "Every 6 hours", 720: "Every 12 hours", 1440: "Once a day" };
const SPT_LEN = { quick: ["Quick", 6], standard: ["Standard", 10], thorough: ["Thorough", 15] };
const sptOn = () => state.speed?.settings?.enabled === true;
const sptF1 = (v) => (v == null || !isFinite(v) ? "—" : v >= 100 ? Math.round(v).toString() : v.toFixed(1));
const sptPct = (a, b) => (a == null || !b ? null : Math.round((a / b) * 100));
const sptQ = (arr, p) => { const s = arr.filter((v) => v != null && isFinite(v)).sort((a, b) => a - b); if (!s.length) return null; const i = (s.length - 1) * p, lo = Math.floor(i); return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo); };
const sptMed = (a) => sptQ(a, 0.5);
const sptMean = (a) => { const v = a.filter((x) => x != null && isFinite(x)); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };
const sptTime = (t, long) => new Date(t).toLocaleString([], long ? { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" } : { hour: "2-digit", minute: "2-digit" });
const sptHour = (h) => `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;
const sptGrade = (rise) => (rise == null ? ["—", ""] : rise < 30 ? ["A", ""] : rise < 60 ? ["B", "b"] : rise < 200 ? ["C", "c"] : ["D", "d"]);
const sptNiceStep = (raw) => { const p = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-6))), n = raw / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; };
const sptOk = (a) => a.filter((x) => !x.fail);
function sptRows() {     // every stored row, times in ms; skipped tests are kept for the table only
  return (state.speed?.results || []).map((r) => ({ ...r, t: r.t * 1000, fail: r.status === "failed" ? (r.error || "Test failed") : null,
    skip: r.status === "skipped" ? (r.error || "Skipped") : null, mb: r.bytes ? r.bytes / 1e6 : null }));
}
// The narrowest band holding 90% of a test's half-second speeds: "held 95–105 Mbps for 90% of the test"
function sptHeld(curve) {
  const a = (curve || []).filter((v) => v != null).slice().sort((x, y) => x - y); if (a.length < 4) return null;
  const k = Math.ceil(a.length * 0.9); let lo = 0;
  for (let i = 1; i + k <= a.length; i++) if (a[i + k - 1] - a[i] < a[lo + k - 1] - a[lo]) lo = i;
  return [a[lo], a[lo + k - 1]];
}
function sptHeldText(curve) { const b = sptHeld(curve); return b ? `held ${Math.round(b[0])}–${Math.round(b[1])} Mbps for 90% of the test` : ""; }
// ping under load more than 10 times idle: the router queues too much while the line is full (bufferbloat)
function sptBloat(x) { return x && x.ping > 0 && x.loaded != null && x.loaded > x.ping * 10 ? Math.round(x.loaded / x.ping) : null; }
// a result's small curve (download over upload, same scale) for the table
function sptSpark(x, w = 64, h = 22) {
  const d = x.down_curve || [], u = x.up_curve || []; if (d.length < 2 && u.length < 2) return "";
  const top = Math.max(1, ...d, ...u);
  const path = (a) => (a.length < 2 ? "" : sptCurve(a.map((v, i) => [(i / (a.length - 1)) * (w - 2) + 1, h - 1.5 - (v / top) * (h - 4)])));
  return `<svg class="st-spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><path class="u" d="${path(u)}"/><path class="d" d="${path(d)}"/></svg>`;
}
function sptCurveTip(x) {
  const line = (k, a, p) => (a && a.length ? `${k} ${sptHeldText(a) || "too short to judge"}${p != null ? `; peak ${sptF1(p)}` : ""}` : "");
  return [line("↓ Download", x.down_curve, x.down_peak), line("↑ Upload", x.up_curve, x.up_peak)].filter(Boolean).join("<br>");
}
function sptPlan() { const s = state.speed?.settings || {}; return { down: s.plan_down || 100, up: s.plan_up || 100 }; }

async function loadSpeed(render = true) {
  try {
    state.speed = await api("/api/speedtest?days=62"); SPT.loadT = Date.now();
    if (!sptOn() && state.tab === "speedtest") { showTab("overview"); return; }
    renderNav();
    if (state.speed.running) sptWatch();
    if (render) {
      if (state.tab === "speedtest") renderSpeedtest();
      if (state.tab === "overview" && state.summary) renderOverview(state.summary);
    }
  } catch (e) { if (state.tab === "speedtest") $("#tab-speedtest").innerHTML = errCard(e.message); }
}
// while a test runs: its phase every second, then the new result
function sptWatch() {
  if (SPT.poll) return;
  SPT.poll = setInterval(async () => {
    try {
      const s = await api("/api/speedtest/status");
      state.speed = { ...state.speed, ...s };
      if (!s.running) { clearInterval(SPT.poll); SPT.poll = null; await loadSpeed(); const r = sptRows().pop(); if (r) toast(r.fail ? `Speed test failed: ${r.fail}` : r.skip ? `Speed test skipped: ${r.skip}` : `Speed test: ${sptF1(r.down)} down · ${sptF1(r.up)} up Mbps`, !!r.fail); return; }
      sptRunLine();
    } catch (_) { /* next tick */ }
  }, 1000);
}
function sptRunLine() {
  spLive();
  const el = $("#st-runline"), r = state.speed?.running; if (!el) return;
  const btn = $("[data-act='st-run']", $("#tab-speedtest"));
  if (btn) btn.disabled = !!r;
  el.innerHTML = r ? `<span class="st-live"><i></i>Testing · ${esc(r.phase)}${r.mbps != null ? ` <b>${sptF1(r.mbps)} Mbps</b>` : ""} · ${Math.round(r.elapsed || 0)} s</span>` : sptNextText();
}
function sptNextText() {
  const s = state.speed?.settings, n = state.speed?.next_t, cf = state.speed?.cf_until;
  if (!s) return "";
  const pause = cf && cf * 1000 > Date.now() ? ` · Cloudflare paused until <b>${sptTime(cf * 1000)}</b> (its hourly limit)` : "";
  return (n ? `Next Test <b>${sptTime(n * 1000, n * 1000 - Date.now() > 20 * 3600e3)}</b>` : "No test scheduled in the chosen hours and days") + pause;
}

// ---- Overview tile ----
function speedTile(tp, tpOk) {
  if (!sptOn()) return null;
  const rows = sptRows().filter((x) => !x.skip), day = sptOk(rows.filter((x) => x.t > Date.now() - 86400e3)), plan = sptPlan();
  const last = [...rows].reverse().find((x) => !x.fail);
  const d = sptMean(day.map((x) => x.down)), u = sptMean(day.map((x) => x.up));
  const pts = rows.slice(-24), W = 240, H = 30, top = Math.max(plan.down, plan.up, ...pts.filter((x) => !x.fail).map((x) => Math.max(x.down, x.up))) * 1.05;
  const y = (v) => (H - 2 - (Math.min(v, top) / top) * (H - 4)).toFixed(1);
  const path = (k) => pts.map((x, i) => `${i ? "L" : "M"}${((i / Math.max(1, pts.length - 1)) * W).toFixed(1)},${x.fail ? H - 2 : y(x[k])}`).join("");
  const v6 = tp.wan?.ipv6 ? `<br>IPv6 <span class="mono">${esc(tp.wan.ipv6)}</span>` : "";
  const body = day.length
    ? `<div class="value"><div class="spd-pair">
        <div><span class="k"><i class="stk d"></i>Download</span><span class="n">${sptF1(d)}<small>Mbps</small></span></div>
        <div><span class="k"><i class="stk u"></i>Upload</span><span class="n">${sptF1(u)}<small>Mbps</small></span></div></div></div>
      ${pts.length > 1 ? `<svg class="spd-spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><line class="p" x1="0" x2="${W}" y1="${y(plan.down)}" y2="${y(plan.down)}"/><path class="u" d="${path("up")}"/><path class="d" d="${path("down")}"/></svg>` : ""}
      <div class="meta">24 h average of ${day.length} test${day.length === 1 ? "" : "s"}${last ? ` · last ${sptTime(last.t)}, ${sptF1(last.ping)} ms` : ""}${v6}</div>`
    : `<div class="value small">${state.speed?.running ? "Testing now…" : "No tests yet"}</div><div class="meta">${sptNextText()}${v6}</div>`;
  const pc = sptPct(d, plan.down);
  return `<div class="card tile spd-tile"><div class="top"><span class="label">Internet Speed</span><span class="chipicon ${day.length ? (pc >= 80 ? "ok" : "warn") : ""}">${ico("zap")}</span></div>
    ${body}<div class="spd-foot"><span class="meta">${pc != null ? `${pc}% of your ${sptF1(plan.down)} Mbps plan` : ""}</span><button class="btn small" type="button" data-act="st-open">Details</button></div></div>`;
}

// ---- charts ----
function sptTip(e, html) {
  const tip = $("#tooltip"); tip.innerHTML = html; tip.hidden = false;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let x = e.clientX + 16, y = e.clientY - 12;
  if (x + w > innerWidth - 8) x = e.clientX - w - 16;
  if (y + h > innerHeight - 8) y = innerHeight - h - 8;
  tip.style.left = `${Math.max(8, x)}px`; tip.style.top = `${Math.max(8, y)}px`;
}
const sptTipHide = () => { $("#tooltip").hidden = true; };
/* Monotone cubic path through points (no overshoot above a peak or below a dip). */
function sptCurve(pts) {
  const n = pts.length; if (!n) return ""; if (n < 3) return pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
  const dx = [], m = [], t = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = pts[i + 1][0] - pts[i][0] || 1e-6; m[i] = (pts[i + 1][1] - pts[i][1]) / dx[i]; }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (3 * (dx[i - 1] + dx[i])) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]);
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], h = dx[i] / 3;
    d += `C${(x0 + h).toFixed(1)},${(y0 + t[i] * h).toFixed(1)} ${(x1 - h).toFixed(1)},${(y1 - t[i + 1] * h).toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}`;
  }
  return d;
}

function sptLine(el, data, series, { unit, plan, h = 260, floor = 0 }) {
  const okd = sptOk(data);
  if (!okd.length) { el.innerHTML = `<p class="muted small st-empty">No completed tests in this period.</p>`; return; }
  const W = el.clientWidth || 800, H = h, L = 40, R = 12, Tp = 22, B = 26, iw = W - L - R, ih = H - Tp - B;
  const vals = okd.flatMap((x) => series.map((s) => x[s.k])).filter((v) => v != null);
  const top = Math.max(floor, plan || 0, sptQ(vals, 0.97) || 0) * 1.12, step = sptNiceStep(top / 4), yMax = Math.ceil(top / step) * step || 10;
  const t0 = data[0].t, t1 = Math.max(data[data.length - 1].t, t0 + 1);
  const pad = data.length === 1 ? iw / 2 : 0;
  const X = (t) => L + pad + ((t - t0) / (t1 - t0)) * (iw - 2 * pad), Y = (v) => Tp + ih - (Math.min(Math.max(v, 0), yMax) / yMax) * ih;
  const ticks = []; for (let v = 0; v <= yMax + 1e-9; v += step) ticks.push(+v.toFixed(6));
  const span = t1 - t0, xstep = span > 8 * 86400e3 ? 5 * 86400e3 : span > 2 * 86400e3 ? 86400e3 : span > 12 * 3600e3 ? 4 * 3600e3 : span > 3 * 3600e3 ? 3600e3 : 15 * 60e3, xt = [];
  const tz = new Date().getTimezoneOffset() * 60e3;
  for (let t = Math.ceil((t0 - tz) / xstep) * xstep + tz; t <= t1; t += xstep) xt.push(t);
  const has = (s) => okd.filter((x) => x[s.k] != null);
  const win = okd.length > 400 ? 9 : okd.length > 60 ? 5 : 1;
  const pts = (s) => { const a = has(s); return a.map((x, i) => [X(x.t), Y(win > 1 ? sptMed(a.slice(Math.max(0, i - (win >> 1)), i + (win >> 1) + 1).map((y) => y[s.k])) : x[s.k])]); };
  const rawPts = (s) => has(s).map((x) => [X(x.t), Y(x[s.k])]);
  const gid = `g-${el.id || Math.random().toString(36).slice(2)}`;
  const dots = okd.length <= 40;
  const lastOf = (s) => { const a = has(s); return a[a.length - 1]; };
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(series.map((s) => s.name).join(" and "))} over time">
    <defs>${series.map((s) => `<linearGradient id="${gid}-${s.c}" x1="0" x2="0" y1="0" y2="1"><stop class="s0 ${s.c}" offset="0"/><stop class="s1 ${s.c}" offset="1"/></linearGradient>`).join("")}</defs>
    <g class="grid">${ticks.map((v) => `<line class="${v ? "" : "base"}" x1="${L}" x2="${L + iw}" y1="${Y(v)}" y2="${Y(v)}"/>`).join("")}</g>
    <g class="ax">${ticks.map((v) => `<text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`).join("")}<text x="${L - 8}" y="${Tp - 10}" text-anchor="end">${unit}</text>
      ${xt.map((t) => `<text x="${X(t)}" y="${H - 6}" text-anchor="middle">${span > 2 * 86400e3 ? new Date(t).toLocaleDateString([], { day: "numeric", month: "short" }) : sptTime(t)}</text>`).join("")}</g>
    ${series.filter((s) => has(s).length > 1).map((s) => { const p = pts(s); return `<path class="ar" fill="url(#${gid}-${s.c})" d="${sptCurve(p)} L${p[p.length - 1][0].toFixed(1)},${Y(0)} L${p[0][0].toFixed(1)},${Y(0)} Z"/>`; }).join("")}
    ${plan ? `<line class="plan" x1="${L}" x2="${L + iw}" y1="${Y(plan)}" y2="${Y(plan)}"/>` : ""}
    ${win > 1 ? series.map((s) => `<path class="ln raw ${s.c}" d="${rawPts(s).map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("")}"/>`).join("") : ""}
    ${series.map((s) => `<path class="ln ${s.c}" d="${sptCurve(pts(s))}"/>`).join("")}
    ${dots ? series.map((s) => has(s).slice(0, -1).map((x) => `<circle class="dot ${s.c}" cx="${X(x.t)}" cy="${Y(x[s.k])}" r="3"/>`).join("")).join("") : ""}
    ${series.map((s) => { const x = lastOf(s); return x ? `<circle class="halo ${s.c}" cx="${X(x.t)}" cy="${Y(x[s.k])}" r="9"/><circle class="dot last ${s.c}" cx="${X(x.t)}" cy="${Y(x[s.k])}" r="4.5"/>` : ""; }).join("")}
    ${data.filter((x) => x.fail).map((x) => `<path class="fail" d="M${X(x.t) - 4},${Y(0) - 4} l8,8 m0,-8 l-8,8"/>`).join("")}
    <line class="xh" x1="0" x2="0" y1="${Tp}" y2="${Tp + ih}" visibility="hidden"/>
    <g class="foc" visibility="hidden">${series.map((s) => `<circle class="dot foc ${s.c}" data-k="${s.k}" r="5"/>`).join("")}</g>
    <rect class="hov" x="${L}" y="${Tp}" width="${iw}" height="${ih}"/></svg>`;
  const rect = $(".hov", el), xh = $(".xh", el), foc = $(".foc", el);
  rect.addEventListener("mousemove", (e) => {
    const b = el.getBoundingClientRect(), mx = (e.clientX - b.left) * (W / b.width);
    let best = data[0]; for (const x of data) if (Math.abs(X(x.t) - mx) < Math.abs(X(best.t) - mx)) best = x;
    xh.setAttribute("x1", X(best.t)); xh.setAttribute("x2", X(best.t)); xh.setAttribute("visibility", "visible");
    foc.setAttribute("visibility", best.fail ? "hidden" : "visible");
    $$("circle", foc).forEach((c) => { const v = best[c.dataset.k]; c.setAttribute("cx", X(best.t)); c.setAttribute("cy", Y(v ?? 0)); c.setAttribute("visibility", v == null ? "hidden" : "inherit"); });
    sptTip(e, `<div class="tiprow head"><span>${sptTime(best.t, true)}</span></div>` + (best.fail
      ? `<div class="st-tfail"><b>✕ Test Failed</b><span>${esc(best.fail)}</span></div>`
      : series.map((s) => `<div class="tiprow"><span><i class="stk ${s.c}"></i>${s.name}</span><b>${sptF1(best[s.k])} ${unit}</b></div>`).join("")
        + (best.server ? `<div class="st-tnote">${esc(best.server)}${best.via ? ` · ${esc(best.via)}` : ""}</div>` : "")));
  });
  rect.addEventListener("mouseleave", () => { sptTipHide(); xh.setAttribute("visibility", "hidden"); foc.setAttribute("visibility", "hidden"); });
}

/* Servers list: scrolls inside a card as tall as the Latency card, with no scrollbar. A blinking down arrow at the
   bottom shows there is more below, an up arrow at the top shows there is more above. Hovering an arrow glides the list
   that way; clicking jumps most of a card's height. */
function sptSrvScroll() {
  const wrap = $("#tab-speedtest .sp-srvwrap"), box = wrap && $(".sp-srvs", wrap);
  if (!box || box.dataset.wired) return;
  box.dataset.wired = "1";
  const up = $(".sp-more.up", wrap), dn = $(".sp-more.dn", wrap);
  let raf = 0;
  const sync = () => {
    const max = box.scrollHeight - box.clientHeight;
    up.hidden = !(max > 2 && box.scrollTop > 2);
    dn.hidden = !(max > 2 && box.scrollTop < max - 2);
    wrap.classList.toggle("fade-top", !up.hidden);
    wrap.classList.toggle("fade-bot", !dn.hidden);
  };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  const glide = (dir) => {
    const step = () => {
      const max = box.scrollHeight - box.clientHeight;
      box.scrollTop = Math.min(max, Math.max(0, box.scrollTop + dir * 2.5));
      if ((dir > 0 && box.scrollTop >= max - 1) || (dir < 0 && box.scrollTop <= 0)) { stop(); sync(); return; }
      raf = requestAnimationFrame(step);
    };
    stop(); raf = requestAnimationFrame(step);
  };
  for (const [btn, dir] of [[up, -1], [dn, 1]]) {
    btn.addEventListener("mouseenter", () => glide(dir));
    btn.addEventListener("mouseleave", stop);
    btn.addEventListener("click", () => { stop(); box.scrollBy({ top: dir * box.clientHeight * 0.8, behavior: "smooth" }); });
  }
  box.addEventListener("scroll", sync, { passive: true });
  sync();
  new ResizeObserver(sync).observe(box);
}
function sptHeat(el, rows) {
  const data = sptOk(rows.filter((x) => x.t > Date.now() - 30 * 86400e3 && (SPT.prov === "all" || x.provider === SPT.prov)));
  if (!data.length) { el.innerHTML = `<p class="muted small st-empty">The grid fills in as tests run at different hours.</p>`; return; }
  const g = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => []));
  data.forEach((x) => { const d = new Date(x.t); g[(d.getDay() + 6) % 7][d.getHours()].push(x); });
  const avg = g.map((r) => r.map((c) => sptMean(c.map((x) => x.down)))), overall = sptMed(data.map((x) => x.down));
  const all = avg.flat().filter((v) => v != null), lo = Math.min(...all), hi = Math.max(...all);
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], full = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  el.innerHTML = `<div class="st-heat">${avg.map((r, di) => `<div class="dl">${days[di]}</div>${r.map((v, h) => v == null ? `<div class="c none"></div>`
      : `<div class="c" data-v="${v}" data-d="${di}" data-h="${h}"></div>`).join("")}`).join("")}
    <div></div>${Array.from({ length: 24 }, (_, h) => `<div class="hl">${h % 3 ? "" : h}</div>`).join("")}</div>
    <div class="st-heat-scale"><span>${sptF1(lo)} Mbps</span><span class="g"></span><span>${sptF1(hi)} Mbps</span><span class="push">download by hour of day · last 30 days</span></div>`;
  // darker = faster; the slowest cells stay faint, so slow evenings show as a pale band
  $$(".c[data-v]", el).forEach((c) => {
    const f = (c.dataset.v - lo) / Math.max(1, hi - lo);
    c.style.background = `color-mix(in srgb, var(--series-1) ${Math.round(14 + f * 86)}%, var(--panel-3))`;
    const show = (e) => {
      const di = +c.dataset.d, h = +c.dataset.h, cell = g[di][h], v = +c.dataset.v, diff = Math.round((v / overall - 1) * 100);
      const ping = sptMed(cell.map((x) => x.ping)), low = Math.min(...cell.map((x) => x.down));
      sptTip(e, `<div class="tiprow head"><span>${full[di]}s · ${sptHour(h)} – ${sptHour((h + 1) % 24)}</span></div>
        <div class="tiprow"><span><i class="stk d"></i>Download</span><b>${sptF1(v)} Mbps</b></div>
        <div class="tiprow"><span><i class="stk u"></i>Upload</span><b>${sptF1(sptMean(cell.map((x) => x.up)))} Mbps</b></div>
        ${ping != null ? `<div class="tiprow"><span>Ping</span><b>${sptF1(ping)} ms</b></div>` : ""}
        <div class="tiprow"><span>Slowest Test</span><b>${sptF1(low)} Mbps</b></div>
        <div class="tiprow"><span>Tests</span><b>${cell.length}</b></div>
        <div class="st-tnote ${diff <= -10 ? "bad" : diff >= 3 ? "good" : ""}">${diff === 0 ? "Same as your typical speed" : `${Math.abs(diff)}% ${diff < 0 ? "slower" : "faster"} than your typical ${sptF1(overall)} Mbps`}</div>`);
      c.classList.add("on");
    };
    c.addEventListener("mouseenter", show); c.addEventListener("mousemove", show);
    c.addEventListener("mouseleave", () => { sptTipHide(); c.classList.remove("on"); });
  });
}

// ---- page ----
/* A dial: a 240° arc filled to the speed, on a scale that reaches 125% of the plan (or the speed, if faster).
   The tick marks the plan. The fill is set from JS (stroke-dashoffset), so it animates while a test runs. */
const SP_SWEEP = 240;
function spArc(cx, cy, r, a0, a1) {
  const pt = (a) => { const t = ((a - 90) * Math.PI) / 180; return [cx + r * Math.cos(t), cy + r * Math.sin(t)]; };
  const [x0, y0] = pt(a0), [x1, y1] = pt(a1);
  return `M${x0.toFixed(2)},${y0.toFixed(2)} A${r},${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)},${y1.toFixed(2)}`;
}
function spDial(kind, label, value, plan, sub) {
  const max = Math.max(plan * 1.25, value || 0), a0 = -SP_SWEEP / 2, planA = a0 + (plan / max) * SP_SWEEP;
  const tick = (a, r1, r2) => { const t = ((a - 90) * Math.PI) / 180; return `M${(100 + r1 * Math.cos(t)).toFixed(2)},${(100 + r1 * Math.sin(t)).toFixed(2)} L${(100 + r2 * Math.cos(t)).toFixed(2)},${(100 + r2 * Math.sin(t)).toFixed(2)}`; };
  const minor = Array.from({ length: 25 }, (_, i) => tick(a0 + (i / 24) * SP_SWEEP, 90, i % 6 ? 86 : 83)).join(" ");
  return `<figure class="sp-dial ${kind}" data-kind="${kind}" data-max="${max}">
    <svg viewBox="0 0 200 172" aria-hidden="true">
      <path class="ticks" d="${minor}"/>
      <path class="track" d="${spArc(100, 100, 72, a0, a0 + SP_SWEEP)}"/>
      <path class="fill" pathLength="100" d="${spArc(100, 100, 72, a0, a0 + SP_SWEEP)}"/>
      <path class="plan" d="${tick(planA, 62, 86)}"/>
      <text class="plan-t" x="${(100 + 99 * Math.cos(((planA - 90) * Math.PI) / 180)).toFixed(1)}" y="${(100 + 99 * Math.sin(((planA - 90) * Math.PI) / 180) + 3).toFixed(1)}" text-anchor="middle">plan</text>
    </svg>
    <figcaption><span class="k">${kind === "d" ? "↓" : "↑"} ${label}</span><span class="v">${sptF1(value)}</span><span class="u">Mbps</span><span class="s">${sub}</span></figcaption>
  </figure>`;
}
function spDialSet(fig, value) {      // fill a dial (animated by CSS)
  if (!fig) return;
  const max = +fig.dataset.max, f = value == null ? 0 : Math.max(0, Math.min(1, value / max));
  const fill = $(".fill", fig); fill.style.strokeDasharray = "100 100"; fill.style.strokeDashoffset = String(100 - f * 100);
}
// while a test runs, the dials show it live
function spLive() {
  const r = state.speed?.running, hero = $(".sp-hero"); if (!hero) return;
  hero.classList.toggle("running", !!r);
  if (!r) return;
  if (r.phase === "download" && r.mbps != null) SPT.liveDown = r.mbps;
  const d = $(".sp-dial.d", hero), u = $(".sp-dial.u", hero);
  const show = (fig, v, note) => { $(".v", fig).textContent = sptF1(v); $(".s", fig).textContent = note; spDialSet(fig, v); };
  if (r.phase === "download") { show(d, r.mbps, "measuring…"); show(u, null, "next"); }
  else if (r.phase === "upload") { show(d, SPT.liveDown, "done"); show(u, r.mbps, "measuring…"); }
  else { show(d, null, r.phase || "starting"); show(u, null, "next"); }
}
function renderSpeedtest() {
  const root = $("#tab-speedtest"); if (!root) return;
  if (!state.speed) { root.innerHTML = `<div class="card"><p class="muted">Loading speed tests…</p></div>`; return; }
  const rowsAll = sptRows(), provs = [...new Set(rowsAll.filter((x) => !x.skip).map((x) => x.provider))].filter((p) => SPT_PROV[p]);
  if (SPT.prov !== "all" && !provs.includes(SPT.prov)) SPT.prov = "all";
  const plan = sptPlan(), s = state.speed.settings, all = rowsAll.filter((x) => SPT.prov === "all" || x.provider === SPT.prov), T = all.filter((x) => !x.skip);
  const now = Date.now(), span = SPT_RANGES[SPT.range];
  const cur = T.filter((x) => x.t > now - span), prev = T.filter((x) => x.t > now - 2 * span && x.t <= now - span);
  const c = sptOk(cur), p = sptOk(prev), last = [...T].reverse().find((x) => !x.fail);
  const D = c.map((x) => x.down), U = c.map((x) => x.up), mD = sptMed(D), mU = sptMed(U);
  const cv = (a) => { const m = sptMean(a); return a.length > 2 && m ? Math.sqrt(sptMean(a.map((v) => (v - m) ** 2))) / m : null; };
  const steady = (a) => { const v = cv(a); return v == null ? "—" : v < 0.08 ? "Very Steady" : v < 0.15 ? "Steady" : v < 0.25 ? "Uneven" : "Erratic"; };
  const tr = (a, b) => { const mb = sptMed(b), ma = sptMed(a); return mb && ma != null ? ((ma - mb) / mb) * 100 : null; };
  const trD = tr(D, p.map((x) => x.down)), trU = tr(U, p.map((x) => x.up));
  const meet = (a, k) => (a.length ? sptPct(a.filter((x) => x[k] >= plan[k] * 0.8).length, a.length) : null);
  const fails = cur.filter((x) => x.fail);
  const idle = sptMed(c.map((x) => x.ping)), loaded = sptMed(c.map((x) => x.loaded));
  const rise = idle != null && loaded != null ? Math.max(0, loaded - idle) : null;
  // the hero tile shows the latest test, so its note and grade use that test too
  const lastRise = last && last.ping != null && last.loaded != null ? Math.max(0, last.loaded - last.ping) : null, [gr, gc] = sptGrade(lastRise);
  const month = sptOk(T.filter((x) => x.t > now - 30 * 86400e3));
  const byH = Array.from({ length: 24 }, (_, h) => sptMean(month.filter((x) => new Date(x.t).getHours() === h).map((x) => x.down)));
  const known = byH.map((v, h) => [v, h]).filter(([v]) => v != null);
  const slowH = known.length ? known.reduce((a, b) => (b[0] < a[0] ? b : a))[1] : null;
  const eve = sptMean(byH.slice(19, 24)), rest = sptMean(byH.slice(0, 19)), eveDrop = eve != null && rest ? Math.round((1 - eve / rest) * 100) : null;
  const rw = SPT_RANGE_WORD[SPT.range], pd = sptPct(mD, plan.down), pu = sptPct(mU, plan.up);
  const verdict = mD == null ? ["No tests yet", `The first ${esc(SPT.prov === "all" ? sptSrc().replace(" in turn", "") : SPT_PROV[SPT.prov])} test runs ${sptNextText().replace(/<[^>]+>/g, "").replace(/^Next Test /, "at ") || "soon"}.`]
    : mD >= plan.down * 0.85 ? ["On plan", `Typically ${sptF1(mD)} down and ${sptF1(mU)} up over the last ${rw}: ${pd}% of the ${sptF1(plan.down)} Mbps you pay for.`]
    : mD >= plan.down * 0.6 ? ["A little under plan", `Typically ${sptF1(mD)} down and ${sptF1(mU)} up over the last ${rw}: ${pd}% of the ${sptF1(plan.down)} Mbps you pay for.`]
    : ["Well under plan", `Typically ${sptF1(mD)} down over the last ${rw}: only ${pd}% of the ${sptF1(plan.down)} Mbps you pay for.`];
  const tone = mD == null ? "" : mD >= plan.down * 0.85 ? "good" : mD >= plan.down * 0.6 ? "warn" : "bad";
  const ins = [
    eveDrop == null || known.length < 6 ? ["", "clock", "Times of day", "Not enough tests at different hours yet to compare them."]
      : eveDrop >= 10 ? ["warn", "clock", `Evenings ${eveDrop}% slower`, `7–11 pm averages ${sptF1(eve)} Mbps against ${sptF1(rest)} the rest of the day; the slowest hour is ${sptHour(slowH)}.`]
      : ["good", "clock", "No evening slowdown", `Speeds hold within ${Math.abs(eveDrop)}% across the day.`],
    rise == null ? ["", "activity", "Busy-line latency", "No ping-under-load readings yet."]
      : rise < 5 ? ["good", "activity", "Latency holds under load", `Ping stays at about ${sptF1(idle)} ms even while the line is full. Calls and games stay smooth during big downloads.`]
      : [rise < 60 ? "good" : "warn", "activity", `Latency +${Math.round(rise)} ms under load`, rise < 30 ? "Calls and games stay smooth during big downloads." : rise < 60 ? "Video calls may stutter a little while someone downloads." : "Calls and games will lag while the line is busy."],
    trD == null ? ["", "chart", "Trend", `Not enough history to compare with the previous ${rw} yet.`]
      : [trD >= -3 ? "good" : "warn", "chart", Math.round(trD) === 0 ? "Download About the Same" : `Download ${trD >= 0 ? "up" : "down"} ${Math.abs(trD).toFixed(0)}%`, `Against the previous ${rw}${trU != null ? `; upload ${Math.round(trU) === 0 ? "about the same" : `${trU >= 0 ? "up" : "down"} ${Math.abs(trU).toFixed(0)}%`}` : ""}.`],
    fails.length ? ["bad", "info", `${fails.length} failed test${fails.length > 1 ? "s" : ""}`, `Latest ${sptTime(fails[fails.length - 1].t, true)}: ${esc(fails[fails.length - 1].fail)}.`]
      : ["good", "check", "No outages", cur.length ? `All ${cur.length} test${cur.length === 1 ? "" : "s"} in the last ${rw} completed.` : "No tests in this period yet."],
  ];
  const insIco = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n]}"/></svg>`;
  const bySrv = {}; cur.forEach((x) => { if (x.server) (bySrv[x.server] ||= []).push(x); });
  const srvTop = Math.max(plan.down, ...c.map((x) => x.down));
  const srvRows = Object.entries(bySrv).sort((a, b) => b[1].length - a[1].length || (b[1][b[1].length - 1]?.t || 0) - (a[1][a[1].length - 1]?.t || 0)).map(([name, a]) => { const o = sptOk(a), md = sptMed(o.map((x) => x.down));
    return `<div class="sp-srv"><div class="n"><b>${esc(name.split(" · ")[0])}</b><small>${esc(name.split(" · ")[1] || "")}${a[0].km != null ? ` · ${Math.round(a[0].km)} km` : ""} · ${a.length} test${a.length === 1 ? "" : "s"}${a.length > o.length ? ` · ${a.length - o.length} failed` : ""}</small></div>
      <div class="bar"><i class="stk d" data-w="${md == null ? 0 : Math.min(100, (md / srvTop) * 100)}"></i></div>
      <div class="f">${sptF1(md)}<small>↓</small></div><div class="f">${sptF1(sptMed(o.map((x) => x.up)))}<small>↑</small></div><div class="f">${sptF1(sptMed(o.map((x) => x.ping)))}<small>ms</small></div></div>`; }).join("");
  const table = all.filter((x) => x.t > now - span).reverse(), ST_PAGE = 10;
  const tPages = Math.max(1, Math.ceil(table.length / ST_PAGE)), tPage = Math.min(Math.max(1, SPT.page || 1), tPages); SPT.page = tPage;
  const rows = table.slice((tPage - 1) * ST_PAGE, tPage * ST_PAGE);
  const fig = (k, a, b, fmt = sptF1, note = "") => `<div class="sp-fig"><span class="k">${esc(titleCase(k))}</span><span class="v">${a == null && b == null ? `<span class="muted">—</span>` : `${fmt(a)}<small>↓</small> ${fmt(b)}<small>↑</small>`}</span>${note ? `<span class="n">${note}</span>` : ""}</div>`;
  const trF = (v) => { if (v == null) return "—"; const r = Math.round(v); return r === 0 ? "0%" : `<span class="${r > 0 ? "trend-up" : "trend-dn"}">${r > 0 ? "+" : "−"}${Math.abs(r)}%</span>`; };
  const pctF = (v) => (v == null ? "—" : `${v}%`);
  const lp = (k) => (last ? sptPct(last[k], plan[k]) : null);
  const relPct = cur.length ? sptPct(c.length, cur.length) : null;

  root.innerHTML = `<div class="spt">
  <section class="sp-hero ${tone}">
    <div class="sp-dials">
      ${spDial("d", "Download", last?.down, plan.down, last ? `${lp("down")}% of plan` : "no test yet")}
      ${spDial("u", "Upload", last?.up, plan.up, last ? `${lp("up")}% of plan` : "no test yet")}
    </div>
    <div class="sp-verdict">
      <div class="sp-when">${last ? `Latest Test · ${sptTime(last.t, true)} · ${esc(last.server || "")}${last.via ? ` · ${esc(last.via)}` : ""}` : esc(sptSrc())}<span class="sp-livetag"><i></i>Testing Now</span></div>
      <h2 class="sp-head">${esc(titleCase(verdict[0]))}</h2>
      <p class="sp-lede">${verdict[1]}</p>
      <dl class="sp-facts">
        <div><dt>Ping</dt><dd>${sptF1(last?.ping)}<small>ms</small></dd><span>jitter ${sptF1(last?.jitter)} ms</span></div>
        <div><dt>Under Load</dt><dd>${sptF1(last?.loaded)}<small>ms</small><b class="st-grade ${gc}" title="Responsiveness: how much ping rises while the line is full">${gr}</b></dd><span>${lastRise == null ? "not measured" : lastRise < 5 ? "no rise while busy" : `+${Math.round(lastRise)} ms while busy`}${sptBloat(last) ? `<b class="st-bloat">${sptBloat(last)}× idle: bufferbloat</b>` : ""}</span></div>
        <div><dt>Reliability</dt><dd>${relPct == null ? "—" : relPct}<small>${relPct == null ? "" : "%"}</small></dd><span>${c.length} of ${cur.length} completed</span></div>
        <div><dt>Plan Delivered</dt><dd>${pd == null ? "—" : pd}<small>${pd == null ? "" : "%"}</small></dd><span>typical, of ${sptF1(plan.down)}/${sptF1(plan.up)} Mbps</span></div>
      </dl>
      <div class="sp-act"><button class="btn primary" type="button" data-act="st-run"${state.speed.running ? " disabled" : ""}>${ico("zap")}Run Test Now</button><span class="st-next" id="st-runline"></span></div>
    </div>
  </section>

  <div class="sp-bar"><h3>History</h3><span class="muted small">${esc(SPT_EVERY[s.every_min] || "Scheduled")} · ${esc(sptSrc())} · run from the computer RouterDash runs on</span>
    <div class="sp-segs">${provs.length > 1 ? `<div class="seg" role="group" aria-label="Test service">${["all", "ookla", "cloudflare"].map((p) => `<button type="button" data-act="st-prov" data-prov="${p}" aria-pressed="${SPT.prov === p}">${p === "all" ? "Both" : SPT_PROV[p]}</button>`).join("")}</div>` : ""}
    <div class="seg" role="group" aria-label="Period">${Object.keys(SPT_RANGES).map((r) => `<button type="button" data-act="st-range" data-range="${r}" aria-pressed="${SPT.range === r}">${{ "24h": "24 Hours", "7d": "7 Days", "30d": "30 Days" }[r]}</button>`).join("")}</div></div></div>

  <div class="card sp-main">
    <div class="sp-figs">
      ${fig("Typical", mD, mU, sptF1, `median of ${c.length} test${c.length === 1 ? "" : "s"}`)}
      ${fig("Bad hour", sptQ(D, 0.1), sptQ(U, 0.1), sptF1, "1 test in 10 was slower")}
      ${fig("Best", D.length ? Math.max(...D) : null, U.length ? Math.max(...U) : null)}
      ${fig("Reaches 80% of plan", meet(c, "down"), meet(c, "up"), pctF)}
      ${fig("Trend", trD, trU, trF, `vs the previous ${rw}`)}
      <div class="sp-fig"><span class="k">Consistency</span><span class="v sm">${steady(D)}</span><span class="n">Download · Upload ${steady(U)}</span></div>
    </div>
    <div class="legend st-legend"><span><i class="stk d"></i>Download</span><span><i class="stk u"></i>Upload</span><span><i class="dash"></i>Your Plan</span><span class="st-failkey">✕ Failed Test</span></div>
    <div class="chart st-chart" id="st-ch-speed"></div>
  </div>

  <div class="sp-two">
    ${card("sparkle", "What the tests say", `<ul class="sp-ins">${ins.map(([cls, i, h, t]) => `<li class="${cls}"><span class="ic">${insIco(i)}</span><div><b>${titleCase(h)}</b><span>${t}</span></div></li>`).join("")}</ul>`)}
    ${card("calendar", "When it's fast and slow", `<div id="st-ch-heat"></div>`)}
  </div>
  <div class="sp-two">
    ${card("radar", "Latency", `<div class="legend st-legend"><span><i class="stk l"></i>Ping Under Load</span><span><i class="stk i"></i>Idle Ping</span></div><div class="chart st-chart" id="st-ch-lat"></div>`)}
    ${card("globe", "Servers", srvRows ? `<div class="sp-srvwrap"><div class="sp-srvs">${srvRows}</div>
        <button class="sp-more up" type="button" aria-label="Scroll the server list up" hidden>${ico("chev")}</button><button class="sp-more dn" type="button" aria-label="Scroll the server list down" hidden>${ico("chev")}</button></div><p class="muted small st-note">Medians, last ${rw}. Automatic tests use your internet provider's own nearby server when there is one, otherwise the lowest ping; one that reads much lower than the rest points at that server, not your line.</p>`
      : `<p class="muted small">No tests in the last ${rw}.</p>`, "", "sp-srvcard")}
  </div>
  <div class="mt">${card("logs", "All results", table.length ? `<div class="tablewrap"><table class="st-res"><thead><tr><th>Time</th><th>Server</th><th class="num">Download</th><th class="num">Upload</th><th>Curve</th><th class="num">Ping</th><th class="num">Jitter</th><th class="num">Under Load</th><th class="num">Data</th></tr></thead><tbody>
    ${rows.map((x) => x.fail || x.skip ? `<tr class="${x.fail ? "failrow" : "skiprow"}"><td>${sptTime(x.t, true)}</td><td colspan="8">${x.fail ? "Failed" : "Skipped"}: ${esc(x.fail || x.skip)}</td></tr>`
      : `<tr><td>${sptTime(x.t, true)}${x.trigger === "manual" ? ` <span class="muted small">· manual</span>` : ""}</td><td><span class="st-src">${esc(x.server || "")}${x.via ? ` · ${esc(x.via)}` : ""}</span></td>
        <td class="num ${x.down < plan.down * 0.8 ? "below" : ""}">${sptF1(x.down)}</td><td class="num ${x.up < plan.up * 0.8 ? "below" : ""}">${sptF1(x.up)}</td>
        <td class="st-cv"${sptSpark(x) ? ` data-sttip="${esc(sptCurveTip(x))}"` : ""}>${sptSpark(x) || `<span class="muted">—</span>`}</td>
        <td class="num">${sptF1(x.ping)}</td><td class="num">${sptF1(x.jitter)}</td>${sptBloat(x) ? `<td class="num bloat" data-sttip="${esc(`Ping rose to ${sptBloat(x)}× idle while the line was full: bufferbloat. The router queues too much, so calls and games lag during big downloads.`)}">${sptF1(x.loaded)}<i class="st-blx"> (${sptBloat(x)}×)</i></td>` : `<td class="num">${sptF1(x.loaded)}</td>`}<td class="num">${x.mb != null ? `${Math.round(x.mb)} MB` : "—"}</td></tr>`).join("")}</tbody></table></div>
    ${pager(table.length, tPage, tPages, "st-page", ST_PAGE, "Result pages")}<p class="muted small st-note">Speeds below 80% of your plan are marked, and so is ping under load more than 10× idle (bufferbloat). Speeds count useful data only, so they read about 3–5% below the router's traffic graph, which also counts packet headers.</p>`
    : `<p class="muted small">No tests in this period yet. ${sptNextText()}.</p>`,
    table.length ? `<div class="row"><button class="btn small" type="button" data-act="st-csv">${ico("download")}Export CSV</button></div>` : "")}</div></div>`;

  $$("[data-w]", root).forEach((i) => { i.style.width = `${i.dataset.w}%`; });
  // the dials sweep up to the latest result
  $$(".sp-dial", root).forEach((f) => spDialSet(f, 0));
  requestAnimationFrame(() => requestAnimationFrame(() => { spDialSet($(".sp-dial.d", root), last?.down); spDialSet($(".sp-dial.u", root), last?.up); spLive(); }));
  sptRunLine();
  $$("[data-sttip]", root).forEach((el) => { el.addEventListener("mousemove", (e) => sptTip(e, el.dataset.sttip)); el.addEventListener("mouseleave", sptTipHide); });
  sptLine($("#st-ch-speed"), cur, [{ k: "down", c: "d", name: "Download", area: true }, { k: "up", c: "u", name: "Upload" }], { unit: "Mbps", plan: plan.down, h: 260 });
  sptLine($("#st-ch-lat"), cur, [{ k: "loaded", c: "l", name: "Under Load" }, { k: "ping", c: "i", name: "Idle" }], { unit: "ms", h: 230, floor: 20 });
  sptSrvScroll();
  sptHeat($("#st-ch-heat"), T);
}
function sptCsv() {
  const now = Date.now(), span = SPT_RANGES[SPT.range];
  const rows = sptRows().filter((x) => x.t > now - span && (SPT.prov === "all" || x.provider === SPT.prov));
  const q = (v) => (v == null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const csv = [["time", "status", "service", "server", "via", "download_mbps", "upload_mbps", "ping_ms", "jitter_ms", "loaded_ping_ms", "data_mb", "trigger", "note", "download_peak_mbps", "upload_peak_mbps", "connection"].join(","),
    ...rows.map((x) => [new Date(x.t).toISOString(), x.status, SPT_PROV[x.provider] || x.provider, x.server, x.via, x.down, x.up, x.ping, x.jitter, x.loaded, x.mb != null ? x.mb.toFixed(1) : "", x.trigger, x.error, x.down_peak, x.up_peak, x.method].map(q).join(","))].join("\n");
  const l = document.createElement("a"); l.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); l.download = `speedtests-${SPT.range}.csv`; l.click();
  setTimeout(() => URL.revokeObjectURL(l.href), 5000);
}

// ---- Settings card ----
function sptSlotsPerDay(s) {
  const hm = (v) => { const [h, m] = String(v).split(":").map(Number); return h * 60 + m; };
  const lo = hm(s.from), hi = hm(s.to), inside = (m) => (lo <= hi ? m >= lo && m <= hi : m >= lo || m <= hi);
  const c = s.every_min < 60 ? Array.from({ length: 24 * 60 / s.every_min }, (_, i) => (i * s.every_min + (s.minute % s.every_min)))
    : Array.from({ length: 24 }, (_, h) => h).filter((h) => (h - Math.floor(lo / 60)) % (s.every_min / 60) === 0).map((h) => h * 60 + s.minute);
  return c.filter(inside).length * (s.days.length / 7);
}
function sptForm() {
  const f = $("#st-form"); if (!f) return null;
  const v = (n) => f.querySelector(`[name="${n}"]`);
  return { every_min: +v("every_min").value, minute: +v("minute").value, from: v("from").value || "00:00", to: v("to").value || "23:59",
    days: $$("input[name='day']", f).filter((i) => i.checked).map((i) => +i.value),
    source: v("source").value, ookla_server: v("ookla_server").value, length: v("length").value, skip_busy: v("skip_busy").checked, busy_mbps: +v("busy_mbps").value,
    plan_down: +v("plan_down").value, plan_up: +v("plan_up").value, keep_days: +v("keep_days").value };
}
function sptEstimate() {
  const el = $("#st-est"), d = sptForm(); if (!el || !d) return;
  const okb = sptRows().filter((x) => !x.fail && !x.skip && x.bytes).slice(-48);
  const lenNow = SPT_LEN[state.speed?.settings?.length || "standard"][1], lenNew = SPT_LEN[d.length][1];
  const perMB = okb.length ? (sptMed(okb.map((x) => x.bytes)) / 1e6) * (lenNew / lenNow) : ((d.plan_down + d.plan_up) / 8) * lenNew * 0.9;
  const n = sptSlotsPerDay(d), gb = (n * perMB) / 1000;
  el.innerHTML = `At ${okb.length ? "today's speeds" : "your plan speed"} this uses about <b>${gb >= 10 ? Math.round(gb) : gb.toFixed(1)} GB a day</b> (${Math.round(n * 10) / 10} tests × ~${Math.round(perMB)} MB).`;
}
function renderDistSettings() {
  const el = $("#nd-settings"); if (!el) return;
  const c = nmDmCfg(), typ = (b) => c[b].ref === NM_DM[b].ref && c[b].n === NM_DM[b].n;
  const band = (b, name, note) => `<div class="k">${titleCase(name)}<small>${note}</small></div>
    <div class="f"><input type="number" name="${b}_ref" value="${c[b].ref}" min="-80" max="-10" step="1" aria-label="${name}: signal at 1 m"><span>dBm at 1 m</span>
      <input type="number" name="${b}_n" value="${c[b].n}" min="1.5" max="6" step="0.1" aria-label="${name}: fall-off"><span>fall-off</span>
      <span class="muted small">${typ(b) ? "typical values" : c[b].cal ? esc(c[b].cal) : "your values"}</span></div>`;
  const ex = [[-50], [-60], [-70]].map(([s]) => `${s} dBm ≈ ${nmFmtM(nmMeters(s, "g24", c))} m on 2.4 GHz, ${nmFmtM(nmMeters(s, "g5", c))} m on 5 GHz`).join(" · ");
  el.innerHTML = card("radar", "Network Map Distance", `<div class="sset" id="nd-form">
    <div class="k">${titleCase("Show distance")}<small>Places Wi-Fi devices on the Network Map by estimated metres from the TP-Link Router. Off places them by signal strength (dBm) as before.</small></div>
    <div class="f"><button class="switch${c.on ? " on" : ""}" role="switch" aria-checked="${c.on}" type="button" data-act="nd-enable" title="Turn distance ${c.on ? "off" : "on"}"><i></i></button>${c.on ? "On" : "Off"}</div>
    ${band("g24", "2.4 GHz", "Reaches farther and goes through walls better, so the same signal means a longer distance.")}
    ${band("g5", "5 GHz and MLO", "MLO devices on the BE400 use 2.4 + 5 GHz links together; RouterDash treats them as 5 GHz.")}
    <div class="k">${titleCase("Calibrate next to the router")}<small>Put a phone or laptop on Wi-Fi right beside the TP-Link Router (about 1 m), pick it here and measure. Sets "dBm at 1 m" for its band.</small></div>
    <div class="f"><select name="cal1_mac" class="nd-devs"><option value="">Reading devices…</option></select><button class="btn small" type="button" data-act="nd-cal1">${ico("radar")}Measure</button><span class="muted small nd-msg1"></span></div>
    <div class="k">${titleCase("Calibrate far away")}<small>Optional. Take the same device to a far room, enter roughly how far it is from the router and measure. Sets the fall-off for its band, which includes your walls.</small></div>
    <div class="f"><select name="cal2_mac" class="nd-devs"><option value="">Reading devices…</option></select><input type="number" name="cal2_m" value="8" min="2" max="40" step="0.5" aria-label="Distance from the router, metres"><span>m away</span><button class="btn small" type="button" data-act="nd-cal2">${ico("radar")}Measure</button><span class="muted small nd-msg2"></span></div>
    <div class="k">${titleCase("What this gives")}</div>
    <div class="f"><span class="muted small">${ex}</span></div>
    <div class="k"></div>
    <div class="f"><button class="btn primary" type="button" data-act="nd-save">${ico("check")}Save</button><button class="btn" type="button" data-act="nd-reset">Use typical values</button>
      <span class="muted small">Accuracy is roughly ±50%: walls, the device's antenna and how it's held all change the signal.</span></div>
  </div>`);
  ndFillDevs();
}
async function ndRead() { const j = await api("/api/live?clients=1&window=30"); return (j.clients || []).filter((c) => typeof c.signal === "number" && c.band && c.band !== "Wired"); }
async function ndFillDevs() {
  try { const list = (await ndRead()).sort((a, b) => b.signal - a.signal);
    $$("#nd-form .nd-devs").forEach((s) => { s.innerHTML = `<option value="">Pick a Wi-Fi device…</option>` + list.map((c) => `<option value="${esc(c.mac)}">${esc(c.name || c.mac)} · ${esc(nmNet(c.band).label)} · ${c.signal} dBm</option>`).join(""); });
  } catch { $$("#nd-form .nd-devs").forEach((s) => { s.innerHTML = `<option value="">Couldn't read devices</option>`; }); }
}
// five readings two seconds apart, median: one reading alone can be a few dB off
async function ndMeasure(mac, msg) {
  const v = []; let band = "";
  for (let i = 0; i < 5; i++) { msg.textContent = `Measuring… ${i + 1} of 5`;
    const c = (await ndRead()).find((x) => x.mac === mac); if (!c) throw new Error("That device isn't on Wi-Fi right now");
    v.push(c.signal); band = nmBandOf(nmNet(c.band).k); if (i < 4) await new Promise((r) => setTimeout(r, 2000)); }
  v.sort((a, b) => a - b); return { sig: v[2], band };
}
async function ndSaveCfg(c) { state.nmDist = (await api("/api/netmap/distance", c)).settings; renderDistSettings(); }
function renderSpeedSettings() {
  const el = $("#st-settings"); if (!el || !state.speed) return;
  const s = state.speed.settings, on = s.enabled;
  const presets = [30, 100, 150, 300, 500, 1000], isPreset = s.plan_down === s.plan_up && presets.includes(s.plan_down);
  const opt = (val, label, cur) => `<option value="${val}"${String(val) === String(cur) ? " selected" : ""}>${label}</option>`;
  const servers = SPT.servers || [];
  const pin = s.ookla_pin || {};
  const srvOpts = opt("auto", "Automatic · Your Provider's Server First", s.ookla_server) + opt("lowest", "Automatic · Lowest Ping Each Time", s.ookla_server)
    + servers.map((x) => opt(x.id, `${esc(x.sponsor)} · ${esc(x.name)} (${Math.round(x.km)} km)`, s.ookla_server)).join("")
    + (!["auto", "lowest"].includes(s.ookla_server) && !servers.some((x) => x.id === s.ookla_server)
      ? opt(s.ookla_server, pin.id === s.ookla_server ? `${esc(pin.sponsor)} · ${esc(pin.name)} (pinned)` : `Server ${esc(s.ookla_server)}`, s.ookla_server) : "");
  const cfOnlyNow = (s.source || "ookla") === "cloudflare";
  el.innerHTML = card("zap", "Speed Test", `<div class="sset" id="st-form">
    <div class="k">${titleCase("Automatic tests")}<small>Off removes the Speed Test page and puts Public IPv6 back on the Overview.</small></div>
    <div class="f"><button class="switch${on ? " on" : ""}" role="switch" aria-checked="${on}" type="button" data-act="st-enable" title="Turn automatic speed tests ${on ? "off" : "on"}"><i></i></button>${on ? "On" : "Off"}</div>
    <div class="k">${titleCase("Your plan speed")}<small>What you pay your ISP for. Used for "% of plan", the dashed line on the charts and the 80% mark.</small></div>
    <div class="f"><select name="plan_preset">${presets.map((p) => opt(p, p >= 1000 ? `${p / 1000} Gbps` : `${p} Mbps`, isPreset ? s.plan_down : "")).join("")}${opt("custom", "Custom…", isPreset ? "" : "custom")}</select>
      <span class="plan-custom"><input type="number" name="plan_down" value="${s.plan_down}" min="1" step="any" aria-label="Plan download, Mbps"><span>Mbps down</span><input type="number" name="plan_up" value="${s.plan_up}" min="1" step="any" aria-label="Plan upload, Mbps"><span>Mbps up</span></span></div>
    <div class="k">${titleCase("How often")}</div>
    <div class="f"><select name="every_min">${Object.entries(SPT_EVERY).map(([k, l]) => opt(k, l, s.every_min)).join("")}</select>
      <span>at minute</span><select name="minute">${[0, 15, 30, 45].map((m) => opt(m, `:${String(m).padStart(2, "0")}`, s.minute)).join("")}</select></div>
    <div class="k">${titleCase("When")}<small>Outside these hours and days no test runs.</small></div>
    <div class="f"><span>from</span><input type="time" name="from" value="${esc(s.from)}"><span>to</span><input type="time" name="to" value="${esc(s.to)}">
      <span class="st-days">${["M", "T", "W", "T", "F", "S", "S"].map((d, i) => `<label title="${["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][i]}"><input type="checkbox" name="day" value="${i}"${s.days.includes(i) ? " checked" : ""}><span>${d}</span></label>`).join("")}</span></div>
    <div class="k">${titleCase("Test with")}<small>Both are measured the same way. In turn, each test uses the other service, so you can compare them.</small></div>
    <div class="f"><select name="source">${[["ookla", "speedtest.net"], ["cloudflare", "Cloudflare"], ["alternate", "Both, in turn"]].map(([k, l]) => opt(k, l, s.source || "ookla")).join("")}</select></div>
    <div class="k">${titleCase("speedtest.net server")}<small class="st-srvnote">${cfOnlyNow ? "Not used: Cloudflare picks its nearest data centre." : "Your provider's own server keeps results from wobbling between servers. A pinned server is still used on days it isn't in the nearby list."}</small></div>
    <div class="f"><select name="ookla_server"${cfOnlyNow ? " disabled" : ""}>${srvOpts}</select></div>
    <div class="k">${titleCase("Test length")}<small>Longer tests are steadier but use more data.</small></div>
    <div class="f"><select name="length">${Object.entries(SPT_LEN).map(([k, [l, sec]]) => opt(k, `${l} · about ${sec} s each way`, s.length)).join("")}</select></div>
    <div class="k">${titleCase("Skip when busy")}<small>A test competes with whoever is using the line, and reads low.</small></div>
    <div class="f"><label class="checkline"><input type="checkbox" name="skip_busy"${s.skip_busy ? " checked" : ""}> Skip a test if the home is already moving more than</label><input type="number" name="busy_mbps" value="${s.busy_mbps}" min="1" step="any" aria-label="Busy threshold, Mbps"><span>Mbps; try again in 10 minutes</span></div>
    <div class="k">${titleCase("Keep results")}</div>
    <div class="f"><select name="keep_days">${[[30, "30 days"], [90, "90 days"], [365, "1 year"], [0, "Forever"]].map(([k, l]) => opt(k, l, s.keep_days)).join("")}</select></div>
    <div class="k">${titleCase("Clear results")}<small>Deletes saved tests, for example readings taken over a slow Wi-Fi link or before a change.</small></div>
    <div class="f"><select name="clear_scope" aria-label="Which results to clear">${[["all", "All results"], ["1", "Older than 1 day"], ["7", "Older than 7 days"], ["30", "Older than 30 days"]].map(([k, l]) => opt(k, l, "all")).join("")}</select>
      <button class="btn small danger" type="button" data-act="st-clear">${ico("trash")}Clear</button></div>
  </div>
  <div class="st-est"><span id="st-est"></span><span>Tests run from the computer or server RouterDash runs on. On Wi-Fi the result includes that Wi-Fi link; a wired server measures the line itself.</span></div>`,
  `<div class="row"><button class="btn small" type="button" data-act="st-run">${ico("zap")}Run a Test Now</button><button class="btn small primary" type="button" data-act="st-save">Save</button></div>`, "spt");
  const f = $("#st-form");
  f.addEventListener("input", (e) => {
    if (e.target.name === "source") {
      const cfOnly = e.target.value === "cloudflare";
      f.querySelector("[name='ookla_server']").disabled = cfOnly;
      f.querySelector(".st-srvnote").textContent = cfOnly ? "Not used: Cloudflare picks its nearest data centre." : "Your provider's own server keeps results from wobbling between servers. A pinned server is still used on days it isn't in the nearby list.";
    }
    if (e.target.name === "plan_preset" && e.target.value !== "custom") { f.querySelector("[name='plan_down']").value = e.target.value; f.querySelector("[name='plan_up']").value = e.target.value; }
    if (e.target.name === "plan_down" || e.target.name === "plan_up") {
      const d = +f.querySelector("[name='plan_down']").value, u = +f.querySelector("[name='plan_up']").value, sel = f.querySelector("[name='plan_preset']");
      sel.value = d === u && presets.includes(d) ? String(d) : "custom";
    }
    sptEstimate();
  });
  f.addEventListener("change", sptEstimate);
  sptEstimate();
  if (!SPT.servers) api("/api/speedtest/servers").then((r) => { SPT.servers = r.servers || []; renderSpeedSettings(); }).catch(() => { SPT.servers = []; });
}
async function loadSpeedSettings() { if (!state.speed) await loadSpeed(false); renderSpeedSettings(); }

document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act^='st-'], [data-act^='nd-']"); if (!b) return;
  switch (b.dataset.act) {
    case "st-open": showTab("speedtest"); break;
    case "st-range": SPT.range = b.dataset.range; SPT.page = 1; renderSpeedtest(); break;
    case "st-prov": SPT.prov = b.dataset.prov; SPT.page = 1; renderSpeedtest(); break;
    case "st-page": SPT.page = Number(b.dataset.p); renderSpeedtest(); $("#tab-speedtest .st-res")?.closest(".card")?.scrollIntoView({ block: "nearest" }); break;
    case "st-csv": sptCsv(); break;
    case "st-run": busy(b, async () => {
      const r = await api("/api/speedtest/run", {}); state.speed = { ...state.speed, ...r };
      toast("Speed test started"); sptRunLine(); sptWatch(); }); break;
    case "nd-enable": busy(b, async () => { const c = { ...nmDmCfg(), on: !nmDmCfg().on }; await ndSaveCfg(c); toast(c.on ? "Network Map shows distance" : "Network Map shows signal strength"); }); break;
    case "nd-reset": busy(b, async () => { await ndSaveCfg({ on: nmDmCfg().on, g24: { ...NM_DM.g24, cal: "" }, g5: { ...NM_DM.g5, cal: "" } }); toast("Typical values back in use"); }); break;
    case "nd-save": busy(b, async () => { const f = $("#nd-form"), c = JSON.parse(JSON.stringify(nmDmCfg())), num = (n) => Number(f.querySelector(`[name="${n}"]`).value);
      for (const b of ["g24", "g5"]) { const ref = num(`${b}_ref`), n = num(`${b}_n`);
        if (!(ref <= -10 && ref >= -80) || !(n >= 1.5 && n <= 6)) { toast("Signal at 1 m must be -80 to -10 dBm, fall-off 1.5 to 6", true); return; }
        if (ref !== c[b].ref || n !== c[b].n) c[b] = { ref, n, cal: "your values" }; }
      await ndSaveCfg(c); toast("Distance settings saved"); }); break;
    case "nd-cal1": case "nd-cal2": busy(b, async () => {
      const f = $("#nd-form"), two = b.dataset.act === "nd-cal2", mac = f.querySelector(`[name="${two ? "cal2_mac" : "cal1_mac"}"]`).value, msg = f.querySelector(two ? ".nd-msg2" : ".nd-msg1");
      if (!mac) { toast("Pick a Wi-Fi device first", true); return; }
      const c = JSON.parse(JSON.stringify(nmDmCfg())), { sig, band } = await ndMeasure(mac, msg), name = band === "g24" ? "2.4 GHz" : "5 GHz / MLO";
      if (!two) { c[band] = { ...c[band], ref: sig, cal: `calibrated ${new Date().toLocaleDateString()}` }; await ndSaveCfg(c); toast(`${name}: ${sig} dBm at 1 m`); return; }
      const m = Number(f.querySelector('[name="cal2_m"]').value), n = Math.round(((c[band].ref - sig) / (10 * Math.log10(m))) * 10) / 10;
      if (!(n >= 1.5 && n <= 6)) { msg.textContent = `Read ${sig} dBm, which doesn't fit ${m} m from the 1 m reading. Calibrate next to the router first.`; return; }
      c[band] = { ...c[band], n, cal: `calibrated ${new Date().toLocaleDateString()}` }; await ndSaveCfg(c); toast(`${name}: fall-off ${n}`); });
      break;
    case "st-enable": busy(b, async () => {
      const on = !state.speed.settings.enabled, r = await api("/api/speedtest/settings", { enabled: on });
      state.speed = { ...state.speed, ...r }; renderNav(); renderSpeedSettings(); toast(on ? "Speed tests on" : "Speed tests off - Public IPv6 is back on the Overview"); }); break;
    case "st-clear": {
      const scope = $("#st-form [name='clear_scope']").value, days = scope === "all" ? null : +scope;
      const what = days ? `speed test results older than ${days} day${days === 1 ? "" : "s"}` : "all saved speed test results";
      if (!(await confirmBox("Clear speed test results", `Delete ${what}? This can't be undone.`, "Clear", true))) break;
      busy(b, async () => { const r = await api("/api/speedtest/clear", { older_than_days: days }); await loadSpeed();
        toast(r.cleared ? `Cleared ${r.cleared} result${r.cleared === 1 ? "" : "s"}` : "Nothing to clear"); }); break; }
    case "st-save": busy(b, async () => {
      const r = await api("/api/speedtest/settings", sptForm()); state.speed = { ...state.speed, ...r }; renderSpeedSettings();
      toast(r.next_t ? `Saved · next test ${sptTime(r.next_t * 1000, true)}` : "Saved"); }); break;
  }
});
let sptResizeT = 0;
addEventListener("resize", () => { clearTimeout(sptResizeT); sptResizeT = setTimeout(() => { if (state.tab === "speedtest") renderSpeedtest(); }, 200); });
// new scheduled results: the page every minute while open, the Overview tile every 5 minutes
setInterval(() => { if (document.hidden || state.speed?.running) return;
  const age = Date.now() - SPT.loadT; if ((state.tab === "speedtest" && age > 60e3) || age > 300e3) loadSpeed(); }, 15000);

// ---- start --------------------------------------------------------------------------------------------
(function start() {
  try { fillIcons(); syncThemeButton(); } catch (e) { console.error(e); }
  let tab = "overview"; try { tab = localStorage.getItem("rd-tab") || "overview"; } catch (_) {}
  if (!TABS.some((t) => t.id === tab)) tab = "overview";
  $("#splash-steps").innerHTML = progressMarkup(null); applyMeters($("#splash-steps"));
  // start reading first, so nothing in the last-opened tab can stop the dashboard from loading
  loadCollect();
  loadAuthState();
  loadSpeed();
  loadNmDist();
  loadSummary(false, true).then(() => { applyLive(); setTimeout(() => { if (!state.security && !state.collect?.paused) loadSecurity(); }, 4000); });   // Security badge in the menu
  setInterval(() => { if (state.tab === "overview" && !document.hidden) loadMetrics(); }, 60000);   // the 24 h chart keeps up
  // the summary the server keeps reading in the background: picked up every minute on the read-only pages
  setInterval(() => { if (["overview", "tplink", "jio"].includes(state.tab) && !document.hidden && !state.loading && !state.collect?.paused) loadSummary(false); }, 60000);
  // the poll pace follows the page: 2 s on the Traffic page when set to 2 s, else 5 s
  pollLive(); live.timer = setInterval(() => { liveStreamSync(); if (Date.now() - (live.lastPoll || 0) >= liveEvery() * 1000 - 250) pollLive(); }, 500);
  try { showTab(tab); } catch (e) { console.error(e); try { showTab("overview"); } catch (_) { /* renderAll redraws it */ } }
  window.__rdStarted = true;   // theme.js stops watching for a failed start
})();

// ---- one custom tooltip for every title= in RouterDash: the browser's own tooltip never shows. On hover (or keyboard
// focus) an element's title moves to data-htip, so the native one can't appear, and this styled tip shows instead. ----
(() => {
  const tip = document.createElement("div"); tip.className = "tooltip htip"; tip.hidden = true; tip.setAttribute("role", "tooltip");
  document.body.append(tip);
  let cur = null, timer = 0;
  const grab = (el) => { if (el.hasAttribute("title")) { const t = el.getAttribute("title"); el.removeAttribute("title"); if (t) el.dataset.htip = t; } };
  const place = () => {
    if (!cur || !cur.isConnected) return hide();
    const r = cur.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, gap = 8;
    let x = r.left + r.width / 2 - w / 2, y = r.top - h - gap, below = false;
    if (y < 6) { y = r.bottom + gap; below = true; }
    x = Math.max(6, Math.min(x, innerWidth - w - 6));
    tip.style.left = `${Math.round(x)}px`; tip.style.top = `${Math.round(y)}px`;
    tip.classList.toggle("below", below);
    tip.style.setProperty("--ax", `${Math.round(Math.max(10, Math.min(w - 10, r.left + r.width / 2 - x)))}px`);
  };
  const show = (el) => {
    const t = el.dataset.htip; if (!t) return;
    cur = el; tip.textContent = t; tip.hidden = false; tip.classList.remove("in"); place();
    requestAnimationFrame(() => tip.classList.add("in"));
  };
  const hide = () => { clearTimeout(timer); cur = null; tip.hidden = true; tip.classList.remove("in"); };
  const find = (t) => t?.closest?.("[title], [data-htip]");
  const enter = (e, delay) => {
    const el = find(e.target); if (!el) return;
    // the element's whole chain gives up its title, so no ancestor's native tooltip can appear either
    for (let a = e.target; a && a !== document.body; a = a.parentElement) if (a.hasAttribute?.("title")) grab(a);
    if (el === cur) return;
    clearTimeout(timer); timer = setTimeout(() => show(el), delay);
  };
  document.addEventListener("pointerover", (e) => enter(e, 250));
  document.addEventListener("pointerout", (e) => { const el = find(e.target); if (el && !el.contains(e.relatedTarget)) hide(); });
  document.addEventListener("focusin", (e) => { if (e.target.matches?.(":focus-visible")) enter(e, 0); });
  document.addEventListener("focusout", hide);
  document.addEventListener("pointerdown", hide, true);
  addEventListener("scroll", () => cur && place(), true);
  addEventListener("resize", hide);
  // a title that changes while its tip is open (live counts) shows straight away
  new MutationObserver((ms) => { for (const m of ms) if (m.target === cur) { grab(cur); if (cur.dataset.htip !== tip.textContent) { tip.textContent = cur.dataset.htip; place(); } } })
    .observe(document.body, { attributes: true, attributeFilter: ["title"], subtree: true });
})();


// ---- phones: wide tables become stacked rows ----
const STK_TITLE = { aglog: 1 };            // Query Log: the domain is the row's name, not the time
function stkTables() {
  const phone = innerWidth <= 640;
  for (const w of document.querySelectorAll(".tablewrap, .au-tbl")) {
    const t = w.querySelector(":scope > table");
    if (!t || !t.tBodies[0]) continue;
    if (!phone) { w.classList.remove("tstk"); continue; }
    if (!w.offsetParent) continue;
    const heads = [...t.querySelectorAll(":scope > thead > tr:last-child > th")].map((th) => th.textContent.trim());
    if (heads.filter(Boolean).length < 2) continue;
    if (!w.classList.contains("tstk")) { if (t.scrollWidth <= w.clientWidth + 4) continue; w.classList.add("tstk"); }
    const key = [...t.classList].find((c) => c in STK_TITLE);
    const tc = key ? STK_TITLE[key] : heads.findIndex(Boolean);
    for (const tr of t.tBodies[0].rows) {
      let i = 0;
      for (const td of tr.cells) {
        const kind = td.colSpan > 1 || tr.cells.length === 1 ? "f" : i === tc ? "t" : heads[i] ? "l" : "a";
        if (td.dataset.stk !== kind) td.dataset.stk = kind;
        if (kind === "l" && td.dataset.l !== heads[i]) td.dataset.l = heads[i];
        i += td.colSpan || 1;
      }
    }
  }
}
{
  let queued = false;
  const run = () => { queued = false; stkTables(); };
  new MutationObserver(() => { if (!queued) { queued = true; queueMicrotask(run); } }).observe(document.body, { childList: true, subtree: true });
  addEventListener("resize", () => stkTables());
}

// Additional Settings: typing keeps the edit and refreshes the cell's check and the Save button, without losing focus
document.addEventListener("input", (e) => {
  const k = e.target.dataset?.wx; if (!k) return;
  state.wxEdit = state.wxEdit || {}; state.wxEdit[k] = e.target.value.trim();
  const f = WX.find((x) => x.k === k), cell = e.target.closest(".wx-cell");
  const tmp = document.createElement("div"); tmp.innerHTML = wxCell(f);
  const nc = tmp.firstElementChild;
  cell.className = nc.className;
  e.target.closest(".wx-num").className = nc.querySelector(".wx-num").className;
  cell.querySelector(".wx-foot").replaceWith(nc.querySelector(".wx-foot"));
  const act = $("#tp-extra .wx-act"); if (act) { tmp.innerHTML = wxActions(); const na = tmp.firstElementChild; act.replaceWith(na); fillIcons?.(na); }
});
// a "?" pop-over closes when you click anywhere else
document.addEventListener("click", (e) => {
  if (state.wxHelp && !e.target.closest(".wx-q, .wx-pop")) { state.wxHelp = null; drawWx(); }
  if (state.vfHelp && !e.target.closest(".wx-q, .wx-pop")) { state.vfHelp = false; drawVf(); }
});
