// Verbs + prepositions (#/preps): verbs whose preposition isn't the one English
// would use (pensar EN, enamorarse DE, casarse CON...), grouped by preposition,
// one sentence each in Spanish and English (preps.py -> verbs/preps.json).
//
// Tap a sentence: the English (if "Say the English" is on), then the Spanish.
// Play all: every sentence in order, with a pause to repeat after each.
//
// The list and its clips are also put in the verbs download cache the first
// time the page opens online, so it works offline after that.

const PR = { data: null, audio: null, queue: [], row: null, all: false, token: 0 };
const pEl = (id) => document.getElementById(id);
const PREP_GAP = 0.6;     // English -> Spanish (s)
const PREP_REPEAT = 2.0;  // after the Spanish in Play all: time to repeat it (s)

async function showPreps() {
  pEl("preps-error").hidden = true;
  if (PR.data) return;
  pEl("preps-loading").hidden = false;
  try {
    const res = await fetch("verbs/preps.json", { cache: "no-cache" });
    if (!res.ok) throw new Error(res.status);
    PR.data = await res.json();
  } catch {
    pEl("preps-loading").hidden = true;
    pEl("preps-error").textContent = "Couldn't load the prepositions. Are you online?";
    pEl("preps-error").hidden = false;
    return;
  }
  pEl("preps-loading").hidden = true;
  renderPreps();
  savePrepsOffline();
}

function prepSpanish(el, it) {
  it.parts.forEach(([text, kind], i) => {
    if (i) el.append(" ");
    if (!kind) { el.append(text); return; }
    const [, word, punct] = text.match(/^(.*?)([.,;:!?]*)$/);
    const span = document.createElement("span");
    span.className = kind === "p" ? "hl-p" : "hl-v";
    span.textContent = word;
    el.append(span, punct);
  });
}

function renderPreps() {
  const list = pEl("preps-list"), jump = pEl("preps-jump");
  list.innerHTML = jump.innerHTML = "";
  for (const g of PR.data.groups) {
    const a = document.createElement("a");
    a.href = `#/preps`;
    a.textContent = g.title;
    a.onclick = (e) => { e.preventDefault(); pEl(`preps-g-${g.id}`).scrollIntoView({ behavior: "smooth" }); };
    jump.append(a);
    const sec = document.createElement("section");
    sec.className = "preps-group";
    sec.id = `preps-g-${g.id}`;
    sec.innerHTML = '<h3 lang="es"></h3><p class="sub"></p>';
    sec.querySelector("h3").textContent = g.title;
    sec.querySelector("p").textContent = g.note;
    for (const it of g.items) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "read-row";
      row.innerHTML = '<span class="prep-head"><span class="prep-verb" lang="es"></span><span class="prep-mean"></span></span>'
        + '<span class="read-es" lang="es"></span><span class="read-en"></span><span class="prep-trap"></span>';
      // "pensar en": the preposition in bold
      const [verb, ...prep] = it.verb.split(" ");
      const vEl = row.querySelector(".prep-verb");
      if (prep.length && g.id !== "none") {
        vEl.append(it.verb.slice(0, it.verb.length - prep[prep.length - 1].length));
        const b = document.createElement("b"); b.textContent = prep[prep.length - 1]; vEl.append(b);
      } else vEl.textContent = verb;
      row.querySelector(".prep-mean").textContent = it.meaning;
      prepSpanish(row.querySelector(".read-es"), it);
      row.querySelector(".read-en").textContent = it.en;
      const trap = row.querySelector(".prep-trap");
      trap.textContent = it.trap;
      trap.hidden = !it.trap;
      row.onclick = () => { prepsStopAll(); prepPlay(it, row, false); };
      it.row = row;
      sec.append(row);
    }
    list.append(sec);
  }
}

const prepsEnglish = () => pEl("preps-english").checked;

// Play one item's clips; resolves true when it finished, false when interrupted.
function prepPlay(it, row, inAll) {
  const token = ++PR.token;
  const a = PR.audio || (PR.audio = new Audio());
  document.querySelectorAll("#preps-list .playing").forEach((r) => r.classList.remove("playing"));
  row.classList.add("playing");
  const steps = [...(prepsEnglish() ? [it.en_clip, PREP_GAP] : []), it.clip, ...(inAll ? [PREP_REPEAT] : [])];
  return new Promise((resolve) => {
    const next = () => {
      if (token !== PR.token) return resolve(false);
      if (!steps.length) { if (!inAll) row.classList.remove("playing"); return resolve(true); }
      const s = steps.shift();
      if (typeof s === "number") { setTimeout(next, s * 1000); return; }
      a.onended = next;
      a.onerror = () => { if (token === PR.token) { stopPreps(); resolve(false); } };
      a.src = `verbs/${s}`;
      a.playbackRate = Number(localStorage.getItem("speed")) || 1;
      a.play().catch(() => { if (token === PR.token) { stopPreps(); resolve(false); } });
    };
    next();
  });
}

async function prepsPlayAll() {
  if (PR.all) { stopPreps(); return; }
  if (!PR.data) return;
  PR.all = true;
  renderPrepsAll();
  // start from the sentence last tapped, or the top
  const items = PR.data.groups.flatMap((g) => g.items);
  let i = Math.max(0, items.findIndex((it) => it.row.classList.contains("playing")));
  for (; i < items.length && PR.all; i++) {
    items[i].row.scrollIntoView({ block: "center", behavior: "smooth" });
    if (!(await prepPlay(items[i], items[i].row, true))) return;
  }
  stopPreps();
}

function renderPrepsAll() {
  pEl("preps-all").classList.toggle("on", PR.all);
  pEl("preps-all-label").textContent = PR.all ? "Stop" : "Play all";
}

function prepsStopAll() {
  PR.all = false;
  renderPrepsAll();
}

function stopPreps() {
  PR.token++;
  PR.all = false;
  if (PR.audio) PR.audio.pause();
  document.querySelectorAll("#preps-list .playing").forEach((r) => r.classList.remove("playing"));
  renderPrepsAll();
}

// Keep the list and its clips in the verbs cache (which app updates don't clear).
async function savePrepsOffline() {
  if (!("caches" in window) || !navigator.onLine) return;
  try {
    const cache = await caches.open(VERBS_CACHE);
    const url = (p) => new URL(`verbs/${p}`, location.href).href;
    const clips = PR.data.groups.flatMap((g) => g.items.flatMap((it) => [it.en_clip, it.clip]));
    for (const c of clips) {
      if (await cache.match(url(c))) continue;
      const res = await fetch(`${url(c)}?dl=${Date.now()}`);
      if (!res.ok) return;
      await cache.put(url(c), new Response(await res.blob(), { headers: { "Content-Type": "audio/mpeg" } }));
    }
    const strip = JSON.stringify(PR.data, (k, v) => (k === "row" ? undefined : v));
    await cache.put(url("preps.json"), new Response(strip, { headers: { "Content-Type": "application/json" } }));
  } catch {}
}

function initPreps() {
  pEl("preps-all").onclick = prepsPlayAll;
  try { pEl("preps-english").checked = localStorage.getItem("prepsEnglish") !== "0"; } catch {}
  pEl("preps-english").onchange = () => { try { localStorage.setItem("prepsEnglish", pEl("preps-english").checked ? "1" : "0"); } catch {} };
}
