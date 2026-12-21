// Dashboard voor Catikiguy's bot. Alle data gaat via de Edge Function dashboard-api.
const SUPABASE_URL = "https://amkbqqdzitbonqpltnju.supabase.co";
const PUBLISHABLE_KEY = "sb_publishable_OWiBLgDBMtRFR9Zn8Y_yng_qcwRw1Rs"; // openbaar, mag in de website
const API = SUPABASE_URL + "/functions/v1/dashboard-api";
const sb = supabase.createClient(SUPABASE_URL, PUBLISHABLE_KEY);

const app = document.getElementById("app");
// /dashboard/admin/ is de admin-pagina; /dashboard/ is het normale dashboard
const IS_ADMIN_PAGE = /\/dashboard\/admin\/?$/.test(location.pathname);
const DASH_URL = location.pathname.replace(/admin\/?$/, "");
const state = { overview: null, guild: null, data: null, tab: "applications", editing: null };

// ---------- hulpjes ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const $ = (sel, root = document) => root.querySelector(sel);
function showModal(msg) {
  const m = document.createElement("div");
  m.className = "modal-bg";
  m.innerHTML = `<div class="modal"><p>${esc(msg)}</p><button class="btn primary">OK</button></div>`;
  document.body.appendChild(m);
  $("button", m).onclick = () => m.remove();
  $("button", m).focus();
}
function toast(msg) {
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3000);
}
const fmtDate = (d) => d ? new Date(d).toLocaleString() : "—";
const guildIcon = (g) => g.icon
  ? `<img alt="" src="https://cdn.discordapp.com/icons/${esc(g.guild_id)}/${esc(g.icon)}.png?size=64">`
  : esc((g.name ?? "?").slice(0, 1));
const userAvatar = (u) => u?.avatar
  ? `<img alt="" src="https://cdn.discordapp.com/avatars/${esc(u.discord_id)}/${esc(u.avatar)}.png?size=64">`
  : esc((u?.global_name ?? u?.username ?? "?").slice(0, 1));

async function call(action, body = {}, discordToken) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) throw Object.assign(new Error("Not logged in."), { status: 401 });
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}`, apikey: PUBLISHABLE_KEY };
  if (discordToken) headers["x-discord-token"] = discordToken;
  const r = await fetch(API, { method: "POST", headers, body: JSON.stringify({ action, ...body }) });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(out.error || "Something went wrong."), { status: r.status });
  return out;
}

// ---------- inloggen ----------
function showLogin(msg) {
  $("#who").textContent = "";
  $("#logout").hidden = true;
  app.innerHTML = `<div class="center"><div>
    <h1>Dashboard</h1>
    <p class="muted">Log in with Discord to manage servers where you have <b>Manage Server</b>.</p>
    ${msg ? `<p class="muted">${esc(msg)}</p>` : ""}
    <button class="btn primary" id="login">Login with Discord</button>
  </div></div>`;
  $("#login").onclick = () => sb.auth.signInWithOAuth({
    provider: "discord",
    options: { scopes: "identify guilds", redirectTo: location.origin + location.pathname },
  });
}

$("#logout").onclick = async () => { await sb.auth.signOut(); state.overview = null; showLogin(); };

async function start() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return showLogin();
  try {
    // Direct na het inloggen heeft Supabase het Discord-token; daarmee controleren we de servers
    state.overview = session.provider_token
      ? await call("login", {}, session.provider_token)
      : await call("overview");
  } catch (e) {
    if (e.status === 401) { await sb.auth.signOut(); return showLogin(e.message); }
    app.innerHTML = `<div class="center"><p>${esc(e.message)}</p></div>`;
    return;
  }
  const me = state.overview.me;
  $("#who").textContent = me ? (me.global_name || me.username) : "";
  $("#logout").hidden = false;
  route();
}

window.addEventListener("hashchange", route);
function route() {
  if (!state.overview) return;
  const h = location.hash.slice(1);
  if (IS_ADMIN_PAGE) {
    if (state.overview.isAdmin) return renderAdmin();
    // Geen eigenaar: terug naar het normale dashboard met een melding
    try { sessionStorage.setItem("adminDenied", "1"); } catch { /* geen opslag */ }
    return location.replace(DASH_URL);
  }
  try {
    if (sessionStorage.getItem("adminDenied")) { sessionStorage.removeItem("adminDenied"); showModal("Only the owner can access this."); }
  } catch { /* geen opslag */ }
  if (h.startsWith("g/")) return openGuild(h.slice(2));
  renderGuilds();
}

// ---------- serverlijst ----------
function renderGuilds() {
  const o = state.overview;
  app.innerHTML = `
    <div class="row" style="margin-top:24px"><h2 style="margin:0">Your servers</h2></div>
    <p class="muted">Servers where you have Manage Server and the bot is in.</p>
    <div class="list">${o.guilds.length ? o.guilds.map((g) => `
      <a class="item" href="#g/${esc(g.guild_id)}" style="color:inherit;text-decoration:none">
        <div class="av">${guildIcon(g)}</div>
        <div><b>${esc(g.name)}</b><div class="muted">${g.member_count ? esc(g.member_count) + " members" : ""}</div></div>
      </a>`).join("") : `<div class="card"><p>No servers found. You need <b>Manage Server</b> in a server where the bot is.</p></div>`}
    </div>`;
}

// ---------- één server ----------
async function openGuild(id) {
  app.innerHTML = `<div class="center"><p class="muted">Loading server…</p></div>`;
  try {
    state.guild = id;
    state.data = await call("guild", { guild: id });
    state.editing = null;
    renderGuild();
  } catch (e) {
    app.innerHTML = `<div class="center"><div><p>${esc(e.message)}</p><a class="btn" href="#">Back</a></div></div>`;
  }
}

const chOpts = (sel, empty = "— none —") => `<option value="">${empty}</option>` +
  state.data.channels.map((c) => `<option value="${esc(c.id)}" ${c.id === sel ? "selected" : ""}># ${esc(c.name)}</option>`).join("");
const roleOpts = (sel, empty = "— none —", safeOnly = true) => `<option value="">${empty}</option>` +
  state.data.roles.filter((r) => !safeOnly || !r.staff).map((r) => `<option value="${esc(r.id)}" ${r.id === sel ? "selected" : ""}>@${esc(r.name)}</option>`).join("");
const roleName = (id) => state.data.roles.find((r) => r.id === id)?.name ?? id;

// Functies die de eigenaar per server uit kan zetten (admin-dashboard)
const FEATURE_LABELS = {
  giveaways: "🎉 Giveaways", tickets: "🎫 Tickets", moderation: "🔨 Ban, mute & lock", sponsors: "💰 Sponsors",
  spawners: "🏷️ Spawner prices", rolebuttons: "🔘 Role buttons", welcome: "👋 Welcome", softban: "🧹 Soft ban",
  levels: "🆙 Levels", autorole: "🎭 Auto roles", applications: "📝 Applications", staff: "📈 Promote & demote", boosters: "🚀 Booster perks", automod: "🛡️ Auto moderation", vouches: "⭐ Vouches",
};
const off = (f) => (state.data?.disabled ?? []).includes(f);
const TAB_FEATURE = { applications: "applications", submissions: "applications", giveaways: "giveaways", tickets: "tickets", spawners: "spawners", sponsors: "sponsors" };

function renderGuild() {
  const g = state.data.guild ?? { name: "Server" };
  const tabs = [["applications", "📝 Applications"], ["submissions", "📨 Answers"], ["giveaways", "🎉 Giveaways"], ["tickets", "🎫 Tickets"],
    ["spawners", "🏷️ Spawners"], ["sponsors", "💰 Sponsors"], ["moderation", "🛡️ Moderation"], ["settings", "⚙️ Settings"]]
    .filter(([k]) => !(TAB_FEATURE[k] && off(TAB_FEATURE[k])) && !(k === "settings" && off("welcome") && off("levels") && off("autorole")));
  if (!tabs.some(([k]) => k === state.tab)) { state.tab = tabs[0][0]; state.editing = null; }
  app.innerHTML = `
    <div class="row" style="margin-top:24px"><a class="btn small" href="#">←</a>
      <div class="av">${guildIcon({ ...g, guild_id: state.guild })}</div><h2 style="margin:0">${esc(g.name)}</h2></div>
    <div class="tabs">
      ${tabs.map(([k, l]) =>
        `<button data-tab="${k}" class="${state.tab === k ? "on" : ""}">${l}</button>`).join("")}
    </div>
    <div id="tab"></div>`;
  app.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => { state.tab = b.dataset.tab; state.editing = null; renderGuild(); });
  if (state.tab === "applications") (state.editing ? renderEditor() : renderApps());
  if (state.tab === "submissions") renderSubmissions();
  if (state.tab === "settings") renderSettings();
  if (state.tab === "giveaways") renderGiveaways();
  if (state.tab === "tickets") renderTickets();
  if (state.tab === "spawners") renderSpawners();
  if (state.tab === "sponsors") renderSponsors();
  if (state.tab === "moderation") renderModeration();
}

const who = (id) => esc(state.data.names?.[id] ?? id);
const chName = (id) => id ? "#" + esc(state.data.channels.find((c) => c.id === id)?.name ?? "?") : "—";
const fmtAmount = (n) => {
  n = Number(n);
  for (const [v, s] of [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]]) if (n >= v) return `${Math.round((n / v) * 100) / 100}${s}`;
  return String(n);
};
async function saveAndReload(btn, action, body, msg = "Saved ✅") {
  btn.disabled = true;
  try {
    await call(action, { guild: state.guild, ...body });
    state.data = await call("guild", { guild: state.guild });
    toast(msg);
    renderGuild();
  } catch (e) { toast(e.message); btn.disabled = false; }
}

// ---------- giveaways (overzicht) ----------
const MODE = { normal: "Normal", sos: "Split or Steal", rps: "Rock Paper Scissors", gtn: "Guess the number" };
const REPEAT = { geen: "", dagelijks: "daily", wekelijks: "weekly" };
function renderGiveaways() {
  const { active, ended } = state.data.giveaways;
  const rows = (list, done) => list.map((g) => `<tr>
    <td>#${esc(g.number)}</td><td><b>${esc(g.prize)}</b></td><td>${esc(MODE[g.mode] ?? g.mode)}${REPEAT[g.repeat] ? ` · 🔁 ${REPEAT[g.repeat]}` : ""}</td>
    <td>${chName(g.channel_id)}</td>
    <td>${done ? (g.winners?.length ? g.winners.map(who).join(", ") : "—")
      : g.status === "gepland" ? `starts ${fmtDate(g.starts_at)}` : `ends ${fmtDate(g.ends_at)}`}</td></tr>`).join("");
  $("#tab").innerHTML = `
    <p class="muted">Start, end and reroll giveaways in Discord with <code>/gw</code>.</p>
    <h3>Running and scheduled</h3>
    <div class="card" style="overflow:auto">${active.length ? `<table><tr><th>#</th><th>Prize</th><th>Mode</th><th>Channel</th><th>When</th></tr>${rows(active)}</table>` : "<p>No giveaways running.</p>"}</div>
    <h3 style="margin-top:20px">Recently ended</h3>
    <div class="card" style="overflow:auto">${ended.length ? `<table><tr><th>#</th><th>Prize</th><th>Mode</th><th>Channel</th><th>Winners</th></tr>${rows(ended, true)}</table>` : "<p>None yet.</p>"}</div>`;
}

// ---------- tickets ----------
function renderTickets() {
  const t = structuredClone(state.data.tickets);
  const catOpts = `<option value="">— none (top of the server) —</option>` + state.data.categories.map((c) =>
    `<option value="${esc(c.id)}" ${c.id === t.ticket_category_id ? "selected" : ""}>📁 ${esc(c.name)}</option>`).join("");
  $("#tab").innerHTML = `
    <div class="card">
      <h3>Settings</h3>
      <label class="f">Category for new tickets</label><select id="tcat">${catOpts}</select>
      <label class="f">Log channel</label><select id="tlog">${chOpts(t.log_channel_id, "— off —")}</select>
      <label class="f">Staff roles (see all tickets)</label><div id="tstaff"></div>
      <div class="row"><select id="tsr" style="width:auto">${roleOpts("", "— role —", false)}</select><button class="btn small" id="tsa">+ Add</button></div>
    </div>
    <div class="card" style="margin-top:14px">
      <h3>Ticket types <span class="muted" style="font-weight:400">(one button each on the panel)</span></h3>
      <div id="ttypes"></div>
      <button class="btn small" id="tta">+ Add type</button>
      <p class="muted">No types = one general "Create ticket" button. Post the panel in Discord with <code>/ticket setup</code>; it updates itself.</p>
    </div>
    <button class="btn primary" id="tsave" style="margin-top:14px">Save tickets</button>`;
  const draw = () => {
    $("#tstaff").innerHTML = t.staff_role_ids.length ? t.staff_role_ids.map((r, n) =>
      `<div class="row" style="margin:4px 0">@${esc(roleName(r))} <button class="btn small danger" data-s="${n}">✕</button></div>`).join("") : `<p class="muted">None (only admins).</p>`;
    $("#ttypes").innerHTML = t.types.map((x, n) => `
      <div class="q" style="grid-template-columns:70px 1fr 2fr auto" data-n="${n}">
        <input type="text" class="te" maxlength="60" value="${esc(x.emoji)}" placeholder="emoji">
        <input type="text" class="tn" maxlength="40" value="${esc(x.name)}" placeholder="Name, e.g. Support">
        <input type="text" class="td" maxlength="200" value="${esc(x.description)}" placeholder="Shown at the top of the ticket">
        <button class="btn small danger rm">✕</button>
      </div>`).join("") || `<p class="muted">No types.</p>`;
    $("#tab").querySelectorAll("[data-s]").forEach((b) => b.onclick = () => { t.staff_role_ids.splice(Number(b.dataset.s), 1); draw(); });
    $("#ttypes").querySelectorAll(".q").forEach((row) => {
      const x = t.types[Number(row.dataset.n)];
      $(".te", row).oninput = (e) => x.emoji = e.target.value;
      $(".tn", row).oninput = (e) => x.name = e.target.value;
      $(".td", row).oninput = (e) => x.description = e.target.value;
      $(".rm", row).onclick = () => { t.types.splice(Number(row.dataset.n), 1); draw(); };
    });
  };
  draw();
  $("#tsa").onclick = () => { const r = $("#tsr").value; if (r && !t.staff_role_ids.includes(r)) t.staff_role_ids.push(r); draw(); };
  $("#tta").onclick = () => { if (t.types.length >= 25) return toast("Max 25 types."); t.types.push({ name: "", emoji: "", description: "" }); draw(); };
  $("#tsave").onclick = (ev) => {
    if (t.types.some((x) => !String(x.name).trim())) return toast("Every type needs a name.");
    saveAndReload(ev.target, "saveTickets", { tickets: { ...t, log_channel_id: $("#tlog").value || null, ticket_category_id: $("#tcat").value || null } });
  };
}

// ---------- spawner prices ----------
function renderSpawners() {
  const list = state.data.spawners.map((x) => ({ ...x, buy: x.buy ? fmtAmount(x.buy) : "", sell: x.sell ? fmtAmount(x.sell) : "" }));
  $("#tab").innerHTML = `
    <div class="card">
      <div class="row"><label class="f" style="margin:0">Icon before "Spawner prices"</label>
        <input type="text" id="spe" maxlength="80" value="${esc(state.data.spawnerEmoji ?? "")}" placeholder="🏷️" style="width:120px"></div>
      <p class="muted">Prices like <code>5m</code>, <code>500k</code> or <code>1.5b</code>. Leave buy or sell empty if you only do one.</p>
      <div class="q" style="grid-template-columns:70px 2fr 1fr 1fr auto;background:none;border:0;padding:0 8px">
        <b class="muted">Emoji</b><b class="muted">Spawner</b><b class="muted">Buy</b><b class="muted">Sell</b><span></span></div>
      <div id="sps"></div>
      <button class="btn small" id="spa">+ Add spawner</button>
    </div>
    <p class="muted">Post the list in Discord with <code>/spawner prices post</code>; it updates itself when you save here.</p>
    <button class="btn primary" id="spsave">Save prices</button>`;
  const draw = () => {
    $("#sps").innerHTML = list.map((x, n) => `
      <div class="q" style="grid-template-columns:70px 2fr 1fr 1fr auto" data-n="${n}">
        <input type="text" class="se" maxlength="60" value="${esc(x.emoji)}" placeholder="💀">
        <input type="text" class="sn" maxlength="60" value="${esc(x.name)}" placeholder="Skeleton">
        <input type="text" class="sb" maxlength="20" value="${esc(x.buy)}" placeholder="5m">
        <input type="text" class="ss" maxlength="20" value="${esc(x.sell)}" placeholder="4m">
        <button class="btn small danger rm">✕</button>
      </div>`).join("") || `<p class="muted">No spawners yet.</p>`;
    $("#sps").querySelectorAll(".q").forEach((row) => {
      const x = list[Number(row.dataset.n)];
      $(".se", row).oninput = (e) => x.emoji = e.target.value;
      $(".sn", row).oninput = (e) => x.name = e.target.value;
      $(".sb", row).oninput = (e) => x.buy = e.target.value;
      $(".ss", row).oninput = (e) => x.sell = e.target.value;
      $(".rm", row).onclick = () => { list.splice(Number(row.dataset.n), 1); draw(); };
    });
  };
  draw();
  $("#spa").onclick = () => { if (list.length >= 40) return toast("Max 40 spawners."); list.push({ name: "", buy: "", sell: "", emoji: "" }); draw(); };
  $("#spsave").onclick = (ev) => saveAndReload(ev.target, "saveSpawners", { spawners: list, spawnerEmoji: $("#spe").value });
}

// ---------- sponsors (overzicht) ----------
function renderSponsors() {
  const list = state.data.sponsors;
  const total = list.reduce((t, r) => t + Number(r.value), 0);
  const medal = ["🥇", "🥈", "🥉"];
  $("#tab").innerHTML = `
    <p class="muted">Add or change amounts in Discord with <code>/sponsor add</code>, <code>remove</code> or <code>set</code>. The bot gives the roles.</p>
    <div class="card" style="overflow:auto">${list.length ? `<table><tr><th></th><th>Sponsor</th><th>Total</th><th>Giveaways</th></tr>
      ${list.map((r, n) => `<tr><td>${medal[n] ?? n + 1}</td><td>${who(r.user_id)}</td><td><b>${fmtAmount(r.value)}</b></td><td>${esc(r.count)}</td></tr>`).join("")}
      </table><p class="muted">Total of the top ${list.length}: <b>${fmtAmount(total)}</b></p>` : "<p>No sponsors yet.</p>"}</div>`;
}

// ---------- moderatie ----------
const ACTIONS = [["giveaway", "Giveaways"], ["ticket", "Ticket setup"], ["sponsor", "Sponsors"], ["spawner", "Spawner prices"],
  ["application", "Applications"], ["staff", "Promote & demote"], ["lock", "Lock & unlock"], ["ban", "Ban & unban"], ["mute", "Mute & unmute"], ["bypass", "Talk during lock"]];
function renderModeration() {
  const s = state.data.settings;
  const mr = structuredClone(state.data.modRoles);
  $("#tab").innerHTML = `
    <div class="card" ${off("softban") ? "hidden" : ""}>
      <h3>🧹 Soft ban channel</h3>
      <p class="muted">Anyone who posts here is banned and unbanned at once; their messages of the last 7 days are deleted. Admins, mods and staff are skipped.</p>
      <label class="f">Trap channel</label><select id="sbc">${chOpts(s.softban_channel_id, "— off —")}</select>
      <label class="f">Log channel (empty = ticket log)</label><select id="sbl">${chOpts(s.softban_log_channel_id, "— ticket log —")}</select>
    </div>
    <div class="card" style="${off("softban") ? "" : "margin-top:14px"}">
      <h3>Mod roles</h3>
      <p class="muted">Roles that may use a command without the Discord permission. Admins and Manage Server can always.</p>
      <div id="mrs"></div>
      <div class="row"><select id="mra" style="width:auto">${ACTIONS.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select>
        <select id="mrr" style="width:auto">${roleOpts("", "— role —", false)}</select><button class="btn small" id="mradd">+ Add</button></div>
    </div>
    <button class="btn primary" id="msave" style="margin-top:14px">Save moderation</button>`;
  const draw = () => {
    $("#mrs").innerHTML = ACTIONS.map(([v, l]) => {
      const rs = mr.filter((x) => x.action === v);
      return `<div class="row" style="margin:6px 0"><b style="min-width:150px">${l}</b>${rs.length ? rs.map((x) =>
        `<span class="pill">@${esc(roleName(x.role_id))} <a href="#" data-rm="${v}:${esc(x.role_id)}">✕</a></span>`).join(" ") : `<span class="muted">—</span>`}</div>`;
    }).join("");
    $("#mrs").querySelectorAll("[data-rm]").forEach((a) => a.onclick = (e) => {
      e.preventDefault();
      const [act, role] = a.dataset.rm.split(":");
      const i = mr.findIndex((x) => x.action === act && x.role_id === role);
      if (i >= 0) mr.splice(i, 1);
      draw();
    });
  };
  draw();
  $("#mradd").onclick = () => {
    const action = $("#mra").value, role_id = $("#mrr").value;
    if (!role_id) return toast("Choose a role.");
    if (!mr.some((x) => x.action === action && x.role_id === role_id)) mr.push({ action, role_id });
    draw();
  };
  $("#msave").onclick = (ev) => saveAndReload(ev.target, "saveModeration", {
    moderation: { softban_channel_id: $("#sbc").value || null, softban_log_channel_id: $("#sbl").value || null, modRoles: mr },
  }, "Saved ✅ (the bot picks it up within a minute)");
}

// ---------- sollicitaties ----------
function renderApps() {
  const apps = state.data.applications;
  $("#tab").innerHTML = `
    <div class="row"><span class="muted">Create applications here. Post the Apply buttons in Discord with <code>/apply panel</code>.</span>
      <span class="spacer"></span><button class="btn primary" id="new">+ New application</button></div>
    <div class="list">${apps.length ? apps.map((a) => `
      <div class="item" data-id="${a.id}">
        <div style="flex:1"><b>${esc(a.name)}</b> <span class="pill ${a.enabled ? "ok" : "bad"}">${a.enabled ? "open" : "closed"}</span>
          <div class="muted">${a.questions.length} question(s) · review in ${a.review_channel_id ? "#" + esc(state.data.channels.find((c) => c.id === a.review_channel_id)?.name ?? "?") : "—"}
          ${appRoles(a).length ? " · gives " + appRoles(a).map((r) => "@" + esc(roleName(r))).join(", ") : ""}</div></div>
        <span class="muted">Edit →</span>
      </div>`).join("") : `<div class="card"><p>No applications yet.</p></div>`}</div>`;
  $("#new").onclick = () => { state.editing = { name: "", enabled: true, cooldown_hours: 24, questions: [{ question: "What is your IGN?", required: true }] }; renderGuild(); };
  $("#tab").querySelectorAll("[data-id]").forEach((el) => el.onclick = () => {
    const a = apps.find((x) => String(x.id) === el.dataset.id);
    state.editing = structuredClone(a);
    renderGuild();
  });
}

const appRoles = (a) => (a.accept_role_ids?.length ? a.accept_role_ids : a.accept_role_id ? [a.accept_role_id] : []);

function renderEditor() {
  const a = state.editing;
  a.accept_role_ids = [...appRoles(a)];
  $("#tab").innerHTML = `
    <div class="card">
      <div class="row"><h3 style="margin:0">${a.id ? "Edit" : "New"} application</h3><span class="spacer"></span>
        <button class="btn small" id="back">Cancel</button></div>
      <label class="f">Name</label><input type="text" id="name" maxlength="60" value="${esc(a.name)}" placeholder="Staff">
      <label class="f">Description (shown on the panel)</label><input type="text" id="desc" maxlength="300" value="${esc(a.description)}">
      <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(220px,1fr))">
        <div><label class="f">Review channel (staff see answers here)</label><select id="review">${chOpts(a.review_channel_id, "— choose —")}</select></div>
        <div><label class="f">Wait after deny (hours)</label><input type="number" id="cool" min="0" max="8760" value="${esc(a.cooldown_hours ?? 24)}"></div>
      </div>
      <label class="f">Roles when accepted</label><div id="aroles"></div>
      <div class="row"><select id="role" style="width:auto">${roleOpts("", "— role —", false)}</select><button class="btn small" id="addrole">+ Add role</button></div>
      <label class="check"><input type="checkbox" id="enabled" ${a.enabled !== false ? "checked" : ""}> Open (people can apply)</label>
      <label class="f">DM when accepted (empty = default)</label><input type="text" id="acc" maxlength="1000" value="${esc(a.accept_message)}">
      <label class="f">DM when denied (empty = default)</label><input type="text" id="den" maxlength="1000" value="${esc(a.deny_message)}">

      <h3 style="margin-top:22px">Questions <span class="muted" style="font-weight:400">(max 25 · 5 per form page)</span></h3>
      <div id="qs"></div>
      <button class="btn small" id="addq">+ Add question</button>

      <div class="row" style="margin-top:22px">
        <button class="btn primary" id="save">Save</button>
        ${a.id ? `<span class="spacer"></span><button class="btn danger" id="del">Delete application</button>` : ""}
      </div>
    </div>`;
  const drawQs = () => {
    $("#qs").innerHTML = a.questions.map((q, n) => `
      <div class="q" data-n="${n}">
        <input type="text" class="qt" maxlength="100" value="${esc(q.question)}" placeholder="Question ${n + 1}">
        <label class="check" title="Big text box"><input type="checkbox" class="ql" ${q.long_answer ? "checked" : ""}> long</label>
        <label class="check"><input type="checkbox" class="qr" ${q.required !== false ? "checked" : ""}> required</label>
        <div class="ctl"><button class="btn small up" ${n === 0 ? "disabled" : ""}>↑</button><button class="btn small down" ${n === a.questions.length - 1 ? "disabled" : ""}>↓</button><button class="btn small danger rm">✕</button></div>
      </div>`).join("") || `<p class="muted">No questions yet.</p>`;
    $("#qs").querySelectorAll(".q").forEach((row) => {
      const n = Number(row.dataset.n);
      $(".qt", row).oninput = (e) => a.questions[n].question = e.target.value;
      $(".ql", row).onchange = (e) => a.questions[n].long_answer = e.target.checked;
      $(".qr", row).onchange = (e) => a.questions[n].required = e.target.checked;
      $(".up", row).onclick = () => { [a.questions[n - 1], a.questions[n]] = [a.questions[n], a.questions[n - 1]]; drawQs(); };
      $(".down", row).onclick = () => { [a.questions[n + 1], a.questions[n]] = [a.questions[n], a.questions[n + 1]]; drawQs(); };
      $(".rm", row).onclick = () => { a.questions.splice(n, 1); drawQs(); };
    });
  };
  drawQs();
  const drawRoles = () => {
    $("#aroles").innerHTML = a.accept_role_ids.length ? a.accept_role_ids.map((r, n) =>
      `<span class="pill">@${esc(roleName(r))} <a href="#" data-rr="${n}">✕</a></span>`).join(" ") : `<p class="muted" style="margin:4px 0">No roles.</p>`;
    $("#aroles").querySelectorAll("[data-rr]").forEach((x) => x.onclick = (e) => { e.preventDefault(); a.accept_role_ids.splice(Number(x.dataset.rr), 1); drawRoles(); });
  };
  drawRoles();
  $("#addrole").onclick = () => {
    const r = $("#role").value;
    if (!r) return toast("Choose a role.");
    if (a.accept_role_ids.length >= 10) return toast("Max 10 roles.");
    if (!a.accept_role_ids.includes(r)) a.accept_role_ids.push(r);
    drawRoles();
  };
  $("#addq").onclick = () => {
    if (a.questions.length >= 25) return toast("Max 25 questions.");
    a.questions.push({ question: "", required: true, long_answer: false }); drawQs();
    $("#qs").querySelectorAll(".qt")[a.questions.length - 1].focus();
  };
  $("#back").onclick = () => { state.editing = null; renderGuild(); };
  $("#save").onclick = async (ev) => {
    Object.assign(a, {
      name: $("#name").value.trim(), description: $("#desc").value, review_channel_id: $("#review").value || null,
      accept_role_id: null, cooldown_hours: Number($("#cool").value || 0),
      enabled: $("#enabled").checked, accept_message: $("#acc").value, deny_message: $("#den").value,
    });
    if (!a.name) return toast("Give it a name.");
    if (!a.review_channel_id) return toast("Choose a review channel.");
    ev.target.disabled = true;
    try {
      await call("saveApplication", { guild: state.guild, application: a });
      toast("Saved ✅");
      state.data = await call("guild", { guild: state.guild });
      state.editing = null; renderGuild();
    } catch (e) { toast(e.message); ev.target.disabled = false; }
  };
  if (a.id) $("#del").onclick = async () => {
    if (!confirm(`Delete "${a.name}"? Old answers are kept.`)) return;
    try {
      await call("deleteApplication", { guild: state.guild, id: a.id });
      state.data = await call("guild", { guild: state.guild });
      state.editing = null; renderGuild(); toast("Deleted");
    } catch (e) { toast(e.message); }
  };
}

// ---------- ingestuurde antwoorden ----------
async function renderSubmissions(status = "") {
  $("#tab").innerHTML = `<div class="row">
      <select id="st" style="width:auto">${[["", "All"], ["pending", "Waiting"], ["accepted", "Accepted"], ["denied", "Denied"]]
        .map(([v, l]) => `<option value="${v}" ${v === status ? "selected" : ""}>${l}</option>`).join("")}</select>
      <span class="muted">Accept or deny in Discord with the buttons.</span></div><div id="subs"><p class="muted">Loading…</p></div>`;
  $("#st").onchange = (e) => renderSubmissions(e.target.value);
  try {
    const { submissions } = await call("submissions", { guild: state.guild, status });
    const pill = { pending: "wait", accepted: "ok", denied: "bad" };
    $("#subs").innerHTML = submissions.length ? submissions.map((s) => `
      <details class="card" style="margin:8px 0">
        <summary style="cursor:pointer"><b>${esc(s.application_name)}</b> · ${who(s.user_id)}
          <span class="pill ${pill[s.status]}">${esc(s.status)}</span> <span class="muted">${fmtDate(s.created_at)}</span></summary>
        <dl class="answers">${(s.answers || []).map((x) => `<dt>${esc(x.q)}</dt><dd>${esc(x.a || "(no answer)")}</dd>`).join("")}</dl>
        ${s.reason ? `<p class="muted">Reason: ${esc(s.reason)}</p>` : ""}
      </details>`).join("") : `<div class="card"><p>No answers yet.</p></div>`;
  } catch (e) { $("#subs").innerHTML = `<p>${esc(e.message)}</p>`; }
}

// ---------- instellingen ----------
function renderSettings() {
  const s = state.data.settings;
  const rewards = structuredClone(state.data.rewards);
  const autoRoles = structuredClone(state.data.autoRoles);
  $("#tab").innerHTML = `
    <div class="card" ${off("welcome") ? "hidden" : ""}>
      <h3>👋 Welcome</h3>
      <label class="f">Welcome channel</label><select id="wch">${chOpts(s.welcome_channel_id, "— off —")}</select>
      <label class="f">Message · use {user}, {username}, {server}, {count}</label>
      <textarea id="wtx" maxlength="1500" placeholder="Welcome {user} to **{server}**! You are member **#{count}**. 🎉">${esc(s.welcome_text)}</textarea>
    </div>
    <div class="card" style="margin-top:14px" ${off("levels") ? "hidden" : ""}>
      <h3>🆙 Levels</h3>
      <label class="check"><input type="checkbox" id="lon" ${s.levels_enabled !== false ? "checked" : ""}> Levels on</label>
      <label class="f">Level-up channel</label><select id="lch">${chOpts(s.level_channel_id, "— same channel as the message —")}</select>
      <label class="f">Level-up message · use {user}, {username}, {level}</label>
      <input type="text" id="ltx" maxlength="500" value="${esc(s.level_text)}" placeholder="🎉 {user} reached **level {level}**!">
      <label class="f">Level rewards</label><div id="rw"></div>
      <div class="row"><select id="rwr" style="width:auto">${roleOpts("", "— role —")}</select>
        <input type="number" id="rwl" min="1" max="1000" placeholder="level" style="width:100px"><button class="btn small" id="rwa">+ Add</button></div>
    </div>
    <div class="card" style="margin-top:14px" ${off("autorole") ? "hidden" : ""}>
      <h3>🎭 Auto roles</h3>
      <div id="ar"></div>
      <div class="row"><select id="arr" style="width:auto">${roleOpts("", "— role —")}</select>
        <label class="check"><input type="checkbox" id="arb"> for bots</label><button class="btn small" id="ara">+ Add</button></div>
    </div>
    <p class="muted">Roles with staff permissions (Admin, Ban, Manage Server…) are hidden for safety.</p>
    <button class="btn primary" id="saveS">Save settings</button>`;
  const draw = () => {
    $("#rw").innerHTML = rewards.length ? rewards.map((r, n) => `<div class="row" style="margin:4px 0">Level <b>${esc(r.level)}</b> → @${esc(roleName(r.role_id))}
      <button class="btn small danger" data-rw="${n}">✕</button></div>`).join("") : `<p class="muted">None.</p>`;
    $("#ar").innerHTML = autoRoles.length ? autoRoles.map((r, n) => `<div class="row" style="margin:4px 0">@${esc(roleName(r.role_id))} ${r.for_bots ? '<span class="pill">bots</span>' : ""}
      <button class="btn small danger" data-ar="${n}">✕</button></div>`).join("") : `<p class="muted">None.</p>`;
    $("#tab").querySelectorAll("[data-rw]").forEach((b) => b.onclick = () => { rewards.splice(Number(b.dataset.rw), 1); draw(); });
    $("#tab").querySelectorAll("[data-ar]").forEach((b) => b.onclick = () => { autoRoles.splice(Number(b.dataset.ar), 1); draw(); });
  };
  draw();
  $("#rwa").onclick = () => {
    const role_id = $("#rwr").value, level = Number($("#rwl").value);
    if (!role_id || !(level >= 1)) return toast("Choose a role and a level.");
    const i = rewards.findIndex((r) => r.role_id === role_id);
    if (i >= 0) rewards[i].level = level; else rewards.push({ role_id, level });
    rewards.sort((a, b) => a.level - b.level); draw();
  };
  $("#ara").onclick = () => {
    const role_id = $("#arr").value;
    if (!role_id) return toast("Choose a role.");
    if (autoRoles.length >= 10) return toast("Max 10 auto roles.");
    if (!autoRoles.some((r) => r.role_id === role_id)) autoRoles.push({ role_id, for_bots: $("#arb").checked });
    draw();
  };
  $("#saveS").onclick = async (ev) => {
    ev.target.disabled = true;
    try {
      await call("saveSettings", {
        guild: state.guild,
        settings: {
          welcome_channel_id: $("#wch").value || null, welcome_text: $("#wtx").value,
          levels_enabled: $("#lon").checked, level_channel_id: $("#lch").value || null, level_text: $("#ltx").value,
        },
        rewards, autoRoles,
      });
      state.data = await call("guild", { guild: state.guild });
      toast("Saved ✅ (the bot picks it up within a minute)");
    } catch (e) { toast(e.message); }
    ev.target.disabled = false;
  };
}

// ---------- admin ----------
async function renderAdmin() {
  app.innerHTML = `<div class="row" style="margin-top:24px"><a class="btn small" href="${esc(DASH_URL)}">← Dashboard</a><h2 style="margin:0">🛠️ Admin</h2></div><div id="adm"><p class="muted">Loading…</p></div>`;
  try {
    const a = await call("admin");
    const inBot = a.guilds.filter((g) => !g.left_at);
    $("#adm").innerHTML = `
      <div class="grid" style="margin:18px 0">
        <div class="card"><h3>${inBot.length}</h3><p>servers with the bot</p></div>
        <div class="card"><h3>${a.users.length}</h3><p>people logged in to the website</p></div>
      </div>
      <h3>Servers</h3>
      <div class="card" style="overflow:auto"><table><tr><th></th><th>Name</th><th>Members</th><th>Added</th><th>Status</th><th>Features</th></tr>
        ${a.guilds.map((g) => `<tr><td><div class="av" style="width:28px;height:28px">${guildIcon(g)}</div></td>
          <td><a href="${esc(DASH_URL)}#g/${esc(g.guild_id)}">${esc(g.name)}</a><div class="muted" style="font-size:12px">${esc(g.guild_id)}</div></td>
          <td>${esc(g.member_count ?? "—")}</td><td>${fmtDate(g.joined_at)}</td>
          <td>${g.left_at ? `<span class="pill bad">left ${fmtDate(g.left_at)}</span>` : `<span class="pill ok">in server</span>`}</td>
          <td>${g.left_at ? "—" : `<button class="btn small" data-feat="${esc(g.guild_id)}">${(a.disabled[g.guild_id]?.off ?? []).length ? `${a.disabled[g.guild_id].off.length} off` : "All on"}</button>`}</td></tr>
          <tr hidden data-featrow="${esc(g.guild_id)}"><td colspan="6"></td></tr>`).join("")}
      </table></div>
      <div class="row" style="margin-top:22px"><h3 style="margin:0">Website logins</h3><span class="spacer"></span>
        <input type="search" id="usearch" placeholder="Search name or ID…" style="width:240px"></div>
      <p class="muted" id="ucount"></p>
      <div class="card" style="overflow:auto"><table id="utable"><tr><th></th><th>User</th><th>First login</th><th>Last login</th><th>Logins</th></tr>
        ${a.users.map((u) => `<tr data-q="${esc([u.username, u.global_name, u.discord_id].join(" ").toLowerCase())}"><td><div class="av" style="width:28px;height:28px">${userAvatar(u)}</div></td>
          <td>${esc(u.global_name || u.username)}<div class="muted" style="font-size:12px">@${esc(u.username)} · ${esc(u.discord_id)}</div></td>
          <td>${fmtDate(u.first_login)}</td><td>${fmtDate(u.last_login)}</td><td>${esc(u.logins)}</td></tr>`).join("")}
      </table></div>`;
    const filter = () => {
      const q = $("#usearch").value.trim().toLowerCase();
      let shown = 0;
      $("#utable").querySelectorAll("tr[data-q]").forEach((tr) => {
        const hit = !q || tr.dataset.q.includes(q);
        tr.hidden = !hit;
        if (hit) shown++;
      });
      $("#ucount").textContent = q ? `${shown} of ${a.users.length} people` : `${a.users.length} people`;
    };
    // Functies per server aan/uit
    $("#adm").querySelectorAll("[data-feat]").forEach((b) => b.onclick = () => {
      const id = b.dataset.feat;
      const row = $(`[data-featrow="${id}"]`);
      if (!row.hidden) { row.hidden = true; return; }
      const offNow = new Set(a.disabled[id]?.off ?? []);
      row.hidden = false;
      row.firstElementChild.innerHTML = `<p class="muted" style="margin:0 0 8px">Turned-off features lose their commands in that server and are hidden on its dashboard.</p>
        <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:6px">${a.features.map((f) =>
          `<label class="check"><input type="checkbox" value="${esc(f)}" ${offNow.has(f) ? "" : "checked"}> ${esc(FEATURE_LABELS[f] ?? f)}</label>`).join("")}</div>
        <button class="btn primary small" style="margin-top:10px">Save</button>`;
      $("button", row).onclick = async (ev) => {
        ev.target.disabled = true;
        const disabled = [...row.querySelectorAll("input[type=checkbox]")].filter((c) => !c.checked).map((c) => c.value);
        try {
          await call("setFeatures", { guild: id, disabled });
          a.disabled[id] = { off: disabled, synced: false };
          b.textContent = disabled.length ? `${disabled.length} off` : "All on";
          row.hidden = true;
          toast("Saved ✅ Commands update within a minute.");
        } catch (e) { toast(e.message); ev.target.disabled = false; }
      };
    });
    $("#usearch").oninput = filter;
    filter();
  } catch (e) { $("#adm").innerHTML = `<p>${esc(e.message)}</p>`; }
}

start();
