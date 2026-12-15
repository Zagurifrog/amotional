/* Tests for the live-mode helpers. Run: node --test app/live.test.js */
const test = require("node:test");
const assert = require("node:assert/strict");
const Live = require("./live.js");

test("isValidKey accepts an Anthropic key and trims spaces", () => {
  assert.equal(Live.isValidKey("  sk-ant-api03-abcdefghijklmnopqrstuvwxyz_0123  "), true);
});

test("isValidKey refuses anything that is not an Anthropic key", () => {
  for (const k of ["", "sk-proj-abcdefghijklmnopqrstuvwxyz", "sk-ant-", "sk-ant-short", "hello world sk-ant-abcdefghijklmnopqrstuvwxyz", null, undefined])
    assert.equal(Live.isValidKey(k), false, String(k));
});

test("SSE parser joins events split across chunks", () => {
  const got = [];
  const push = Live.createSSEParser(e => got.push(e));
  push('event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_');
  push('delta","text":"שלום"}}\n\nevent: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\n');
  assert.equal(got.length, 2);
  assert.equal(got[0].delta.text, "שלום");
  assert.equal(got[1].delta.stop_reason, "end_turn");
});

test("SSE parser handles CRLF line endings and ignores pings without data", () => {
  const got = [];
  const push = Live.createSSEParser(e => got.push(e));
  push('event: ping\r\n\r\nevent: message_stop\r\ndata: {"type":"message_stop"}\r\n\r\n');
  assert.deepEqual(got.map(e => e.type), ["message_stop"]);
});

test("splitConfidence reads a Hebrew confidence line and removes it from the text", () => {
  const r = Live.splitConfidence("אני בעד, אבל בזהירות.\nביטחון: 72%");
  assert.equal(r.confidence, 72);
  assert.equal(r.text, "אני בעד, אבל בזהירות.");
});

test("splitConfidence clamps to 0-100 and returns null when missing", () => {
  assert.equal(Live.splitConfidence("ביטחון: 140%").confidence, 100);
  assert.equal(Live.splitConfidence("Confidence: 55%").confidence, 55);
  const none = Live.splitConfidence("בלי מספר");
  assert.equal(none.confidence, null);
  assert.equal(none.text, "בלי מספר");
});

test("splitVerdict reads the verdict line Kore starts with", () => {
  assert.deepEqual(Live.splitVerdict("VERDICT: nogo\nלא עכשיו.\nכי זה מתחרה במטרות."), { verdict: "nogo", text: "לא עכשיו.\nכי זה מתחרה במטרות." });
  assert.equal(Live.splitVerdict("verdict: GO\nיאללה").verdict, "go");
  assert.equal(Live.splitVerdict("VERDICT: cond\nכן, אם").verdict, "cond");
});

test("splitVerdict falls back to go-with-conditions and keeps the text when the line is missing", () => {
  assert.deepEqual(Live.splitVerdict("כנראה שכן."), { verdict: "cond", text: "כנראה שכן." });
});

test("sanitizeRoute keeps only real emotions, once each, and never Trust, Amy, Kore or the twins", () => {
  const r = Live.sanitizeRoute({ read: "r", route: "x", effort: "mid", needs_memory: false, calls: [
    { agent: "joy", brief: "a" }, { agent: "joy", brief: "b" }, { agent: "trust", brief: "c" },
    { agent: "kore", brief: "d" }, { agent: "optimo", brief: "e" }, { agent: "hacker", brief: "f" }, { agent: "fear", brief: "g" }
  ] });
  assert.deepEqual(r.calls.map(c => c.agent), ["joy", "fear"]);
  assert.equal(r.calls[0].brief, "a");
});

test("sanitizeRoute puts Sadness first when memory is needed", () => {
  const r = Live.sanitizeRoute({ read: "r", route: "x", effort: "low", needs_memory: true, calls: [{ agent: "joy", brief: "a" }] });
  assert.equal(r.needs_memory, true);
  assert.equal(r.calls[0].agent, "sadness");
  assert.ok(r.calls[0].brief.length > 0);
});

test("sanitizeRoute refuses a route with no valid emotion", () => {
  assert.throws(() => Live.sanitizeRoute({ read: "r", route: "x", effort: "low", needs_memory: false, calls: [{ agent: "trust", brief: "a" }] }));
  assert.throws(() => Live.sanitizeRoute(null));
});

test("sanitizeRoute defaults an unknown effort to mid", () => {
  assert.equal(Live.sanitizeRoute({ read: "r", route: "x", effort: "huge", calls: [{ agent: "joy", brief: "a" }] }).effort, "mid");
});

test("describeError marks a refused key as fatal and gives Hebrew text", () => {
  const e = Live.describeError(401);
  assert.equal(e.kind, "key");
  assert.match(e.he, /מפתח/);
  assert.equal(Live.describeError(403).kind, "key");
});

test("describeError covers rate limits, overload and network failures", () => {
  assert.equal(Live.describeError(429).kind, "retry");
  assert.equal(Live.describeError(529).kind, "retry");
  assert.equal(Live.describeError(0).kind, "retry");
  assert.equal(Live.describeError(400).kind, "fail");
});

test("buildRequest sends the key only in headers to api.anthropic.com, on Sonnet 5.5", () => {
  const { url, init } = Live.buildRequest("sk-ant-api03-abcdefghijklmnopqrstuvwxyz", { system: "s", messages: [{ role: "user", content: "q" }], stream: true });
  assert.equal(url, "https://api.anthropic.com/v1/messages");
  assert.equal(init.headers["x-api-key"], "sk-ant-api03-abcdefghijklmnopqrstuvwxyz");
  assert.equal(init.headers["anthropic-dangerous-direct-browser-access"], "true");
  assert.equal(init.credentials, "omit");
  assert.equal(init.referrerPolicy, "no-referrer");
  const body = JSON.parse(init.body);
  assert.equal(body.model, "claude-sonnet-5-5");
  assert.equal(body.stream, true);
  assert.ok(!init.body.includes("sk-ant-"), "key must not be in the body");
});

test("agentSystem builds an emotion prompt from its definition file and asks for a confidence line", () => {
  const s = Live.agentSystem({ he: "פחד", en: "Fear" }, "---\nname: fear\n---\n# פחד\nבודק מה יכול להשתבש.");
  assert.match(s, /פחד/);
  assert.match(s, /בודק מה יכול להשתבש/);
  assert.match(s, /ביטחון/);
  assert.ok(!s.includes("name: fear"), "front matter is stripped");
});

test("splitVerdict accepts the no-go spelling", () => {
  assert.equal(Live.splitVerdict("VERDICT: no-go\nלא.").verdict, "nogo");
});

test("describeError explains a key with no credit", () => {
  const e = Live.describeError(402);
  assert.equal(e.kind, "fail");
  assert.match(e.he, /קרדיט/);
});

test("agentSystem can leave out the confidence line for the fast path", () => {
  const s = Live.agentSystem({ he: "אופטימו", en: "Optimo" }, "# אופטימו", { confidence: false });
  assert.ok(!s.includes("ביטחון: NN%"));
});

/* stream() against a fake fetch: the real network layer, with the API's wire format */
function fakeFetch(status, sse, json) {
  return async () => status !== 200
    ? new Response(JSON.stringify(json || { error: { message: "x" } }), { status })
    : new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(sse)); c.close(); } }), { status: 200 });
}
const KEY = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz";

test("stream returns the text and stop reason from the event stream", async () => {
  const realFetch = global.fetch;
  global.fetch = fakeFetch(200, 'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"היי"}}\n\nevent: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\n');
  try {
    const seen = [];
    const out = await Live.stream(KEY, { system: "s", messages: [{ role: "user", content: "q" }], onText: t => seen.push(t) });
    assert.deepEqual(out, { text: "היי", stopReason: "end_turn" });
    assert.deepEqual(seen, ["היי"]);
  } finally { global.fetch = realFetch; }
});

test("stream turns an error event mid-stream into a retryable LiveError", async () => {
  const realFetch = global.fetch;
  global.fetch = fakeFetch(200, 'event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\n\n');
  try {
    await assert.rejects(Live.stream(KEY, { system: "s", messages: [] }), e => e instanceof Live.LiveError && e.kind === "retry");
  } finally { global.fetch = realFetch; }
});

test("stream maps a refused key to a LiveError of kind key", async () => {
  const realFetch = global.fetch;
  global.fetch = fakeFetch(401);
  try {
    await assert.rejects(Live.stream(KEY, { system: "s", messages: [] }), e => e instanceof Live.LiveError && e.kind === "key" && e.status === 401);
  } finally { global.fetch = realFetch; }
});

/* Agent skills: an agent's definition lists skills in its front matter (agents/skills/<name>/SKILL.md) */
test("skillNames reads the skills listed in a definition's front matter", () => {
  assert.deepEqual(Live.skillNames("---\nname: joy\nskills: ideation-brainstorm, naming\n---\n# שמחה"), ["ideation-brainstorm", "naming"]);
  assert.deepEqual(Live.skillNames("---\nname: fear\n---\n# פחד"), []);
  assert.deepEqual(Live.skillNames("# no front matter"), []);
});

test("skillNames ignores names that are not safe folder names", () => {
  assert.deepEqual(Live.skillNames("---\nskills: ../secret, ok-name, a/b\n---\n"), ["ok-name"]);
});

test("agentSystem puts each skill in the prompt and lets the skill set the answer format", () => {
  const s = Live.agentSystem({ he: "שמחה", en: "Joy" }, "# שמחה",
    { skills: [{ name: "ideation-brainstorm", text: "---\nname: ideation-brainstorm\n---\nקודם ברירות המחדל." }] });
  assert.match(s, /<skill name="ideation-brainstorm">/);
  assert.match(s, /קודם ברירות המחדל/);
  assert.ok(!s.includes("name: ideation-brainstorm"), "skill front matter is stripped");
  assert.match(s, /פורמט התשובה שבסקיל/);
  assert.ok(!s.includes("בלי כותרות ובלי רשימות"), "the no-lists rule gives way to the skill's format");
  assert.match(s, /ביטחון: NN%/);
});

test("agentSystem without skills keeps the short answer rule", () => {
  const s = Live.agentSystem({ he: "פחד", en: "Fear" }, "# פחד");
  assert.match(s, /2 עד 4 משפטים/);
  assert.ok(!s.includes("<skill"));
});
