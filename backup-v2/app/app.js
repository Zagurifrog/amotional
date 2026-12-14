/* Amotional — council chat engine. Scripted and offline: no network calls
   except the optional feedback form. Content lives in scenarios.js.       */
(() => {
"use strict";

/* ---------------- config ---------------- */
const GITHUB_URL   = "https://github.com/Zagurifrog/amotional";
const FEEDBACK_KEY = "PASTE_WEB3FORMS_ACCESS_KEY_HERE";   // free key from https://web3forms.com

const CAST = window.CAST, SCEN = window.SCENARIOS, TWINS = window.TWINS;
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const narrow = () => matchMedia("(max-width: 900px)").matches;

const VERDICT = {
  go:   { label:"GO",            c:"#8fcfa6" },
  nogo: { label:"NO-GO",         c:"#e09494" },
  cond: { label:"GO · עם תנאים", c:"#e2c38a" }
};
const EFFORT = { low:{ n:1, he:"מאמץ נמוך" }, mid:{ n:2, he:"מאמץ בינוני" }, high:{ n:3, he:"מועצה מלאה" } };
const ICONS = {
  spark:'<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  plane:'<path d="M10.5 13.5 3 11l1.5-1.5 7 1 4-4c1-1 2.5-1.5 3.5-.5s.5 2.5-.5 3.5l-4 4 1 7L14 22l-2.5-7.5"/>',
  wave:'<path d="M2 12c2.5-4 5-4 7.5 0s5 4 7.5 0 3.5-3 5-1"/>',
  mic:'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  compass:'<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>'
};

/* ---------------- state ---------------- */
let view = "home";          // home | thread | twins
let runId = 0;              // bumps on reset; stale runs stop
let skipping = false;

/* ---------------- helpers ---------------- */
function av(id, cls = "") {
  if (id === "me") return `<div class="av me ${cls}" aria-hidden="true">ט</div>`;
  const a = CAST[id];
  return `<div class="av ${cls}" style="--c:${a.c}" aria-hidden="true"><img src="../assets/characters/${a.img}.webp" alt="" style="${a.pos ? `object-position:${a.pos}` : ""}" loading="lazy"></div>`;
}
const el = html => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };

class Cancel extends Error {}
function guard(id) { if (id !== runId) throw new Cancel(); }
function sleep(ms, id) {
  return new Promise((res, rej) => {
    if (skipping || reduced) return id === runId ? res() : rej(new Cancel());
    setTimeout(() => id === runId ? res() : rej(new Cancel()), ms);
  });
}
async function type(node, text, id) {
  guard(id);
  if (skipping || reduced) { node.textContent = text; return; }
  node.classList.add("cursor");
  // ~45ms per character, like calm human-ish typing; long texts capped at ~7s
  const total = Math.min(7000, 45 * text.length);
  const tick = 30;
  const step = Math.max(1, Math.round(text.length / (total / tick)));
  for (let i = 0; i <= text.length; i += step) {
    node.textContent = text.slice(0, i);
    const ch = text[i - 1];
    await sleep(ch === "." || ch === "," || ch === "?" || ch === "!" ? tick * 6 : tick, id);
    if (skipping) break;
  }
  node.textContent = text;
  node.classList.remove("cursor");
}
function follow(node) {
  if (!node) return;
  if (narrow()) node.scrollIntoView({ block:"nearest", behavior: reduced ? "auto" : "smooth" });
  else { const s = $("#scroll"); s.scrollTop = s.scrollHeight; }
}
function setAccent(c) { document.documentElement.style.setProperty("--accent", c); }
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("on"), 2600); }

/* ---------------- composer ---------------- */
const composer = $("#tplComposer").content.firstElementChild.cloneNode(true);
const form = composer.querySelector("form");
const input = composer.querySelector("textarea");
function setPlaceholder() {
  input.placeholder = view === "twins" ? "שאלו את התאומים משהו…" : "ספרו לאיימי מה עובר עליכם…";
}
function placeComposer() {
  const target = view === "home" ? "#composerHome" : view === "twins" ? "#composerTwins" : "#composerDock";
  $(target).appendChild(composer);
  $("#dock").hidden = view !== "thread";
  composer.querySelectorAll(".seg button").forEach(b => b.classList.toggle("on", b.dataset.mode === (view === "twins" ? "twins" : "council")));
  setPlaceholder();
}
function lock(on) { form.classList.toggle("locked", on); $("#bSkip").hidden = !on; }
composer.querySelectorAll(".seg button").forEach(b => b.onclick = () => b.dataset.mode === "twins" ? goTwins() : goHome());
input.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
form.addEventListener("submit", e => {
  e.preventDefault();
  const text = input.value.trim(); if (!text) return;
  input.value = "";
  view === "twins" ? freeTwins(text) : freeCouncil(text);
});

/* ---------------- views ---------------- */
function setView(v) {
  view = v;
  $("#home").hidden = v !== "home";
  $("#thread").hidden = v !== "thread";
  $("#twins").hidden = v !== "twins";
  document.body.classList.toggle("home-mode", v === "home");
  document.body.classList.toggle("twins-mode", v === "twins");
  $("#bNew").hidden = v === "home";
  $("#nHome").classList.toggle("on", v !== "twins");
  $("#nTwins").classList.toggle("on", v === "twins");
  placeComposer();
}
function reset() {
  runId++; skipping = false; lock(false);
  $("#thread").innerHTML = ""; $("#twOut").innerHTML = "";
  sideEmpty();
  document.body.classList.remove("live"); setAccent("#9d8fd6");
}
function goHome() { reset(); setView("home"); $("#scroll").scrollTop = 0; }
function goTwins() { reset(); setView("twins"); $("#scroll").scrollTop = 0; }

/* ---------------- scenario cards ---------------- */
function cardsHTML() {
  return SCEN.map((s, i) => {
    const who = [...new Set(["amy", ...(s.memory ? ["sadness"] : []), ...s.calls.map(c => c.agent), "kore"])];
    const glow = `radial-gradient(ellipse at 50% 100%, ${who.slice(1, 4).map(w => CAST[w].c).join(", ")})`;
    return `<button class="card" data-i="${i}" style="--glow:${glow}">
      <span class="n en">${String(i + 1).padStart(2, "0")}.</span>
      <h3>${esc(s.title)}</h3><p>${esc(s.blurb)}</p>
      <span class="who">${who.map(w => av(w)).join("")}</span></button>`;
  }).join("");
}
function wireCards(root) { root.querySelectorAll(".card").forEach(c => c.onclick = () => runScenario(SCEN[+c.dataset.i])); }
$("#cards").innerHTML = cardsHTML(); wireCards($("#cards"));

/* ---------------- side threads ---------------- */
function sideEmpty() {
  $("#side").innerHTML = `<div class="side-empty"><div class="dots">${["joy","anticipation","sadness","fear","disgust","anger","surprise"].map(k => `<i style="background:${CAST[k].c};box-shadow:0 0 8px ${CAST[k].c}"></i>`).join("")}</div>כשאיימי תקרא לרגש,<br>השיחה ביניהם תופיע כאן.</div>`;
}
function sideThread(agent, label) {
  const e = $("#side .side-empty"); if (e) e.remove();
  const a = CAST[agent];
  const st = el(`<details class="st" open style="--c:${a.c}">
    <summary>${av(agent)}<span class="nm"><b>${a.he} <span class="en" style="font-size:11px;color:var(--ink-3)">${a.en}</span></b><small>${esc(label || a.role)}</small></span><span class="status">ממתין</span></summary>
    <div class="in"></div></details>`);
  $("#side").appendChild(st);
  return st;
}
function sideStatus(st, txt, cls) {
  st.querySelector(".status").textContent = txt;
  st.classList.toggle("active", cls === "active");
  st.classList.toggle("done", cls === "done");
}
function sideFollow(node) { if (!narrow()) { const s = $("#side"); s.scrollTop = s.scrollHeight; } }

/* ---------------- main thread pieces ---------------- */
function meMsg(text) {
  const m = el(`<div class="msg me">${av("me")}<div class="body"><div class="meta"><b>את/ה</b></div><div class="bubble"></div></div></div>`);
  m.querySelector(".bubble").textContent = text;
  $(view === "twins" ? "#twOut" : "#thread").appendChild(m); follow(m); return m;
}
function agentMsg(id, tag) {
  const a = CAST[id];
  const m = el(`<div class="msg">${av(id)}<div class="body"><div class="meta"><b>${a.he}</b><span class="tag">${tag || a.en}</span></div><div class="bubble"></div></div></div>`);
  $("#thread").appendChild(m); follow(m); return m.querySelector(".bubble");
}
async function think(bubble, text, ms, id) {
  bubble.innerHTML = `<span class="thinking">${esc(text)}</span>`;
  follow(bubble); await sleep(ms, id); bubble.innerHTML = "";
}
function confHTML(v) {
  return `<div class="conf"><b>${v}%</b><div class="bar"><i data-w="${v}"></i></div><small>ביטחון</small></div>`;
}
function fillBars(root) { requestAnimationFrame(() => root.querySelectorAll(".bar i").forEach(i => i.style.width = i.dataset.w + "%")); }

/* ---------------- the council run ---------------- */
async function runScenario(s) {
  reset(); setView("thread");
  const id = runId;
  lock(true); document.body.classList.add("live"); setAccent(CAST.amy.c);
  try {
    meMsg(s.prompt);
    await sleep(800, id);

    // 1. Amy reads and routes
    const b = agentMsg("amy", "Orchestrator");
    await think(b, "איימי קוראת את המשפט…", 2200, id);
    const p1 = el("<p></p>"), p2 = el('<p class="muted"></p>');
    b.append(p1); await type(p1, s.amy.read, id);
    b.append(p2); await type(p2, s.amy.route, id);
    const team = s.calls.map(c => c.agent);
    const ef = EFFORT[s.effort] || EFFORT.mid;
    const route = el(`<div class="route"></div>`); b.append(route);
    for (const t of team) {
      route.append(el(`<span class="call" style="--c:${CAST[t].c}">${av(t)}${CAST[t].he}</span>`));
      await sleep(250, id);
    }
    route.append(el(`<span class="effort" title="איימי מגדילה מאמץ לפי מורכבות"><span>${[1,2,3].map(n => `<i class="${n <= ef.n ? "on" : ""}"></i>`).join("")}</span>${ef.he} · ${team.length} סוכנים</span>`));
    follow(route);
    await sleep(1100, id);

    // 2. memory (Amy asks Sadness)
    if (s.memory) {
      setAccent(CAST.sadness.c);
      const st = sideThread("sadness", "שליפת זיכרון");
      sideStatus(st, "נשלף זיכרון", "active");
      const inn = st.querySelector(".in");
      inn.append(el(`<div class="brief">${av("amy")}<div><em>איימי ← עצב · זיכרון</em>${esc(s.memory.brief)}</div></div>`));
      sideFollow(st); await sleep(950, id);
      const ans = el('<div class="ans"></div>'); inn.append(ans);
      await type(ans, s.memory.text, id);
      sideStatus(st, "נשלף", "done");
      const r = el(`<div class="res" style="--c:${CAST.sadness.c}">${av("sadness")}<div class="t"><small>זיכרון מעצב</small><div></div></div></div>`);
      r.querySelector(".t div").textContent = s.memory.text;
      $("#thread").append(r); follow(r);
      await sleep(950, id);
    }

    // 3. Trust — a rule, not an agent
    if (s.trust) {
      const r = el(`<div class="rule">${av("trust")}<div><b>אמון · Rule</b> &nbsp;${esc(s.trust)}</div></div>`);
      $("#thread").append(r); follow(r); await sleep(1100, id);
    }

    // 4. each called emotion: brief → think → answer + confidence → takeaway back in main
    for (const c of s.calls) {
      const a = CAST[c.agent];
      setAccent(a.c);
      const st = sideThread(c.agent);
      sideStatus(st, "מקבל תדריך", "active"); sideFollow(st);
      const inn = st.querySelector(".in");
      inn.append(el(`<div class="brief">${av("amy")}<div><em>תדריך מאיימי</em>${esc(c.brief)}</div></div>`));
      sideFollow(st); await sleep(1050, id);
      sideStatus(st, "חושב…", "active");
      const thinking = el(`<span class="thinking">${a.he} חושב/ת…</span>`); inn.append(thinking);
      await sleep(1450, id); thinking.remove();
      sideStatus(st, "עונה…", "active");
      const ans = el('<div class="ans"></div>'); inn.append(ans);
      await type(ans, c.answer, id);
      const cf = el(confHTML(c.confidence)); inn.append(cf); fillBars(cf);
      sideStatus(st, "ענה", "done"); sideFollow(st);
      if (narrow()) st.open = false;
      const r = el(`<div class="res" style="--c:${a.c}">${av(c.agent)}<div class="t"><small>${a.he} · ${a.role}</small><div></div></div>${confHTML(c.confidence)}</div>`);
      r.querySelector(".t div").textContent = c.takeaway;
      $("#thread").append(r); fillBars(r); follow(r);
      await sleep(900, id);
    }

    // 5. Kore decides
    setAccent(CAST.kore.c);
    const kb = agentMsg("kore", "Decider");
    await think(kb, `קור שוקל ${s.calls.length} תשובות לפי רמות הביטחון…`, 1500, id);
    kb.closest(".msg").remove();
    const v = VERDICT[s.kore.verdict] || VERDICT.cond;
    setAccent(v.c);
    const k = el(`<div class="kore" style="--v:${v.c}">
      <div class="hd">${av("kore")}<div><b>קור</b> <span class="tag">Decider</span></div><span class="verdict">${v.label}</span></div>
      <h2></h2><p></p>
      <div class="basis">${s.calls.map(c => `<span class="call" style="--c:${CAST[c.agent].c}">${av(c.agent)}${CAST[c.agent].he} · ${c.confidence}%</span>`).join("")}</div></div>`);
    $("#thread").append(k); follow(k);
    await type(k.querySelector("h2"), s.kore.text, id);
    await type(k.querySelector("p"), s.kore.reason, id);
    follow(k);
    endActions();
  } catch (err) { if (!(err instanceof Cancel)) throw err; }
  finally { if (id === runId) { lock(false); skipping = false; } }
}

function endActions(withCards) {
  const e = el(`<div class="end"><button class="pill" data-a="more">תרחיש נוסף</button><button class="pill" data-a="twins">⚡ נתיב מהיר</button><button class="pill" data-a="new">שיחה חדשה</button></div>`);
  $("#thread").append(e);
  e.querySelector('[data-a="new"]').onclick = goHome;
  e.querySelector('[data-a="twins"]').onclick = goTwins;
  e.querySelector('[data-a="more"]').onclick = () => inlineCards(e);
  if (withCards) inlineCards(e);
  follow(e);
}
function inlineCards(after) {
  if ($("#thread .inline-cards")) return follow($("#thread .inline-cards"));
  const w = el(`<div class="cards inline-cards">${cardsHTML()}</div>`);
  after.after(w); wireCards(w); follow(w);
}

/* free text → scenarios only (no live AI) */
async function freeCouncil(text) {
  if (view === "home") { reset(); setView("thread"); }
  const id = runId;
  lock(true);
  try {
    meMsg(text);
    await sleep(650, id);
    const b = agentMsg("amy", "Orchestrator");
    await think(b, "איימי קוראת את המשפט…", 1000, id);
    const p = el("<p></p>"); b.append(p);
    await type(p, "בגרסה הזאת המועצה רצה על תרחישים מוכנים מראש, בלי AI חי. בחרו תרחיש ותראו איך אני מכנסת את הרגשות. רוצים מועצה משלכם? הורידו את הפרויקט ובנו אותה.", id);
    endActions(true);
  } catch (err) { if (!(err instanceof Cancel)) throw err; }
  finally { if (id === runId) lock(false); }
}

/* ---------------- fast path: Optimo & Pessimo ---------------- */
$("#twPair").innerHTML = av("optimo") + av("pessimo");
$("#twQ").innerHTML = TWINS.map((t, i) => `<button data-i="${i}">${esc(t.q)}</button>`).join("");
$("#twQ").querySelectorAll("button").forEach(b => b.onclick = () => runTwin(TWINS[+b.dataset.i].q, TWINS[+b.dataset.i]));

async function runTwin(q, t) {
  runId++; skipping = false;
  const id = runId;
  $("#twOut").innerHTML = "";
  lock(true); document.body.classList.add("live"); setAccent("#e39bbd");
  try {
    meMsg(q);
    const split = el(`<div class="split">
      ${["optimo","pessimo"].map(k => `<div class="twin" style="--c:${CAST[k].c}"><div class="hd">${av(k)}<div><b>${CAST[k].he}</b> <span class="tag">${CAST[k].en}</span></div></div><div class="ans"><span class="thinking">חושב…</span></div></div>`).join("")}
    </div>`);
    $("#twOut").append(split); follow(split);
    await sleep(1750, id);
    const [o, p] = split.querySelectorAll(".ans");
    o.textContent = ""; p.textContent = "";
    const fallback = "בגרסה הזאת התאומים עונים רק על השאלות המוכנות למטה. בפרויקט הפתוח אפשר לחבר אותם למודל אמיתי.";
    await Promise.all([type(o, t ? t.optimo : fallback, id), type(p, t ? t.pessimo : fallback, id)]);
    follow(split);
  } catch (err) { if (!(err instanceof Cancel)) throw err; }
  finally { if (id === runId) lock(false); }
}
function freeTwins(text) { runTwin(text, null); }

/* ---------------- agents drawer ---------------- */
function openDrawer() { $("#drawer").classList.add("on"); $("#scrim").classList.add("on"); $("#drX").focus(); }
function closeDrawer() { $("#drawer").classList.remove("on"); $("#scrim").classList.remove("on"); }
function roster() {
  $("#drT").textContent = "הסוכנים";
  $("#drB").innerHTML = `<p class="muted" style="font-size:13.5px;line-height:1.6;margin-bottom:14px">כל סוכן מוגדר בקובץ משלו, בשם שלו. אלה הקבצים שיורדים עם הפרויקט, ואפשר להעתיק אותם כתתי-סוכנים.</p>
    <div class="roster">${window.CAST_ORDER.map(k => `<button data-k="${k}" style="--c:${CAST[k].c}">${av(k)}<span><b>${CAST[k].he}</b><small>${esc(CAST[k].role)}</small></span></button>`).join("")}</div>`;
  $("#drB").querySelectorAll("[data-k]").forEach(b => b.onclick = () => showAgent(b.dataset.k));
}
function md(src) {
  src = src.replace(/^---[\s\S]*?---\s*/, "");
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  let out = "", list = null;
  const close = () => { if (list) { out += `</${list}>`; list = null; } };
  for (const line of src.split("\n")) {
    let m;
    if (!line.trim()) { close(); continue; }
    if ((m = line.match(/^(#{1,3})\s+(.*)/))) { close(); out += `<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`; }
    else if ((m = line.match(/^[-*]\s+(.*)/))) { if (list !== "ul") { close(); out += "<ul>"; list = "ul"; } out += `<li>${inline(m[1])}</li>`; }
    else if ((m = line.match(/^\d+\.\s+(.*)/))) { if (list !== "ol") { close(); out += "<ol>"; list = "ol"; } out += `<li>${inline(m[1])}</li>`; }
    else if ((m = line.match(/^>\s?(.*)/))) { close(); out += `<blockquote>${inline(m[1])}</blockquote>`; }
    else { close(); out += `<p>${inline(line)}</p>`; }
  }
  close(); return out;
}
async function showAgent(k) {
  const a = CAST[k];
  $("#drT").textContent = a.he;
  $("#drB").innerHTML = `<button class="back" id="drBack">→ כל הסוכנים</button>
    <div class="def-top" style="--c:${a.c}">${av(k, "lg")}<div><b>${a.he} <span class="en" style="font-size:13px;color:var(--ink-3)">${a.en}</span></b><small>${esc(a.role)}</small></div></div>
    <div class="md" id="drMd"><p>${esc(a.short)}</p></div>
    <div class="file">agents/${k}.md</div>`;
  $("#drBack").onclick = roster;
  try {
    const r = await fetch(`../agents/${k}.md`);
    if (r.ok) $("#drMd").innerHTML = md(await r.text());
  } catch (_) { /* opened from file:// — keep the short description */ }
}
$("#nAgents").onclick = () => { roster(); openDrawer(); };
$("#drX").onclick = closeDrawer; $("#scrim").onclick = closeDrawer;

/* ---------------- top / rail ---------------- */
function openGit() { GITHUB_URL ? window.open(GITHUB_URL, "_blank", "noopener") : toast("הקישור ל-GitHub יתווסף בקרוב"); }
$("#bGit").onclick = openGit; $("#nGit").onclick = openGit;
$("#bNew").onclick = () => view === "twins" ? goTwins() : goHome();
$("#nHome").onclick = goHome; $("#nTwins").onclick = goTwins;
$("#bSkip").onclick = () => { skipping = true; };

/* ---------------- feedback ---------------- */
let rating = 0;
function openFb() { $("#fb").classList.add("on"); $("#fbmsg").textContent = ""; $("#fbmsg").className = ""; setTimeout(() => $("#fbForm textarea").focus(), 50); }
function closeFb() { $("#fb").classList.remove("on"); }
$("#nFb").onclick = openFb; $("#fbClose").onclick = closeFb;
$("#fb").addEventListener("click", e => { if (e.target.id === "fb") closeFb(); });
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
      method:"POST", headers:{ "Content-Type":"application/json", "Accept":"application/json" },
      body: JSON.stringify({ access_key: FEEDBACK_KEY, subject:"Amotional — new feedback", from_name:"Amotional",
        message, name: f.name.value.trim() || "(anonymous)", email: f.email.value.trim() || undefined,
        rating: rating ? `${rating}/5` : "(none)", botcheck:"" })
    });
    const j = await r.json();
    if (j.success) { msg.className = "ok"; msg.textContent = "תודה! ההודעה נשלחה."; f.reset(); rating = 0; setTimeout(closeFb, 1800); }
    else { msg.className = "err"; msg.textContent = "השליחה נכשלה: " + (j.message || "שגיאה לא ידועה"); }
  } catch (_) { msg.className = "err"; msg.textContent = "השליחה נכשלה. בדקו חיבור ונסו שוב."; }
  send.disabled = false;
});

document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  if ($("#fb").classList.contains("on")) closeFb();
  else if ($("#drawer").classList.contains("on")) closeDrawer();
});

/* ---------------- boot ---------------- */
sideEmpty();
setView("home");
})();
