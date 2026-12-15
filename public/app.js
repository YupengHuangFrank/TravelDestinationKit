// Places: a small single-page app. Countries → cities → places, and route plans.

const $ = (sel) => document.querySelector(sel);
const view = $("#view");
const sheet = $("#sheet");
const sheetBody = $("#sheet-body");

const TYPE_EMOJI = { food: "🍜", sight: "🏛️", shop: "🛍️", nightlife: "🍸", stay: "🛏️", activity: "🎟️" };
const TYPE_ORDER = ["sight", "food", "activity", "shop", "nightlife", "stay"];
const APPS = { apple: "Apple Maps", google: "Google Maps", baidu: "Baidu Maps" };
const MODES = { walk_transit: "Walk + transit", driving: "Driving", cycling: "Cycling" };

const THEMES = { light: "Light", dark: "Dark" };

// The app has its own Light/Dark setting; it does not follow the iPhone.
function applyTheme(theme) {
  const dark = theme === "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    m.content = dark ? "#000000" : "#f2f2f7";
    m.removeAttribute("media");
  });
}

const settings = {
  get theme() { return localStorage.getItem("theme") === "dark" ? "dark" : "light"; },
  set theme(v) { localStorage.setItem("theme", v); applyTheme(v); },
  get token() { return localStorage.getItem("token") || ""; },
  set token(v) { localStorage.setItem("token", v); },
  get app() { return localStorage.getItem("app") || "apple"; },
  set app(v) { localStorage.setItem("app", v); },
};

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const flag = (code) => (/^[A-Z]{2}$/.test(code || "") ? String.fromCodePoint(...[...code].map((c) => 0x1f1a5 + c.charCodeAt(0))) : "🌍");
const both = (en, local) => (local && local !== en ? `${en} · ${local}` : en);
const enc = encodeURIComponent;

function toast(msg, ms = 2600) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), ms);
}

async function api(path, opts = {}) {
  const res = await fetch(`/api${path}`, {
    ...opts,
    headers: { authorization: `Bearer ${settings.token}`, "content-type": "application/json", ...(opts.headers || {}) },
  });
  if (res.status === 401) {
    showLogin("That password didn't work. Check it and try again.");
    throw new Error("unauthorized");
  }
  const type = res.headers.get("content-type") || "";
  const data = type.includes("json") ? await res.json() : await res.text();
  if (!res.ok) throw new Error((data && data.error) || data || res.statusText);
  return data;
}

function setBar(title, backHash) {
  $("#title").textContent = title;
  document.title = title;
  const back = $("#back");
  back.hidden = !backHash;
  back.onclick = () => (location.hash = backHash);
}

function loading() {
  view.innerHTML = `<div class="center"><span class="spinner"></span></div>`;
}

// ---------- screens ----------

let treeCache = null;
async function getTree(force = false) {
  if (!treeCache || force) treeCache = await api("/tree");
  return treeCache;
}

async function home() {
  setBar("Places");
  loading();
  const { scopes, pending } = await getTree(true);
  const countries = new Map();
  for (const s of scopes) {
    const c = countries.get(s.country) || { ...s, cities: 0, places: 0 };
    c.cities += 1;
    c.places += s.places;
    countries.set(s.country, c);
  }
  const total = scopes.reduce((n, s) => n + s.places, 0);
  view.innerHTML = `
    <div class="big">Places</div>
    <p class="sub">${total} saved in ${countries.size} ${countries.size === 1 ? "country" : "countries"}</p>
    ${pendingBanner(pending)}
    ${countries.size ? `<div class="list">${[...countries.values()].map((c) => `
      ${swipe(`<a class="row" href="#/country/${enc(c.country)}">
        <span class="emoji">${flag(c.country_code)}</span>
        <span class="main"><div class="name">${esc(both(c.country, c.country_local))}</div>
          <div class="meta">${c.cities} ${c.cities === 1 ? "city" : "cities"}</div></span>
        <span class="count">${c.places}</span><span class="chev">›</span>
      </a>`, { country: c.country, places: c.places, label: both(c.country, c.country_local) })}`).join("")}</div>` : emptyState()}
    <button class="secondary" id="add-text">＋ Add places from text</button>
    <a class="secondary" href="#/captures" style="text-align:center;text-decoration:none">🧾 Recent screenshots: what was sent to the AI</a>`;
  $("#add-text").onclick = addFromText;
  bindRetry();
  bindSwipes();
}

function emptyState() {
  return `<div class="empty"><div class="emoji">📍</div>
    <p>Nothing saved yet.<br>Double-tap the back of your iPhone on a post that mentions places, or paste text below.</p></div>`;
}

function pendingBanner(n) {
  if (!n) return "";
  return `<div class="banner"><span>⏳</span><span class="main">${n} screenshot${n > 1 ? "s" : ""} waiting for the AI.</span>
    <button class="chip" id="retry">Try now</button></div>`;
}

function bindRetry() {
  const b = $("#retry");
  if (b) b.onclick = () => retryPending(true);
}

async function retryPending(manual) {
  try {
    const r = await api("/captures/retry", { method: "POST" });
    if (r.messages.length && (manual || r.pending < (treeCache?.pending ?? 0))) toast(r.messages.join("\n"), 4000);
    if (r.messages.length) route();
  } catch (e) {
    if (manual) toast(e.message);
  }
}

async function country(name) {
  setBar(name, "#/");
  loading();
  const { scopes } = await getTree();
  const cities = scopes.filter((s) => s.country === name);
  if (!cities.length) return (location.hash = "#/");
  const c = cities[0];
  const total = cities.reduce((n, s) => n + s.places, 0);
  view.innerHTML = `
    <div class="big">${flag(c.country_code)} ${esc(name)}</div>
    <p class="sub">${c.country_local ? esc(c.country_local) + " · " : ""}${total} places in ${cities.length} ${cities.length === 1 ? "city" : "cities"}</p>
    <div class="list">${cities.map((s) => `
      ${swipe(`<a class="row" href="#/city/${enc(name)}/${enc(s.city)}">
        <span class="main"><div class="name">${esc(both(s.city, s.city_local))}</div></span>
        <span class="count">${s.places}</span><span class="chev">›</span>
      </a>`, { country: name, city: s.city, places: s.places, label: both(s.city, s.city_local) })}`).join("")}</div>
    <button class="primary" id="plan">🗺️ Plan route for all of ${esc(name)}</button>
    <button class="secondary" id="last" hidden>Show last plan</button>`;
  $("#plan").onclick = () => planSheet(name, "");
  showLastPlanButton(name, "");
  bindSwipes();
}

async function city(countryName, cityName) {
  setBar(cityName, `#/country/${enc(countryName)}`);
  loading();
  const { places } = await api(`/places?country=${enc(countryName)}&city=${enc(cityName)}&app=${settings.app}`);
  if (!places.length) return (location.hash = `#/country/${enc(countryName)}`);
  const doubtful = places.filter((p) => p.verified === "doubtful");
  const real = places.filter((p) => p.verified !== "doubtful");
  const groups = TYPE_ORDER.map((t) => [t, real.filter((p) => p.type === t)]).filter(([, l]) => l.length);
  view.innerHTML = `
    <div id="photo"></div>
    <div class="big">${esc(cityName)}</div>
    <p class="sub">${places[0].city_local ? esc(places[0].city_local) + " · " : ""}${places.length} places · ${esc(countryName)}</p>
    <div id="guide"></div>
    <button class="primary" id="plan">🗺️ Plan route</button>
    <button class="secondary" id="last" hidden>Show last plan</button>
    ${groups.map(([t, list]) => `
      <div class="section">${TYPE_EMOJI[t]} ${t}</div>
      <div class="list">${list.map(placeHtml).join("")}</div>`).join("")}
    ${doubtful.length ? `
      <div class="section">❓ Possibly not real</div>
      <p class="sub" style="margin:0 16px 8px;font-size:14px">These names weren't in the screenshot text and weren't found on the map, so the AI may have made them up. They're left out of route plans. Keep the real ones.</p>
      <div class="list">${doubtful.map(placeHtml).join("")}</div>` : ""}
    <p class="tag" style="text-align:center;margin:16px">Place checks use © OpenStreetMap contributors</p>`;
  $("#plan").onclick = () => planSheet(countryName, cityName);
  view.querySelectorAll("[data-keep]").forEach((b) => (b.onclick = async () => {
    await api(`/places/${b.dataset.keep}`, { method: "PATCH", body: JSON.stringify({ keep: true }) });
    route();
  }));
  view.querySelectorAll("[data-del-place]").forEach((b) => (b.onclick = async () => {
    await api(`/places/${b.dataset.delPlace}`, { method: "DELETE" });
    treeCache = null;
    route();
  }));
  view.querySelectorAll("[data-edit]").forEach((b) => (b.onclick = () => editSheet(places.find((p) => p.id == b.dataset.edit))));
  view.querySelectorAll("[data-visited]").forEach((b) => (b.onclick = async () => {
    const p = places.find((x) => x.id == b.dataset.visited);
    await api(`/places/${p.id}`, { method: "PATCH", body: JSON.stringify({ visited: !p.visited }) });
    route();
  }));
  bindSwipes();
  showLastPlanButton(countryName, cityName);
  loadGuide(countryName, cityName);
}

// ---------- city guide (written in Chinese) ----------

const RATING_TEXT = { great: "最佳", good: "适宜", ok: "一般", avoid: "避开" };
const guideOpen = () => localStorage.getItem("guideOpen") !== "0";

async function loadGuide(countryName, cityName, tries = 0) {
  if (cityName === "Unsorted") return;
  const here = location.hash;
  let g;
  try {
    g = await api(`/guide?country=${enc(countryName)}&city=${enc(cityName)}`);
  } catch {
    return;
  }
  const box = $("#guide");
  if (!box || location.hash !== here || !g) return;
  const waiting = g.status === "pending";
  if (waiting && tries < 10) setTimeout(() => loadGuide(countryName, cityName, tries + 1), 4000);
  if (waiting && !g.guide) {
    box.innerHTML = `<div class="guide"><div class="guide-head"><span>🏙️ 城市指南</span></div>
      <p class="guide-note"><span class="spinner"></span> ${tries < 10 ? "正在生成这座城市的指南…" : "仍在生成，请稍后再来看看。"}</p></div>`;
    return;
  }
  renderGuide(box, g, countryName, cityName, waiting && tries < 10);
}

function renderPhoto(photo) {
  const box = $("#photo");
  if (!box) return;
  if (!photo) return (box.innerHTML = "");
  const credit = `📷 ${esc(photo.artist)} · ${photo.license_url ? `<a href="${esc(photo.license_url)}" target="_blank" rel="noopener">${esc(photo.license)}</a>` : esc(photo.license)} · <a href="${esc(photo.file_page)}" target="_blank" rel="noopener">Wikimedia Commons</a>`;
  box.innerHTML = `<figure class="hero">
    <img src="${esc(photo.url)}" alt="${esc(photo.article)}" width="${photo.width}" height="${photo.height}" loading="lazy" onerror="this.closest('figure').remove()">
    <figcaption>${credit}</figcaption></figure>`;
}

function renderGuide(box, g, countryName, cityName, updating = false) {
  const d = g.guide;
  renderPhoto(d?.photo);
  const items = (list, key) => list.map((x) => `<li><b>${esc(x.when)}</b> ${esc(x[key])}</li>`).join("");
  box.innerHTML = `<details class="guide" ${guideOpen() ? "open" : ""}>
    <summary class="guide-head"><span>🏙️ 城市指南</span><span class="chev">›</span></summary>
    ${updating ? `<p class="guide-note"><span class="spinner"></span> 正在更新指南…</p>` : ""}
    ${d ? `
      ${d.intro ? `<p class="guide-summary">${esc(d.intro)}</p>` : ""}
      ${d.highlights?.length ? `<h4>📍 值得去的地方</h4><ul>${d.highlights.map((h) => `<li><b>${esc(h.name)}</b> ${esc(h.why)}</li>`).join("")}</ul>` : ""}
      <h4>🗓️ 什么时候去</h4>
      <p class="guide-summary">${esc(d.summary)}</p>
      <div class="months">${d.months.map((r, i) => `<span class="m ${r}" title="${RATING_TEXT[r]}">${i + 1}</span>`).join("")}</div>
      <div class="legend">${Object.entries(RATING_TEXT).map(([k, v]) => `<span class="m ${k}"></span>${v}`).join(" ")}<span class="unit">（月）</span></div>
      ${d.best.length ? `<h4>👍 最佳时间</h4><ul>${items(d.best, "why")}</ul>` : ""}
      ${d.avoid.length ? `<h4>⚠️ 尽量避开</h4><ul>${items(d.avoid, "why")}</ul>` : ""}
      ${d.events.length ? `<h4>🎎 节假日与活动</h4><ul>${items(d.events, "what")}</ul>` : ""}
      ${d.tips.length ? `<h4>💡 小贴士</h4><ul>${d.tips.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}` : ""}
    ${g.error ? `<p class="guide-note danger">${d ? "更新" : "生成"}失败：${esc(g.error)}</p>` : ""}
    <div class="guide-foot"><span>${d ? `由 Gemini AI 生成于 ${esc((g.updated_at || "").slice(0, 10))}，出行前请核对日期。` : ""}</span>
      <button class="chip" id="guide-refresh">${d ? "刷新" : "重试"}</button></div>
  </details>`;
  box.querySelector("details").ontoggle = (e) => localStorage.setItem("guideOpen", e.target.open ? "1" : "0");
  $("#guide-refresh").onclick = async (e) => {
    const b = e.target;
    b.disabled = true;
    b.innerHTML = `<span class="spinner"></span>`;
    try {
      const fresh = await api("/guide", { method: "POST", body: JSON.stringify({ country: countryName, city: cityName }) });
      if (fresh) renderGuide(box, fresh, countryName, cityName);
      if (fresh?.error) toast("刷新失败：AI 繁忙，请稍后再试。");
    } catch (err) {
      toast(err.message);
      b.disabled = false;
      b.textContent = "刷新";
    }
  };
}

const CHECK = {
  found: ["✓ On map", "ok", "Found on OpenStreetMap"],
  kept: ["✓ Kept", "ok", "You marked this as real"],
  unlisted: ["? Not on map", "warn", ""],
  doubtful: ["⚠︎ Not found", "bad", ""],
  pending: ["Checking…", "", "Being checked against OpenStreetMap"],
};
function checkBadge(p) {
  const c = CHECK[p.verified];
  if (!c) return "";
  return `<span class="check ${c[1]}" title="${esc(c[2] || p.verify_note || "")}">${c[0]}</span>`;
}

function placeHtml(p) {
  return swipe(placeCard(p), { place: p.id, label: p.name });
}

function placeCard(p) {
  return `<div class="place ${p.visited ? "visited" : ""}">
    <div class="top"><span class="name">${esc(p.name)}</span>${checkBadge(p)}<span class="tag">${esc(p.source)}</span></div>
    ${p.note ? `<div class="note">${esc(p.note)}</div>` : ""}
    ${p.verified === "unlisted" || p.verified === "doubtful" ? `<div class="check-note">${esc(p.verify_note)}</div>` : ""}
    <div class="actions">
      ${p.verified === "doubtful" ? `<button class="chip" data-keep="${p.id}">Keep, it's real</button><button class="chip plain danger" data-del-place="${p.id}">Delete</button>` : ""}
      <a class="chip" href="${esc(p.link)}" target="_blank" rel="noopener">Open in ${APPS[settings.app]}</a>
      <button class="chip plain" data-visited="${p.id}">${p.visited ? "Not visited" : "✓ Visited"}</button>
      <button class="chip plain" data-edit="${p.id}">Edit</button>
    </div></div>`;
}

async function showLastPlanButton(countryName, cityName) {
  try {
    const last = await api(`/plan?country=${enc(countryName)}&city=${enc(cityName)}`);
    const b = $("#last");
    if (last && b) {
      b.hidden = false;
      b.textContent = `Show last plan (${last.days} days, ${APPS[last.app]})`;
      b.onclick = () => { lastPlan = last; location.hash = `#/plan/${enc(countryName)}/${enc(cityName)}`; };
    }
  } catch {}
}

// ---------- recent screenshots ----------

const STATUS = { done: "✅", failed: "⚠️", pending: "⏳" };

async function captures() {
  setBar("Recent screenshots", "#/");
  loading();
  const { captures: list } = await api("/captures");
  view.innerHTML = `
    <p class="sub">The text read from each screenshot, exactly as it was sent to the AI, and what the AI answered. The newest is first.</p>
    ${list.length ? list.map((c) => `
      <div class="day">
        <h3>${STATUS[c.status] || ""} ${esc(c.created_at)} UTC · ${c.place_count} place${c.place_count === 1 ? "" : "s"}</h3>
        ${c.error ? `<div class="stop danger">${esc(c.error)}</div>` : ""}
        <details class="stop"><summary>Text sent (${c.text.length} characters)</summary><pre class="raw">${esc(c.text)}</pre></details>
        ${c.response ? `<details class="stop"><summary>AI answer</summary><pre class="raw">${esc(c.response)}</pre></details>` : ""}
        <div class="routes">
          <button class="chip" data-retry="${c.id}">Run again</button>
          <button class="chip plain danger" data-del="${c.id}">Delete</button>
        </div>
      </div>`).join("") : `<div class="empty"><div class="emoji">🧾</div><p>No screenshots yet.</p></div>`}`;
  view.querySelectorAll("[data-retry]").forEach((b) => (b.onclick = async () => {
    b.textContent = "Running…";
    try { toast((await api(`/captures/${b.dataset.retry}/retry`, { method: "POST" })).message, 4000); }
    catch (e) { toast(e.message, 4000); }
    treeCache = null;
    route();
  }));
  view.querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => {
    await api(`/captures/${b.dataset.del}`, { method: "DELETE" });
    route();
  }));
}

// ---------- planning ----------

let lastPlan = null;

function seg(name, options, value) {
  return `<div class="seg">${Object.entries(options).map(([k, label]) =>
    `<label><input type="radio" name="${name}" value="${k}" ${k === value ? "checked" : ""}><span>${label}</span></label>`).join("")}</div>`;
}

function planSheet(countryName, cityName) {
  sheetBody.innerHTML = `
    <h2>Plan ${esc(cityName || countryName)}</h2>
    <label class="field">How many days?<input name="days" type="number" inputmode="numeric" min="1" max="30" value="${cityName ? 2 : 5}" required></label>
    <label class="field">Hotel or starting point (optional)<input name="hotel" placeholder="e.g. 春熙路 亚朵酒店"></label>
    <label class="field">Getting around${seg("mode", MODES, localStorage.getItem("mode") || "walk_transit")}</label>
    <label class="field">Route links open in${seg("app", APPS, settings.app)}</label>
    <div class="sheet-actions">
      <button class="secondary" value="cancel" formnovalidate>Cancel</button>
      <button class="primary" value="go">Plan</button>
    </div>`;
  sheet.showModal();
  sheet.onclose = async () => {
    if (sheet.returnValue !== "go") return;
    const f = new FormData(sheetBody);
    settings.app = f.get("app");
    localStorage.setItem("mode", f.get("mode"));
    setBar("Planning…", cityName ? `#/city/${enc(countryName)}/${enc(cityName)}` : `#/country/${enc(countryName)}`);
    view.innerHTML = `<div class="center"><span class="spinner"></span><p>Grouping places into days…<br>This takes 10 to 30 seconds.</p></div>`;
    try {
      lastPlan = await api("/plan", {
        method: "POST",
        body: JSON.stringify({ country: countryName, city: cityName, days: Number(f.get("days")), hotel: f.get("hotel"), mode: f.get("mode"), app: f.get("app") }),
      });
      const target = `#/plan/${enc(countryName)}/${enc(cityName)}`;
      if (location.hash === target) route();
      else location.hash = target;
    } catch (e) {
      view.innerHTML = `<div class="empty"><div class="emoji">😕</div><p>${esc(e.message)}</p></div>`;
    }
  };
}

async function planView(countryName, cityName) {
  const back = cityName ? `#/city/${enc(countryName)}/${enc(cityName)}` : `#/country/${enc(countryName)}`;
  if (!lastPlan || lastPlan.country !== countryName || lastPlan.city !== cityName) {
    loading();
    lastPlan = await api(`/plan?country=${enc(countryName)}&city=${enc(cityName)}`);
    if (!lastPlan) return (location.hash = back);
  }
  const p = lastPlan;
  setBar(`${p.scope}`, back);
  view.innerHTML = `
    <div class="big">${p.plan.length} days</div>
    <p class="sub">${esc(MODES[p.mode])} · ${esc(APPS[p.app])}${p.hotel ? ` · from ${esc(p.hotel)}` : ""}<br>${esc(p.summary)}</p>
    ${p.plan.map((d) => `
      <div class="day">
        <h3>${esc(d.title)}</h3>
        ${d.items.map((it) => `
          <div class="stop"><span class="time">${esc(it.time)}</span>
            <span><a href="${esc(it.link)}" target="_blank" rel="noopener" style="color:inherit;text-decoration:none">${TYPE_EMOJI[it.type] || "📍"} <b>${esc(it.name)}</b></a>
            ${it.tip ? `<div class="tip">${esc(it.tip)}</div>` : ""}</span></div>`).join("")}
        <div class="routes">${d.links.map((l, i) => `<a class="route-btn ${d.links.length > 2 ? "small" : ""}" href="${esc(l.url)}" target="_blank" rel="noopener">${
          d.links.length === 1 ? `Open route in ${APPS[p.app]}` : esc(l.label)}</a>`).join("")}</div>
      </div>`).join("")}
    ${p.leftover.length ? `<div class="section">Didn't fit</div><div class="list">${p.leftover.map((l) => `
      <a class="row" href="${esc(l.link)}" target="_blank" rel="noopener"><span class="main"><div class="name">${esc(l.name)}</div><div class="meta">${esc(l.city)}</div></span><span class="chev">›</span></a>`).join("")}</div>` : ""}
    <button class="secondary" id="replan">Plan again</button>`;
  $("#replan").onclick = () => planSheet(countryName, cityName);
}

// ---------- swipe to delete ----------

// Wraps a row so it can be swiped left to show a red Delete button behind it.
function swipe(inner, target) {
  const data = Object.entries(target).map(([k, v]) => `data-${k}="${esc(String(v))}"`).join(" ");
  return `<div class="swipe" ${data}><button class="swipe-del" type="button" tabindex="-1">Delete</button><div class="swipe-front">${inner}</div></div>`;
}

const SWIPE_OPEN = 88;
let openSwipe = null;

function closeSwipe(except) {
  if (openSwipe && openSwipe !== except) {
    openSwipe.querySelector(".swipe-front").style.transform = "";
    openSwipe.classList.remove("open");
  }
  if (openSwipe !== except) openSwipe = null;
}

function bindSwipes() {
  openSwipe = null;
  view.querySelectorAll(".swipe").forEach((el) => {
    const front = el.querySelector(".swipe-front");
    let x0 = 0, y0 = 0, dx = 0, base = 0, dragging = false, decided = false, horizontal = false, moved = false;
    front.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      x0 = e.clientX; y0 = e.clientY; dx = 0; moved = false;
      base = el.classList.contains("open") ? -SWIPE_OPEN : 0;
      dragging = true; decided = false; horizontal = false;
      closeSwipe(el);
    });
    front.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const mx = e.clientX - x0, my = e.clientY - y0;
      if (!decided) {
        if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
        decided = true;
        horizontal = Math.abs(mx) > Math.abs(my);
        if (!horizontal) { dragging = false; return; }
        front.setPointerCapture?.(e.pointerId);
        front.style.transition = "none";
        el.classList.add("dragging");
      }
      moved = true;
      dx = Math.min(0, Math.max(-el.offsetWidth * 0.8, base + mx));
      front.style.transform = `translateX(${dx}px)`;
    });
    const end = () => {
      if (!dragging) return;
      dragging = false;
      front.style.transition = "";
      el.classList.remove("dragging");
      if (!horizontal) return;
      if (dx < -el.offsetWidth * 0.55) return askDelete(el);
      if (dx < -SWIPE_OPEN / 2) {
        front.style.transform = `translateX(${-SWIPE_OPEN}px)`;
        el.classList.add("open");
        openSwipe = el;
      } else {
        front.style.transform = "";
        el.classList.remove("open");
        if (openSwipe === el) openSwipe = null;
      }
    };
    front.addEventListener("pointerup", end);
    front.addEventListener("pointercancel", end);
    // A swipe must not also open the row's link, and a tap on an open row just closes it.
    front.addEventListener("click", (e) => {
      if (moved || el.classList.contains("open")) {
        e.preventDefault(); e.stopPropagation();
        if (!moved) closeSwipe();
        moved = false;
      }
    }, true);
    el.querySelector(".swipe-del").onclick = () => askDelete(el);
  });
}

async function askDelete(el) {
  const d = el.dataset;
  const front = el.querySelector(".swipe-front");
  const reset = () => { front.style.transform = ""; el.classList.remove("open", "dragging"); openSwipe = null; };
  el.classList.add("open");
  if (d.place) {
    el.classList.add("dragging");
    front.style.transform = "translateX(-100%)";
    try {
      await api(`/places/${d.place}`, { method: "DELETE" });
      toast(`Deleted ${d.label}`);
    } catch (e) { reset(); return toast(e.message); }
    treeCache = null;
    return route();
  }
  const what = d.city ? "city" : "country";
  const n = Number(d.places);
  sheetBody.innerHTML = `
    <h2>Delete ${esc(d.label)}?</h2>
    <p class="sub" style="margin:0 0 16px">This deletes ${n === 1 ? "the 1 place" : `all ${n} places`} saved in this ${what}${d.city ? "" : ", in every city"}, plus its saved route plans and city guides. It can't be undone.</p>
    <div class="sheet-actions">
      <button class="secondary" value="cancel" formnovalidate>Cancel</button>
      <button class="primary danger-fill" value="delete">Delete ${n} ${n === 1 ? "place" : "places"}</button>
    </div>`;
  sheet.showModal();
  sheet.onclose = async () => {
    if (sheet.returnValue !== "delete") return reset();
    const q = `country=${enc(d.country)}${d.city ? `&city=${enc(d.city)}` : ""}`;
    try {
      const r = await api(`/scope?${q}`, { method: "DELETE" });
      toast(`Deleted ${d.label} (${r.deleted} ${r.deleted === 1 ? "place" : "places"})`);
    } catch (e) { reset(); return toast(e.message); }
    treeCache = null;
    route();
  };
}

// ---------- editing ----------

function editSheet(p) {
  sheetBody.innerHTML = `
    <h2>Edit place</h2>
    <label class="field">Name<input name="name" value="${esc(p.name)}"></label>
    <label class="field">Search text for maps<input name="query" value="${esc(p.query)}"></label>
    <label class="field">Note<input name="note" value="${esc(p.note)}"></label>
    <label class="field">City<input name="city" value="${esc(p.city)}"></label>
    <label class="field">Country<input name="country" value="${esc(p.country)}"></label>
    <div class="sheet-actions">
      <button class="secondary danger" value="delete" formnovalidate>Delete</button>
      <button class="secondary" value="cancel" formnovalidate>Cancel</button>
      <button class="primary" value="save">Save</button>
    </div>`;
  sheet.showModal();
  sheet.onclose = async () => {
    if (sheet.returnValue === "delete") {
      await api(`/places/${p.id}`, { method: "DELETE" });
      toast(`Deleted ${p.name}`);
    } else if (sheet.returnValue === "save") {
      const body = Object.fromEntries(new FormData(sheetBody));
      await api(`/places/${p.id}`, { method: "PATCH", body: JSON.stringify(body) });
      if (body.city !== p.city || body.country !== p.country) {
        treeCache = null;
        toast(`Moved to ${body.city}`);
      }
    } else return;
    treeCache = null;
    route();
  };
}

function addFromText() {
  sheetBody.innerHTML = `
    <h2>Add places from text</h2>
    <label class="field">Paste a post, comments or a list of places<textarea name="text" required></textarea></label>
    <div class="sheet-actions">
      <button class="secondary" value="cancel" formnovalidate>Cancel</button>
      <button class="primary" value="add">Add</button>
    </div>`;
  sheet.showModal();
  sheet.onclose = async () => {
    if (sheet.returnValue !== "add") return;
    toast("Reading…", 30000);
    try {
      toast(await api("/capture", { method: "POST", body: JSON.stringify({ text: new FormData(sheetBody).get("text") }) }), 4000);
    } catch (e) {
      toast(e.message);
    }
    route();
  };
}

function settingsSheet() {
  sheetBody.innerHTML = `
    <h2>Settings</h2>
    <label class="field">Appearance${seg("theme", THEMES, settings.theme)}</label>
    <label class="field">Default map app${seg("app", APPS, settings.app)}</label>
    <label class="field">Password (APP_TOKEN)<input name="token" type="password" value="${esc(settings.token)}" autocomplete="current-password"></label>
    <div class="sheet-actions">
      <button class="secondary" value="cancel" formnovalidate>Cancel</button>
      <button class="primary" value="save">Save</button>
    </div>`;
  sheet.showModal();
  sheet.onclose = () => {
    if (sheet.returnValue !== "save") return;
    const f = new FormData(sheetBody);
    settings.app = f.get("app");
    settings.theme = f.get("theme");
    settings.token = f.get("token");
    treeCache = null;
    route();
  };
}

function showLogin(message = "") {
  setBar("Places");
  view.innerHTML = `
    <div class="empty"><div class="emoji">🗺️</div><p>Enter the password you set as <b>APP_TOKEN</b> in Cloudflare.</p>
    ${message ? `<p class="danger">${esc(message)}</p>` : ""}</div>
    <form id="login"><label class="field">Password<input name="token" type="password" autocomplete="current-password" required></label>
    <button class="primary">Continue</button></form>`;
  $("#login").onsubmit = (e) => {
    e.preventDefault();
    settings.token = new FormData(e.target).get("token");
    route();
  };
}

// ---------- router ----------

async function route() {
  if (!settings.token) return showLogin();
  const parts = location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  try {
    if (parts[0] === "country" && parts[1]) return await country(parts[1]);
    if (parts[0] === "city" && parts[2]) return await city(parts[1], parts[2]);
    if (parts[0] === "captures") return await captures();
    if (parts[0] === "plan" && parts[1]) return await planView(parts[1], parts[2] || "");
    return await home();
  } catch (e) {
    if (e.message !== "unauthorized") view.innerHTML = `<div class="empty"><div class="emoji">😕</div><p>${esc(e.message)}</p></div>`;
  }
}

applyTheme(settings.theme);
$("#settings-btn").onclick = settingsSheet;
window.addEventListener("hashchange", route);
route().then(async () => {
  if (!settings.token) return;
  await retryPending(false);
  // Check places saved earlier that haven't been checked yet, then refresh the open city.
  try {
    const { checked } = await api("/places/verify", { method: "POST" });
    if (checked && location.hash.startsWith("#/city/")) route();
  } catch {}
});
