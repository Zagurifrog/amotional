/* =====================================================================
   Amotional — council chat, Grok-style multi-agent flow.
   Amy leads and routes, every emotion works its own mission in its own tab,
   Kore gives the final answer.
   Demo mode plays scenarios.js. Live mode runs on the visitor's own Claude
   key through live.js; the key lives only in the `apiKey` variable below.
   ===================================================================== */
(() => {
"use strict";

const FEEDBACK_KEY = "PASTE_WEB3FORMS_ACCESS_KEY_HERE";   // free key from https://web3forms.com

const CAST = window.CAST, SCEN = window.SCENARIOS, TWINS = window.TWINS, Live = window.Live;
const $ = s => document.querySelector(s);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

const VERDICT = {
  go:   { label: "GO",              c: "#8fcfa6" },
  nogo: { label: "NO-GO",           c: "#e09494" },
  cond: { label: "GO · עם תנאים",   c: "#e2c38a" }
};
const EFFORT = { low: { n: 1, he: "מאמץ נמוך" }, mid: { n: 2, he: "מאמץ בינוני" }, high: { n: 3, he: "מועצה מלאה" } };

/* ---------------- state ---------------- */
let apiKey = null;          // live key: this variable only, never stored
let mode = "council";       // council | twins
let runId = 0;              // bumps on reset/stop; stale runs stop
let busy = false;
let history = [];           // live follow-ups: [{ q, a }], last HISTORY_MAX only
const HISTORY_MAX = 6;
let lastAsk = null;         // for retry
const controllers = new Set();
const activeThinks = new Set();   // stop functions of thinking blocks still running
const mdCache = new Map();

/* ---------------- tiny DOM helpers ---------------- */
function h(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
function avatar(id, cls = "") {
  const a = CAST[id], d = h("span", "av " + cls);
  d.style.setProperty("--c", a.c);
  const img = h("img"); img.src = `assets/characters/${a.img}.webp`; img.alt = ""; img.loading = "lazy";
  if (a.pos) img.style.objectPosition = a.pos;
  d.append(img); d.setAttribute("aria-hidden", "true");
  return d;
}
function svg(path) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.innerHTML = path;   // static icon paths only, never data
  return s;
}
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("on"), 2800); }

const scroller = $("#scroll");
let pinned = true;
scroller.addEventListener("scroll", () => { pinned = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120; });
function follow() { if (pinned) scroller.scrollTop = scroller.scrollHeight; }

/* ---------------- run control ---------------- */
class Cancel extends Error {}
function guard(id) { if (id !== runId) throw new Cancel(); }
function sleep(ms, id) {
  return new Promise((res, rej) => {
    if (reduced) return id === runId ? res() : rej(new Cancel());
    setTimeout(() => id === runId ? res() : rej(new Cancel()), ms);
  });
}
async function type(node, text, id, cps = 30) {
  guard(id);
  if (reduced) { node.textContent = text; follow(); return; }
  node.classList.add("cursor");
  const total = Math.min(6500, text.length * (1000 / cps));
  const tick = 28, step = Math.max(1, Math.round(text.length / (total / tick)));
  for (let i = 0; i <= text.length; i += step) {
    node.textContent = text.slice(0, i);
    const ch = text[i - 1];
    follow();
    await sleep(".,?!:".includes(ch) ? tick * 5 : tick, id);
  }
  node.textContent = text;
  node.classList.remove("cursor");
}
function newRun() {
  runId++;
  controllers.forEach(c => c.abort());
  controllers.clear();
  activeThinks.forEach(stop => stop("נעצר"));
  document.querySelectorAll("#thread .cursor").forEach(n => n.classList.remove("cursor"));
  setBusy(false);
  return runId;
}
function signal() { const c = new AbortController(); controllers.add(c); return c.signal; }
function setBusy(b) {
  busy = b;
  document.body.classList.toggle("is-busy", b);
  const send = composer.querySelector(".send");
  send.setAttribute("aria-label", b ? "עצירה" : "שליחה");
  send.replaceChildren(svg(b ? '<rect x="7" y="7" width="10" height="10" rx="2"/>' : '<path d="M12 19V5M5 12l7-7 7 7"/>'));
}

/* ---------------- agent definitions (agents/<id>.md) ---------------- */
async function agentMd(id) {
  if (mdCache.has(id)) return mdCache.get(id);
  try {
    const r = await fetch(`agents/${id}.md`);
    if (r.ok) { const text = await r.text(); mdCache.set(id, text); return text; }
  } catch (_) { /* file:// or offline: use the cast summary, try the file again next time */ }
  return `# ${CAST[id].he}\nהמשימה: ${CAST[id].mission}\n${CAST[id].short}`;
}

/* Skills an agent's definition lists (agents/skills/<name>/SKILL.md) */
const skillCache = new Map();
async function agentSkills(id) {
  const out = [];
  for (const name of Live.skillNames(await agentMd(id))) {
    if (!skillCache.has(name)) {
      try {
        const r = await fetch(`agents/skills/${name}/SKILL.md`);
        if (r.ok) skillCache.set(name, await r.text());
      } catch (_) { /* offline: the agent runs on its definition alone */ }
    }
    if (skillCache.has(name)) out.push({ name, text: skillCache.get(name) });
  }
  return out;
}

/* ---------------- views ---------------- */
function showHome() {
  document.body.classList.add("is-home");
  $("#home").hidden = false; $("#thread").hidden = true; $("#dock").hidden = true;
  $("#slotHome").append(composer);
  $("#topTitle").textContent = "";
  renderChips();
  setTimeout(() => input.focus(), 30);
}
function showThread() {
  if (!document.body.classList.contains("is-home")) return;
  document.body.classList.remove("is-home");
  $("#home").hidden = true; $("#thread").hidden = false; $("#dock").hidden = false;
  $("#slotDock").append(composer);
}
function resetChat() {
  newRun();
  history = []; lastAsk = null;
  $("#thread").replaceChildren();
  showHome();
}

function renderChips() {
  const box = $("#chips"); box.replaceChildren();
  $("#heroSub").textContent = mode === "twins" ? "נתיב מהיר: אופטימו ופסימו, שני צדדים של המטבע." : "היי, אני איימי. מה עובר לך בראש?";
  const items = mode === "twins" ? TWINS.map(t => ({ label: t.q, run: () => ask(t.q, t) })) : SCEN.map(s => ({ label: s.title, run: () => ask(s.prompt, s) }));
  items.forEach(it => { const b = h("button", "chip", it.label); b.type = "button"; b.onclick = it.run; box.append(b); });
}
function renderHistory() {
  const box = $("#history"); box.replaceChildren();
  SCEN.forEach(s => {
    const b = h("button", "rail-item hist", s.title); b.type = "button";
    b.onclick = () => { closeRail(); if (mode !== "council") setMode("council"); ask(s.prompt, s); };
    box.append(b);
  });
}

/* ---------------- composer ---------------- */
const composer = $("#tplComposer").content.firstElementChild.cloneNode(true);
const input = composer.querySelector("textarea");
const menu = composer.querySelector(".mode-menu");
function grow() { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 200) + "px"; }
input.addEventListener("input", grow);
input.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); composer.requestSubmit(); } });
composer.addEventListener("submit", e => {
  e.preventDefault();
  if (busy) { stopRun(); return; }
  const q = input.value.trim();
  if (!q) return;
  input.value = ""; grow();
  ask(q, null);
});
composer.querySelector('[data-act="mode"]').onclick = () => { menu.hidden = !menu.hidden; };
menu.addEventListener("click", e => { const b = e.target.closest("[data-mode]"); if (!b) return; menu.hidden = true; setMode(b.dataset.mode); });
document.addEventListener("click", e => { if (!composer.contains(e.target)) menu.hidden = true; });
composer.querySelector('[data-act="live"]').onclick = () => apiKey ? toast("Live פעיל. אפשר לשכוח את המפתח מהתפריט.") : openKey();

function setMode(m) {
  mode = m;
  const lbl = m === "twins" ? "נתיב מהיר" : "מועצה";
  composer.querySelector(".c-pill .lbl").textContent = lbl;
  composer.classList.toggle("twins", m === "twins");
  input.placeholder = m === "twins" ? "שאלה לאופטימו ולפסימו…" : "מה עובר לך בראש?";
  if (document.body.classList.contains("is-home")) renderChips();
}

function stopRun() {
  const t = $("#thread").lastElementChild;
  newRun();
  if (t && t.classList.contains("turn") && !t.dataset.done) {
    t.dataset.done = "1";
    const note = h("p", "note", "נעצר.");
    t.append(note);
  }
}

/* ---------------- one entry point ---------------- */
function ask(q, script) {
  if (busy) { toast("רגע, המועצה עוד באמצע."); return; }
  showThread();
  lastAsk = { q, script, mode };
  $("#topTitle").textContent = script && script.title ? script.title : q.length > 48 ? q.slice(0, 48) + "…" : q;
  if (mode === "twins") return apiKey ? liveTwins(q) : demoTwins(q, script);
  if (apiKey) return liveCouncil(q);
  if (script) return demoCouncil(script);
  return demoFreeText(q);
}

function retry(again) { setMode(again.mode); ask(again.q, again.script); }

function userMsg(text) {
  const row = h("div", "msg-user"); row.append(h("div", "bubble", text));
  $("#thread").append(row); pinned = true; follow();
}

/* ---------------- the thinking block (Grok-style agent tabs) ---------------- */
function Think(parent) {
  const box = h("div", "think open");
  const hd = h("button", "think-hd"); hd.type = "button"; hd.setAttribute("aria-expanded", "true");
  const stack = h("span", "stack");
  const lbl = h("span", "think-lbl", "חושבים");
  const secs = h("span", "secs en", "0s");
  const chev = svg('<path d="m6 9 6 6 6-6"/>'); chev.classList.add("chev");
  hd.append(stack, lbl, secs, chev);
  const body = h("div", "think-body");
  const tabs = h("div", "tabs"); tabs.setAttribute("role", "tablist");
  const meta = h("div", "meta");
  const panes = h("div", "panes");
  body.append(tabs, meta, panes);
  box.append(hd, body);
  parent.append(box);

  const agents = new Map();
  let active = null, userPicked = false, t0 = performance.now(), timer = null;
  timer = setInterval(() => { secs.textContent = Math.floor((performance.now() - t0) / 1000) + "s"; }, 250);
  hd.onclick = () => { const open = box.classList.toggle("open"); hd.setAttribute("aria-expanded", String(open)); };

  function select(id, byUser) {
    if (byUser) userPicked = true;
    if (!byUser && userPicked) return;
    active = id;
    agents.forEach((a, k) => { a.tab.setAttribute("aria-selected", String(k === id)); a.pane.hidden = k !== id; });
    box.style.setProperty("--accent", CAST[id].c);
  }

  const api = {
    box,
    add(id) {
      if (agents.has(id)) return agents.get(id);
      const a = CAST[id];
      const tab = h("button", "tab"); tab.type = "button"; tab.setAttribute("role", "tab"); tab.dataset.status = "wait";
      tab.style.setProperty("--c", a.c);
      const st = h("span", "st");
      tab.append(avatar(id, "sm"), h("span", "nm", a.he), st);
      tab.onclick = () => { box.classList.add("open"); select(id, true); };
      tabs.append(tab);
      const sa = avatar(id, "xs"); sa.dataset.k = id; stack.append(sa);
      const pane = h("div", "pane"); pane.hidden = true; pane.setAttribute("role", "tabpanel");
      const top = h("div", "pane-hd");
      const who = h("div", "who");
      const name = h("b", null, a.he); const en = h("span", "en", a.en);
      who.append(name, en, h("small", null, a.role));
      top.append(avatar(id, "md"), who);
      const mission = h("div", "mission"); mission.append(h("span", "k", "המשימה"), h("span", null, a.mission));
      const list = h("div", "entries");
      pane.append(top, mission, list);
      panes.append(pane);
      const rec = { tab, st, pane, list, sa };
      agents.set(id, rec);
      if (!active) select(id);
      return rec;
    },
    status(id, s, conf) {
      const r = api.add(id);
      r.tab.dataset.status = s; r.sa.dataset.status = s;
      r.st.textContent = s === "done" && conf != null ? conf + "%" : s === "fail" ? "!" : "";
      if (s === "work") select(id);
    },
    entry(id, label, brief) {
      const r = api.add(id);
      const e = h("div", "entry");
      if (label) e.append(h("div", "e-lbl", label));
      if (brief) { const b = h("div", "brief"); b.append(h("span", "k", "התדריך של איימי"), h("span", null, brief)); e.append(b); }
      const text = h("div", "e-text");
      e.append(text);
      r.list.append(e);
      return {
        text,
        shimmer(on) { text.classList.toggle("shimmer", on); if (on) text.textContent = "חושב…"; },
        confidence(n) {
          if (n == null) return;
          const c = h("div", "conf"); const bar = h("i"); bar.style.width = n + "%";
          const track = h("span", "track"); track.append(bar);
          c.append(h("span", "k", "ביטחון"), track, h("b", "en", n + "%"));
          e.append(c);
        },
        error(msg) { const x = h("div", "e-err", msg); e.append(x); }
      };
    },
    meta(trust, effort) {
      meta.replaceChildren();
      if (trust) { const c = h("span", "c-chip trust"); c.append(h("i"), h("span", null, trust)); meta.append(c); }
      if (effort && EFFORT[effort]) {
        const m = h("span", "effort"); const bars = h("span", "bars");
        for (let i = 1; i <= 3; i++) bars.append(h("i", i <= EFFORT[effort].n ? "on" : ""));
        m.append(bars, h("span", null, EFFORT[effort].he)); meta.append(m);
      }
    },
    finish(label) {
      clearInterval(timer); activeThinks.delete(stop);
      const s = Math.max(1, Math.round((performance.now() - t0) / 1000));
      const n = agents.size;
      lbl.textContent = label || `חשבו ${s} שניות · ${n} סוכנים`;
      secs.textContent = "";
      box.classList.add("done");
      box.classList.remove("open"); hd.setAttribute("aria-expanded", "false");
    },
    select
  };
  const stop = msg => { clearInterval(timer); activeThinks.delete(stop); if (!box.classList.contains("done")) { lbl.textContent = msg; secs.textContent = ""; } };
  activeThinks.add(stop);
  box._stop = stop;
  return api;
}

function Turn() {
  const node = h("article", "turn");
  $("#thread").append(node);
  return node;
}

function answerBlock(turn) {
  const a = h("div", "answer");
  const head = h("div", "a-hd"); head.append(avatar("kore", "sm"), h("b", null, "קור"), h("span", "en", "Kore · final answer"));
  const verdict = h("span", "verdict"); verdict.hidden = true;
  const title = h("p", "a-title");
  const body = h("p", "a-body");
  a.append(head, verdict, title, body);
  turn.append(a);
  return {
    verdict(v) { const d = VERDICT[v] || VERDICT.cond; verdict.textContent = d.label; verdict.style.setProperty("--c", d.c); verdict.hidden = false; },
    title, body
  };
}

function actions(turn, { text, retry, more }) {
  const row = h("div", "actions");
  const copy = h("button", "act"); copy.type = "button"; copy.setAttribute("aria-label", "העתקה");
  copy.append(svg('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>'));
  copy.onclick = async () => { try { await navigator.clipboard.writeText(text()); toast("הועתק"); } catch (_) { toast("לא הצלחתי להעתיק"); } };
  row.append(copy);
  if (retry) {
    const r = h("button", "act"); r.type = "button"; r.setAttribute("aria-label", "שוב");
    r.append(svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5"/>'));
    r.onclick = retry; row.append(r);
  }
  turn.append(row);
  if (more) {
    const box = h("div", "more");
    SCEN.filter(s => s !== more).slice(0, 3).forEach(s => { const b = h("button", "chip", s.title); b.type = "button"; b.onclick = () => ask(s.prompt, s); box.append(b); });
    turn.append(box);
  }
  follow();
}

function failBox(turn, msg, canRetry) {
  const box = h("div", "fail"); box.append(h("span", null, msg));
  if (canRetry && lastAsk) {
    const b = h("button", "btn", "נסו שוב"); b.type = "button";
    const again = lastAsk;
    b.onclick = () => { box.remove(); retry(again); };
    box.append(b);
  }
  turn.append(box); follow();
}

/* ---------------- demo: council ---------------- */
async function demoCouncil(sc) {
  const id = newRun(); setBusy(true);
  userMsg(sc.prompt);
  const turn = Turn(), think = Think(turn);
  try {
    think.status("amy", "work");
    await sleep(500, id);
    await type(think.entry("amy", "מה באמת נשאל").text, sc.amy.read, id);
    await type(think.entry("amy", "את מי אני קוראת, ולמה").text, sc.amy.route, id);
    think.meta(sc.trust, sc.effort);
    think.status("amy", "done");
    const order = [...new Set([...(sc.memory ? ["sadness"] : []), ...sc.calls.map(c => c.agent)])];
    order.forEach(k => think.add(k));
    think.add("kore");
    if (sc.memory) {
      think.status("sadness", "work");
      const m = think.entry("sadness", "זיכרון", sc.memory.brief);
      await sleep(400, id);
      await type(m.text, sc.memory.text, id);
      think.status("sadness", "done");
    }
    await Promise.all(sc.calls.map(async (c, i) => {
      await sleep(i * 420, id);
      think.status(c.agent, "work");
      const e = think.entry(c.agent, c.agent === "sadness" && sc.memory ? "משימה" : null, c.brief);
      e.shimmer(true);
      await sleep(700 + i * 150, id);
      e.shimmer(false);
      await type(e.text, c.answer, id, 34);
      e.confidence(c.confidence);
      think.status(c.agent, "done", c.confidence);
    }));
    await korePane(think, sc.calls.map(c => ({ agent: c.agent, confidence: c.confidence, takeaway: c.takeaway })), id);
    think.finish();
    const a = answerBlock(turn);
    a.verdict(sc.kore.verdict);
    await type(a.title, sc.kore.text, id);
    await type(a.body, sc.kore.reason, id);
    turn.dataset.done = "1";
    actions(turn, { text: () => `${sc.kore.text}\n${sc.kore.reason}`, more: sc });
  } catch (e) { if (!(e instanceof Cancel)) throw e; }
  finally { if (id === runId) setBusy(false); }
}

async function korePane(think, rows, id) {
  think.status("kore", "work");
  const e = think.entry("kore", "שוקל לפי ביטחון");
  const list = h("div", "weights");
  rows.forEach(r => {
    const row = h("div", "w-row"); row.style.setProperty("--c", CAST[r.agent].c);
    const bar = h("i"); bar.style.width = (r.confidence ?? 0) + "%";
    const track = h("span", "track"); track.append(bar);
    row.append(avatar(r.agent, "xs"), h("span", "nm", CAST[r.agent].he), track, h("b", "en", r.confidence == null ? "—" : r.confidence + "%"));
    if (r.takeaway) row.append(h("small", null, r.takeaway));
    list.append(row);
  });
  e.text.replaceWith(list);
  await sleep(900, id);
  think.status("kore", "done");
}

/* ---------------- demo: free text ---------------- */
async function demoFreeText(q) {
  const id = newRun(); setBusy(true);
  userMsg(q);
  const turn = Turn();
  const msg = h("div", "amy-say"); msg.append(avatar("amy", "sm"));
  const p = h("p"); msg.append(p); turn.append(msg);
  try {
    await sleep(400, id);
    await type(p, "במצב Demo אני מריצה רק את התרחישים המוכנים. רוצים שאענה על השאלה הזאת באמת? הפעילו Live עם מפתח Claude משלכם, ואכנס את המועצה בשבילכם.", id);
    const row = h("div", "more");
    const live = h("button", "chip strong", "הפעלת Live"); live.type = "button"; live.onclick = () => openKey(q);
    row.append(live);
    SCEN.slice(0, 3).forEach(s => { const b = h("button", "chip", s.title); b.type = "button"; b.onclick = () => ask(s.prompt, s); row.append(b); });
    turn.append(row); turn.dataset.done = "1"; follow();
  } catch (e) { if (!(e instanceof Cancel)) throw e; }
  finally { if (id === runId) setBusy(false); }
}

/* ---------------- demo: fast path ---------------- */
function twinsBlock(turn) {
  const grid = h("div", "twins");
  const cols = {};
  ["optimo", "pessimo"].forEach(k => {
    const c = h("div", "twin"); c.style.setProperty("--c", CAST[k].c);
    const hd = h("div", "t-hd"); hd.append(avatar(k, "sm"), h("b", null, CAST[k].he), h("small", null, CAST[k].role));
    const p = h("p", "e-text");
    c.append(hd, p); grid.append(c); cols[k] = p;
  });
  turn.append(grid);
  return cols;
}
async function demoTwins(q, t) {
  const id = newRun(); setBusy(true);
  userMsg(q);
  const turn = Turn();
  const cols = twinsBlock(turn);
  try {
    if (!t) {
      cols.optimo.textContent = "במצב Demo התאומים עונים רק על השאלות המוכנות. הפעילו Live כדי לשאול אותם כל דבר.";
      cols.pessimo.textContent = "וגם אז, כנראה שזה לא ייגמר טוב. אבל תנסו.";
    } else {
      await sleep(400, id);
      await Promise.all([type(cols.optimo, t.optimo, id, 34), type(cols.pessimo, t.pessimo, id, 34)]);
    }
    turn.dataset.done = "1";
    actions(turn, { text: () => `${cols.optimo.textContent}\n\n${cols.pessimo.textContent}` });
  } catch (e) { if (!(e instanceof Cancel)) throw e; }
  finally { if (id === runId) setBusy(false); }
}

/* ---------------- live: council ---------------- */
function liveFail(turn, err, think, agent) {
  if (err && err.name === "AbortError") return true;
  const msg = (err && err.message === "refusal") ? "Claude סירב לבקשה הזאת." : (err && err.message) || "משהו השתבש.";
  if (err && err.kind === "key") {
    forgetKey(true);
    failBox(turn, msg + " חזרנו למצב Demo.", false);
    return true;
  }
  if (think && agent) think.status(agent, "fail");
  return false;
}

async function liveCouncil(q) {
  const id = newRun(); setBusy(true);
  userMsg(q);
  const turn = Turn(), think = Think(turn);
  const key = apiKey;
  const priorHistory = history.slice();
  let routeR;
  try {
    think.status("amy", "work");
    const readE = think.entry("amy", "מה באמת נשאל");
    readE.shimmer(true);
    const roster = Live.EMOTIONS.map(k => `- ${k} (${CAST[k].he}): ${CAST[k].mission}`).join("\n");
    try {
      routeR = await Live.route(key, { amyMd: await agentMd("amy"), roster, question: q, history: priorHistory, signal: signal() });
    } catch (err) {
      readE.shimmer(false);
      if (liveFail(turn, err, think, "amy")) { think.box._stop("נעצר"); return; }
      readE.error(err && err.message === "refusal" ? "איימי לא יכלה לנתב את השאלה הזאת." : err instanceof Live.LiveError || /[\u0590-\u05FF]/.test(err && err.message || "") ? err.message : "הניתוב נכשל.");
      think.box._stop("איימי נעצרה");
      failBox(turn, "איימי לא הצליחה לנתב. שום רגש לא רץ.", true);
      return;
    }
    guard(id);
    readE.shimmer(false);
    await type(readE.text, routeR.read, id, 60);
    await type(think.entry("amy", "את מי אני קוראת, ולמה").text, routeR.route, id, 60);
    think.meta(Live.TRUST, routeR.effort);
    think.status("amy", "done");
    routeR.calls.forEach(c => think.add(c.agent));
    think.add("kore");

    const results = [];
    const runEmotion = async (c, memory) => {
      const k = c.agent;
      think.status(k, "work");
      const e = think.entry(k, null, c.brief);
      e.shimmer(true);
      let content = `השאלה של טל:\n${q}\n\nהתדריך של איימי:\n${c.brief}`;
      if (memory) content += `\n\nמה שעצב זוכר:\n${memory}`;
      if (k === "sadness" && priorHistory.length) content += `\n\nהזיכרון שלך, השיחות הקודמות בסשן:\n` + priorHistory.map((x, i) => `${i + 1}. טל: ${x.q}\n   קור: ${x.a}`).join("\n");
      try {
        const out = await Live.stream(key, {
          system: Live.agentSystem(CAST[k], await agentMd(k), { skills: await agentSkills(k) }),
          messages: [{ role: "user", content }],
          maxTokens: 4000, effort: "low", signal: signal(),
          onText: t => { if (id !== runId) return; e.shimmer(false); e.text.textContent = Live.splitConfidence(t).text; follow(); }
        });
        guard(id);
        e.shimmer(false);
        if (out.stopReason === "refusal") throw new Error("refusal");
        if (!out.text.trim()) throw new Error(out.stopReason === "max_tokens" ? "התשובה נחתכה לפני שהתחילה." : "תשובה ריקה.");
        const s = Live.splitConfidence(out.text);
        e.text.textContent = s.text;
        e.confidence(s.confidence);
        think.status(k, "done", s.confidence);
        results.push({ agent: k, text: s.text, confidence: s.confidence });
        return s.text;
      } catch (err) {
        if (err instanceof Cancel) throw err;
        e.shimmer(false);
        if (liveFail(turn, err, think, k)) throw new Cancel();
        e.error(err.message === "refusal" ? "הרגש סירב לענות." : err.message || "נכשל.");
        results.push({ agent: k, failed: true });
        return null;
      }
    };

    let memory = null;
    const rest = routeR.calls.slice();
    if (routeR.needs_memory && rest[0] && rest[0].agent === "sadness") memory = await runEmotion(rest.shift(), null);
    await Promise.all(rest.map((c, i) => sleep(i * 120, id).then(() => runEmotion(c, memory))));
    guard(id);

    const ok = results.filter(r => !r.failed), missing = results.filter(r => r.failed).map(r => CAST[r.agent].he);
    if (!ok.length) { think.box._stop("כל הרגשות נכשלו"); failBox(turn, "אף רגש לא הצליח לענות, אז קור לא החליט.", true); return; }

    await korePane(think, ok.map(r => ({ agent: r.agent, confidence: r.confidence })), id);
    think.finish();

    const a = answerBlock(turn);
    a.title.classList.add("cursor");
    const koreSystem = [
      "אתה קור (Kore), הקורטקס. מקבל ההחלטות של מועצת הרגשות של טל זגורי.",
      "<definition>", Live.stripFrontMatter(await agentMd("kore")), "</definition>",
      Live.TRUST,
      "שקול כל תשובה לפי רמת הביטחון שהרגש דיווח. אל תוסיף רעיונות חדשים.",
      "פורמט התשובה, בדיוק כך:",
      "שורה 1: VERDICT: go או VERDICT: nogo או VERDICT: cond",
      "שורה 2: משפט כותרת אחד, קצר, עם ההחלטה.",
      "שורה 3: נימוק של 1 עד 3 משפטים שמזכיר אילו רגשות הכריעו. אם חסרו רגשות, ציין את זה.",
      "בעברית. בלי כותרות, בלי רשימות, בלי Markdown."
    ].join("\n");
    const brief = ok.map(r => `${CAST[r.agent].he} (ביטחון ${r.confidence ?? "לא דווח"}%): ${r.text}`).join("\n\n");
    let final = "";
    try {
      const out = await Live.stream(key, {
        system: koreSystem,
        messages: [{ role: "user", content: `השאלה של טל:\n${q}\n\nתשובות הרגשות:\n${brief}${missing.length ? `\n\nרגשות שלא ענו: ${missing.join(", ")}` : ""}` }],
        maxTokens: 4000, effort: "medium", signal: signal(),
        onText: t => {
          if (id !== runId) return;
          if (/^\s*v/i.test(t) && !t.includes("\n")) return;          // wait for the verdict line
          const v = Live.splitVerdict(t), lines = v.text.split("\n");
          a.verdict(v.verdict); a.title.textContent = lines[0] || ""; a.body.textContent = lines.slice(1).join(" ").trim(); follow();
        }
      });
      guard(id);
      if (out.stopReason === "refusal") throw new Error("refusal");
      if (!out.text.trim()) throw new Error("תשובה ריקה.");
      const v = Live.splitVerdict(out.text), lines = v.text.split("\n").filter(Boolean);
      a.verdict(v.verdict); a.title.textContent = lines[0] || ""; a.body.textContent = lines.slice(1).join(" ");
      final = v.text;
    } catch (err) {
      if (err instanceof Cancel) throw err;
      a.title.classList.remove("cursor");
      if (liveFail(turn, err)) return;
      failBox(turn, "קור לא הצליח להחליט: " + (err.message === "refusal" ? "Claude סירב." : err.message), true);
      return;
    }
    a.title.classList.remove("cursor");
    history.push({ q, a: final.replace(/\s+/g, " ").slice(0, 600) });
    if (history.length > HISTORY_MAX) history = history.slice(-HISTORY_MAX);
    turn.dataset.done = "1";
    const again = lastAsk;
    actions(turn, { text: () => final, retry: () => retry(again) });
  } catch (e) { if (!(e instanceof Cancel)) throw e; }
  finally { if (id === runId) setBusy(false); }
}

/* ---------------- live: fast path ---------------- */
async function liveTwins(q) {
  const id = newRun(); setBusy(true);
  userMsg(q);
  const turn = Turn();
  const cols = twinsBlock(turn);
  const key = apiKey;
  try {
    await Promise.all(["optimo", "pessimo"].map(async k => {
      cols[k].classList.add("shimmer"); cols[k].textContent = "חושב…";
      const system = Live.agentSystem(CAST[k], await agentMd(k), { confidence: false, skills: await agentSkills(k) });
      try {
        const out = await Live.stream(key, {
          system, messages: [{ role: "user", content: q }], maxTokens: 4000, effort: "low", signal: signal(),
          onText: t => { if (id !== runId) return; cols[k].classList.remove("shimmer"); cols[k].textContent = Live.splitConfidence(t).text; follow(); }
        });
        cols[k].classList.remove("shimmer");
        if (out.stopReason === "refusal") throw new Error("refusal");
        if (!out.text.trim()) throw new Error("תשובה ריקה.");
        cols[k].textContent = Live.splitConfidence(out.text).text;
      } catch (err) {
        cols[k].classList.remove("shimmer");
        if (liveFail(turn, err)) throw new Cancel();
        cols[k].textContent = err.message === "refusal" ? "סירב לענות." : err.message;
        cols[k].classList.add("bad");
      }
    }));
    guard(id);
    turn.dataset.done = "1";
    const again = lastAsk;
    actions(turn, { text: () => `${cols.optimo.textContent}\n\n${cols.pessimo.textContent}`, retry: () => retry(again) });
  } catch (e) { if (!(e instanceof Cancel)) throw e; }
  finally { if (id === runId) setBusy(false); }
}

/* ---------------- key dialog ---------------- */
let pendingQ = null;
function openKey(q) {
  pendingQ = q || null;
  $("#keyModal").hidden = false; $("#keyErr").textContent = ""; $("#keyIn").value = "";
  setTimeout(() => $("#keyIn").focus(), 30);
}
function closeKey() { $("#keyModal").hidden = true; $("#keyIn").value = ""; }
$("#keyForm").addEventListener("submit", e => {
  e.preventDefault();
  const v = $("#keyIn").value.trim();
  if (!Live.isValidKey(v)) { $("#keyErr").textContent = "זה לא נראה כמו מפתח Claude API. מפתח מתחיל ב-sk-ant-"; return; }
  apiKey = v;
  closeKey();
  setLive(true);
  toast("Live פעיל. המפתח בזיכרון הטאב בלבד.");
  if (pendingQ) { const q = pendingQ; pendingQ = null; ask(q, null); }
});
$("#keyCancel").onclick = closeKey;
function setLive(on) {
  document.body.classList.toggle("is-live", on);
  $("#liveLbl").textContent = on ? "Live" : "Demo";
  $("#liveBtn").setAttribute("aria-pressed", String(on));
  $("#liveState").hidden = !on;
  composer.querySelector(".live-toggle").classList.toggle("on", on);
}
function forgetKey(silent) {
  newRun();
  apiKey = null; history = [];
  setLive(false);
  if (!silent) toast("המפתח נמחק. חזרנו למצב Demo.");
}
$("#liveBtn").onclick = () => apiKey ? forgetKey() : openKey();
$("#forgetKey").onclick = () => forgetKey();

/* ---------------- side rail ---------------- */
function openRail() { document.body.classList.add("rail-open"); }
function closeRail() { document.body.classList.remove("rail-open"); }
$("#railOpen").onclick = () => document.body.classList.toggle("rail-open");
$("#railClose").onclick = closeRail; $("#railScrim").onclick = closeRail;
$("#nNew").onclick = () => { closeRail(); setMode("council"); resetChat(); };
$("#topNew").onclick = () => resetChat();
$("#nTwins").onclick = () => { closeRail(); setMode("twins"); resetChat(); };

/* ---------------- agents drawer ---------------- */
function openDrawer() { $("#drawer").classList.add("on"); $("#scrim").classList.add("on"); }
function closeDrawer() { $("#drawer").classList.remove("on"); $("#scrim").classList.remove("on"); }
function roster() {
  $("#drT").textContent = "הסוכנים והמשימות";
  const box = $("#drB"); box.replaceChildren();
  box.append(h("p", "muted", "לכל סוכן משימה אחת, ובקובץ משלו. אלה הקבצים שיורדים עם הפרויקט, ובמצב Live הם ההנחיות שכל סוכן מקבל."));
  const list = h("div", "roster");
  window.CAST_ORDER.forEach(k => {
    const b = h("button"); b.type = "button"; b.style.setProperty("--c", CAST[k].c);
    const t = h("span"); t.append(h("b", null, CAST[k].he), h("small", null, CAST[k].mission));
    b.append(avatar(k, "md"), t); b.onclick = () => showAgent(k);
    list.append(b);
  });
  box.append(list);
}
function md(src, into) {
  into.replaceChildren();
  let list = null;
  const bold = (node, s) => s.split(/\*\*(.+?)\*\*/).forEach((part, i) => node.append(i % 2 ? h("strong", null, part) : document.createTextNode(part)));
  const inline = (node, s) => {
    const parts = s.split(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/);
    for (let i = 0; i < parts.length; i += 3) {
      bold(node, parts[i]);
      if (i + 2 < parts.length) {
        const a = h("a", null, parts[i + 1]);
        a.href = parts[i + 2]; a.target = "_blank"; a.rel = "noopener noreferrer";
        node.append(a);
      }
    }
  };
  for (const line of Live.stripFrontMatter(src).split("\n")) {
    let m, n;
    if (!line.trim()) { list = null; continue; }
    if ((m = line.match(/^(#{1,3})\s+(.*)/))) { list = null; n = h("h" + (m[1].length + 2)); inline(n, m[2]); into.append(n); }
    else if ((m = line.match(/^(?:[-*]|\d+\.)\s+(.*)/))) { if (!list) { list = h("ul"); into.append(list); } n = h("li"); inline(n, m[1]); list.append(n); }
    else if ((m = line.match(/^>\s?(.*)/))) { list = null; n = h("blockquote"); inline(n, m[1]); into.append(n); }
    else { list = null; n = h("p"); inline(n, line); into.append(n); }
  }
}
async function showAgent(k) {
  const a = CAST[k], box = $("#drB");
  $("#drT").textContent = a.he;
  box.replaceChildren();
  const back = h("button", "back", "→ כל הסוכנים"); back.type = "button"; back.onclick = roster;
  const top = h("div", "def-top"); top.style.setProperty("--c", a.c);
  const who = h("div"); who.append(h("b", null, a.he + " "), h("span", "en", a.en), h("small", null, a.role));
  top.append(avatar(k, "lg"), who);
  const mission = h("div", "mission"); mission.append(h("span", "k", "המשימה"), h("span", null, a.mission));
  const body = h("div", "md");
  box.append(back, top, mission, body, h("div", "file en", `agents/${k}.md`));
  md(await agentMd(k), body);
  for (const sk of await agentSkills(k)) {
    const hd = h("div", "mission skill-hd"), sb = h("div", "md skill");
    hd.append(h("span", "k", "סקיל"), h("span", "en", sk.name));
    box.append(hd, sb, h("div", "file en", `agents/skills/${sk.name}/SKILL.md`));
    md(sk.text, sb);
  }
}
$("#nAgents").onclick = () => { closeRail(); roster(); openDrawer(); };
$("#drX").onclick = closeDrawer; $("#scrim").onclick = closeDrawer;

/* ---------------- feedback ---------------- */
let rating = 0;
function openFb() { closeRail(); $("#fb").hidden = false; $("#fbmsg").textContent = ""; $("#fbmsg").className = ""; setTimeout(() => $("#fbMsgIn").focus(), 30); }
function closeFb() { $("#fb").hidden = true; }
$("#nFb").onclick = openFb; $("#fbClose").onclick = closeFb;
$("#rate").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return; rating = +b.dataset.v;
  document.querySelectorAll("#rate button").forEach(x => x.classList.toggle("on", x === b));
});
$("#fbForm").addEventListener("submit", async e => {
  e.preventDefault();
  const f = e.target, msg = $("#fbmsg"), send = $("#fbSend");
  const message = f.message.value.trim();
  if (!message) { msg.className = "err"; msg.textContent = "כתבו כמה מילים לפני השליחה."; return; }
  if (f.botcheck.value) return;
  if (FEEDBACK_KEY.startsWith("PASTE_")) { msg.className = "err"; msg.textContent = "תיבת הפידבק עדיין לא מחוברת."; return; }
  send.disabled = true; msg.className = ""; msg.textContent = "שולח…";
  try {
    const r = await fetch("https://api.web3forms.com/submit", {
      method: "POST", headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ access_key: FEEDBACK_KEY, subject: "Amotional — new feedback", from_name: "Amotional",
        message, name: f.name.value.trim() || "(anonymous)", email: f.email.value.trim() || undefined,
        rating: rating ? `${rating}/5` : "(none)", botcheck: "" })
    });
    const j = await r.json();
    if (j.success) { msg.className = "ok"; msg.textContent = "תודה! ההודעה נשלחה."; f.reset(); rating = 0; setTimeout(closeFb, 1800); }
    else { msg.className = "err"; msg.textContent = "השליחה נכשלה: " + (j.message || "שגיאה לא ידועה"); }
  } catch (_) { msg.className = "err"; msg.textContent = "השליחה נכשלה. בדקו חיבור ונסו שוב."; }
  send.disabled = false;
});

/* ---------------- keys and modals ---------------- */
["keyModal", "fb"].forEach(idm => $("#" + idm).addEventListener("click", e => { if (e.target.id === idm) idm === "fb" ? closeFb() : closeKey(); }));
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  if (!$("#keyModal").hidden) closeKey();
  else if (!$("#fb").hidden) closeFb();
  else if ($("#drawer").classList.contains("on")) closeDrawer();
  else if (document.body.classList.contains("rail-open")) closeRail();
  else menu.hidden = true;
});

/* ---------------- boot ---------------- */
renderHistory();
setBusy(false);
showHome();
})();
