// Verb dictionary: search every Spanish verb (from Wiktionary, built by
// dictionary.py into dict/) in Spanish or English, and browse one verb's
// conjugations in every tense.
//
//   Verbs page (#/verbs): a search box with suggestions as you type
//   #/verbs/d/<verb>: the verb page: meanings, gerund / participle, and the
//                     tense tables by mood (Indicative, Subjunctive, Imperative)
//
// dict/index.json is [[verb, short English, irregular 0/1]], most common first.
// It's fetched once (the service worker keeps a copy, so search works offline
// once it's been used); each verb's tables load when it's opened.

const D = { index: null, loading: null, token: 0 };
const dEl = (id) => document.getElementById(id);
const dFold = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function dictIndex() {
  if (D.index) return Promise.resolve(D.index);
  D.loading = D.loading || fetch("dict/index.json").then((r) => {
    if (!r.ok) throw new Error(r.status);
    return r.json();
  }).then((d) => {
    D.index = d.verbs.map(([verb, en, irr], rank) => ({
      verb, en, irr, rank, f: dFold(verb),
      // each meaning, folded, without a leading "to ": "to get up; to get out of bed" -> ["get up", "get out of bed"]
      senses: dFold(en).replace(/\([^)]*\)?/g, "").replace(/…$/, "").split(/[;,]/).map((x) => x.trim().replace(/^to /, "")).filter(Boolean),
    }));
    return D.index;
  }).catch((e) => { D.loading = null; throw e; });
  return D.loading;
}

// Ranked matches for what's typed: Spanish by the start of the verb, English by meaning.
//   0 the exact verb      1 an exact meaning ("eat" -> comer)      2 a verb starting with it
//   3 a meaning starting with it      4 a word in a meaning starting with it
// Ties keep the index order (most common first).
function dictSearch(q, limit = 12) {
  const s = dFold(q).trim().replace(/\s+/g, " ").replace(/^to /, "");
  if (!s || !D.index) return [];
  const wordStart = new RegExp(`(^|[\\s(/-])${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);
  const hits = [];
  for (const v of D.index) {
    let tier = v.f === s ? 0 : v.senses.includes(s) ? 1 : v.f.startsWith(s) ? 2
      : v.senses.some((x) => x.startsWith(s)) ? 3 : s.length > 2 && v.senses.some((x) => wordStart.test(x)) ? 4 : -1;
    if (tier >= 0) hits.push([tier, v.rank, v]);
  }
  hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return hits.slice(0, limit).map((h) => h[2]);
}

function renderDictResults() {
  const q = dEl("dict-q").value, ul = dEl("dict-results");
  dEl("dict-clear").hidden = !q;
  ul.innerHTML = "";
  if (!q.trim()) { ul.hidden = true; return; }
  if (!D.index) { ul.hidden = false; ul.innerHTML = '<li class="dict-msg">Loading…</li>'; return; }
  const found = dictSearch(q);
  ul.hidden = false;
  if (!found.length) { ul.innerHTML = '<li class="dict-msg">No verb found</li>'; return; }
  for (const v of found) {
    const li = document.createElement("li");
    li.innerHTML = '<a><span class="t" lang="es"></span><span class="d"></span></a>';
    li.querySelector("a").href = `#/verbs/d/${encodeURIComponent(v.verb)}`;
    li.querySelector(".t").textContent = v.verb;
    markIrr(li, !!v.irr);
    li.querySelector(".d").textContent = v.en;
    ul.append(li);
  }
}

function dictTyped() {
  if (!D.index) {
    renderDictResults();
    dictIndex().then(renderDictResults).catch(() => {
      if (!dEl("dict-q").value.trim()) return;
      dEl("dict-results").innerHTML = '<li class="dict-msg">Couldn\'t load the dictionary. Are you online?</li>';
    });
    return;
  }
  renderDictResults();
}

// ---------- the verb page

const PRONOUNS = ["yo", "tú", "él / ella / usted", "nosotros", "vosotros", "ellos / ellas / ustedes"];
const IMP_PRONOUNS = [null, "tú", "usted", "nosotros", "vosotros", "ustedes"];
const MOODS = ["Indicative", "Subjunctive", "Imperative"];

function dictMood() {
  try { return MOODS.includes(localStorage.getItem("dictMood")) ? localStorage.getItem("dictMood") : "Indicative"; } catch { return "Indicative"; }
}

async function showDictVerb(verb) {
  const token = ++D.token;
  dEl("dict-verb").textContent = verb;
  dEl("dict-sub").textContent = "";
  dEl("dict-body").hidden = true;
  dEl("dict-error").hidden = true;
  dEl("dict-loading").hidden = false;
  let d;
  try {
    const r = await fetch(`dict/v/${encodeURIComponent(verb)}.json`);
    if (!r.ok) throw new Error(r.status);
    d = await r.json();
  } catch (e) {
    if (token !== D.token) return;
    dEl("dict-loading").hidden = true;
    dEl("dict-error").textContent = String(e.message) === "404" ? `“${verb}” isn't in the dictionary.` : "Couldn't load this verb. Are you online?";
    dEl("dict-error").hidden = false;
    return;
  }
  if (token !== D.token) return;
  D.verb = d;
  dEl("dict-loading").hidden = true;
  dEl("dict-body").hidden = false;
  dEl("dict-sub").textContent = d.en[0] || "";

  const ol = dEl("dict-meanings");
  ol.innerHTML = "";
  d.en.forEach((m, i) => {
    const li = document.createElement("li");
    li.textContent = m;
    if (i >= 4) li.className = "more";
    ol.append(li);
  });
  ol.classList.remove("open");
  dEl("dict-more").hidden = d.en.length <= 4;
  dEl("dict-more").textContent = `${d.en.length - 4} more meaning${d.en.length - 4 > 1 ? "s" : ""}`;

  const facts = dEl("dict-facts");
  facts.innerHTML = "";
  const fact = (label, value, irr) => {
    const s = document.createElement("span");
    s.innerHTML = '<span class="k"></span> <span class="v" lang="es"></span>';
    s.firstChild.textContent = label;
    s.lastChild.textContent = value;
    if (irr) s.lastChild.classList.add("irr");
    facts.append(s);
  };
  if (d.ger) fact("Gerund", d.ger, d.ger_irr);
  if (d.pp) fact("Past participle", d.pp, d.pp_irr);
  if (d.irregular) { const s = document.createElement("span"); s.className = "dict-badge"; s.textContent = "Irregular"; facts.append(s); }
  if (d.base) {
    const s = document.createElement("span");
    s.innerHTML = 'Reflexive of <a lang="es"></a>';
    s.querySelector("a").textContent = d.base;
    s.querySelector("a").href = `#/verbs/d/${encodeURIComponent(d.base)}`;
    facts.append(s);
  }
  const wiki = dEl("dict-wiki");
  wiki.href = `https://en.wiktionary.org/wiki/${encodeURIComponent(d.base || d.verb)}#Spanish`;
  renderDictTables();
  dictVerbShown(d.verb);
  window.scrollTo(0, 0);
}

function renderDictTables() {
  const d = D.verb, mood = dictMood();
  if (!d) return;
  for (const m of MOODS) dEl(`dict-mood-${m}`).setAttribute("aria-checked", m === mood);
  const box = dEl("dict-tables");
  box.innerHTML = "";
  for (const t of d.tenses.filter((t) => t.mood === mood)) {
    const card = document.createElement("section");
    card.className = "dict-tense";
    card.innerHTML = '<h3></h3><table><tbody></tbody></table>';
    card.querySelector("h3").textContent = t.label;
    const body = card.querySelector("tbody");
    const labels = mood === "Imperative" ? IMP_PRONOUNS : PRONOUNS;
    t.forms.forEach((f, i) => {
      if (!labels[i]) return;
      const tr = document.createElement("tr");
      if (i === 4) tr.className = "vos";  // vosotros: Spain only
      tr.innerHTML = '<th scope="row"></th><td lang="es"></td>';
      tr.firstChild.textContent = labels[i];
      if (!f) { tr.lastChild.textContent = "—"; tr.lastChild.className = "none"; }
      else { tr.lastChild.textContent = f[0]; if (f[1]) tr.lastChild.className = "irr"; }
      body.append(tr);
    });
    box.append(card);
  }
}

function setDictMood(m) {
  try { localStorage.setItem("dictMood", m); } catch {}
  renderDictTables();
}

function initDict() {
  const q = dEl("dict-q");
  q.addEventListener("input", dictTyped);
  q.addEventListener("focus", () => { dictIndex().catch(() => {}); });
  q.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const first = dEl("dict-results").querySelector("a");
    if (first) { e.preventDefault(); q.blur(); location.hash = first.getAttribute("href"); }
  });
  dEl("dict-clear").onclick = () => { q.value = ""; renderDictResults(); q.focus(); };
  dEl("dict-more").onclick = () => { dEl("dict-meanings").classList.add("open"); dEl("dict-more").hidden = true; };
  for (const m of MOODS) dEl(`dict-mood-${m}`).onclick = () => setDictMood(m);
}
