/* =====================================================================
   Amotional — live mode. Runs the council on the visitor's own Claude key.

   Security model (static site, no server):
   - The key lives only in a variable inside app.js for this tab. It is never
     written to localStorage, sessionStorage, cookies or the URL, and is gone
     on reload.
   - It is sent only in the x-api-key header, only to api.anthropic.com.
   - index.html sets a Content-Security-Policy so that only this site's own
     scripts run and the page can connect only to itself, api.anthropic.com
     and the feedback form.
   - Model text is always rendered as text, never as HTML.

   Plain fetch on purpose: the site has no build step, and loading the SDK from
   a CDN would put a third-party script on the page next to the key.
   ===================================================================== */
(function (root) {
"use strict";

const API_URL = "https://api.anthropic.com/v1/messages";
const MODEL = "claude-sonnet-5-5";
const API_VERSION = "2026-10-21";
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

/* Emotions Amy may call. Trust is a rule, Kore decides, the twins are a
   separate fast path, so none of them can be routed to. */
const EMOTIONS = ["joy", "anticipation", "sadness", "fear", "disgust", "anger", "surprise"];
const EFFORTS = ["low", "mid", "high"];

/* The three rules every agent in the factory follows (agents/amy.md). */
const RULES = [
  "ללמד את טל משהו חדש על עבודה עם סוכנים.",
  "להיות בלמידה מתמדת, גם על הרגש וגם על התשתית.",
  "לא לזוז בלי טל. אם הרגש מייצג אותו, הוא חותם עליו."
];
const TRUST = "חוק האמון רץ תמיד: אף פעולה בעולם האמיתי (שליחה, הזמנה, תשלום, פרסום) לא קורית בלי שטל חותם.";

/* ---------------- pure helpers (tested) ---------------- */

function isValidKey(k) {
  if (typeof k !== "string") return false;
  return /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(k.trim());
}

/* Server-Sent Events: returns push(chunk). Calls onEvent(json) for each
   complete event that has a data line. Chunks may split anywhere. */
function createSSEParser(onEvent) {
  let buf = "";
  return function push(chunk) {
    buf += chunk.replace(/\r\n/g, "\n");
    let i;
    while ((i = buf.indexOf("\n\n")) !== -1) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const data = block.split("\n").filter(l => l.startsWith("data:")).map(l => l.slice(5).trimStart()).join("\n");
      if (!data) continue;
      try { onEvent(JSON.parse(data)); } catch (_) { /* skip a malformed event */ }
    }
  };
}

const CONF_RE = /(?:^|\n)\s*(?:ביטחון|רמת ביטחון|confidence)\s*[:：]?\s*(\d{1,3})\s*%?\s*$/i;
function splitConfidence(text) {
  const s = String(text || "").trim();
  const m = s.match(CONF_RE);
  if (!m) return { text: s, confidence: null };
  return { text: s.slice(0, m.index).trim(), confidence: Math.max(0, Math.min(100, +m[1])) };
}

function splitVerdict(text) {
  const s = String(text || "").trim();
  const m = s.match(/^\s*verdict\s*[:：]\s*(go|nogo|no-go|cond)\b[^\n]*\n?/i);
  if (!m) return { verdict: "cond", text: s };
  const v = m[1].toLowerCase().replace("-", "");
  return { verdict: v, text: s.slice(m[0].length).trim() };
}

function sanitizeRoute(r) {
  if (!r || typeof r !== "object") throw new Error("route: empty");
  const seen = new Set();
  let calls = (Array.isArray(r.calls) ? r.calls : []).filter(c => {
    if (!c || !EMOTIONS.includes(c.agent) || seen.has(c.agent)) return false;
    seen.add(c.agent); return true;
  }).map(c => ({ agent: c.agent, brief: String(c.brief || "").trim() || "מה דעתך, מתוך המשימה שלך?" }));
  const needs_memory = !!r.needs_memory;
  if (needs_memory) {
    const sad = calls.find(c => c.agent === "sadness") || { agent: "sadness", brief: "עצב, מה אתה זוכר מהשיחות הקודמות ומהמטרות של טל שקשור לזה?" };
    calls = [sad, ...calls.filter(c => c.agent !== "sadness")];
  }
  if (!calls.length) throw new Error("route: no valid emotion");
  return {
    read: String(r.read || "").trim(),
    route: String(r.route || "").trim(),
    effort: EFFORTS.includes(r.effort) ? r.effort : "mid",
    needs_memory,
    calls
  };
}

function describeError(status) {
  if (status === 401 || status === 403) return { kind: "key", he: "המפתח נדחה. בדקו אותו והדביקו שוב." };
  if (status === 429) return { kind: "retry", he: "יותר מדי בקשות כרגע (מגבלת קצב). חכו רגע ונסו שוב." };
  if (status === 529 || status >= 500) return { kind: "retry", he: "השרתים של Anthropic עמוסים כרגע. נסו שוב בעוד רגע." };
  if (!status) return { kind: "retry", he: "אין חיבור ל-api.anthropic.com. בדקו את הרשת ונסו שוב." };
  if (status === 402) return { kind: "fail", he: "אין קרדיט בחשבון ה-API של המפתח הזה." };
  return { kind: "fail", he: `הבקשה נכשלה (${status}).` };
}

function buildRequest(key, body) {
  return {
    url: API_URL,
    init: {
      method: "POST",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      headers: {
        "content-type": "application/json",
        "x-api-key": String(key).trim(),
        "anthropic-version": API_VERSION,
        "anthropic-beta": FALLBACK_BETA,
        "anthropic-dangerous-direct-browser-access": "true"
      },
      body: JSON.stringify(Object.assign({ model: MODEL, fallbacks: "default" }, body))
    }
  };
}

const stripFrontMatter = md => String(md || "").replace(/^---[\s\S]*?---\s*/, "").trim();

/* Skills an agent's definition lists in its front matter ("skills: a, b").
   Each lives in agents/skills/<name>/SKILL.md; only plain folder names are accepted. */
function skillNames(mdText) {
  const fm = String(mdText || "").match(/^---\n([\s\S]*?)\n---/);
  const line = fm && fm[1].match(/^skills:\s*(.*)$/m);
  if (!line) return [];
  return line[1].split(",").map(x => x.trim()).filter(x => /^[a-z0-9][a-z0-9-]*$/.test(x));
}

function agentSystem(agent, mdText, opts = {}) {
  const withConfidence = opts.confidence !== false;
  const skills = (opts.skills || []).filter(x => x && x.text);
  return [
    `את/ה ${agent.he} (${agent.en}), סוכן רגש במועצה של Amotional, מפעל הרגשות של טל זגורי.`,
    "זו ההגדרה שלך, מהקובץ שלך. המשימה שכתובה בה היא המשימה היחידה שלך:",
    "<definition>", stripFrontMatter(mdText), "</definition>",
    ...(skills.length ? ["אלה הסקילים שלך. ככה את/ה עושה את המשימה:",
      ...skills.flatMap(x => [`<skill name="${x.name}">`, stripFrontMatter(x.text), "</skill>"])] : []),
    "החוקים של כל סוכן במפעל:", ...RULES.map((r, i) => `${i + 1}. ${r}`),
    TRUST,
    skills.length
      ? "איימי (האורקסטרייטורית) שולחת לך תדריך. ענה/י רק מתוך המשימה שלך, בקול של הדמות, בעברית, לפי פורמט התשובה שבסקיל שלך."
      : "איימי (האורקסטרייטורית) שולחת לך תדריך. ענה/י רק מתוך המשימה שלך, בקול של הדמות, בעברית, ב-2 עד 4 משפטים קצרים.",
    skills.length
      ? "אל תחליט/י בשביל טל: את השורה התחתונה נותן קור. בלי כותרות Markdown."
      : "אל תחליט/י בשביל טל: את השורה התחתונה נותן קור. בלי כותרות ובלי רשימות.",
    ...(withConfidence ? ["בשורה האחרונה, לבד: ביטחון: NN% (כמה את/ה בטוח/ה בתשובה, 0 עד 100)."] : [])
  ].join("\n");
}

/* ---------------- network ---------------- */

class LiveError extends Error {
  constructor(status, detail) {
    const d = describeError(status);
    super(d.he);
    this.status = status; this.kind = d.kind; this.detail = detail || "";
  }
}

async function send(key, body, signal) {
  const { url, init } = buildRequest(key, body);
  let res;
  try { res = await fetch(url, Object.assign({ signal }, init)); }
  catch (e) { if (e && e.name === "AbortError") throw e; throw new LiveError(0); }
  if (!res.ok) {
    let detail = "";
    try { const j = await res.json(); detail = (j && j.error && j.error.message) || ""; } catch (_) {}
    throw new LiveError(res.status, detail);
  }
  return res;
}

/* Streams one message. onText(fullTextSoFar) on every delta.
   Resolves { text, stopReason }. */
async function stream(key, { system, messages, maxTokens = 1500, effort = "low", signal, onText }) {
  const res = await send(key, { system, messages, max_tokens: maxTokens, stream: true, output_config: { effort } }, signal);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let text = "", stopReason = null, apiError = null;
  const push = createSSEParser(e => {
    if (e.type === "content_block_delta" && e.delta && e.delta.type === "text_delta") {
      text += e.delta.text; if (onText) onText(text);
    } else if (e.type === "message_delta" && e.delta) {
      stopReason = e.delta.stop_reason || stopReason;
    } else if (e.type === "error") {
      apiError = e.error || {};
    }
  });
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    push(dec.decode(value, { stream: true }));
  }
  if (apiError) throw new LiveError(apiError.type === "overloaded_error" ? 529 : 500, apiError.message);
  return { text, stopReason };
}

/* Amy's routing call: structured JSON, not streamed. */
const ROUTE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["read", "route", "effort", "needs_memory", "calls"],
  properties: {
    read: { type: "string", description: "משפט אחד: מה באמת נשאל" },
    route: { type: "string", description: "משפט או שניים: את מי את קוראת ולמה" },
    effort: { type: "string", enum: EFFORTS },
    needs_memory: { type: "boolean" },
    calls: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["agent", "brief"],
        properties: { agent: { type: "string", enum: EMOTIONS }, brief: { type: "string" } }
      }
    }
  }
};

async function route(key, { amyMd, roster, question, history, signal }) {
  const system = [
    "את איימי (Amy), האמיגדלה. האורקסטרייטורית של מועצת הרגשות של טל זגורי.",
    "<definition>", stripFrontMatter(amyMd), "</definition>",
    "הרגשות שאפשר לקרוא להם, וכל אחד עם המשימה היחידה שלו:",
    roster,
    "אמון הוא חוק שרץ תמיד, לא סוכן: אל תקראי לו. קור מחליט בסוף: אל תקראי לו.",
    "מאמץ: low = רגש אחד או שניים, mid = שניים עד ארבעה, high = מועצה מלאה (חמישה ומעלה). התאימי את המאמץ למורכבות.",
    "needs_memory = true רק אם השאלה נשענת על שיחות קודמות או על המטרות של טל. אז עצב נקרא ראשון.",
    "לכל רגש כתבי תדריך קצר בעברית: מה המשימה שלו כאן, מה ההקשר, ומה לא לעשות.",
    "כתבי בעברית פשוטה וחמה."
  ].join("\n");
  const hist = history && history.length
    ? "שיחות קודמות בסשן הזה:\n" + history.map((h, i) => `${i + 1}. טל: ${h.q}\n   קור: ${h.a}`).join("\n") + "\n\n"
    : "";
  const res = await send(key, {
    system,
    max_tokens: 4000,
    output_config: { effort: "medium", format: { type: "json_schema", schema: ROUTE_SCHEMA } },
    messages: [{ role: "user", content: `${hist}המשפט של טל:\n${question}` }]
  }, signal);
  const j = await res.json();
  if (j.stop_reason === "refusal") throw new Error("refusal");
  const t = (j.content || []).filter(b => b.type === "text").map(b => b.text).join("");
  try { return sanitizeRoute(JSON.parse(t)); }
  catch (_) { throw new Error("איימי החזירה ניתוב לא תקין."); }
}

const api = { MODEL, EMOTIONS, TRUST, RULES, isValidKey, createSSEParser, splitConfidence, splitVerdict,
  sanitizeRoute, describeError, buildRequest, agentSystem, skillNames, stripFrontMatter, stream, route, LiveError };

if (typeof module !== "undefined" && module.exports) module.exports = api;
else root.Live = api;
})(typeof self !== "undefined" ? self : this);
