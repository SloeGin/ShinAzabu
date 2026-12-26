// The Google Chat mod's panel page (examples/mods/google-chat/panel): its index.html in jsdom, panel.js started against
// a fake parent window that records what the page posts, and protocol messages dispatched as the office would.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";

const PANEL = new URL("../../examples/mods/google-chat/panel/", import.meta.url);
const CONV = "spaces/AAA";

/** Manual timers: run(ms) fires what is due by then. */
function fakeTimers() {
  let now = 0;
  const q = [];
  return {
    setTimeout: (fn, delay) => { const h = { fn, at: now + delay }; q.push(h); return h; },
    clearTimeout: (h) => { const i = q.indexOf(h); if (i >= 0) q.splice(i, 1); },
    run(ms) { now += ms; for (const h of q.filter((x) => x.at <= now)) { q.splice(q.indexOf(h), 1); h.fn(); } },
    count: () => q.length,
  };
}

async function setup() {
  const html = await readFile(new URL("index.html", PANEL), "utf8");
  const dom = new JSDOM(html, { pretendToBeVisual: true });
  const win = dom.window;
  const posted = [];
  const parent = { postMessage: (data, origin) => posted.push([data, origin]) };
  const { startPanel } = await import(new URL("panel.js", PANEL).href);
  const timers = fakeTimers();
  startPanel(win, parent, { timers });
  const $ = (sel) => win.document.querySelector(sel);
  const $$ = (sel) => [...win.document.querySelectorAll(sel)];
  const office = (data) => win.dispatchEvent(new win.MessageEvent("message", { data, source: parent }));
  const fromMod = (msg) => office({ type: "shinazabu", msg });
  const toMod = () => posted.filter(([d]) => d.type === "shinazabu").map(([d]) => d.msg);
  const faceAsks = () => posted.filter(([d]) => d.type === "shinazabu-face").map(([d]) => d.face);
  const shown = (el) => !!el && !el.closest("[hidden]");
  const open = (extra = {}) => office({ type: "shinazabu-open", entryId: null, lang: "en", theme: "light", face: "chat", faces: ["chat", "list"], ...extra });
  return { win, posted, $, $$, office, fromMod, toMod, faceAsks, shown, open, timers };
}

const msg = (i, extra = {}) => ({
  id: `${CONV}/messages/m${i}`, sender: `Person ${i}`, mine: false, at: Date.UTC(2026, 11, 20, 9, 0, i),
  time: `2026-12-20T09:00:${String(i).padStart(2, "0")}.123456Z`, text: `hello ${i}`,
  formattedText: `hello *${i}*`, thread: `${CONV}/threads/t${i}`, inThread: false, attachments: [], ...extra,
});
const conv = (n, extra = {}) => ({ type: "conv", id: CONV, name: "Launch Team", messages: Array.from({ length: n }, (_, i) => msg(i)), hasEarlier: true, canThread: true, ...extra });
const list = () => ({ type: "list", convs: [
  { id: CONV, name: "Launch Team", kind: "GROUP_CHAT", initials: "LT", last: { sender: "Hana", text: "ship it", at: Date.UTC(2026, 11, 20, 9) }, unread: 3 },
  { id: "spaces/BBB", name: "Hana Ito", kind: "DIRECT_MESSAGE", initials: "HI", avatar: "data:image/png;base64,AAAA", last: null, unread: 0 },
  { id: "spaces/CCC", name: null, kind: "DIRECT_MESSAGE", initials: "", last: { sender: "", text: "hi", at: 1 }, unread: 0 },
] });

test("panel: on shinazabu-open it posts ready; opened without an entry it asks for the list face", async () => {
  const p = await setup();
  p.open();
  assert.deepEqual(p.toMod(), [{ type: "ready" }]);
  assert.deepEqual(p.faceAsks(), ["list"]);
  assert.ok(p.posted.every(([, origin]) => origin === "*"));
});

test("panel: opened from an inbox entry it asks for the chat face, and says it shows that conversation", async () => {
  const p = await setup();
  p.open({ entryId: CONV });
  assert.deepEqual(p.toMod(), [{ type: "ready" }, { type: "show", conv: CONV }]);
  assert.deepEqual(p.faceAsks(), ["chat"]);
});

test("panel: messages from another window are ignored", async () => {
  const p = await setup();
  p.win.dispatchEvent(new p.win.MessageEvent("message", { data: { type: "shinazabu-open", lang: "en" }, source: { other: 1 } }));
  assert.deepEqual(p.posted, []);
});

test("panel: status noClient shows the one line with the path and nothing else", async () => {
  const p = await setup();
  p.open();
  p.office({ type: "shinazabu-face", face: "list", index: 1 });
  p.fromMod({ type: "status", status: "noClient", path: "/home/me/.config/shinazabu/mods/google-chat/data/client_secret.json" });
  assert.ok(p.shown(p.$("#status")));
  assert.match(p.$("#statusText").textContent, /\/home\/me\/\.config\/shinazabu\/mods\/google-chat\/data\/client_secret\.json/);
  assert.match(p.$("#statusText").textContent, /README/);
  assert.ok(!p.shown(p.$("#signIn")));
  assert.ok(!p.shown(p.$("#search")));
  assert.ok(!p.shown(p.$("#signOut")));
});

test("panel: signedOut shows the sign-in button, which posts signIn; the reason is shown", async () => {
  const p = await setup();
  p.open();
  p.fromMod({ type: "status", status: "signedOut", reason: "invalid_grant" });
  assert.ok(p.shown(p.$("#signIn")));
  assert.match(p.$("#signIn").textContent, /Sign in with Google/);
  assert.match(p.$("#statusText").textContent, /invalid_grant/);
  p.$("#signIn").click();
  assert.deepEqual(p.toMod().at(-1), { type: "signIn" });
  p.fromMod({ type: "status", status: "signingIn" });
  assert.ok(!p.shown(p.$("#signIn")));
  assert.match(p.$("#statusText").textContent, /browser/);
});

test("panel: status error noIdentity is shown plainly, with sign out", async () => {
  const p = await setup();
  p.open();
  p.office({ type: "shinazabu-face", face: "list", index: 1 });
  p.fromMod({ type: "status", status: "error", reason: "noIdentity" });
  assert.ok(p.shown(p.$("#status")));
  assert.match(p.$("#statusText").textContent, /noIdentity/);
  assert.match(p.$("#statusText").textContent, /README/);
  assert.ok(p.shown(p.$("#signOut")));
  p.$("#signOut").click();
  assert.deepEqual(p.toMod().at(-1), { type: "signOut" });
});

test("panel: offline is a line above the content, which stays", async () => {
  const p = await setup();
  p.open();
  p.office({ type: "shinazabu-face", face: "list", index: 1 });
  p.fromMod({ type: "status", status: "ok" });
  p.fromMod(list());
  assert.ok(!p.shown(p.$("#status")));
  p.fromMod({ type: "status", status: "offline", reason: "503" });
  assert.ok(p.shown(p.$("#status")));
  assert.match(p.$("#statusText").textContent, /503/);
  assert.equal(p.$$("#convs li").length, 3);
  assert.ok(p.shown(p.$("#convs")));
});

test("panel: list renders rows (name, avatar or initials, last line, unread) and the search filters by name", async () => {
  const p = await setup();
  p.open();
  p.office({ type: "shinazabu-face", face: "list", index: 1 });
  p.fromMod({ type: "status", status: "ok" });
  p.fromMod(list());
  assert.ok(p.shown(p.$("#list")) && !p.shown(p.$("#chat")));
  const rows = p.$$("#convs li");
  assert.equal(rows.length, 3);
  assert.equal(rows[0].querySelector(".name").textContent, "Launch Team");
  assert.equal(rows[0].querySelector(".avatar").textContent, "LT");
  assert.equal(rows[0].querySelector(".unread").textContent, "3");
  assert.equal(rows[0].querySelector(".last").textContent, "Hana: ship it");
  assert.equal(rows[1].querySelector("img.avatar").getAttribute("src"), "data:image/png;base64,AAAA");
  assert.ok(!p.shown(rows[1].querySelector(".unread")));
  assert.equal(rows[2].querySelector(".name").textContent, "Unknown person");
  p.$("#search").value = "hana";
  p.$("#search").dispatchEvent(new p.win.Event("input"));
  const seen = p.$$("#convs li").filter((li) => !li.hidden);
  assert.deepEqual(seen.map((li) => li.querySelector(".name").textContent), ["Hana Ito"]);
});

test("panel: avatars are kept by conversation id across lists; only data:image URLs", async () => {
  const p = await setup();
  p.open();
  p.fromMod({ type: "status", status: "ok" });
  p.fromMod(list());
  p.fromMod({ type: "avatar", user: "spaces/CCC", dataUrl: "data:image/jpeg;base64,BBBB" });
  p.fromMod({ type: "avatar", user: CONV, dataUrl: "https://evil.example/p.png" });
  const l = list();
  delete l.convs[1].avatar;
  p.fromMod(l);
  const rows = p.$$("#convs li");
  assert.equal(rows[0].querySelector("img"), null);
  assert.equal(rows[1].querySelector("img.avatar").getAttribute("src"), "data:image/png;base64,AAAA");
  assert.equal(rows[2].querySelector("img.avatar").getAttribute("src"), "data:image/jpeg;base64,BBBB");
});

test("panel: clicking a row posts show and asks the office (not the mod) for the chat face", async () => {
  const p = await setup();
  p.open();
  p.fromMod({ type: "status", status: "ok" });
  p.fromMod(list());
  p.posted.length = 0;
  p.$$("#convs li")[0].querySelector("button").click();
  assert.deepEqual(p.toMod(), [{ type: "show", conv: CONV }]);
  assert.deepEqual(p.posted.find(([d]) => d.type === "shinazabu-face"), [{ type: "shinazabu-face", face: "chat" }, "*"]);
  assert.equal(p.$("#convName").textContent, "Launch Team");
});

test("panel: conv renders 50 messages oldest first, formatted safely, and Load earlier", async () => {
  const p = await setup();
  p.open({ entryId: CONV });
  p.fromMod({ type: "status", status: "ok" });
  const c = conv(50);
  c.messages[49] = msg(49, { formattedText: "<script>x()</script> *b*", sender: "Mallory" });
  p.fromMod(c);
  assert.ok(p.shown(p.$("#chat")) && !p.shown(p.$("#list")));
  assert.equal(p.$("#convName").textContent, "Launch Team");
  const items = p.$$("#msgs > li");
  assert.equal(items.length, 50);
  assert.equal(items[0].querySelector(".sender").textContent, "Person 0");
  assert.equal(items[49].querySelector(".sender").textContent, "Mallory");
  assert.equal(items[49].querySelector("script"), null);
  assert.equal(items[49].querySelector(".text b").textContent, "b");
  assert.match(items[49].querySelector(".text").textContent, /<script>x\(\)<\/script>/);
  assert.ok(p.shown(p.$("#earlier")));
  p.$("#earlier").click();
  assert.deepEqual(p.toMod().at(-1), { type: "earlier", conv: CONV, before: msg(0).time }, "the oldest shown's time");
  p.fromMod({ type: "conv", id: CONV, name: "Launch Team", messages: [msg(-2), msg(-1)], hasEarlier: false, prepend: true });
  const after = p.$$("#msgs > li");
  assert.equal(after.length, 52);
  assert.equal(after[0].querySelector(".sender").textContent, "Person -2");
  assert.ok(!p.shown(p.$("#earlier")));
});

test("panel: a conv for a new conversation asks for the chat face; a refresh of the one shown does not", async () => {
  const p = await setup();
  p.open();
  p.office({ type: "shinazabu-face", face: "list", index: 1 });
  p.fromMod({ type: "status", status: "ok" });
  p.posted.length = 0;
  p.fromMod(conv(3));
  assert.deepEqual(p.faceAsks(), ["chat"]);
  p.fromMod(conv(4));
  assert.deepEqual(p.faceAsks(), ["chat"]);
  assert.equal(p.$$("#msgs > li").length, 4);
});

test("panel: a conv with an error shows it, with no messages", async () => {
  const p = await setup();
  p.open({ entryId: CONV });
  p.fromMod({ type: "status", status: "ok" });
  p.fromMod({ type: "conv", id: CONV, name: null, messages: [], hasEarlier: false, error: "403" });
  assert.equal(p.$$("#msgs > li").length, 0);
  assert.ok(p.shown(p.$("#convNote")));
  assert.match(p.$("#convNote").textContent, /403/);
});

test("panel: links and attachments open through the process (https only), never by navigating", async () => {
  const p = await setup();
  p.open({ entryId: CONV });
  p.fromMod({ type: "status", status: "ok" });
  p.fromMod({ type: "conv", id: CONV, name: "Launch Team", hasEarlier: false, messages: [
    msg(1, { formattedText: "see <https://example.com/doc|the doc>", attachments: [{ name: "plan.pdf", url: "https://drive.google.com/open?id=1" }, { name: "x", url: null }] }),
  ] });
  const a = p.$("#msgs a");
  assert.equal(a.getAttribute("href"), null);
  a.click();
  assert.deepEqual(p.toMod().at(-1), { type: "openLink", url: "https://example.com/doc" });
  const files = p.$$("#msgs .attachment");
  assert.equal(files.length, 2);
  assert.equal(files[0].textContent, "plan.pdf");
  files[0].click();
  assert.deepEqual(p.toMod().at(-1), { type: "openLink", url: "https://drive.google.com/open?id=1" });
  const n = p.toMod().length;
  files[1].click();
  assert.equal(p.toMod().length, n, "an attachment without a link opens nothing");
});

test("panel: Enter posts send with the text; Shift+Enter is a new line; IME composing does not send", async () => {
  const p = await setup();
  p.open({ entryId: CONV });
  p.fromMod({ type: "status", status: "ok" });
  p.fromMod(conv(2));
  const box = p.$("#text");
  const key = (opts) => {
    const e = new p.win.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...opts });
    box.dispatchEvent(e);
    return e;
  };
  box.value = "line one";
  const shift = key({ shiftKey: true });
  assert.equal(shift.defaultPrevented, false, "Shift+Enter: the textarea inserts the newline");
  assert.equal(p.toMod().filter((m) => m.type === "send").length, 0);
  assert.equal(key({ isComposing: true }).defaultPrevented, false);
  assert.equal(p.toMod().filter((m) => m.type === "send").length, 0);
  box.value = "line one\nline two";
  assert.equal(key({}).defaultPrevented, true);
  assert.deepEqual(p.toMod().at(-1), { type: "send", conv: CONV, text: "line one\nline two" });
  assert.equal(box.value, "");
  box.value = "   ";
  key({});
  assert.equal(p.toMod().filter((m) => m.type === "send").length, 1, "blank text is not sent");
});

test("panel: a failed send shows the error under the composer and gives the text back", async () => {
  const p = await setup();
  p.open({ entryId: CONV });
  p.fromMod({ type: "status", status: "ok" });
  p.fromMod(conv(2));
  p.$("#text").value = "hello";
  p.$("#send").click();
  assert.equal(p.$("#text").value, "");
  p.fromMod({ type: "sent", conv: CONV, ok: false, error: "403", text: "hello" });
  assert.equal(p.$("#text").value, "hello");
  assert.match(p.$("#sendNote").textContent, /403/);
  p.$("#send").click();
  p.fromMod({ type: "sent", conv: CONV, ok: true });
  assert.equal(p.$("#sendNote").textContent, "");
});

test("panel: shinazabu-face swaps the face", async () => {
  const p = await setup();
  p.open({ entryId: CONV });
  p.fromMod({ type: "status", status: "ok" });
  assert.ok(p.shown(p.$("#chat")) && !p.shown(p.$("#list")));
  p.office({ type: "shinazabu-face", face: "list", index: 1 });
  assert.ok(p.shown(p.$("#list")) && !p.shown(p.$("#chat")));
  p.office({ type: "shinazabu-face", face: "chat", index: 0 });
  assert.ok(p.shown(p.$("#chat")) && !p.shown(p.$("#list")));
});

test("panel: lang zh shows Chinese labels; theme dark sets the dark class", async () => {
  const p = await setup();
  p.open({ lang: "zh", theme: "dark" });
  p.office({ type: "shinazabu-face", face: "list", index: 1 });
  p.fromMod({ type: "status", status: "signedOut" });
  assert.equal(p.win.document.documentElement.lang, "zh");
  assert.ok(p.win.document.documentElement.classList.contains("dark"));
  assert.match(p.$("#signIn").textContent, /使用 Google 登录/);
  p.fromMod({ type: "status", status: "ok" });
  p.fromMod(list());
  assert.equal(p.$("#search").getAttribute("placeholder"), "搜索会话");
  assert.equal(p.$$("#convs li")[2].querySelector(".name").textContent, "未知联系人");
  p.office({ type: "shinazabu-face", face: "chat", index: 0 });
  p.fromMod(conv(2));
  assert.equal(p.$("#earlier").textContent, "加载更早的消息");
  assert.match(p.$$("#msgs > li")[0].querySelector(".reply").textContent, /在话题中回复/);
});

test("panel: a refresh of the conversation shown keeps what Load earlier brought, without duplicates", async () => {
  const p = await setup();
  p.open({ entryId: CONV });
  p.fromMod({ type: "status", status: "ok" });
  p.fromMod({ type: "conv", id: CONV, name: "Launch Team", messages: [msg(10), msg(11), msg(12)], hasEarlier: true });
  p.$("#earlier").click();
  p.fromMod({ type: "conv", id: CONV, name: "Launch Team", messages: [msg(8), msg(9)], hasEarlier: true, prepend: true });
  p.fromMod({ type: "conv", id: CONV, name: "Launch Team", messages: [msg(11), msg(12), msg(13)], hasEarlier: true });
  const senders = p.$$("#msgs > li").map((li) => li.querySelector(".sender").textContent);
  assert.deepEqual(senders, [8, 9, 10, 11, 12, 13].map((i) => `Person ${i}`));
  assert.ok(p.shown(p.$("#earlier")));
  // another conversation still replaces
  p.fromMod({ type: "conv", id: "spaces/BBB", name: "Hana Ito", messages: [msg(1)], hasEarlier: false });
  assert.equal(p.$$("#msgs > li").length, 1);
});

test("panel: text a failed send gives back is kept for its conversation across a switch", async () => {
  const p = await setup();
  p.open();
  p.fromMod({ type: "status", status: "ok" });
  p.fromMod(list());
  const row = (i) => p.$$("#convs li")[i].querySelector("button");
  row(0).click();
  p.fromMod(conv(3));
  p.$("#text").value = "unsent words";
  p.$("#send").click();
  row(1).click();
  assert.equal(p.$("#text").value, "");
  p.fromMod({ type: "sent", conv: CONV, ok: false, error: "500", text: "unsent words" });
  assert.equal(p.$("#text").value, "", "not shown in another conversation's composer");
  p.$("#text").value = "draft for B";
  row(0).click();
  assert.equal(p.$("#text").value, "unsent words");
  assert.match(p.$("#sendNote").textContent, /500/);
  row(1).click();
  assert.equal(p.$("#text").value, "draft for B");
});

test("panel: the key hint says Alt off the Mac and Cmd on it", async () => {
  const p = await setup();
  Object.defineProperty(p.win.navigator, "platform", { value: "Linux x86_64", configurable: true });
  p.open();
  p.fromMod({ type: "status", status: "ok" });
  assert.match(p.$("#convNote").textContent, /Alt\+↑/);
  Object.defineProperty(p.win.navigator, "platform", { value: "MacIntel", configurable: true });
  p.office({ type: "shinazabu-face", face: "chat", index: 0 });
  assert.match(p.$("#convNote").textContent, /Cmd\+↑/);
});

// ---- final review fixes -----------------------------------------------------------------------------------------

test("panel: a row without a loaded message shows the row time (last activity)", async () => {
  const p = await setup();
  p.open();
  p.office({ type: "shinazabu-face", face: "list", index: 1 });
  p.fromMod({ type: "status", status: "ok" });
  const at = Date.UTC(2026, 0, 5, 9);
  p.fromMod({ type: "list", convs: [{ id: CONV, name: "Launch Team", kind: "GROUP_CHAT", initials: "LT", last: null, at, unread: 0 }] });
  const row = p.$$("#convs li")[0];
  assert.notEqual(row.querySelector(".at").textContent, "");
  assert.equal(row.querySelector(".at").textContent, new Date(at).toLocaleDateString("en", { month: "short", day: "numeric" }));
});

test("panel: Loading… until the first list after sign-in, then No conversations. (en and zh)", async () => {
  for (const [lang, loading, none] of [["en", "Loading…", "No conversations."], ["zh", "正在加载…", "没有会话。"]]) {
    const p = await setup();
    p.open({ lang });
    p.office({ type: "shinazabu-face", face: "list", index: 1 });
    p.fromMod({ type: "status", status: "ok" });
    assert.ok(p.shown(p.$("#noConvs")));
    assert.equal(p.$("#noConvs").textContent, loading);
    p.fromMod({ type: "list", convs: [] });
    assert.equal(p.$("#noConvs").textContent, none);
    p.fromMod({ type: "status", status: "signedOut" });
    p.fromMod({ type: "status", status: "ok" });
    assert.equal(p.$("#noConvs").textContent, loading, "a new sign-in waits for its own list");
  }
});

test("panel: spaces.list refused (status error 403) is said plainly, not as No conversations.", async () => {
  const p = await setup();
  p.open();
  p.office({ type: "shinazabu-face", face: "list", index: 1 });
  p.fromMod({ type: "status", status: "error", reason: "403" });
  assert.match(p.$("#statusText").textContent, /403/);
  assert.match(p.$("#statusText").textContent, /README/);
  assert.ok(!p.shown(p.$("#noConvs")));
});

test("panel: mentions show as @Name, @all, or @someone / @某人; names stay escaped", async () => {
  for (const [lang, someone] of [["en", "someone"], ["zh", "某人"]]) {
    const p = await setup();
    p.open({ entryId: CONV, lang });
    p.fromMod({ type: "status", status: "ok" });
    p.fromMod({ type: "conv", id: CONV, name: "Launch Team", hasEarlier: false, messages: [
      msg(1, { formattedText: "hi <users/2>, <users/all> and <users/9>", mentions: [{ user: "users/2", name: "<img src=x onerror=alert(1)>" }] }),
    ] });
    const body = p.$("#msgs .text");
    assert.equal(body.textContent, `hi @<img src=x onerror=alert(1)>, @all and @${someone}`);
    assert.equal(body.querySelector("img"), null);
  }
});

test("panel: Load earlier asks with the oldest shown's time; a refresh in between does not change that", async () => {
  const p = await setup();
  p.open({ entryId: CONV });
  p.fromMod({ type: "status", status: "ok" });
  p.fromMod({ type: "conv", id: CONV, name: "Launch Team", messages: [msg(10), msg(11)], hasEarlier: true });
  p.$("#earlier").click();
  assert.equal(p.toMod().at(-1).before, msg(10).time);
  p.fromMod({ type: "conv", id: CONV, name: "Launch Team", messages: [msg(8), msg(9)], hasEarlier: true, prepend: true });
  p.fromMod({ type: "conv", id: CONV, name: "Launch Team", messages: [msg(11), msg(12)], hasEarlier: true });
  p.$("#earlier").click();
  assert.equal(p.toMod().at(-1).before, msg(8).time);
});

test("panel: a failed Load earlier gives the button back", async () => {
  const p = await setup();
  p.open({ entryId: CONV });
  p.fromMod({ type: "status", status: "ok" });
  p.fromMod(conv(3));
  p.$("#earlier").click();
  assert.equal(p.$("#earlier").disabled, true);
  p.fromMod({ type: "conv", id: CONV, name: "Launch Team", messages: [], hasEarlier: true, prepend: true, error: "500" });
  assert.equal(p.$("#earlier").disabled, false);
  assert.ok(p.shown(p.$("#earlier")));
  assert.equal(p.$("#earlier").textContent, "Load earlier");
  assert.equal(p.$$("#msgs > li").length, 3);
  p.$("#earlier").click();
  assert.equal(p.toMod().filter((m) => m.type === "earlier").length, 2);
});

test("panel: after ready the page says again which conversation it shows; so it does when the process asks (opened)", async () => {
  const p = await setup();
  p.open();
  p.fromMod({ type: "status", status: "ok" });
  p.fromMod(list());
  p.$$("#convs li")[1].querySelector("button").click();
  p.posted.length = 0;
  p.fromMod({ type: "opened" });
  assert.deepEqual(p.toMod(), [{ type: "show", conv: "spaces/BBB" }]);
  // a conversation the process sends for an old entry does not replace it: the page's show stands
  p.posted.length = 0;
  p.open();
  assert.deepEqual(p.toMod(), [{ type: "ready" }, { type: "show", conv: "spaces/BBB" }]);
});

test("panel: with no conversation shown, opened asks for nothing", async () => {
  const p = await setup();
  p.open();
  p.posted.length = 0;
  p.fromMod({ type: "opened" });
  assert.deepEqual(p.toMod(), []);
});

test("panel: signed out (or no / a bad client file) clears the old session: list, conversation, avatars, drafts", async () => {
  for (const status of [{ status: "signedOut" }, { status: "noClient", path: "/x" }, { status: "badClient", reason: "r" }]) {
    const p = await setup();
    p.open();
    p.fromMod({ type: "status", status: "ok" });
    p.fromMod(list());
    const row = (i) => p.$$("#convs li")[i].querySelector("button");
    row(0).click();
    p.fromMod(conv(3));
    p.$("#text").value = "a draft";
    row(1).click();
    p.fromMod({ type: "status", ...status });
    p.fromMod({ type: "status", status: "ok" });
    assert.equal(p.$$("#convs li").length, 0, "no old rows");
    assert.equal(p.$$("#msgs > li").length, 0, "no old messages");
    assert.equal(p.$("#convName").textContent, "");
    assert.equal(p.$("#text").value, "");
    const l = list();
    delete l.convs[1].avatar;
    p.fromMod(l);
    assert.equal(p.$$("#convs li")[1].querySelector("img"), null, "no old avatar");
    p.$$("#convs li")[0].querySelector("button").click();
    assert.equal(p.$("#text").value, "", "no old draft");
  }
});

test("panel: a send with no reply in 20 s gives the text back with an error; an ok reply keeps nothing", async () => {
  const p = await setup();
  p.open({ entryId: CONV });
  p.fromMod({ type: "status", status: "ok" });
  p.fromMod(conv(2));
  p.$("#text").value = "lost words";
  p.$("#send").click();
  assert.match(p.$("#sendNote").textContent, /Sending/);
  p.timers.run(19000);
  assert.equal(p.$("#text").value, "");
  p.timers.run(1000);
  assert.equal(p.$("#text").value, "lost words");
  assert.match(p.$("#sendNote").textContent, /Not sent \(timeout\)/);
  p.fromMod({ type: "sent", conv: CONV, ok: false, error: "500", text: "lost words" });
  assert.equal(p.$("#text").value, "lost words", "a late reply does not give it back twice");
  p.$("#send").click();
  p.fromMod({ type: "sent", conv: CONV, ok: true });
  p.timers.run(30000);
  assert.equal(p.$("#text").value, "");
  assert.equal(p.$("#sendNote").textContent, "");
  assert.equal(p.timers.count(), 0);
});

test("panel: a send timing out in a conversation no longer shown keeps the text as its draft", async () => {
  const p = await setup();
  p.open();
  p.fromMod({ type: "status", status: "ok" });
  p.fromMod(list());
  const row = (i) => p.$$("#convs li")[i].querySelector("button");
  row(0).click();
  p.fromMod(conv(2));
  p.$("#text").value = "words";
  p.$("#send").click();
  row(1).click();
  p.timers.run(20000);
  assert.equal(p.$("#text").value, "");
  row(0).click();
  assert.equal(p.$("#text").value, "words");
  assert.match(p.$("#sendNote").textContent, /timeout/);
});

// ---- office keys, the list from the keyboard ---------------------------------------------------------------------

/** Signed in, the list arrived, on the list face. */
async function onList(extra = {}) {
  const p = await setup();
  p.open(extra);
  p.fromMod({ type: "status", status: "ok" });
  p.fromMod(list());
  p.office({ type: "shinazabu-face", face: "list", index: 1 });
  const answers = () => p.posted.filter(([d]) => d.type === "shinazabu-key").map(([d]) => d);
  let seq = 0;
  const key = (k, shift = false) => { const s = ++seq; p.office({ type: "shinazabu-key", key: k, shift, seq: s }); return answers().find((a) => a.seq === s); };
  const press = (k, target = p.$("#search"), init = {}) => {
    const e = new p.win.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(e);
    return e;
  };
  const hl = () => p.$$("#convs li").map((li, i) => (li.querySelector(".conv").classList.contains("hl") ? i : -1)).filter((i) => i >= 0);
  const filter = (q) => { p.$("#search").value = q; p.$("#search").dispatchEvent(new p.win.Event("input")); };
  return { ...p, key, press, hl, filter };
}

test("panel keys: Cmd+←/→ in the composer jump to the start / end of the whole text, then let go", async () => {
  const p = await onList();
  p.$$("#convs li")[0].querySelector("button").click();
  p.office({ type: "shinazabu-face", face: "chat", index: 0 });
  const box = p.$("#text");
  box.value = "line one\nline two";
  box.focus();
  box.setSelectionRange(9, 9); // start of line 2
  assert.deepEqual(p.key("ArrowLeft"), { type: "shinazabu-key", seq: 1, handled: true });
  assert.equal(box.selectionStart, 0);
  assert.equal(box.selectionEnd, 0);
  assert.equal(p.key("ArrowLeft").handled, false, "at the start: the office switches");
  box.setSelectionRange(2, 5); // a selection collapses to the end it jumps to
  assert.equal(p.key("ArrowRight").handled, true);
  assert.equal(box.selectionStart, box.value.length);
  assert.equal(box.selectionEnd, box.value.length);
  assert.equal(p.key("ArrowRight").handled, false);
  assert.ok(p.posted.filter(([d]) => d.type === "shinazabu-key").every(([, o]) => o === "*"));
});

test("panel keys: Cmd+←/→ in the search box, and with no text field focused", async () => {
  const p = await onList();
  const s = p.$("#search");
  s.value = "han";
  s.focus();
  s.setSelectionRange(3, 3);
  assert.equal(p.key("ArrowRight").handled, false);
  assert.equal(p.key("ArrowLeft").handled, true);
  assert.equal(s.selectionStart, 0);
  assert.equal(p.key("ArrowLeft").handled, false);
  s.blur();
  p.$("#signOut").focus();
  assert.equal(p.key("ArrowLeft").handled, false);
  assert.equal(p.key("ArrowRight").handled, false);
});

test("panel keys: Esc clears the search; with nothing to undo it lets go", async () => {
  const p = await onList();
  p.filter("hana");
  assert.equal(p.$$("#convs li").filter((li) => !li.hidden).length, 1);
  assert.equal(p.key("Escape").handled, true);
  assert.equal(p.$("#search").value, "");
  assert.equal(p.$$("#convs li").filter((li) => !li.hidden).length, 3, "re-filtered");
  assert.equal(p.key("Escape").handled, false);
  p.$$("#convs li")[0].querySelector("button").click();
  p.office({ type: "shinazabu-face", face: "chat", index: 0 });
  p.fromMod(conv(3));
  assert.equal(p.key("Escape").handled, false);
  p.$("#text").value = "a draft";
  p.$("#text").focus();
  assert.equal(p.key("Escape").handled, false, "text in the composer is no reason to keep Esc");
  assert.equal(p.$("#text").value, "a draft");
});

test("panel keys: Shift+Cmd+←/→ in a text field extend the selection to the start / end of the whole text, then let go", async () => {
  const p = await onList();
  p.$$("#convs li")[0].querySelector("button").click();
  p.office({ type: "shinazabu-face", face: "chat", index: 0 });
  const box = p.$("#text");
  box.value = "line one\nline two";
  box.focus();
  box.setSelectionRange(9, 12);
  box.scrollTop = 50;
  assert.equal(p.key("ArrowLeft", true).handled, true);
  assert.deepEqual([box.selectionStart, box.selectionEnd], [0, 12], "selected to the start, the other end kept");
  assert.equal(box.scrollTop, 0, "scrolled to the top");
  assert.equal(p.key("ArrowLeft", true).handled, true, "a selection already reaching the start keeps the key: the drawer does not jump");
  assert.deepEqual([box.selectionStart, box.selectionEnd], [0, 12], "the selection untouched");
  Object.defineProperty(box, "scrollHeight", { value: 321, configurable: true });
  assert.equal(p.key("ArrowRight", true).handled, true);
  assert.deepEqual([box.selectionStart, box.selectionEnd], [0, box.value.length], "now to the end too");
  assert.equal(box.scrollTop, 321, "scrolled to the bottom");
  assert.equal(p.key("ArrowRight", true).handled, true, "a selection reaching the end: still kept, nothing changes");
  assert.deepEqual([box.selectionStart, box.selectionEnd], [0, box.value.length]);
  box.setSelectionRange(box.value.length, box.value.length);
  assert.equal(p.key("ArrowRight", true).handled, false, "collapsed at the end: the office moves the drawer");
  box.setSelectionRange(0, 0);
  assert.equal(p.key("ArrowLeft", true).handled, false, "collapsed at the start: likewise");
  box.value = "";
  assert.equal(p.key("ArrowLeft", true).handled, false, "an empty field lets go both ways");
  assert.equal(p.key("ArrowRight", true).handled, false);
  const s = p.$("#search");
  p.office({ type: "shinazabu-face", face: "list", index: 1 });
  s.value = "han"; s.focus(); s.setSelectionRange(3, 3);
  assert.equal(p.key("ArrowRight", true).handled, false);
  assert.equal(p.key("ArrowLeft", true).handled, true);
  assert.deepEqual([s.selectionStart, s.selectionEnd], [0, 3]);
  assert.equal(p.key("ArrowLeft", true).handled, true, "selected to the start: kept");
  s.blur(); p.$("#signOut").focus();
  assert.equal(p.key("ArrowLeft", true).handled, false, "no text field: let go");
});

test("panel keys: an unknown key is answered false", async () => {
  const p = await onList();
  assert.equal(p.key("Tab").handled, false);
});

test("panel list: the search box gets the focus when the list face shows and the page has the focus", async () => {
  const p = await onList();
  assert.equal(p.win.document.activeElement, p.$("#search"), "turned to the list");
  p.office({ type: "shinazabu-face", face: "chat", index: 0 });
  p.$("#search").blur();
  p.win.document.hasFocus = () => false;
  p.office({ type: "shinazabu-face", face: "list", index: 1 });
  assert.notEqual(p.win.document.activeElement, p.$("#search"), "not while the page lacks the focus");
  p.win.document.hasFocus = () => true;
  p.win.dispatchEvent(new p.win.FocusEvent("focus"));
  assert.equal(p.win.document.activeElement, p.$("#search"), "the page gaining the focus on the list face");
  p.$("#search").blur();
  p.office({ type: "shinazabu-face", face: "chat", index: 0 });
  p.win.dispatchEvent(new p.win.FocusEvent("focus"));
  assert.notEqual(p.win.document.activeElement, p.$("#search"), "not on the chat face");
});

test("panel list: opened on the list face, the search box gets the focus", async () => {
  const p = await setup();
  p.fromMod({ type: "status", status: "ok" });
  p.open({ face: "list" });
  assert.equal(p.win.document.activeElement, p.$("#search"));
});

test("panel list: ↑/↓ move a clamped highlight over the visible rows, scrolled into view, native scroll prevented", async () => {
  const p = await onList();
  const scrolled = [];
  p.win.HTMLElement.prototype.scrollIntoView = function () { scrolled.push(this); };
  assert.deepEqual(p.hl(), [], "no highlight at first");
  const e = p.press("ArrowDown");
  assert.ok(e.defaultPrevented);
  assert.deepEqual(p.hl(), [0]);
  assert.equal(scrolled.at(-1), p.$$("#convs li")[0].querySelector(".conv"));
  p.press("ArrowDown");
  p.press("ArrowDown");
  p.press("ArrowDown");
  assert.deepEqual(p.hl(), [2], "clamped at the last");
  assert.ok(p.press("ArrowUp").defaultPrevented);
  assert.deepEqual(p.hl(), [1]);
  p.press("ArrowUp");
  p.press("ArrowUp");
  assert.deepEqual(p.hl(), [0], "clamped at the first");
  assert.ok(scrolled.length >= 6);
  // on a row too
  p.press("ArrowDown", p.$$("#convs li")[0].querySelector("button"));
  assert.deepEqual(p.hl(), [1]);
  // the search's filter skips hidden rows
  p.filter("a"); // Launch Team and Hana Ito; not "Unknown person"
  assert.deepEqual(p.hl(), [1], "still visible: kept");
  p.press("ArrowDown");
  assert.deepEqual(p.hl(), [1], "the hidden third row is not reached");
});

test("panel list: Enter opens the highlighted row as a click does", async () => {
  const p = await onList();
  p.posted.length = 0;
  p.press("ArrowDown");
  p.press("ArrowDown");
  const e = p.press("Enter");
  assert.ok(e.defaultPrevented);
  assert.deepEqual(p.toMod(), [{ type: "show", conv: "spaces/BBB" }]);
  assert.deepEqual(p.faceAsks(), ["chat"]);
  assert.equal(p.$("#convName").textContent, "Hana Ito");
});

test("panel list: Enter with no highlight, or while composing, opens nothing", async () => {
  const p = await onList();
  p.posted.length = 0;
  p.press("Enter");
  p.press("ArrowDown");
  p.press("Enter", p.$("#search"), { isComposing: true });
  assert.deepEqual(p.toMod(), []);
});

test("panel list: filtering keeps the highlight if visible, else the first visible row, else none; Enter never opens a hidden row", async () => {
  const p = await onList();
  p.press("ArrowDown");
  p.press("ArrowDown"); // Hana Ito
  p.filter("hana");
  assert.deepEqual(p.hl(), [1], "kept");
  p.filter("launch");
  assert.deepEqual(p.hl(), [0], "moved to the first visible row");
  p.filter("nobody");
  assert.deepEqual(p.hl(), [], "none");
  p.posted.length = 0;
  p.press("Enter");
  assert.deepEqual(p.toMod(), [], "nothing hidden opens");
  p.filter("hana");
  assert.deepEqual(p.hl(), [1], "typing again highlights the first match");
});

test("panel list: a face turn to chat with a highlight shows it; without one, the last conversation is said again", async () => {
  const p = await onList();
  p.$$("#convs li")[0].querySelector("button").click();
  p.office({ type: "shinazabu-face", face: "chat", index: 0 }); // the turn the page asked for: no second show
  assert.deepEqual(p.toMod().filter((m) => m.type === "show"), [{ type: "show", conv: CONV }]);
  p.office({ type: "shinazabu-face", face: "list", index: 1 });
  assert.deepEqual(p.hl(), [], "no highlight back on the list");
  p.posted.length = 0;
  p.office({ type: "shinazabu-face", face: "chat", index: 0 }); // Cmd+↓, nothing highlighted
  assert.deepEqual(p.toMod(), [{ type: "show", conv: CONV }]);
  assert.equal(p.$("#convName").textContent, "Launch Team");
  p.office({ type: "shinazabu-face", face: "list", index: 1 });
  p.press("ArrowDown");
  p.press("ArrowDown");
  p.posted.length = 0;
  p.office({ type: "shinazabu-face", face: "chat", index: 0 }); // Cmd+↓ with Hana Ito highlighted
  assert.deepEqual(p.toMod(), [{ type: "show", conv: "spaces/BBB" }]);
  assert.deepEqual(p.faceAsks(), [], "the office turned already");
  assert.equal(p.$("#convName").textContent, "Hana Ito");
});

test("panel list: a face turn to chat with nothing ever shown and nothing highlighted posts nothing", async () => {
  const p = await onList();
  p.posted.length = 0;
  p.office({ type: "shinazabu-face", face: "chat", index: 0 });
  assert.deepEqual(p.toMod(), []);
});

test("panel list: the highlighted row is drawn with the accent colour, not the hover look", async () => {
  const css = await readFile(new URL("panel.css", PANEL), "utf8");
  const rule = css.match(/\.conv\.hl[^{]*\{([^}]*)\}/);
  assert.ok(rule, "a .conv.hl rule");
  assert.match(rule[1], /var\(--teal\)/);
});

test("panel list: Enter on a highlighted row: once the chat face shows, the composer has the focus", async () => {
  const p = await onList();
  p.press("ArrowDown");
  p.press("Enter");
  p.office({ type: "shinazabu-face", face: "chat", index: 0 }); // the turn the page asked for
  assert.equal(p.win.document.activeElement, p.$("#text"));
});

test("panel list: a face turn list → chat (Cmd+↓) while the page has the focus puts the focus in the composer", async () => {
  const p = await onList();
  p.press("ArrowDown");
  p.office({ type: "shinazabu-face", face: "chat", index: 0 });
  assert.equal(p.win.document.activeElement, p.$("#text"));
  p.office({ type: "shinazabu-face", face: "list", index: 1 });
  assert.equal(p.win.document.activeElement, p.$("#search"));
  p.office({ type: "shinazabu-face", face: "chat", index: 0 }); // nothing highlighted: the last one shown again
  assert.equal(p.win.document.activeElement, p.$("#text"));
  p.$("#text").blur();
  p.win.dispatchEvent(new p.win.FocusEvent("focus"));
  assert.equal(p.win.document.activeElement, p.$("#text"), "the page gaining the focus on the chat face");
});

test("panel list: without the page's focus a turn to chat steals no focus", async () => {
  const p = await onList();
  p.press("ArrowDown");
  p.$("#search").blur();
  p.win.document.hasFocus = () => false;
  p.office({ type: "shinazabu-face", face: "chat", index: 0 });
  assert.notEqual(p.win.document.activeElement, p.$("#text"));
  p.win.dispatchEvent(new p.win.FocusEvent("focus"));
  assert.notEqual(p.win.document.activeElement, p.$("#text"));
});

test("panel focus: the page gaining the focus from a mouse press moves no focus; without a press it does", async () => {
  const p = await onList();
  p.press("ArrowDown");
  p.office({ type: "shinazabu-face", face: "chat", index: 0 });
  p.$("#text").blur();
  p.$("#msgs").dispatchEvent(new p.win.Event("pointerdown", { bubbles: true }));
  p.win.dispatchEvent(new p.win.FocusEvent("focus"));
  assert.notEqual(p.win.document.activeElement, p.$("#text"), "a click into the messages: left alone");
  await new Promise((r) => setTimeout(r, 350));
  p.win.dispatchEvent(new p.win.FocusEvent("focus"));
  assert.equal(p.win.document.activeElement, p.$("#text"), "no recent press: the composer");
  p.office({ type: "shinazabu-face", face: "list", index: 1 });
  p.$("#search").blur();
  p.$$("#convs li")[1].querySelector("button").dispatchEvent(new p.win.Event("pointerdown", { bubbles: true }));
  p.win.dispatchEvent(new p.win.FocusEvent("focus"));
  assert.notEqual(p.win.document.activeElement, p.$("#search"), "a click on a row: the search box does not take it");
});

test("panel focus: a click that leaves the focus on nothing puts it in the search box / composer; a text selection is kept", async () => {
  const p = await onList();
  p.$("#search").blur();
  p.$("#list").dispatchEvent(new p.win.Event("pointerdown", { bubbles: true }));
  p.win.dispatchEvent(new p.win.FocusEvent("focus"));
  p.$("#list").dispatchEvent(new p.win.MouseEvent("click", { bubbles: true }));
  assert.equal(p.win.document.activeElement, p.$("#search"), "a click on the list face's blank space: the search box");
  p.press("ArrowDown");
  p.office({ type: "shinazabu-face", face: "chat", index: 0 });
  p.$("#text").blur();
  p.$("#msgs").dispatchEvent(new p.win.MouseEvent("click", { bubbles: true }));
  assert.equal(p.win.document.activeElement, p.$("#text"), "a click into the messages: the composer");
  p.$("#text").blur();
  const sel = p.win.getSelection();
  sel.selectAllChildren(p.$("#convs")); // some text, selected by a drag
  p.$("#msgs").dispatchEvent(new p.win.MouseEvent("click", { bubbles: true }));
  assert.notEqual(p.win.document.activeElement, p.$("#text"), "text selected by the press: left alone");
  sel.removeAllRanges();
});

test("panel avatars: without a photo, initials on a colour that follows the person; a photo by user id fills the row", async () => {
  const { colorIndex } = await import(new URL("avatar.js", PANEL).href);
  assert.equal(colorIndex("users/2"), colorIndex("users/2"));
  const seen = new Set(Array.from({ length: 200 }, (_, i) => colorIndex(`users/${i}`)));
  assert.deepEqual([...seen].sort(), [0, 1, 2, 3, 4, 5, 6, 7]);
  const p = await setup();
  p.open();
  p.fromMod({ type: "status", status: "ok" });
  const l = list();
  l.convs[2].user = "users/2";
  p.fromMod(l);
  const av = (i) => p.$$("#convs .conv")[i].querySelector(".avatar");
  assert.ok(av(0).classList.contains(`c${colorIndex(CONV)}`));
  assert.ok(av(2).classList.contains(`c${colorIndex("users/2")}`));
  assert.equal(av(2).textContent, "?");
  p.fromMod({ type: "avatar", user: "users/2", dataUrl: "data:image/png;base64,CCCC" });
  assert.equal(av(2).getAttribute("src"), "data:image/png;base64,CCCC");
});

// ---- the chat face: groups, nodes kept ------------------------------------------------------------------------------

/** Signed in, with CONV on the chat face and these messages. */
async function onChat(messages, extra = {}, openExtra = {}) {
  const p = await setup();
  p.open({ entryId: CONV, ...openExtra });
  p.fromMod({ type: "status", status: "ok" });
  const send = (list, more = {}) => p.fromMod({ type: "conv", id: CONV, name: "Launch Team", messages: list, hasEarlier: false, canThread: true, ...extra, ...more });
  send(messages);
  const answers = () => p.posted.filter(([d]) => d.type === "shinazabu-key").map(([d]) => d);
  let seq = 0;
  const key = (k) => { const s = ++seq; p.office({ type: "shinazabu-key", key: k, shift: false, seq: s }); return answers().find((a) => a.seq === s); };
  return { ...p, send, key };
}
const MIN = 60000;
const AT = Date.UTC(2026, 11, 20, 9);
const by = (i, user, min, extra = {}) => msg(i, { user, initials: "HS", sender: "Hana", at: AT + min * MIN, ...extra });

test("chat: an avatar beside each message; one person's messages within 5 minutes are one group", async () => {
  const p = await onChat([by(1, "users/2", 0), by(2, "users/2", 4), by(3, "users/2", 10), by(4, "users/3", 11)]);
  const m = p.$$("#msgs .msg");
  assert.deepEqual(m.map((x) => x.classList.contains("cont")), [false, true, false, false]);
  assert.deepEqual(m.map((x) => !!x.querySelector(".avatar")), [true, false, true, true]);
  assert.deepEqual(m.map((x) => !!x.querySelector(".sender")), [true, false, true, true]);
  assert.ok(m[1].querySelector(".text").title, "a continued message tells its time on hover");
  assert.equal(m[0].querySelector(".avatar").textContent, "HS");
});

test("chat: messages without a known sender are never grouped", async () => {
  const p = await onChat([by(1, null, 0), by(2, null, 1)]);
  assert.equal(p.$$("#msgs .msg.cont").length, 0);
});

test("chat: a photo that arrives fills that person's avatars in place", async () => {
  const p = await onChat([by(1, "users/2", 0), by(2, "users/3", 1)]);
  const before = p.$$("#msgs .msg");
  p.fromMod({ type: "avatar", user: "users/2", dataUrl: "data:image/png;base64,DDDD" });
  assert.equal(before[0].querySelector(".avatar").getAttribute("src"), "data:image/png;base64,DDDD");
  assert.equal(before[1].querySelector("img"), null);
  assert.deepEqual(p.$$("#msgs .msg"), before);
});

test("chat: a refresh keeps the nodes of unchanged messages and never detaches them", async () => {
  const list = [by(1, "users/2", 0), by(2, "users/3", 1), by(3, "users/2", 2)];
  const p = await onChat(list);
  const nodes = p.$$("#msgs .msg");
  p.send(structuredClone(list));
  assert.deepEqual(p.$$("#msgs .msg"), nodes);
  const seen = [];
  const watch = new p.win.MutationObserver((r) => seen.push(...r));
  watch.observe(p.$("#msgs"), { childList: true, subtree: true });
  p.send([...list, by(4, "users/3", 9)]);
  seen.push(...watch.takeRecords());
  assert.equal(seen.filter((r) => r.removedNodes.length).length, 0, "nothing was taken out");
  assert.equal(p.$$("#msgs .msg").length, 4);
  const edited = structuredClone(list);
  edited[1].text = edited[1].formattedText = "edited";
  p.send(edited);
  const now = p.$$("#msgs .msg");
  assert.equal(now.length, 3);
  assert.equal(now[0], nodes[0]);
  assert.notEqual(now[1], nodes[1]);
  assert.equal(now[1].querySelector(".text").textContent, "edited");
  assert.equal(now[2], nodes[2]);
});

// ---- threads --------------------------------------------------------------------------------------------------------

const TH = `${CONV}/threads/T`;
const root = (min = 0, extra = {}) => by(100, "users/2", min, { thread: TH, text: "root", formattedText: "root", ...extra });
const re = (i, user, min, extra = {}) => by(i, user, min, { thread: TH, inThread: true, text: `re ${i}`, formattedText: `re ${i}`, ...extra });
const rowText = (p) => p.$(".thread-row")?.textContent ?? null;
const replies = (p) => p.$$(".replies .msg .text").map((e) => e.textContent);
const type = (p, el, text) => { el.value = text; el.dispatchEvent(new p.win.Event("input", { bubbles: true })); };
const enter = (p, el) => el.dispatchEvent(new p.win.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));

test("threads: replies are folded under their first message with only their number; the row opens and folds them", async () => {
  const p = await onChat([root(), re(1, "users/3", 1), by(5, "users/4", 2), re(2, "users/4", 3), re(3, "users/3", 4)]);
  assert.equal(p.$$("#msgs > li").length, 2);
  assert.match(rowText(p), /3 replies/);
  assert.equal(p.$(".thread-row").getAttribute("aria-expanded"), "false");
  assert.deepEqual(replies(p), []);
  p.$(".thread-row").click();
  assert.deepEqual(replies(p), ["re 1", "re 2", "re 3"]);
  assert.equal(p.$(".thread-row").getAttribute("aria-expanded"), "true");
  p.$(".thread-row").click();
  assert.deepEqual(replies(p), []);
});

test("threads: one reply, Chinese, and at most three faces", async () => {
  assert.match(rowText(await onChat([root(), re(1, "users/3", 1)])), /1 reply/);
  const zh = await onChat([root(), ...[1, 2, 3, 4, 5].map((i) => re(i, `users/${i}`, i))], {}, { lang: "zh" });
  assert.match(rowText(zh), /5 条回复/);
  assert.equal(zh.$$(".thread-row .avatar").length, 3);
});

test("threads: new replies stay marked after the conversation is read, until the thread is opened", async () => {
  const p = await onChat([root()]);
  p.send([root(), re(1, "users/3", 1, { unread: true }), re(2, "users/3", 2, { unread: true })]);
  assert.match(rowText(p), /2 new/);
  p.send([root(), re(1, "users/3", 1, { unread: false }), re(2, "users/3", 2, { unread: false })]);
  assert.match(rowText(p), /2 new/, "read at Google, not seen here");
  p.$(".thread-row").click();
  assert.doesNotMatch(rowText(p), /new/);
  p.$(".thread-row").click();
  assert.doesNotMatch(rowText(p), /new/);
});

test("threads: new replies out of view show a button that scrolls to them", async () => {
  const p = await onChat([root()]);
  const rect = (top) => () => ({ top, bottom: top + 40, height: 40 });
  p.$("#scroll").getBoundingClientRect = () => ({ top: 0, bottom: 300, height: 300 });
  const li = p.$("#msgs > li");
  li.getBoundingClientRect = rect(-500);
  let went = 0;
  li.scrollIntoView = () => { went++; };
  assert.ok(!p.shown(p.$("#newReplies")));
  p.send([root(), re(1, "users/3", 1, { unread: true })]);
  assert.ok(p.shown(p.$("#newReplies")));
  assert.match(p.$("#newReplies").textContent, /New replies in a thread/);
  p.$("#newReplies").click();
  assert.equal(went, 1);
  li.getBoundingClientRect = rect(100);
  p.$("#scroll").dispatchEvent(new p.win.Event("scroll"));
  assert.ok(!p.shown(p.$("#newReplies")));
});

test("threads: a reply whose first message is not loaded: the thread is asked for once; earlier puts it at its message", async () => {
  const p = await onChat([by(5, "users/4", 20), re(9, "users/3", 30)], { hasEarlier: true });
  const asks = () => p.toMod().filter((m) => m.type === "thread");
  assert.deepEqual(asks(), [{ type: "thread", conv: CONV, thread: TH }]);
  p.send([by(5, "users/4", 20), re(9, "users/3", 30)], { hasEarlier: true });
  assert.equal(asks().length, 1);
  assert.match(rowText(p), /1 reply/);
  p.fromMod({ type: "thread", conv: CONV, thread: TH, messages: [root(0), re(8, "users/3", 1), re(9, "users/3", 30)] });
  assert.match(rowText(p), /2 replies/);
  const at = () => p.$$("#msgs > li").findIndex((li) => li.querySelector(".thread-row"));
  assert.equal(p.$$("#msgs > li").length, 2);
  assert.equal(at(), 1, "where its first loaded reply was");
  assert.equal(p.$$("#msgs > li")[1].querySelector(".text").textContent, "root");
  p.fromMod({ type: "conv", id: CONV, name: "x", messages: [root(0), re(8, "users/3", 1)], hasEarlier: false, prepend: true });
  assert.equal(p.$$("#msgs > li").length, 2);
  assert.equal(at(), 0);
  assert.match(rowText(p), /2 replies/);
});

test("threads: the thread field sends in the thread, the main composer never does; there is no chip", async () => {
  const p = await onChat([root(), re(1, "users/3", 1)]);
  assert.equal(p.$("#chip"), null);
  p.$(".thread-row").click();
  type(p, p.$(".thread-text"), "in it");
  enter(p, p.$(".thread-text"));
  assert.deepEqual(p.toMod().at(-1), { type: "send", conv: CONV, text: "in it", thread: TH });
  assert.equal(p.$(".thread-text").value, "");
  p.$("#text").value = "top";
  enter(p, p.$("#text"));
  assert.deepEqual(p.toMod().at(-1), { type: "send", conv: CONV, text: "top" });
  p.fromMod({ type: "sent", conv: CONV, thread: TH, ok: false, error: "403", text: "in it" });
  assert.equal(p.$(".thread-text").value, "in it");
  assert.match(p.$(".thread-box .note").textContent, /403/);
  assert.equal(p.$("#text").value, "", "the main composer is not touched");
  assert.match(p.$("#sendNote").textContent, /Sending/);
  p.fromMod({ type: "sent", conv: CONV, ok: true });
  assert.equal(p.$("#sendNote").textContent, "");
});

test("threads: Reply in thread on a message without replies opens the field under it, focused", async () => {
  const p = await onChat([root(), by(5, "users/4", 9)]);
  p.$$("#msgs > li")[1].querySelector(".reply").click();
  const box = p.$$("#msgs > li")[1].querySelector(".thread-text");
  assert.equal(p.win.document.activeElement, box);
  type(p, box, "hey");
  enter(p, box);
  assert.equal(p.toMod().at(-1).thread, `${CONV}/threads/t5`);
});

test("threads: a refresh while typing keeps the field, its text, selection and focus, and never detaches it", async () => {
  const p = await onChat([root(), re(1, "users/3", 1), by(5, "users/4", 9)]);
  p.$(".thread-row").click();
  const box = p.$(".thread-text");
  box.focus();
  type(p, box, "half a thought");
  box.setSelectionRange(2, 6);
  let left = 0;
  box.addEventListener("blur", () => { left++; });
  p.send([root(), re(1, "users/3", 1), by(5, "users/4", 9), re(2, "users/4", 12), by(6, "users/4", 13)]);
  assert.deepEqual(replies(p), ["re 1", "re 2"]);
  assert.equal(p.$(".thread-text"), box);
  assert.equal(p.win.document.activeElement, box);
  assert.deepEqual([box.value, box.selectionStart, box.selectionEnd, left], ["half a thought", 2, 6, 0]);
});

test("threads: each thread keeps its own draft, over folding and over switching conversation", async () => {
  const other = `${CONV}/threads/t5`;
  const p = await onChat([root(), re(1, "users/3", 1), by(5, "users/4", 9)]);
  p.fromMod(list());
  p.$(".thread-row").click();
  type(p, p.$(".thread-text"), "one");
  p.$$("#msgs > li")[1].querySelector(".reply").click();
  type(p, p.$$(".thread-text")[1], "two");
  p.$(".thread-row").click();
  p.$(".thread-row").click();
  assert.deepEqual(p.$$(".thread-text").map((b) => b.value), ["one", "two"]);
  p.$$("#convs .conv")[1].click();
  assert.equal(p.$$(".thread-text").length, 0);
  p.$$("#convs .conv")[0].click();
  p.send([root(), re(1, "users/3", 1), by(5, "users/4", 9)]);
  assert.deepEqual(p.$$(".thread-text").map((b) => [b.dataset.thread, b.value]), [[TH, "one"], [other, "two"]]);
});

test("threads: where Chat cannot reply in threads there is no reply action and no field, but replies still open", async () => {
  const p = await onChat([root(), re(1, "users/3", 1)], { canThread: false });
  assert.equal(p.$(".reply"), null);
  p.$(".thread-row").click();
  assert.deepEqual(replies(p), ["re 1"]);
  assert.equal(p.$(".thread-text"), null);
});

test("threads: Esc in a thread field folds that thread; the next Esc is the office's", async () => {
  const p = await onChat([root(), re(1, "users/3", 1)]);
  p.$(".thread-row").click();
  p.$(".thread-text").focus();
  assert.equal(p.key("Escape").handled, true);
  assert.equal(p.$(".thread-text"), null);
  assert.equal(p.key("Escape").handled, false);
});

test("threads: signed out, nothing of the threads is left", async () => {
  const p = await onChat([root(), re(1, "users/3", 1)]);
  p.$(".thread-row").click();
  type(p, p.$(".thread-text"), "private");
  p.fromMod({ type: "status", status: "signedOut" });
  p.fromMod({ type: "status", status: "ok" });
  p.send([root(), re(1, "users/3", 1)]);
  assert.equal(p.$(".thread-text"), null);
  p.$(".thread-row").click();
  assert.equal(p.$(".thread-text").value, "");
});

// ---- reactions ------------------------------------------------------------------------------------------------------

const thumbs = (count, mine) => ({ emoji: "👍", label: "👍", count, mine });
const reacted = (extra) => ({ type: "reacted", conv: CONV, id: `${CONV}/messages/m1`, emoji: "👍", on: true, ok: true, ...extra });
const reacts = (p) => p.toMod().filter((m) => m.type === "react");
const chip = (p) => p.$("#msgs .chip-react");
const until = async (ok) => { for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 5)); assert.ok(ok()); };

test("reactions: overlay adds, takes away and never counts the person twice", async () => {
  const { overlay } = await import(new URL("reactions.js", PANEL).href);
  const on = (e) => new Map([[e, true]]);
  const off = (e) => new Map([[e, false]]);
  assert.deepEqual(overlay([thumbs(2, false)], on("👍")), [thumbs(3, true)]);
  assert.deepEqual(overlay([thumbs(2, true)], on("👍")), [thumbs(2, true)]);
  assert.deepEqual(overlay([thumbs(2, true)], off("👍")), [thumbs(1, false)]);
  assert.deepEqual(overlay([thumbs(1, true)], off("👍")), []);
  assert.deepEqual(overlay([], on("🎉")), [{ emoji: "🎉", label: "🎉", count: 1, mine: true }]);
  assert.deepEqual(overlay([{ emoji: "❤", label: "❤", count: 1, mine: false }], on("❤️")), [{ emoji: "❤", label: "❤", count: 2, mine: true }], "with or without its variation selector");
  assert.deepEqual(overlay(undefined, new Map()), []);
});

test("reactions: chips with their count, the person's own marked; a click changes it at once and tells the process", async () => {
  const p = await onChat([by(1, "users/2", 0, { reactions: [thumbs(2, false), { emoji: null, label: ":ship:", count: 1, mine: false }] })]);
  assert.match(chip(p).textContent, /👍\s*2/);
  assert.equal(chip(p).getAttribute("aria-pressed"), "false");
  assert.equal(p.$$("#msgs .chip-react")[1].disabled, true, "a custom emoji cannot be added from here");
  assert.match(p.$$("#msgs .chip-react")[1].textContent, /:ship:/);
  chip(p).click();
  assert.deepEqual(reacts(p), [{ type: "react", conv: CONV, id: `${CONV}/messages/m1`, emoji: "👍", on: true }]);
  assert.match(chip(p).textContent, /3/);
  assert.ok(chip(p).classList.contains("mine"));
  assert.equal(chip(p).getAttribute("aria-pressed"), "true");
  p.fromMod(reacted());
  assert.match(chip(p).textContent, /3/);
  chip(p).click();
  assert.equal(reacts(p).at(-1).on, false);
  assert.match(chip(p).textContent, /2/);
});

test("reactions: two quick clicks go one at a time and end as they began; old counts meanwhile change nothing", async () => {
  const m = () => by(1, "users/2", 0, { reactions: [thumbs(2, false)] });
  const p = await onChat([m()]);
  chip(p).click();
  p.send([m()]);
  assert.match(chip(p).textContent, /3/, "a refresh with the old count");
  chip(p).click();
  assert.equal(reacts(p).length, 1, "the second waits for the first");
  assert.match(chip(p).textContent, /2/);
  p.fromMod(reacted());
  assert.deepEqual(reacts(p).map((x) => x.on), [true, false]);
  p.fromMod(reacted({ on: false }));
  assert.match(chip(p).textContent, /2/);
  assert.ok(!chip(p).classList.contains("mine"));
});

test("reactions: refused, or not answered in time: undone, with a note", async () => {
  const p = await onChat([by(1, "users/2", 0, { reactions: [thumbs(2, false)] })]);
  chip(p).click();
  p.fromMod(reacted({ ok: false, error: "403" }));
  assert.match(chip(p).textContent, /2/);
  assert.equal(p.$("#sendNote").textContent, "Reaction not saved (403).");
  chip(p).click();
  assert.equal(p.$("#sendNote").textContent, "");
  p.timers.run(20000);
  assert.match(chip(p).textContent, /2/);
  assert.match(p.$("#sendNote").textContent, /timeout/);
  const zh = await onChat([by(1, "users/2", 0, { reactions: [thumbs(2, false)] })], {}, { lang: "zh" });
  chip(zh).click();
  zh.fromMod(reacted({ ok: false, error: "403" }));
  assert.equal(zh.$("#sendNote").textContent, "表情未保存（403）。");
});

test("reactions: the ones that come later say which are the person's, without a new message node", async () => {
  const p = await onChat([by(1, "users/2", 0, { reactions: [thumbs(2, false)] })]);
  const node = p.$("#msgs .msg");
  p.fromMod({ type: "reactions", conv: CONV, id: `${CONV}/messages/m1`, reactions: [thumbs(2, true)] });
  assert.ok(chip(p).classList.contains("mine"));
  assert.equal(p.$("#msgs .msg"), node);
});

test("reactions: each message and reply offers six emoji and the picker", async () => {
  const p = await onChat([root(), re(1, "users/3", 1)]);
  p.$(".thread-row").click();
  const msgs = p.$$("#msgs .msg");
  for (const m of msgs) {
    assert.deepEqual([...m.querySelectorAll(".act[data-emoji]")].map((b) => b.dataset.emoji), ["👍", "❤️", "😂", "🎉", "👀", "✅"]);
    assert.ok([...m.querySelectorAll(".act")].every((b) => b.tagName === "BUTTON" && b.tabIndex === 0 && b.getAttribute("aria-label")));
  }
  msgs[1].querySelector('.act[data-emoji="🎉"]').click();
  assert.deepEqual([reacts(p).at(-1).id, reacts(p).at(-1).emoji], [`${CONV}/messages/m1`, "🎉"]);
  assert.match(msgs[1].querySelector(".chip-react").textContent, /🎉\s*1/);
});

test("picker: searches English and Chinese, Enter takes the first, Esc closes it first and gives the focus back", async () => {
  const p = await onChat([by(1, "users/2", 0)]);
  const more = p.$("#msgs .act.more");
  const found = () => p.$$("#pickerGrid button").map((b) => b.dataset.emoji);
  const find = (q) => { p.$("#pickerSearch").value = q; p.$("#pickerSearch").dispatchEvent(new p.win.Event("input", { bubbles: true })); };
  assert.ok(!p.shown(p.$("#picker")));
  more.focus();
  more.click();
  await until(() => found().length > 1000);
  assert.ok(p.shown(p.$("#picker")));
  assert.equal(p.win.document.activeElement, p.$("#pickerSearch"));
  find("rocket");
  assert.ok(found().includes("🚀"));
  find("火箭");
  assert.ok(found().includes("🚀"));
  enter(p, p.$("#pickerSearch"));
  assert.equal(reacts(p).at(-1).emoji, found()[0] ?? "🚀");
  assert.ok(!p.shown(p.$("#picker")));
  more.click();
  assert.equal(p.key("Escape").handled, true);
  assert.ok(!p.shown(p.$("#picker")));
  assert.equal(p.win.document.activeElement, more);
  assert.equal(p.key("Escape").handled, false);
  more.click();
  find("zzzz");
  assert.deepEqual(found(), []);
  enter(p, p.$("#pickerSearch"));
  assert.equal(reacts(p).length, 1, "nothing found, nothing added");
  p.$("#convName").dispatchEvent(new p.win.MouseEvent("pointerdown", { bubbles: true }));
  assert.ok(!p.shown(p.$("#picker")), "a press outside closes it");
});

// ---- pictures -------------------------------------------------------------------------------------------------------

const PIC = `${CONV}/messages/m1#0`;
const withPic = (extra = {}) => by(1, "users/2", 0, { images: [{ key: PIC, name: "cat.png", url: "https://chat.google.com/d" }], ...extra });
const part = (i, parts, text, extra = {}) => ({ type: "image", key: PIC, part: i, parts, mime: "image/png", data: Buffer.from(text).toString("base64"), ...extra });
const asks = (p) => p.toMod().filter((m) => m.type === "image");

/** onChat with the page's blob: URLs recorded. */
async function onPics(messages, extra) {
  const made = [];
  const gone = [];
  const p = await setup();
  p.win.URL.createObjectURL = (b) => { made.push(b); return `blob:pic${made.length}`; };
  p.win.URL.revokeObjectURL = (u) => gone.push(u);
  p.open({ entryId: CONV });
  p.fromMod({ type: "status", status: "ok" });
  p.fromMod(list());
  const send = (l) => p.fromMod({ type: "conv", id: CONV, name: "Launch Team", messages: l, hasEarlier: false, canThread: true, ...extra });
  send(messages);
  let seq = 0;
  const key = (k) => { const s = ++seq; p.office({ type: "shinazabu-key", key: k, shift: false, seq: s }); return p.posted.map(([d]) => d).find((d) => d.type === "shinazabu-key" && d.seq === s); };
  return { ...p, send, key, made, gone };
}

test("pictures: asked for once; parts in any order make one picture; a repeated part changes nothing", async () => {
  const p = await onPics([withPic()]);
  assert.deepEqual(asks(p), [{ type: "image", key: PIC }]);
  assert.equal(p.$(".pic img"), null);
  p.fromMod(part(1, 3, "BB"));
  p.fromMod(part(1, 3, "BB"));
  p.fromMod(part(0, 3, "AA"));
  assert.equal(p.made.length, 0);
  p.fromMod(part(2, 3, "CC"));
  assert.equal(p.made.length, 1);
  assert.equal(p.made[0].type, "image/png");
  assert.equal(p.made[0].size, 6);
  const text = await new Promise((res) => { const f = new p.win.FileReader(); f.onload = () => res(f.result); f.readAsText(p.made[0]); });
  assert.equal(text, "AABBCC");
  assert.equal(p.$(".pic img").getAttribute("src"), "blob:pic1");
  assert.equal(p.$(".pic img").alt, "cat.png");
  p.send([withPic({ text: "edited", formattedText: "edited" })]);
  assert.equal(p.$(".pic img").getAttribute("src"), "blob:pic1", "a message drawn again has it at once");
  assert.equal(asks(p).length, 1);
});

test("pictures: leaving the conversation drops what came and what is still coming; coming back asks again", async () => {
  const p = await onPics([withPic()]);
  p.fromMod(part(0, 1, "AA"));
  p.$$("#convs .conv")[1].click();
  assert.deepEqual(p.gone, ["blob:pic1"]);
  p.fromMod(part(0, 1, "late"));
  assert.equal(p.made.length, 1);
  p.$$("#convs .conv")[0].click();
  p.send([withPic()]);
  assert.equal(asks(p).length, 2);
});

test("pictures: the tile is as high before as after, so nothing jumps", async () => {
  const css = await readFile(new URL("panel.css", PANEL), "utf8");
  assert.match(css, /\.pic \{[^}]*height: 200px/);
  const p = await onPics([withPic()]);
  const tile = p.$(".pic");
  p.fromMod(part(0, 1, "AA"));
  assert.equal(p.$(".pic"), tile);
});

test("pictures: one that cannot be shown is a file button, with its link", async () => {
  const p = await onPics([withPic()]);
  p.fromMod({ type: "image", key: PIC, error: "tooBig" });
  assert.equal(p.$(".pic"), null);
  const f = p.$("#msgs .attachment");
  assert.equal(f.textContent, "cat.png");
  f.click();
  assert.deepEqual(p.toMod().at(-1), { type: "openLink", url: "https://chat.google.com/d" });
});

test("pictures: only picture types become one", async () => {
  const p = await onPics([withPic()]);
  p.fromMod(part(0, 1, "<svg/>", { mime: "image/svg+xml" }));
  assert.equal(p.made.length, 0);
});

test("pictures: a click opens it large; Esc or a click closes it, and the focus goes back", async () => {
  const p = await onPics([withPic()]);
  p.$(".pic").click();
  assert.ok(!p.shown(p.$("#viewer")), "not while it loads");
  p.fromMod(part(0, 1, "AA"));
  p.$(".pic").focus();
  p.$(".pic").click();
  assert.ok(p.shown(p.$("#viewer")));
  assert.equal(p.$("#viewer img").getAttribute("src"), "blob:pic1");
  assert.equal(p.key("Escape").handled, true);
  assert.ok(!p.shown(p.$("#viewer")));
  assert.equal(p.win.document.activeElement, p.$(".pic"));
  p.$(".pic").click();
  p.$("#viewer").click();
  assert.ok(!p.shown(p.$("#viewer")));
});

test("pictures: in a folded thread they are asked for only when it opens", async () => {
  const p = await onPics([root(), re(1, "users/3", 1, { images: [{ key: PIC, name: "x", url: null }] })]);
  assert.equal(asks(p).length, 0);
  p.$(".thread-row").click();
  assert.equal(asks(p).length, 1);
});

test("pictures: after the process was opened again, what had not come is asked for again; with no answer at all it gives up", async () => {
  const p = await onPics([withPic()]);
  p.fromMod(part(0, 2, "AA"));
  p.fromMod({ type: "opened" });
  p.send([withPic()]);
  assert.equal(asks(p).length, 2);
  p.timers.run(60000);
  assert.equal(p.$("#msgs .attachment").textContent, "cat.png");
});

// ---- the list's sections --------------------------------------------------------------------------------------------

const row = (id, kind, unread = 0) => ({ id: `spaces/${id}`, name: `Conv ${id}`, kind, initials: id, last: null, at: 1, unread });
const mixed = () => ({ type: "list", convs: [row("S1", "SPACE", 2), row("D1", "DIRECT_MESSAGE", 1), row("G1", "GROUP_CHAT", 4), row("S2", "SPACE")] });
const seenRows = (p) => p.$$("#convs li").filter((li) => p.shown(li)).map((li) => li.querySelector(".conv").dataset.id.slice(7));
const heads = (p) => p.$$("#convs .section-head").filter((h) => p.shown(h));
async function onMixed(extra) {
  const p = await onList(extra);
  p.fromMod(mixed());
  return p;
}

test("sections: direct messages (group chats too), then Spaces, each in its order, with the unread total", async () => {
  const p = await onMixed();
  assert.deepEqual(seenRows(p), ["D1", "G1", "S1", "S2"]);
  assert.deepEqual(heads(p).map((h) => h.querySelector(".title").textContent), ["Direct messages", "Spaces"]);
  assert.deepEqual(heads(p).map((h) => h.querySelector(".unread").textContent), ["5", "2"]);
  assert.ok(heads(p).every((h) => h.tagName === "BUTTON" && h.getAttribute("aria-expanded") === "true"));
  const zh = await onMixed({ lang: "zh" });
  assert.deepEqual(heads(zh).map((h) => h.querySelector(".title").textContent), ["私信", "Spaces"]);
  p.fromMod({ type: "list", convs: [row("S1", "SPACE")] });
  assert.equal(heads(p).length, 1, "an empty section is not drawn");
});

test("sections: a heading folds its section, over new lists too; a search looks in folded ones", async () => {
  const p = await onMixed();
  heads(p)[0].click();
  assert.deepEqual(seenRows(p), ["S1", "S2"]);
  assert.equal(heads(p)[0].getAttribute("aria-expanded"), "false");
  assert.equal(heads(p)[0].querySelector(".unread").textContent, "5");
  p.fromMod(mixed());
  assert.deepEqual(seenRows(p), ["S1", "S2"]);
  assert.ok(!p.shown(p.$("#noConvs")));
  p.filter("conv g");
  assert.deepEqual(seenRows(p), ["G1"]);
  assert.equal(heads(p).length, 1, "a section without a match goes");
  p.filter("");
  assert.deepEqual(seenRows(p), ["S1", "S2"]);
  heads(p)[0].click();
  heads(p)[1].click();
  heads(p)[0].click();
  assert.deepEqual(seenRows(p), []);
  assert.ok(!p.shown(p.$("#noConvs")), "folded is not empty");
});

test("sections: the arrows go over headings and folded rows; folding the highlighted row moves the highlight", async () => {
  const p = await onMixed();
  const at = () => p.$("#convs .conv.hl")?.dataset.id.slice(7) ?? null;
  p.press("ArrowDown"); p.press("ArrowDown");
  assert.equal(at(), "G1");
  p.press("ArrowDown");
  assert.equal(at(), "S1");
  p.press("ArrowUp");
  heads(p)[0].click();
  assert.equal(at(), "S1");
  p.press("ArrowUp");
  assert.equal(at(), "S1");
  const h = heads(p)[1];
  h.focus();
  p.press("Enter", h);
  assert.equal(p.toMod().filter((m) => m.type === "show").length, 0, "Enter on a heading folds, it opens nothing");
});

test("sections: a heading keeps the focus when a new list comes", async () => {
  const p = await onMixed();
  heads(p)[1].focus();
  p.fromMod(mixed());
  assert.equal(p.win.document.activeElement, heads(p)[1]);
});

// ---- review fixes ---------------------------------------------------------------------------------------------------

/** Gives #scroll a height, so what follows the scroll position can be tested: view 500, content as told. */
function layout(p, content) {
  const box = p.$("#scroll");
  const at = { height: content, top: content - 500 };
  Object.defineProperty(box, "clientHeight", { get: () => 500 });
  Object.defineProperty(box, "scrollHeight", { get: () => at.height });
  Object.defineProperty(box, "scrollTop", { get: () => at.top, set: (v) => { at.top = Math.max(0, Math.min(v, at.height - 500)); } });
  return at;
}

test("focus: the window coming back leaves the focus in the thread field or the emoji search", async () => {
  const p = await onChat([root(), re(1, "users/3", 1)]);
  p.win.document.hasFocus = () => true;
  p.$(".thread-row").click();
  p.$(".thread-text").focus();
  p.win.dispatchEvent(new p.win.Event("focus"));
  assert.equal(p.win.document.activeElement, p.$(".thread-text"));
  p.$(".act.more").click();
  p.win.dispatchEvent(new p.win.Event("focus"));
  assert.equal(p.win.document.activeElement, p.$("#pickerSearch"));
});

test("scroll: a thread opened at the bottom is not scrolled away by the next update", async () => {
  const p = await onChat([root(), re(1, "users/3", 1)]);
  const at = layout(p, 1000);
  p.$("#scroll").dispatchEvent(new p.win.Event("scroll"));
  p.$(".thread-row").addEventListener("click", () => { at.height = 2000; });
  p.$(".thread-row").click();
  assert.equal(at.top, 500);
  p.fromMod({ type: "reactions", conv: CONV, id: `${CONV}/messages/m1`, reactions: [thumbs(1, false)] });
  assert.equal(at.top, 500, "the person is reading the first replies");
});

test("scroll: reacting to the newest message at the bottom keeps the new chip in view", async () => {
  const p = await onChat([by(1, "users/2", 0)]);
  const at = layout(p, 1000);
  p.$("#scroll").dispatchEvent(new p.win.Event("scroll"));
  p.$("#msgs").addEventListener("click", () => { at.height = 1030; }, true);
  p.$('.act[data-emoji="🎉"]').click();
  assert.equal(at.top, 530);
});

test("threads: read by name again each time the conversation is shown, the old answer staying until then; unread ones are new", async () => {
  const p = await onChat([re(9, "users/3", 30)], { hasEarlier: true });
  p.fromMod(list());
  const asks = () => p.toMod().filter((m) => m.type === "thread").length;
  p.fromMod({ type: "thread", conv: CONV, thread: TH, messages: [root(0), re(9, "users/3", 30)] });
  p.send([re(9, "users/3", 30)]);
  assert.equal(asks(), 1);
  p.$$("#convs .conv")[1].click();
  p.$$("#convs .conv")[0].click();
  p.send([re(9, "users/3", 30)]);
  assert.equal(asks(), 2);
  assert.match(rowText(p), /1 reply/);
  p.fromMod({ type: "thread", conv: CONV, thread: TH, messages: [root(0), re(9, "users/3", 30), re(10, "users/4", 31, { unread: true })] });
  assert.match(rowText(p), /2 replies/);
  assert.match(rowText(p), /1 new/);
});

test("turning to the list closes the large picture and the emoji picker", async () => {
  const p = await onPics([withPic()]);
  p.fromMod(part(0, 1, "AA"));
  p.$(".pic").click();
  p.office({ type: "shinazabu-face", face: "list", index: 1 });
  assert.ok(!p.shown(p.$("#viewer")));
  p.office({ type: "shinazabu-face", face: "chat", index: 0 });
  p.$(".act.more").click();
  p.office({ type: "shinazabu-face", face: "list", index: 1 });
  assert.ok(!p.shown(p.$("#picker")));
});

test("the action bar goes with the pointer: a click does not leave it there", async () => {
  const css = await readFile(new URL("panel.css", PANEL), "utf8");
  assert.match(css, /\.msg:has\(:focus-visible\) > \.acts/);
  assert.doesNotMatch(css, /focus-within > \.acts/);
});

// ---- the list face: two halves, Tab between them ----------------------------------------------------------------------

/** Many rows in both sections, on the list face, the search box focused; tab() presses Tab where the focus is. */
async function onHalves(dm = 5, space = 5) {
  const p = await onList();
  const lots = () => ({ type: "list", convs: [...Array.from({ length: dm }, (_, i) => row(`D${i}`, "DIRECT_MESSAGE")), ...Array.from({ length: space }, (_, i) => row(`S${i}`, "SPACE"))] });
  p.fromMod(lots());
  const active = () => p.win.document.activeElement;
  const press = (k, init = {}) => p.press(k, active(), init);
  const where = () => {
    const a = active();
    if (a === p.$("#search")) return "search";
    const s = a.closest?.("[data-section]")?.dataset.section;
    return s ? `${s} ${a.classList.contains("section-head") ? "head" : "rows"}` : a.id || a.tagName;
  };
  const at = () => p.$("#convs .conv.hl")?.dataset.id.slice(7) ?? null;
  p.$("#search").focus();
  return { ...p, lots, active, press, where, at };
}
const STOPS = ["search", "dm head", "dm rows", "space head", "space rows"];

test("list keys: Tab goes round search, heading, rows, heading, rows; Shift+Tab the other way", async () => {
  const p = await onHalves();
  const round = [];
  for (let i = 0; i < 6; i++) { round.push(p.where()); assert.equal(p.press("Tab").defaultPrevented, true); }
  assert.deepEqual(round, [...STOPS, "search"]);
  p.$("#search").focus();
  const back = [];
  for (let i = 0; i < 6; i++) { back.push(p.where()); p.press("Tab", { shiftKey: true }); }
  assert.deepEqual(back, ["search", ...STOPS.slice(1).reverse(), "search"]);
});

test("list keys: a folded section's rows, and a section not shown, are no stop", async () => {
  const p = await onHalves();
  heads(p)[0].click();
  p.$("#search").focus();
  const round = [];
  for (let i = 0; i < 4; i++) { p.press("Tab"); round.push(p.where()); }
  assert.deepEqual(round, ["dm head", "space head", "space rows", "search"]);
  p.filter("conv s");
  round.length = 0;
  for (let i = 0; i < 3; i++) { p.press("Tab"); round.push(p.where()); }
  assert.deepEqual(round, ["space head", "space rows", "search"]);
});

test("list keys: in a section's rows the arrows move within it only; one Tab leaves; coming back is where it was", async () => {
  const p = await onHalves(3, 3);
  p.press("Tab"); p.press("Tab");
  assert.equal(p.at(), "D0", "a row is highlighted at once");
  p.press("ArrowUp");
  assert.equal(p.at(), "D0");
  for (let i = 0; i < 5; i++) p.press("ArrowDown");
  assert.equal(p.at(), "D2", "it stops at the section's end");
  p.press("ArrowUp");
  p.press("Tab");
  assert.equal(p.where(), "space head");
  assert.equal(p.at(), null, "on a heading no row is highlighted");
  p.press("ArrowDown");
  assert.equal(p.at(), null, "and the arrows do nothing");
  p.press("Tab");
  assert.equal(p.at(), "S0");
  p.press("Tab", { shiftKey: true }); p.press("Tab", { shiftKey: true });
  assert.equal(p.at(), "D1");
});

test("list keys: Page Down / Page Up move by what is in view, held to the section", async () => {
  const p = await onHalves(30, 3);
  p.press("Tab"); p.press("Tab");
  Object.defineProperty(p.active(), "clientHeight", { value: 250 });
  for (const b of p.$$("#convs .conv")) Object.defineProperty(b, "offsetHeight", { value: 50 });
  assert.equal(p.press("PageDown").defaultPrevented, true);
  assert.equal(p.at(), "D4", "a page is five rows; one stays in view");
  p.press("PageDown");
  assert.equal(p.at(), "D8");
  p.press("PageUp");
  assert.equal(p.at(), "D4");
  p.press("PageUp"); p.press("PageUp");
  assert.equal(p.at(), "D0");
  for (let i = 0; i < 12; i++) p.press("PageDown");
  assert.equal(p.at(), "D29");
});

test("list keys: Enter in the rows opens the highlighted one; Enter on a heading opens nothing", async () => {
  const p = await onHalves();
  p.press("Tab");
  p.press("Enter");
  assert.equal(p.toMod().filter((m) => m.type === "show").length, 0);
  p.press("Tab");
  p.press("ArrowDown");
  p.press("Enter");
  assert.deepEqual(p.toMod().at(-1), { type: "show", conv: "spaces/D1" });
});

test("list keys: a new list keeps the focus, the highlight, and each section's own scroll element", async () => {
  const p = await onHalves();
  p.press("Tab"); p.press("Tab"); p.press("ArrowDown"); p.press("ArrowDown");
  const ul = p.active();
  p.fromMod(p.lots());
  assert.equal(p.active(), ul);
  assert.equal(p.at(), "D2");
  assert.equal(ul.getAttribute("aria-activedescendant"), p.$("#convs .conv.hl").id);
  p.fromMod({ type: "list", convs: [row("S0", "SPACE"), row("D7", "DIRECT_MESSAGE"), row("D8", "DIRECT_MESSAGE")] });
  assert.equal(p.at(), "D7", "its row went: the first of the same section");
});

test("list keys: the window coming back leaves the focus in the rows", async () => {
  const p = await onHalves();
  p.win.document.hasFocus = () => true;
  p.press("Tab"); p.press("Tab");
  p.win.dispatchEvent(new p.win.Event("focus"));
  assert.equal(p.where(), "dm rows");
});

test("list: the two sections share the height equally and scroll on their own; a folded one leaves it to the other", async () => {
  const css = await readFile(new URL("panel.css", PANEL), "utf8");
  assert.match(css, /#convs \{[^}]*display: flex[^}]*overflow: hidden/);
  assert.match(css, /\.section \{[^}]*flex: 1 1 0[^}]*min-height: 0/);
  assert.match(css, /\.section\.folded \{ flex: none/);
  assert.match(css, /#convs ul \{[^}]*overflow-y: auto/);
  const p = await onHalves();
  heads(p)[0].click();
  assert.deepEqual(p.$$("#convs .section").map((x) => x.classList.contains("folded")), [true, false]);
});

// ---- muted Spaces ----------------------------------------------------------------------------------------------------

const team = (muted, kind = "SPACE") => ({ type: "list", convs: [{ ...row("AAA", kind), name: "Launch Team", muted }] });

test("mute: the button by a Space's name asks for it, and says how it is; its row shows it", async () => {
  const p = await onChat([by(1, "users/2", 0)]);
  p.fromMod(team(false));
  const b = p.$("#mute");
  assert.ok(p.shown(b));
  assert.equal(b.getAttribute("aria-pressed"), "false");
  assert.equal(p.$("#convs .conv .muted"), null);
  b.click();
  assert.deepEqual(p.toMod().at(-1), { type: "mute", conv: CONV, on: true });
  p.fromMod(team(true));
  assert.equal(b.getAttribute("aria-pressed"), "true");
  assert.equal(p.$("#convs .conv .muted").getAttribute("aria-label"), "Muted");
  b.click();
  assert.deepEqual(p.toMod().at(-1), { type: "mute", conv: CONV, on: false });
});

test("mute: not offered for direct messages and group chats, nor before the list is there", async () => {
  const p = await onChat([by(1, "users/2", 0)]);
  assert.ok(!p.shown(p.$("#mute")));
  for (const kind of ["DIRECT_MESSAGE", "GROUP_CHAT"]) {
    p.fromMod(team(false, kind));
    assert.ok(!p.shown(p.$("#mute")), kind);
  }
});

// ---- quotes, pictures to send ---------------------------------------------------------------------------------------

const TA = `${CONV}/threads/t0`;
const reply = (i) => msg(i, { user: "users/3", thread: TA, inThread: true });
async function chatWith(messages, extra = {}) {
  const p = await setup();
  p.win.URL.createObjectURL = () => "blob:x";
  p.win.URL.revokeObjectURL = () => {};
  p.open({ entryId: CONV });
  p.fromMod({ type: "status", status: "ok" });
  p.draw = (list, more = {}) => p.fromMod({ type: "conv", id: CONV, name: "Launch Team", messages: list, hasEarlier: false, canThread: true, ...extra, ...more });
  p.draw(messages);
  p.msgEl = (i) => p.$$("#msgs .msg").find((el) => el.dataset.id === `${CONV}/messages/m${i}`);
  p.drag = (type, on, files) => {
    const e = new p.win.Event(type, { bubbles: true, cancelable: true });
    e.dataTransfer = { types: files ? ["Files"] : ["text/plain"], files: files ?? [], dropEffect: "none" };
    on.dispatchEvent(e);
    return e;
  };
  p.file = (size = 4, name = "cat.png", type = "image/png") => {
    const f = new p.win.File(["x"], name, { type });
    Object.defineProperty(f, "size", { value: size });
    f.arrayBuffer = async () => new Uint8Array(size).fill(65).buffer;
    return f;
  };
  return p;
}
const tick = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };
const ofType = (p, type) => p.toMod().filter((m) => m.type === type);

test("threads: Reply in thread is also on a first message that has replies: it opens them and puts the caret in the field", async () => {
  const p = await chatWith([msg(0), reply(1)]);
  p.msgEl(0).querySelector(".reply").click();
  assert.equal(p.win.document.activeElement, p.$(".thread-text"));
  assert.ok(p.msgEl(1));
});

test("threads: a reply Google put outside the thread is said under the composer", async () => {
  const p = await chatWith([msg(0), reply(1)]);
  p.$(".thread-row").click();
  p.$(".thread-text").value = "re";
  p.$(".thread-send").click();
  p.fromMod({ type: "sent", conv: CONV, thread: TA, ok: true, misplaced: true });
  assert.match(p.$("#sendNote").textContent, /not in the thread/);
});

test("quotes: a quoted message stands above the text, escaped, and leads to it, also into a folded thread", async () => {
  const p = await chatWith([msg(0), reply(1), msg(2, { quote: { id: `${CONV}/messages/m1`, user: "users/3", sender: "", text: "old" } }),
    msg(3, { quote: { id: `${CONV}/messages/gone`, user: null, sender: "Ken", text: "<b>hi</b>" } })]);
  const q = p.msgEl(2).querySelector(".quote");
  assert.match(q.textContent, /Person 1.*hello 1/);
  const far = p.msgEl(3).querySelector(".quote");
  assert.match(far.textContent, /Ken.*<b>hi<\/b>/);
  assert.equal(far.querySelector("b"), null);
  assert.equal(far.disabled, true, "not loaded: nowhere to go");
  q.click();
  assert.ok(p.msgEl(1).classList.contains("flash"));
});

test("quotes: Quote on a message puts it over the composer; it goes with the text; × and Esc take it away", async () => {
  const p = await chatWith([msg(0, { updated: "2026-12-20T09:30:00Z" })]);
  p.msgEl(0).querySelector(".do-quote").click();
  assert.match(p.$("#composer .adds").textContent, /Person 0.*hello 0/);
  p.$("#composer .adds .remove").click();
  assert.equal(p.$("#composer .adds").textContent, "");
  p.msgEl(0).querySelector(".do-quote").click();
  p.$("#text").focus();
  p.office({ type: "shinazabu-key", key: "Escape", seq: 1 });
  assert.equal(p.$("#composer .adds").textContent, "");
  p.msgEl(0).querySelector(".do-quote").click();
  p.$("#send").click();
  assert.equal(ofType(p, "send").length, 0, "a quote alone is no message");
  p.$("#text").value = "yes";
  p.$("#send").click();
  const quote = { id: `${CONV}/messages/m0`, time: "2026-12-20T09:30:00Z" };
  assert.deepEqual(ofType(p, "send"), [{ type: "send", conv: CONV, text: "yes", quote }]);
  assert.equal(p.$("#composer .adds").textContent, "");
  p.fromMod({ type: "sent", conv: CONV, ok: false, error: "400", text: "yes" });
  assert.equal(p.$("#text").value, "yes");
  assert.match(p.$("#composer .adds").textContent, /hello 0/, "given back with the text");
});

test("quotes: a reply is quoted in its own thread's field; where threads cannot be answered it has no Quote", async () => {
  const p = await chatWith([msg(0), reply(1)]);
  p.$(".thread-row").click();
  p.msgEl(1).querySelector(".do-quote").click();
  assert.equal(p.$("#composer .adds").textContent, "");
  assert.match(p.$(".thread-box .adds").textContent, /hello 1/);
  p.$(".thread-text").value = "ok";
  p.$(".thread-send").click();
  assert.deepEqual(ofType(p, "send")[0], { type: "send", conv: CONV, text: "ok", thread: TA, quote: { id: `${CONV}/messages/m1`, time: msg(1).time } });
  p.draw([msg(0), reply(1)], { canThread: false });
  assert.equal(p.msgEl(1).querySelector(".do-quote"), null);
  assert.ok(p.msgEl(0).querySelector(".do-quote"));
});

test("files: a picture dropped on the chat waits over the composer, goes in parts, then the message", async () => {
  const p = await chatWith([msg(0)]);
  assert.equal(p.drag("dragover", p.$("#scroll"), [p.file()]).defaultPrevented, true);
  assert.ok(p.$("#composer").classList.contains("drop"));
  p.drag("drop", p.$("#scroll"), [p.file(135000 * 3 + 1)]);
  assert.ok(!p.$("#composer").classList.contains("drop"));
  assert.equal(p.$$("#composer .adds img").length, 1);
  assert.equal(ofType(p, "upload").length, 0, "nothing leaves before Send");
  p.$("#send").click();
  await tick();
  let up = ofType(p, "upload");
  assert.deepEqual(up.map((m) => [m.part, m.parts, m.name, m.mime]), [0, 1, 2].map((n) => [n, 4, "cat.png", "image/png"]));
  assert.equal(up[0].data.length, 180000);
  p.fromMod({ type: "uploaded", id: up[0].id, next: 3 });
  await tick();
  p.timers.run(200);
  await tick();
  up = ofType(p, "upload");
  assert.equal(up.length, 4);
  assert.equal(ofType(p, "send").length, 0);
  p.fromMod({ type: "uploaded", id: up[0].id, next: 4 });
  await tick();
  const [m] = ofType(p, "send");
  assert.deepEqual(m, { type: "send", conv: CONV, text: "", ref: m.ref, files: [up[0].id] });
  p.fromMod({ type: "sent", conv: CONV, ref: m.ref, ok: true });
  assert.equal(p.$("#sendNote").textContent, "");
});

test("files: a text sent while a picture is on its way is not taken for it; a failure gives the picture back", async () => {
  const p = await chatWith([msg(0)]);
  p.drag("drop", p.$("#text"), [p.file()]);
  p.$("#send").click();
  await tick();
  p.$("#text").value = "meanwhile";
  p.$("#send").click();
  p.fromMod({ type: "sent", conv: CONV, ok: true });
  assert.match(p.$("#sendNote").textContent, /Sending/);
  p.fromMod({ type: "uploaded", id: ofType(p, "upload")[0].id, error: "lost" });
  await tick();
  assert.equal(p.$$("#composer .adds img").length, 1);
  assert.match(p.$("#sendNote").textContent, /lost/);
  assert.equal(p.$("#text").value, "");
});

test("files: dropped on an open thread they go to its field; other files and too big ones are refused with a note", async () => {
  const p = await chatWith([msg(0), reply(1)]);
  p.$(".thread-row").click();
  p.drag("drop", p.msgEl(1), [p.file()]);
  assert.equal(p.$$(".thread-box .adds img").length, 1);
  assert.equal(p.$$("#composer .adds img").length, 0);
  p.drag("drop", p.$("#text"), [p.file(4, "a.pdf", "application/pdf")]);
  assert.match(p.$("#sendNote").textContent, /PNG/);
  p.drag("drop", p.$("#text"), [p.file(21 * 1024 * 1024)]);
  assert.match(p.$("#sendNote").textContent, /20 MB/);
  assert.equal(p.$$("#composer .adds img").length, 0);
  assert.equal(p.drag("dragover", p.$("#scroll"), null).defaultPrevented, false, "text dragged is the field's own business");
});

test("files: a pasted picture is attached; a paste with text stays a paste; signed out, nothing is left", async () => {
  const p = await chatWith([msg(0)]);
  const paste = (files, text) => {
    const e = new p.win.Event("paste", { bubbles: true, cancelable: true });
    e.clipboardData = { files, getData: () => text };
    p.$("#text").dispatchEvent(e);
    return e.defaultPrevented;
  };
  assert.equal(paste([p.file()], "cells"), false);
  assert.equal(paste([p.file()], ""), true);
  assert.equal(p.$$("#composer .adds img").length, 1);
  p.fromMod({ type: "status", status: "signedOut" });
  assert.equal(p.$$("#composer .adds img").length, 0);
});
