// Recent words (#/words): Spanish / English pairs typed in by hand. Add, edit,
// delete, and see them all, newest first. They live on the Pi (api/words) so
// every device shares them; localStorage "words" keeps the last list seen, so it
// still shows offline (adding / editing / deleting need the Pi).
//
// Practice (#/words/practice): spaced repetition flashcards, see the scheduling
// section below. Reviews work offline: they're kept in "words" and their ids in
// "wordsUnsynced", and sent to the Pi the next time the words load.

const W = { list: [], editing: null, busy: false };
const wEl = (id) => document.getElementById(id);

function wCache(list) {
  try { localStorage.setItem("words", JSON.stringify(list)); } catch {}
}

// sub: undefined for the list, "practice" for flashcards
async function showWords(sub) {
  const practice = sub === "practice";
  wEl("words-view").hidden = practice;
  wEl("wordsp-view").hidden = !practice;
  try { W.list = JSON.parse(localStorage.getItem("words")) || []; } catch { W.list = []; }
  if (practice) wpStart(); else { wCancel(); renderWords(); }
  const ok = await wLoad();
  if (practice) { if (!P.done && !P.shown) wpStart(); return; }  // a session already under way keeps its cards
  wNote(ok ? "" : "Can't reach the Pi, so this is the list saved on this phone. Adding, editing and deleting need a connection.");
  renderWords();
}

// Send reviews made offline, then fetch the list. Returns false when the Pi can't be reached.
async function wLoad() {
  try {
    await wFlush();
    const res = await net("api/words", { cache: "no-store" });
    if (!res.ok) throw new Error(res.status);
    const fresh = await res.json();
    const pending = wUnsynced();
    // a review that still couldn't be sent keeps this phone's newer schedule
    W.list = fresh.map((w) => { const mine = pending.has(w.id) && W.list.find((x) => x.id === w.id);
      return mine && (mine.reviewed || 0) > (w.reviewed || 0) ? { ...w, ...wSched(mine) } : w; });
    wCache(W.list);
    return true;
  } catch { return false; }
}

function wUnsynced() {
  try { return new Set(JSON.parse(localStorage.getItem("wordsUnsynced")) || []); } catch { return new Set(); }
}
function wSetUnsynced(set) {
  try { localStorage.setItem("wordsUnsynced", JSON.stringify([...set])); } catch {}
}
const wSched = (w) => ({ due: w.due, interval: w.interval, ease: w.ease, reps: w.reps, lapses: w.lapses, reviewed: w.reviewed });

async function wSendReview(w) {
  const res = await net(`api/words?id=${encodeURIComponent(w.id)}&review=1`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(wSched(w)) });
  if (!res.ok && res.status !== 404) throw new Error(res.status);  // 404: deleted elsewhere, nothing to keep
}

async function wFlush() {
  const pending = wUnsynced();
  for (const id of [...pending]) {
    const w = W.list.find((x) => x.id === id);
    if (w && w.reviewed) await wSendReview(w);  // throws when offline: the rest wait for next time
    pending.delete(id);
    wSetUnsynced(pending);
  }
}

function wNote(text) {
  wEl("words-note").textContent = text;
  wEl("words-note").hidden = !text;
}

function renderWords() {
  renderWordsPractice();
  const n = W.list.length;
  wEl("words-sub").textContent = n ? `${n} word${n > 1 ? "s" : ""}` : "";
  const ul = wEl("words-list");
  ul.innerHTML = "";
  ul.hidden = !n;
  wEl("words-empty").hidden = !!n;
  for (const w of [...W.list].sort((a, b) => b.added - a.added)) {
    const li = document.createElement("li");
    li.className = "word-row" + (W.editing === w.id ? " editing" : "");
    li.innerHTML = `<div class="word-text"><span class="word-es" lang="es"></span><span class="word-en"></span></div>
      <button type="button" class="word-btn" aria-label="Edit"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17.2V21h3.8l11-11-3.8-3.8zM20.7 7a1 1 0 0 0 0-1.4l-2.3-2.3a1 1 0 0 0-1.4 0l-1.8 1.8 3.8 3.8z"/></svg></button>
      <button type="button" class="word-btn" aria-label="Delete"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6zM19 4h-3.5l-1-1h-5l-1 1H5v2h14z"/></svg></button>`;
    li.querySelector(".word-es").textContent = w.es;
    li.querySelector(".word-en").textContent = w.en;
    const due = document.createElement("span");
    due.className = "word-due";
    due.textContent = wDueLabel(w);
    li.querySelector(".word-text").append(due);
    const [edit, del] = li.querySelectorAll("button");
    edit.setAttribute("aria-label", `Edit ${w.es}`);
    del.setAttribute("aria-label", `Delete ${w.es}`);
    edit.onclick = () => wEdit(w);
    del.onclick = () => wDelete(w);
    ul.append(li);
  }
}

function wEdit(w) {
  W.editing = w.id;
  wEl("word-es").value = w.es;
  wEl("word-en").value = w.en;
  wEl("word-save").textContent = "Save";
  wEl("word-cancel").hidden = false;
  wEl("word-form-title").textContent = "Edit word";
  wValidate();
  renderWords();
  window.scrollTo({ top: 0, behavior: "smooth" });
  wEl("word-es").focus({ preventScroll: true });
}

function wCancel() {
  W.editing = null;
  wEl("word-es").value = wEl("word-en").value = "";
  wEl("word-save").textContent = "Add";
  wEl("word-cancel").hidden = true;
  wEl("word-form-title").textContent = "Add a word";
  wEl("word-error").hidden = true;
  wValidate();
}

function wValidate() {
  wEl("word-save").disabled = W.busy || !wEl("word-es").value.trim() || !wEl("word-en").value.trim();
}

function wError(text) {
  wEl("word-error").textContent = text;
  wEl("word-error").hidden = !text;
}

async function wSave(e) {
  e.preventDefault();
  const body = { es: wEl("word-es").value.trim(), en: wEl("word-en").value.trim() };
  if (!body.es || !body.en || W.busy) return;
  W.busy = true; wValidate(); wError("");
  const id = W.editing;
  try {
    const res = await net(id ? `api/words?id=${encodeURIComponent(id)}` : "api/words", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.status);
    const saved = await res.json();
    W.list = id ? W.list.map((w) => (w.id === id ? saved : w)) : [...W.list, saved];
    wCache(W.list);
    W.busy = false;
    wCancel();
    renderWords();
    if (!id) wEl("word-es").focus();  // ready for the next one
  } catch {
    W.busy = false; wValidate();
    wError(id ? "Couldn't save. Check the connection to the Pi and try again."
      : "Couldn't add it. Check the connection to the Pi and try again.");
  }
}

async function wDelete(w) {
  if (!confirm(`Delete “${w.es}”?`)) return;
  try {
    const res = await net(`api/words?id=${encodeURIComponent(w.id)}&delete=1`, { method: "POST" });
    if (!res.ok && res.status !== 404) throw new Error(res.status);  // 404: already gone
    W.list = W.list.filter((x) => x.id !== w.id);
    wCache(W.list);
    if (W.editing === w.id) wCancel();
    const pending = wUnsynced(); pending.delete(w.id); wSetUnsynced(pending);
    renderWords();
  } catch {
    alert("Couldn't delete it. Check the connection to the Pi and try again.");
  }
}

function initWords() {
  initWordsPractice();
  initAddFromPlayer();
  wEl("word-form").onsubmit = wSave;
  wEl("word-es").oninput = wEl("word-en").oninput = wValidate;
  wEl("word-cancel").onclick = () => { wCancel(); renderWords(); };
}

// ---------- spaced repetition
// Simplified SM-2 (the Anki family). Each word keeps reps (correct in a row),
// interval (days), ease (how fast the interval grows, 1.3-5, starts 2.5), lapses
// and due (epoch ms). New words have no "due" and count as due now.
// Ratings after seeing the answer:
//   Again  forgot it: reps and interval reset, ease -0.2, and it comes back
//          a few cards later in this session
//   Hard   new: 1 day; else interval x1.2; ease -0.15
//   Good   new: 1 day; second time: 3 days; else interval x ease
//   Easy   new: 4 days; else interval x ease x1.3; ease +0.15
// Due dates are at local midnight, so "tomorrow" means any time tomorrow.

const DAY = 86400000;
const isDue = (w, now = Date.now()) => !w.due || w.due <= now;

function midnightIn(days) {
  const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + days);
  return d.getTime();
}

// The next schedule for each rating: {again, hard, good, easy}
function wNext(w) {
  const reps = w.reps || 0, iv = w.interval || 0, ease = w.ease || 2.5, now = Date.now();
  const hard = reps ? Math.max(iv + 1, Math.round(iv * 1.2)) : 1;
  const good = Math.max(hard + (reps ? 1 : 0), reps === 0 ? 1 : reps === 1 ? 3 : Math.round(iv * ease));
  const easy = Math.max(good + 1, reps ? Math.round(iv * ease * 1.3) : 4);
  const at = (interval, e, r, lapses = w.lapses || 0) => ({ interval, ease: Math.min(5, Math.max(1.3, e)), reps: r,
    lapses, due: interval ? midnightIn(interval) : now, reviewed: now });
  return {
    again: at(0, ease - 0.2, 0, (w.lapses || 0) + (reps ? 1 : 0)),
    hard: at(hard, ease - 0.15, reps + 1),
    good: at(good, ease, reps + 1),
    easy: at(easy, ease + 0.15, reps + 1),
  };
}

function wDays(n) {
  if (n <= 0) return "again";
  if (n === 1) return "1 day";
  if (n < 30) return `${n} days`;
  if (n < 365) return `${Math.round(n / 30)} mo`;
  return `${(n / 365).toFixed(1).replace(/\.0$/, "")} yr`;
}

function wDueLabel(w) {
  if (!w.reviewed) return "New";
  if (isDue(w)) return "Due now";
  const days = Math.round((w.due - midnightIn(0)) / DAY);
  return days <= 1 ? "Due tomorrow" : `Due in ${wDays(days)}`;
}

// Practice panel on the list page
function renderWordsPractice() {
  const due = W.list.filter((w) => isDue(w)), btn = wEl("words-practice");
  wEl("words-practice-box").hidden = !W.list.length;
  btn.disabled = !due.length;
  const fresh = due.filter((w) => !w.reviewed).length, old = due.length - fresh;
  if (due.length) {
    wEl("words-practice-text").textContent = [old && `${old} to review`, fresh && `${fresh} new`].filter(Boolean).join(" · ");
  } else {
    const next = Math.min(...W.list.map((w) => w.due || Infinity));
    const n = W.list.filter((w) => w.due === next).length;
    const days = Math.round((next - midnightIn(0)) / DAY);
    wEl("words-practice-text").textContent = `All caught up. Next: ${days <= 1 ? "tomorrow" : `in ${wDays(days)}`}, ${n} word${n > 1 ? "s" : ""}`;
  }
}

// ---------- practice session
const P = { queue: [], done: 0, shown: false };

function wpFirst() {
  try { return localStorage.getItem("wordsFirst") === "en" ? "en" : "es"; } catch { return "es"; }
}

function wpStart() {
  const due = W.list.filter((w) => isDue(w));
  // reviews first (most overdue first), then new words in the order they were added
  due.sort((a, b) => (!!a.reviewed === !!b.reviewed) ? (a.reviewed ? a.due - b.due : a.added - b.added) : a.reviewed ? -1 : 1);
  P.queue = due.map((w) => w.id);
  P.done = 0; P.shown = false;
  wpRender();
}

function wpWord() {
  while (P.queue.length) {
    const w = W.list.find((x) => x.id === P.queue[0]);
    if (w) return w;
    P.queue.shift();  // deleted meanwhile
  }
  return null;
}

function wpRender() {
  const first = wpFirst(), w = wpWord();
  wEl("wp-first-es").setAttribute("aria-checked", first === "es");
  wEl("wp-first-en").setAttribute("aria-checked", first === "en");
  const left = P.queue.length;
  wEl("wordsp-sub").textContent = w ? `${left} left` : "";
  wEl("wp-card").hidden = wEl("wp-actions").hidden = !w;
  wEl("wp-done").hidden = !!w;
  if (!w) {
    const next = Math.min(...W.list.map((x) => x.due || Infinity));
    const days = Math.round((next - midnightIn(0)) / DAY);
    wEl("wp-done-title").textContent = P.done ? "All done for now" : W.list.length ? "Nothing to review" : "No words yet";
    wEl("wp-done-text").textContent = !W.list.length ? "Add some words first, then come back to practise them."
      : `${P.done ? `You reviewed ${P.done} word${P.done > 1 ? "s" : ""}. ` : ""}${isFinite(next) ? `Next review ${days <= 1 ? "tomorrow" : `in ${wDays(days)}`}.` : ""}`;
    return;
  }
  const other = first === "es" ? "en" : "es";
  wEl("wp-q-label").textContent = first === "es" ? "Spanish" : "English";
  wEl("wp-a-label").textContent = other === "es" ? "Spanish" : "English";
  wEl("wp-q").textContent = w[first];
  wEl("wp-q").lang = first;
  wEl("wp-a").textContent = w[other];
  wEl("wp-a").lang = other;
  wEl("wp-answer").hidden = !P.shown;
  wEl("wp-show").hidden = P.shown;
  wEl("wp-grades").hidden = !P.shown;
  wEl("wp-new").hidden = !!w.reviewed;
  if (P.shown) {
    const next = wNext(w);
    for (const k of ["again", "hard", "good", "easy"]) wEl(`wp-${k}-t`).textContent = k === "again" ? "soon" : wDays(next[k].interval);
  }
}

function wpShow() {
  if (!wpWord() || P.shown) return;
  P.shown = true;
  wpRender();
}

function wpGrade(k) {
  const w = wpWord();
  if (!w || !P.shown) return;
  Object.assign(w, wNext(w)[k]);
  wCache(W.list);
  const pending = wUnsynced(); pending.add(w.id); wSetUnsynced(pending);
  wSendReview(w).then(() => { const p = wUnsynced(); p.delete(w.id); wSetUnsynced(p); }).catch(() => {});
  P.queue.shift();
  if (k === "again") P.queue.splice(Math.min(3, P.queue.length), 0, w.id);  // see it again in a few cards
  else P.done++;
  P.shown = false;
  wpRender();
}

function wpSetFirst(lang) {
  try { localStorage.setItem("wordsFirst", lang); } catch {}
  P.shown = false;
  wpRender();
}

function initWordsPractice() {
  wEl("wp-show").onclick = wpShow;
  wEl("wp-card").onclick = wpShow;
  for (const k of ["again", "hard", "good", "easy"]) wEl(`wp-${k}`).onclick = () => wpGrade(k);
  wEl("wp-first-es").onclick = () => wpSetFirst("es");
  wEl("wp-first-en").onclick = () => wpSetFirst("en");
  wEl("wp-again-all").onclick = () => { location.hash = "#/words"; };
  document.addEventListener("keydown", (e) => {
    if (wEl("wordsp-view").hidden || e.target.closest("input, textarea")) return;
    if ((e.key === " " || e.key === "Enter") && !P.shown) { e.preventDefault(); wpShow(); }
    const k = { 1: "again", 2: "hard", 3: "good", 4: "easy" }[e.key];
    if (k && P.shown) { e.preventDefault(); wpGrade(k); }
  });
}

// ---------- add a word from the player
// Select a word or phrase in the sentence shown while a video plays: a button at
// the bottom offers to add it. The add window has the selection filled in, and
// the other language's sentence as tappable words to build the translation.
// While text is selected (or the window is open) the sentence stops changing,
// and the audio pauses while the window is open.

const AW = { pick: null, open: false, resume: false, hideTimer: null };

function wordPickActive() { return AW.open || !!AW.pick; }

function awSelection() {
  const sel = document.getSelection();
  if (!sel || sel.isCollapsed || wEl("player-view").hidden) return null;
  const text = sel.toString().replace(/\s+/g, " ").trim().replace(/^[¿¡"“«(]+|[.,;:!?"”»)]+$/g, "");
  if (!text || text.length > 200) return null;
  for (const lang of ["es", "en"]) {
    const el = wEl(`${lang}-text`);
    if (el.contains(sel.anchorNode) && el.contains(sel.focusNode))
      return { lang, text, es: wEl("es-text").textContent, en: wEl("en-text").textContent };
  }
  return null;
}

function awSelectionChanged() {
  if (AW.open) return;
  const pick = awSelection();
  clearTimeout(AW.hideTimer);
  if (pick) {
    AW.pick = pick;
    wEl("addw-label").textContent = `Add “${pick.text.length > 28 ? pick.text.slice(0, 27) + "…" : pick.text}” to words`;
    wEl("addw-bar").hidden = false;
    wEl("addw-bar").classList.remove("added");
    return;
  }
  // Tapping the button can clear the selection first: keep it a moment so the tap still lands.
  AW.hideTimer = setTimeout(() => { AW.pick = null; if (!wEl("addw-bar").classList.contains("added")) wEl("addw-bar").hidden = true; }, 400);
}

const awWords = (sentence) => sentence.split(/\s+/).map((w) => w.replace(/^[¿¡"“«(\-–—]+|[.,;:!?"”»)\-–—…]+$/g, "")).filter(Boolean);

function awOpen() {
  const pick = AW.pick;
  if (!pick || AW.open) return;
  clearTimeout(AW.hideTimer);
  AW.open = true;
  wEl("addw-bar").hidden = true;
  const other = pick.lang === "es" ? "en" : "es";
  wEl(`addw-${pick.lang}`).value = pick.text;
  wEl(`addw-${other}`).value = "";
  wEl("addw-error").hidden = true;
  // the other sentence, word by word: tapping words builds the other field (in sentence order)
  const chips = wEl("addw-chips");
  chips.innerHTML = "";
  const words = awWords(pick[other]);
  wEl("addw-hint").textContent = words.length ? `Tap words from the ${other === "es" ? "Spanish" : "English"} sentence, or type:` : "";
  const picked = new Set();
  words.forEach((w, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "addw-chip";
    b.textContent = w;
    b.lang = other;
    b.onclick = () => {
      picked.has(i) ? picked.delete(i) : picked.add(i);
      b.classList.toggle("on", picked.has(i));
      wEl(`addw-${other}`).value = [...picked].sort((a, b) => a - b).map((k) => words[k]).join(" ");
      awValidate();
    };
    chips.append(b);
  });
  awValidate();
  const audio = document.getElementById("audio");
  AW.resume = !!audio && !audio.paused;
  if (audio) audio.pause();
  document.getSelection().removeAllRanges();
  wEl("addw-dialog").showModal();
}

function awValidate() {
  wEl("addw-save").disabled = !wEl("addw-es").value.trim() || !wEl("addw-en").value.trim();
}

async function awSubmit(e) {
  e.preventDefault();
  const body = { es: wEl("addw-es").value.trim(), en: wEl("addw-en").value.trim() };
  if (!body.es || !body.en) return;
  wEl("addw-save").disabled = true;
  try {
    const res = await net("api/words", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(res.status);
    const saved = await res.json();
    try { W.list = JSON.parse(localStorage.getItem("words")) || W.list; } catch {}
    W.list = [...W.list.filter((w) => w.id !== saved.id), saved];
    wCache(W.list);
    wEl("addw-dialog").close("added");
    wEl("addw-label").textContent = `Added “${saved.es}” to words`;
    wEl("addw-bar").classList.add("added");
    wEl("addw-bar").hidden = false;
    setTimeout(() => { wEl("addw-bar").hidden = true; wEl("addw-bar").classList.remove("added"); }, 2200);
  } catch {
    wEl("addw-error").textContent = "Couldn't add it. Check the connection to the Pi and try again.";
    wEl("addw-error").hidden = false;
    awValidate();
  }
}

function awClosed() {
  AW.open = false;
  AW.pick = null;
  if (wEl("addw-bar").classList.contains("added") === false) wEl("addw-bar").hidden = true;
  const audio = document.getElementById("audio");
  if (AW.resume && audio && !wEl("player-view").hidden) audio.play().catch(() => {});
  AW.resume = false;
}

function initAddFromPlayer() {
  document.addEventListener("selectionchange", awSelectionChanged);
  const open = wEl("addw-open");
  open.addEventListener("pointerdown", (e) => { e.preventDefault(); awOpen(); });  // before the tap clears the selection
  open.onclick = awOpen;
  wEl("addw-form").addEventListener("submit", awSubmit);
  wEl("addw-es").oninput = wEl("addw-en").oninput = awValidate;
  wEl("addw-cancel").onclick = () => wEl("addw-dialog").close();
  wEl("addw-dialog").addEventListener("close", awClosed);
  wEl("addw-dialog").addEventListener("click", (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
  window.addEventListener("hashchange", () => { if (!AW.open) { AW.pick = null; wEl("addw-bar").hidden = true; } });
}
