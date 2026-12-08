// My collections: verb collections made from the verb dictionary (dict.js).
//
//   Verbs page (#/verbs): "My collections", above the ready-made ones, + New
//   #/verbs/m/<id>:      one collection: its verbs (each opens the verb's page),
//                        a box to add more, remove, rename, delete
//   a verb's page:       "Add to collection" ticks it into any collection, or a new one
//
// They live on the Pi (api/collections, mycols.py) so every device shares them;
// localStorage "myCols" keeps the last list seen, so they still show offline
// (changing them needs the Pi).

const MC = { list: [], loaded: false, colId: null, verb: null };
const mEl = (id) => document.getElementById(id);

function mcCache() {
  try { localStorage.setItem("myCols", JSON.stringify(MC.list)); } catch {}
}
function mcFromCache() {
  if (MC.loaded) return;
  try { MC.list = JSON.parse(localStorage.getItem("myCols")) || []; } catch { MC.list = []; }
}

// Fetch the list. Returns false when the Pi can't be reached (the cached list stays).
async function mcLoad() {
  mcFromCache();
  try {
    const res = await net("api/collections", { cache: "no-store" });
    if (!res.ok) throw new Error(res.status);
    MC.list = await res.json();
    MC.loaded = true;
    mcCache();
    return true;
  } catch { return false; }
}

// POST a change; returns the server's answer, or throws an Error with a message to show.
async function mcSend(query, body) {
  let res;
  try {
    res = await net(`api/collections${query}`, body === undefined ? { method: "POST" }
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch { throw new Error("Can't reach the Pi. Changing collections needs a connection."); }
  if (!res.ok) throw new Error(res.status === 404 ? "That collection was deleted." : "That didn't work. Try again.");
  return res.json();
}

function mcPut(col) {  // the server's copy of one collection replaces ours
  const i = MC.list.findIndex((c) => c.id === col.id);
  if (i >= 0) MC.list[i] = col; else MC.list.push(col);
  mcCache();
}

const mcCount = (n) => `${n} verb${n === 1 ? "" : "s"}`;
const mcSorted = () => [...MC.list].sort((a, b) => a.title.localeCompare(b.title, "es", { sensitivity: "base" }));

// ---------- on the Verbs page

function renderMyCols() {
  const ul = mEl("my-cols-list");
  ul.innerHTML = "";
  for (const c of mcSorted()) {
    const li = document.createElement("li");
    li.innerHTML = '<a><span class="t"></span><span class="d"></span></a>';
    li.querySelector("a").href = `#/verbs/m/${c.id}`;
    li.querySelector(".t").textContent = c.title;
    li.querySelector(".d").textContent = mcCount(c.verbs.length);
    ul.append(li);
  }
  ul.hidden = !MC.list.length;
  mEl("my-cols-empty").hidden = !!MC.list.length;
}

// Called by showParts in verbs.js: the section shows with the collections list.
function showMyCols(on) {
  mEl("my-cols").hidden = !on;
  mEl("verbs-list-title").hidden = !on;
  if (!on) return;
  mcFromCache();
  renderMyCols();
  mcLoad().then(() => { if (!mEl("my-cols").hidden) renderMyCols(); });
}

// ---------- name a collection (new, or rename)

function mcAskName(title, value, save) {
  const dlg = mEl("mcname-dialog"), input = mEl("mcname-input"), btn = mEl("mcname-save"), err = mEl("mcname-error");
  mEl("mcname-title").textContent = title;
  input.value = value;
  err.hidden = true;
  btn.disabled = !value.trim();
  input.oninput = () => { btn.disabled = !input.value.trim(); };
  mEl("mcname-cancel").onclick = () => dlg.close();
  mEl("mcname-form").onsubmit = async (e) => {
    e.preventDefault();
    const name = input.value.trim();
    if (!name) return;
    btn.disabled = true;
    try { await save(name); dlg.close(); }
    catch (x) { err.textContent = x.message; err.hidden = false; btn.disabled = false; }
  };
  dlg.showModal();
  input.focus();
}

async function mcCreate(title, verb) {
  const col = await mcSend("", verb ? { title, verb } : { title });
  mcPut(col);
  return col;
}

// ---------- one collection (#/verbs/m/<id>)

async function showMyCol(id) {
  MC.colId = id;
  mEl("mycol-q").value = "";
  mEl("mycol-results").hidden = true;
  mcFromCache();
  renderMyCol();
  const ok = await mcLoad();
  if (MC.colId !== id) return;
  renderMyCol(ok ? "" : "Can't reach the Pi, so this is the copy saved on this phone. Changing it needs a connection.");
  dictIndex().then(() => { if (MC.colId === id) renderMyCol(); }).catch(() => {});  // the meanings
}

function renderMyCol(note) {
  const c = MC.list.find((x) => x.id === MC.colId);
  if (note !== undefined) { mEl("mycol-note").textContent = note; mEl("mycol-note").hidden = !note; }
  mEl("mycol-body").hidden = !c;
  if (!c) {
    mEl("mycol-title").textContent = "Collection";
    mEl("mycol-sub").textContent = "";
    if (MC.loaded) { mEl("mycol-note").textContent = "That collection doesn't exist any more."; mEl("mycol-note").hidden = false; }
    return;
  }
  mEl("mycol-title").textContent = c.title;
  mEl("mycol-sub").textContent = mcCount(c.verbs.length);
  const meaning = new Map((D.index || []).map((v) => [v.verb, v.en]));
  const irr = new Set((D.index || []).filter((v) => v.irr).map((v) => v.verb));
  const ul = mEl("mycol-verbs");
  ul.innerHTML = "";
  for (const v of c.verbs) {
    const li = document.createElement("li");
    li.className = "col-row";
    li.innerHTML = '<a><span class="t" lang="es"></span><span class="d"></span></a>'
      + '<button type="button" class="row-dl" aria-label="Remove"><svg viewBox="0 0 24 24"><path d="M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4z"/></svg></button>';
    li.querySelector("a").href = `#/verbs/d/${encodeURIComponent(v)}`;
    li.querySelector(".t").textContent = v;
    markIrr(li, irr.has(v));
    li.querySelector(".d").textContent = meaning.get(v) || "";
    li.querySelector("button").setAttribute("aria-label", `Remove ${v}`);
    li.querySelector("button").onclick = () => mcChange(c.id, { remove: v });
    ul.append(li);
  }
  ul.hidden = !c.verbs.length;
  mEl("mycol-empty").hidden = !!c.verbs.length;
  if (!mEl("mycol-results").hidden) renderMcResults();
}

// Add or remove a verb, or rename, from the collection page.
async function mcChange(id, change) {
  try { mcPut(await mcSend(`?id=${id}`, change)); renderMyCol(""); }
  catch (e) { renderMyCol(e.message); }
}

function renderMcResults() {
  const q = mEl("mycol-q").value, ul = mEl("mycol-results");
  ul.innerHTML = "";
  if (!q.trim()) { ul.hidden = true; return; }
  ul.hidden = false;
  if (!D.index) { ul.innerHTML = '<li class="dict-msg">Loading…</li>'; return; }
  const c = MC.list.find((x) => x.id === MC.colId);
  const found = dictSearch(q, 8);
  if (!found.length) { ul.innerHTML = '<li class="dict-msg">No verb found</li>'; return; }
  for (const v of found) {
    const has = c && c.verbs.includes(v.verb);
    const li = document.createElement("li");
    li.innerHTML = '<a><span class="t" lang="es"></span><span class="d"></span><span class="mc-plus"></span></a>';
    const a = li.querySelector("a");
    a.href = "#";
    li.querySelector(".t").textContent = v.verb;
    markIrr(li, !!v.irr);
    li.querySelector(".d").textContent = v.en;
    li.querySelector(".mc-plus").textContent = has ? "Added" : "Add";
    if (has) li.className = "added";
    a.onclick = (e) => {
      e.preventDefault();
      if (!has) mcChange(MC.colId, { add: v.verb });
    };
    ul.append(li);
  }
}

function mcTyped() {
  renderMcResults();
  if (!D.index) dictIndex().then(renderMcResults).catch(() => {
    mEl("mycol-results").innerHTML = '<li class="dict-msg">Couldn\'t load the dictionary. Are you online?</li>';
  });
}

// ---------- a verb's page: Add to collection

// Called by showDictVerb (dict.js) once the verb has loaded.
function dictVerbShown(verb) {
  MC.verb = verb;
  renderMcIn();
  mcLoad().then(() => { if (MC.verb === verb) renderMcIn(); });
}

function renderMcIn() {
  const names = mcSorted().filter((c) => c.verbs.includes(MC.verb)).map((c) => c.title);
  mEl("mc-in").textContent = names.length ? `In ${names.join(", ")}` : "";
  mEl("mc-in").hidden = !names.length;
}

function mcOpenDialog() {
  const dlg = mEl("mc-dialog"), verb = MC.verb;
  mEl("mc-dialog-verb").textContent = verb;
  mEl("mc-new-name").value = "";
  mEl("mc-new-make").disabled = true;
  mcDialogError("");
  renderMcDialog();
  dlg.showModal();
  mcLoad().then((ok) => { if (dlg.open) { renderMcDialog(); if (!ok) mcDialogError("Can't reach the Pi. Changing collections needs a connection."); } });
}

function mcDialogError(text) {
  mEl("mc-dialog-error").textContent = text;
  mEl("mc-dialog-error").hidden = !text;
}

function renderMcDialog() {
  const ul = mEl("mc-dialog-list"), verb = MC.verb;
  ul.innerHTML = "";
  for (const c of mcSorted()) {
    const li = document.createElement("li");
    li.innerHTML = '<label><input type="checkbox"><span class="t"></span><span class="d"></span></label>';
    const box = li.querySelector("input");
    box.checked = c.verbs.includes(verb);
    li.querySelector(".t").textContent = c.title;
    li.querySelector(".d").textContent = mcCount(c.verbs.length);
    box.onchange = async () => {
      box.disabled = true;
      mcDialogError("");
      try { mcPut(await mcSend(`?id=${c.id}`, box.checked ? { add: verb } : { remove: verb })); }
      catch (e) { box.checked = !box.checked; mcDialogError(e.message); }
      renderMcDialog();
      renderMcIn();
    };
    ul.append(li);
  }
  ul.hidden = !MC.list.length;
}

async function mcMakeInDialog() {
  const input = mEl("mc-new-name"), btn = mEl("mc-new-make"), name = input.value.trim();
  if (!name) return;
  btn.disabled = true;
  mcDialogError("");
  try { await mcCreate(name, MC.verb); input.value = ""; }
  catch (e) { mcDialogError(e.message); btn.disabled = false; }
  renderMcDialog();
  renderMcIn();
}

// ---------- setup

function initMyCols() {
  mEl("my-cols-new").onclick = () => mcAskName("New collection", "", async (name) => {
    const col = await mcCreate(name);
    location.hash = `#/verbs/m/${col.id}`;
  });
  mEl("mycol-rename").onclick = () => {
    const c = MC.list.find((x) => x.id === MC.colId);
    if (c) mcAskName("Rename collection", c.title, async (name) => { mcPut(await mcSend(`?id=${c.id}`, { title: name })); renderMyCol(""); });
  };
  mEl("mycol-delete").onclick = async () => {
    const c = MC.list.find((x) => x.id === MC.colId);
    if (!c || !confirm(`Delete “${c.title}”? The verbs stay in the dictionary.`)) return;
    try {
      await mcSend(`?id=${c.id}&delete=1`);
      MC.list = MC.list.filter((x) => x.id !== c.id);
      mcCache();
      location.hash = "#/verbs";
    } catch (e) { renderMyCol(e.message); }
  };
  const q = mEl("mycol-q");
  q.addEventListener("input", mcTyped);
  q.addEventListener("focus", () => { dictIndex().catch(() => {}); });
  q.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const first = mEl("mycol-results").querySelector("li:not(.added) a");
    if (first) first.click();
  });
  mEl("mc-add").onclick = mcOpenDialog;
  const name = mEl("mc-new-name");
  name.oninput = () => { mEl("mc-new-make").disabled = !name.value.trim(); };
  name.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); mcMakeInDialog(); } };
  mEl("mc-new-make").onclick = mcMakeInDialog;
  // A verb opened from one of my collections goes back to it.
  window.addEventListener("hashchange", (e) => {
    if (!location.hash.startsWith("#/verbs/d/")) return;
    const from = new URL(e.oldURL).hash;
    if (/^#\/verbs\/[mc]\/[^/]+$/.test(from)) mEl("dict-back").href = from;  // back to the collection
    else if (!from.startsWith("#/verbs/d/")) mEl("dict-back").href = "#/verbs";
  });
}
