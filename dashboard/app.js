// Dashboard voor Catikiguy's bot. Alle data gaat via de Edge Function dashboard-api.
const SUPABASE_URL = "https://amkbqqdzitbonqpltnju.supabase.co";
const PUBLISHABLE_KEY = "sb_publishable_OWiBLgDBMtRFR9Zn8Y_yng_qcwRw1Rs"; // openbaar, mag in de website
const API = SUPABASE_URL + "/functions/v1/dashboard-api";
const sb = supabase.createClient(SUPABASE_URL, PUBLISHABLE_KEY);

const app = document.getElementById("app");
const state = { overview: null, guild: null, data: null, tab: "applications", editing: null };

// ---------- hulpjes ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const $ = (sel, root = document) => root.querySelector(sel);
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
  if (h === "admin" && state.overview.isAdmin) return renderAdmin();
  if (h.startsWith("g/")) return openGuild(h.slice(2));
  renderGuilds();
}

// ---------- serverlijst ----------
function renderGuilds() {
  const o = state.overview;
  app.innerHTML = `
    <div class="row" style="margin-top:24px"><h2 style="margin:0">Your servers</h2><span class="spacer"></span>
      ${o.isAdmin ? `<a class="btn" href="#admin">🛠️ Admin</a>` : ""}</div>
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

function renderGuild() {
  const g = state.data.guild ?? { name: "Server" };
  app.innerHTML = `
    <div class="row" style="margin-top:24px"><a class="btn small" href="#">←</a>
      <div class="av">${guildIcon({ ...g, guild_id: state.guild })}</div><h2 style="margin:0">${esc(g.name)}</h2></div>
    <div class="tabs">
      ${[["applications", "📝 Applications"], ["submissions", "📨 Answers"], ["settings", "⚙️ Settings"]].map(([k, l]) =>
        `<button data-tab="${k}" class="${state.tab === k ? "on" : ""}">${l}</button>`).join("")}
    </div>
    <div id="tab"></div>`;
  app.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => { state.tab = b.dataset.tab; state.editing = null; renderGuild(); });
  if (state.tab === "applications") (state.editing ? renderEditor() : renderApps());
  if (state.tab === "submissions") renderSubmissions();
  if (state.tab === "settings") renderSettings();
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
          ${a.accept_role_id ? " · gives @" + esc(roleName(a.accept_role_id)) : ""}</div></div>
        <span class="muted">Edit →</span>
      </div>`).join("") : `<div class="card"><p>No applications yet.</p></div>`}</div>`;
  $("#new").onclick = () => { state.editing = { name: "", enabled: true, cooldown_hours: 24, questions: [{ question: "What is your IGN?", required: true }] }; renderGuild(); };
  $("#tab").querySelectorAll("[data-id]").forEach((el) => el.onclick = () => {
    const a = apps.find((x) => String(x.id) === el.dataset.id);
    state.editing = structuredClone(a);
    renderGuild();
  });
}

function renderEditor() {
  const a = state.editing;
  $("#tab").innerHTML = `
    <div class="card">
      <div class="row"><h3 style="margin:0">${a.id ? "Edit" : "New"} application</h3><span class="spacer"></span>
        <button class="btn small" id="back">Cancel</button></div>
      <label class="f">Name</label><input type="text" id="name" maxlength="60" value="${esc(a.name)}" placeholder="Staff">
      <label class="f">Description (shown on the panel)</label><input type="text" id="desc" maxlength="300" value="${esc(a.description)}">
      <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(220px,1fr))">
        <div><label class="f">Review channel (staff see answers here)</label><select id="review">${chOpts(a.review_channel_id, "— choose —")}</select></div>
        <div><label class="f">Role when accepted</label><select id="role">${roleOpts(a.accept_role_id)}</select></div>
        <div><label class="f">Wait after deny (hours)</label><input type="number" id="cool" min="0" max="8760" value="${esc(a.cooldown_hours ?? 24)}"></div>
      </div>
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
  $("#addq").onclick = () => {
    if (a.questions.length >= 25) return toast("Max 25 questions.");
    a.questions.push({ question: "", required: true, long_answer: false }); drawQs();
    $("#qs").querySelectorAll(".qt")[a.questions.length - 1].focus();
  };
  $("#back").onclick = () => { state.editing = null; renderGuild(); };
  $("#save").onclick = async (ev) => {
    Object.assign(a, {
      name: $("#name").value.trim(), description: $("#desc").value, review_channel_id: $("#review").value || null,
      accept_role_id: $("#role").value || null, cooldown_hours: Number($("#cool").value || 0),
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
        <summary style="cursor:pointer"><b>${esc(s.application_name)}</b> · user ${esc(s.user_id)}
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
    <div class="card">
      <h3>👋 Welcome</h3>
      <label class="f">Welcome channel</label><select id="wch">${chOpts(s.welcome_channel_id, "— off —")}</select>
      <label class="f">Message · use {user}, {username}, {server}, {count}</label>
      <textarea id="wtx" maxlength="1500" placeholder="Welcome {user} to **{server}**! You are member **#{count}**. 🎉">${esc(s.welcome_text)}</textarea>
    </div>
    <div class="card" style="margin-top:14px">
      <h3>🆙 Levels</h3>
      <label class="check"><input type="checkbox" id="lon" ${s.levels_enabled !== false ? "checked" : ""}> Levels on</label>
      <label class="f">Level-up channel</label><select id="lch">${chOpts(s.level_channel_id, "— same channel as the message —")}</select>
      <label class="f">Level-up message · use {user}, {username}, {level}</label>
      <input type="text" id="ltx" maxlength="500" value="${esc(s.level_text)}" placeholder="🎉 {user} reached **level {level}**!">
      <label class="f">Level rewards</label><div id="rw"></div>
      <div class="row"><select id="rwr" style="width:auto">${roleOpts("", "— role —")}</select>
        <input type="number" id="rwl" min="1" max="1000" placeholder="level" style="width:100px"><button class="btn small" id="rwa">+ Add</button></div>
    </div>
    <div class="card" style="margin-top:14px">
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
  app.innerHTML = `<div class="row" style="margin-top:24px"><a class="btn small" href="#">←</a><h2 style="margin:0">🛠️ Admin</h2></div><div id="adm"><p class="muted">Loading…</p></div>`;
  try {
    const a = await call("admin");
    const inBot = a.guilds.filter((g) => !g.left_at);
    $("#adm").innerHTML = `
      <div class="grid" style="margin:18px 0">
        <div class="card"><h3>${inBot.length}</h3><p>servers with the bot</p></div>
        <div class="card"><h3>${a.users.length}</h3><p>people logged in to the website</p></div>
        <div class="card"><h3>${a.counts.giveaways}</h3><p>giveaways</p></div>
        <div class="card"><h3>${a.counts.submissions}</h3><p>applications sent</p></div>
        <div class="card"><h3>${a.counts.levelUsers}</h3><p>members with XP</p></div>
      </div>
      <h3>Servers</h3>
      <div class="card" style="overflow:auto"><table><tr><th></th><th>Name</th><th>Members</th><th>Added</th><th>Status</th></tr>
        ${a.guilds.map((g) => `<tr><td><div class="av" style="width:28px;height:28px">${guildIcon(g)}</div></td>
          <td><a href="#g/${esc(g.guild_id)}">${esc(g.name)}</a><div class="muted" style="font-size:12px">${esc(g.guild_id)}</div></td>
          <td>${esc(g.member_count ?? "—")}</td><td>${fmtDate(g.joined_at)}</td>
          <td>${g.left_at ? `<span class="pill bad">left ${fmtDate(g.left_at)}</span>` : `<span class="pill ok">in server</span>`}</td></tr>`).join("")}
      </table></div>
      <h3 style="margin-top:22px">Website logins</h3>
      <div class="card" style="overflow:auto"><table><tr><th></th><th>User</th><th>First login</th><th>Last login</th><th>Logins</th></tr>
        ${a.users.map((u) => `<tr><td><div class="av" style="width:28px;height:28px">${userAvatar(u)}</div></td>
          <td>${esc(u.global_name || u.username)}<div class="muted" style="font-size:12px">@${esc(u.username)} · ${esc(u.discord_id)}</div></td>
          <td>${fmtDate(u.first_login)}</td><td>${fmtDate(u.last_login)}</td><td>${esc(u.logins)}</td></tr>`).join("")}
      </table></div>`;
  } catch (e) { $("#adm").innerHTML = `<p>${esc(e.message)}</p>`; }
}

start();
