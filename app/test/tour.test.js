// Welcome tour: the script as a state machine over the fake world (manual clock, ops' world changes done by hand like fakeOps).
import test from "node:test";
import assert from "node:assert/strict";
import { welcomeWorld, WELCOME, fakeTerm } from "../renderer/fakeworld.js";
import { Tour, STEPS, PAGES, DONE_AFTER_MS } from "../renderer/tour/script.js";
import { tourOps } from "../renderer/tour/ops.js";
import { tourTerm, TYPE_DELAY_MS, TYPE_MS, LINE_MS } from "../renderer/tour/term.js";
import * as lines from "../renderer/tour/lines.js";

const OWN_ROOM = "sp-new1", OWN = "tf2";

function harness() {
  let w = welcomeWorld(), now = 0, finished = 0, seq = 100;
  const timers = [], steps = [];
  const schedule = (ms, fn) => { const t = { at: now + ms, fn }; timers.push(t); return t; };
  const cancel = (t) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); };
  const tour = new Tour({ getWorld: () => w, setWorld: (x) => { w = x; }, schedule, cancel, finish: () => finished++ });
  tour.onChange(({ step }) => { if (steps.at(-1) !== step) steps.push(step); });
  const tick = (ms) => {
    now += ms;
    for (;;) {
      const due = timers.filter((t) => t.at <= now).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      timers.splice(timers.indexOf(due), 1); due.fn();
    }
  };
  // tick(ms) runs what is due once (a timer it runs schedules from the end of the tick); advance(ms) walks chains of them
  const advance = (ms) => { for (let left = ms; left > 0; left -= 20) tick(Math.min(20, left)); };
  const op = (name, args, result) => tour.on({ type: "op", op: name, args, result });
  const addTo = (roomId, app) => {   // what fakeOps adds for a hire / new_room
    const r = w.rooms.find((x) => x.id === roomId);
    if (app === "shell") {
      const address = `ts${++seq}`;
      w = { ...w, shells: [...w.shells, { address, room: roomId, tab: r.tabs[0].id, title: "zsh", embedded: true }] };
      return address;
    }
    const address = roomId === OWN_ROOM && !w.people.some((p) => p.address === OWN) ? OWN : `tf${++seq}`;
    w = { ...w, people: [...w.people, { address, room: roomId, tab: r.tabs[0].id, name: "akemi", app: "akemi-code", state: "working", parent: null, activity: null, title: "akemi", since: 0 }] };
    return address;
  };
  const h = {
    tour, steps, tick, advance, op, schedule, cancel, get world() { return w; }, get finished() { return finished; }, timers,
    person: (a) => w.people.find((p) => p.address === a),
    newRoom(app, id = OWN_ROOM) {
      w = { ...w, rooms: [...w.rooms, { id, machine: null, name: "my_office", folder: "~/workspace/my_office", tabs: [{ id: `tb-${id}`, name: "" }], online: true }] };
      const address = addTo(id, app);
      op("new_room", { folder: "~/workspace/my_office", app }, { address, room: id });
      return address;
    },
    hire(roomId, app) { const address = addTo(roomId, app); op("hire", { roomId, app }, { address }); return address; },
    send: (address, text = "hi") => op("send", { address, text }, null),
    approve(address, want = "1") {
      const e = w.inbox.find((x) => x.address === address && x.kind === "ask");
      op("approve", { address, askId: e?.askId, want }, { ok: true, key: want });
    },
  };
  return h;
}

/** Drives the tour from the start to `target` (the happy path). */
function driveTo(h, target) {
  const t = h.tour, at = () => t.step === target;
  while (t.step === "welcome") { if (at()) return; t.next(); }
  if (at()) return;
  for (const kind of ["rotate", "pan", "zoom"]) t.on({ type: "camera", kind }); if (at()) return;
  h.newRoom("akemi"); if (at()) return;
  h.send(OWN, lines.suggestedOwnMessage); h.tick(4000); if (at()) return;
  t.on({ type: "drawers", open: 0 }); if (at()) return;
  h.send(WELCOME.colleague, lines.suggestedColleagueMessage); h.tick(3000); if (at()) return;
  h.approve(WELCOME.colleague, "1"); h.tick(3000); if (at()) return;
  t.on({ type: "menu", address: OWN, choice: 1 }); if (at()) return;
  t.on({ type: "drawers", open: 0 }); if (at()) return;
  h.hire(OWN_ROOM, "shell"); if (at()) return;
  t.on({ type: "autotyped", address: t.shell }); h.tick(DONE_AFTER_MS); if (at()) return;
  t.on({ type: "pick", address: OWN }); if (at()) return;
  throw new Error(`never reached ${target}`);
}

test("tour: happy path walks every step in order", () => {
  const h = harness();
  assert.equal(h.tour.step, "welcome");
  h.steps.push("welcome");
  assert.deepEqual(STEPS, ["welcome", "camera", "space", "message", "close", "find", "ask", "terminal", "tidy", "shell", "dev", "done", "end"]);
  assert.deepEqual(PAGES, { welcome: 6 });
  for (let i = 0; i < 5; i++) { h.tour.next(); assert.equal(h.tour.page, i + 1); assert.equal(h.tour.step, "welcome"); }
  h.tour.next(); assert.equal(h.tour.step, "camera"); assert.equal(h.tour.page, 0);
  assert.deepEqual(h.tour.camera, { rotate: false, pan: false, zoom: false });
  h.tour.next(); assert.equal(h.tour.step, "camera", "no Next in hands-on steps");

  h.tour.on({ type: "camera", kind: "zoom" }); h.tour.on({ type: "camera", kind: "rotate" });
  assert.equal(h.tour.step, "camera");
  h.tour.on({ type: "camera", kind: "pan" });
  assert.equal(h.tour.step, "space");

  h.newRoom("akemi");
  assert.equal(h.tour.step, "message");
  assert.equal(h.tour.own, OWN); assert.equal(h.tour.ownRoom, OWN_ROOM);
  assert.equal(h.person(OWN).state, "idle"); assert.equal(h.person(OWN).name, "akemi");

  h.send(OWN, lines.suggestedOwnMessage);
  assert.equal(h.person(OWN).state, "working"); assert.equal(h.person(OWN).name, lines.ownSummary);
  assert.equal(lines.ownSummary, "Build the my_office homepage");
  h.tick(3999); assert.equal(h.tour.step, "message");
  h.tick(1); assert.equal(h.tour.step, "close");
  h.tour.on({ type: "drawers", open: 0 });
  assert.equal(h.tour.step, "find");
  assert.equal(h.tour.posts(OWN)[0].markdown, lines.ownReply);
  assert.equal(h.tour.posts(OWN)[1].markdown, lines.suggestedOwnMessage);

  h.send(WELCOME.colleague, lines.suggestedColleagueMessage);
  assert.equal(h.person(WELCOME.colleague).state, "working");
  h.tick(2999); assert.equal(h.tour.step, "find");
  h.tick(1); assert.equal(h.tour.step, "ask");
  assert.equal(h.person(WELCOME.colleague).state, "blocked");
  const ask = h.world.inbox.find((x) => x.address === WELCOME.colleague);
  assert.equal(ask.kind, "ask"); assert.equal(ask.readable, true); assert.equal(ask.question, lines.colleagueAsk);
  assert.deepEqual(ask.options.map((o) => [o.key, o.label, o.kind]), [["1", "Yes", "yes"], ["2", "Yes, and don't ask again for src/auth", "yes"], ["3", "No", "no"]]);
  assert.equal(ask.askId, `${lines.colleagueAsk}\n--\n1:Yes|2:Yes, and don't ask again for src/auth|3:No`);
  assert.equal(h.tour.ask(WELCOME.colleague), ask);
  const blocked = h.tour.posts(WELCOME.colleague)[0];
  assert.equal(blocked.kind, "blocked"); assert.equal(blocked.source, "ask"); assert.equal(blocked.markdown, "```\n" + lines.colleagueAsk + "\n```");

  h.approve(WELCOME.colleague, "1");
  assert.equal(h.world.inbox.some((x) => x.address === WELCOME.colleague), false);
  assert.equal(h.tour.ask(WELCOME.colleague), null);
  assert.equal(h.person(WELCOME.colleague).state, "working");
  assert.equal(h.tour.posts(WELCOME.colleague)[0].markdown, lines.colleagueAfterYes);
  h.tick(2999); assert.equal(h.tour.step, "ask");
  h.tick(1); assert.equal(h.tour.step, "terminal");
  assert.equal(h.person(OWN).state, "blocked");

  h.tour.on({ type: "menu", address: OWN, choice: 2 });
  assert.equal(h.tour.step, "tidy");
  assert.equal(h.person(OWN).state, "working");
  assert.equal(h.world.inbox.some((x) => x.address === OWN), false);
  h.tour.on({ type: "drawers", open: 0 });
  assert.equal(h.tour.step, "shell");

  const sh = h.hire(OWN_ROOM, "shell");
  assert.equal(h.tour.step, "dev"); assert.equal(h.tour.shell, sh);

  h.tour.on({ type: "autotyped", address: sh });
  h.tick(3999); assert.equal(h.tour.step, "dev");
  h.tick(1); assert.equal(h.tour.step, "done");

  h.tour.next(); assert.equal(h.tour.step, "done", "done is hands-on: no pages");
  h.tour.on({ type: "pick", address: OWN }); assert.equal(h.tour.step, "end");
  assert.equal(h.finished, 0, "the end bubble still shows");
  h.tour.end();
  assert.equal(h.finished, 1);
  assert.deepEqual(h.steps, STEPS);
});

test("tour: space with a shell does not advance", () => {
  const h = harness();
  driveTo(h, "space");
  h.newRoom("shell", "sp-shells");
  assert.equal(h.tour.step, "space"); assert.equal(h.tour.own, null); assert.equal(h.tour.ownRoom, null);
  h.newRoom("akemi");
  assert.equal(h.tour.step, "message"); assert.equal(h.tour.ownRoom, OWN_ROOM);
});

test("tour: wrong agent does not advance", () => {
  const h = harness();
  driveTo(h, "find");
  h.send(WELCOME.blogAgent, "hello");
  h.tick(10000);
  assert.equal(h.tour.step, "find");
  assert.equal(h.person(WELCOME.blogAgent).state, "idle");
  assert.deepEqual(h.tour.posts(WELCOME.blogAgent).map((x) => x.markdown), ["hello", lines.blogReply, lines.blogPrompt]);
});

test("tour: scripted agents never show fakeOps' made-up history", () => {
  const h = harness();
  assert.deepEqual(h.tour.posts(WELCOME.colleague), []);
  assert.deepEqual(h.tour.posts(WELCOME.blogAgent).map((x) => [x.kind, x.markdown, x.source]),
    [["done", lines.blogReply, "transcript"], ["prompt", lines.blogPrompt, "office"]]);
  assert.equal(h.tour.posts("someone-else"), null);
  driveTo(h, "space");
  h.newRoom("akemi");
  assert.deepEqual(h.tour.posts(OWN), []);
});

test("tour: extra hire is harmless", () => {
  const h = harness();
  driveTo(h, "shell");
  const before = h.person(OWN);
  h.hire(WELCOME.blogRoom, "akemi");
  assert.equal(h.tour.step, "shell"); assert.equal(h.tour.shell, null); assert.equal(h.tour.stray, null);
  assert.equal(h.person(OWN), before);
});

test("tour: a shell in the wrong space does not advance and is reported", () => {
  const h = harness();
  driveTo(h, "shell");
  const stray = h.hire(WELCOME.blogRoom, "shell");
  assert.equal(h.tour.step, "shell");
  assert.deepEqual(h.tour.stray, { room: WELCOME.blogRoom, address: stray });
  const sh = h.hire(OWN_ROOM, "shell");
  assert.equal(h.tour.step, "dev"); assert.equal(h.tour.stray, null); assert.equal(h.tour.shell, sh);
});

test("tour: No in the ask still continues, with the No reply", () => {
  const h = harness();
  driveTo(h, "ask");
  h.approve(WELCOME.colleague, "3");
  assert.equal(h.tour.posts(WELCOME.colleague)[0].markdown, lines.colleagueAfterNo);
  h.tick(3000);
  assert.equal(h.tour.step, "terminal");
});

test("tour: colleague stays working after the ask", () => {
  const h = harness();
  driveTo(h, "end");
  assert.equal(h.person(WELCOME.colleague).state, "working");
});

test("tour: own agent's ask is unreadable", () => {
  const h = harness();
  driveTo(h, "terminal");
  const e = h.tour.ask(OWN);
  assert.equal(e.readable, false); assert.equal(e.question, lines.ownQuestion); assert.equal(e.kind, "ask");
  assert.equal(h.world.inbox.find((x) => x.address === OWN), e);
  h.tour.on({ type: "menu", address: OWN, choice: 4 });
  h.tour.on({ type: "menu", address: WELCOME.colleague, choice: 1 });
  assert.equal(h.tour.step, "terminal");
  assert.equal(lines.ownMenu.length, 3);
});

test("tour: own agent finishes during dev, with a done inbox entry", () => {
  const h = harness();
  driveTo(h, "dev");
  assert.equal(h.person(OWN).state, "working");
  h.tour.on({ type: "autotyped", address: "someone-else" });
  h.tick(10000); assert.equal(h.tour.step, "dev");
  h.tour.on({ type: "autotyped", address: h.tour.shell });
  h.tick(DONE_AFTER_MS);
  assert.equal(h.tour.step, "done");
  assert.equal(h.person(OWN).state, "done");
  const e = h.world.inbox.find((x) => x.address === OWN);
  assert.equal(e.kind, "done"); assert.equal(e.readable, false); assert.deepEqual(e.options, []);
  assert.equal(h.tour.posts(OWN)[0].markdown, lines.ownDone);
});

test("tour: camera checklist needs all three", () => {
  const h = harness();
  driveTo(h, "camera");
  const seen = [];
  h.tour.onChange(() => seen.push({ ...h.tour.camera }));
  h.tour.on({ type: "camera", kind: "rotate" }); h.tour.on({ type: "camera", kind: "rotate" });
  h.tour.on({ type: "camera", kind: "pan" }); h.tour.on({ type: "camera", kind: "spin" });
  assert.equal(h.tour.step, "camera");
  assert.deepEqual(h.tour.camera, { rotate: true, pan: true, zoom: false });
  assert.deepEqual(seen.at(0), { rotate: true, pan: false, zoom: false }, "each new tick is shown");
  h.tour.on({ type: "camera", kind: "zoom" });
  assert.equal(h.tour.step, "space");
  const h2 = harness();   // camera moves outside the camera step tick nothing
  h2.tour.on({ type: "camera", kind: "zoom" });
  assert.deepEqual(h2.tour.camera, { rotate: false, pan: false, zoom: false });
});

test("tour: close waits while drawers are open, then goes on to find", () => {
  const h = harness();
  driveTo(h, "message");
  h.tour.on({ type: "drawers", open: 0 });   // not in close yet: ignored
  assert.equal(h.tour.step, "message");
  h.send(OWN, "go"); h.tick(4000);
  assert.equal(h.tour.step, "close");
  h.tour.on({ type: "drawers", open: 1 }); h.tick(1e5);
  assert.equal(h.tour.step, "close");
  h.tour.on({ type: "drawers", open: 0 });
  assert.equal(h.tour.step, "find");
  h.tour.on({ type: "drawers", open: 0 });
  assert.equal(h.tour.step, "find", "find never hears drawers");
});

test("tour: tidy with no drawers advances immediately", () => {
  const h = harness();
  driveTo(h, "tidy");
  h.tour.on({ type: "drawers", open: 0 });
  assert.equal(h.tour.step, "shell");
});

test("tour: tidy waits while drawers are open", () => {
  const h = harness();
  driveTo(h, "terminal");
  h.tour.on({ type: "drawers", open: 0 });   // not in tidy yet: ignored
  assert.equal(h.tour.step, "terminal");
  h.tour.on({ type: "menu", address: OWN, choice: 1 });
  h.tour.on({ type: "drawers", open: 2 }); h.tour.on({ type: "drawers", open: 1 });
  h.tick(1e5);
  assert.equal(h.tour.step, "tidy");
  h.tour.on({ type: "drawers", open: 0 });
  assert.equal(h.tour.step, "shell");
});

test("tour: done ignores picks of other agents", () => {
  const h = harness();
  driveTo(h, "dev");
  h.tour.on({ type: "pick", address: OWN });   // not in done yet: ignored
  assert.equal(h.tour.step, "dev");
  h.tour.on({ type: "autotyped", address: h.tour.shell }); h.tick(DONE_AFTER_MS);
  assert.equal(h.tour.step, "done");
  h.tour.on({ type: "pick", address: WELCOME.colleague }); h.tour.on({ type: "pick", address: WELCOME.blogAgent }); h.tour.on({ type: "pick", address: null });
  assert.equal(h.tour.step, "done");
  h.tour.on({ type: "pick", address: OWN });
  assert.equal(h.tour.step, "end");
});

test("tour: skip from every step cancels timers and finishes once", () => {
  for (const step of STEPS) {
    const h = harness();
    driveTo(h, step);
    if (step === "message") h.send(OWN, "go");                     // leave a timer pending
    if (step === "find") h.send(WELCOME.colleague, "go");
    if (step === "ask") h.approve(WELCOME.colleague, "1");
    if (step === "dev") h.tour.on({ type: "autotyped", address: h.tour.shell });
    h.tour.skip();
    assert.equal(h.tour.step, "end", step);
    assert.equal(h.timers.length, 0, step);
    const w = h.world;
    h.tour.end(); h.tour.end();
    h.tick(1e5);
    h.send(WELCOME.colleague, "again"); h.hire(WELCOME.blogRoom, "shell");
    const after = h.world;
    assert.equal(after.people, w.people, step);
    assert.equal(after.inbox, w.inbox, step);
    assert.equal(h.tour.step, "end", step);
    assert.equal(h.finished, 1, step);
  }
});

// Tour-aware terminals: a manual-clock tourTerm over a recording wrapped term; output decoded per session.
function termHarness(h, wrapped = null) {
  const calls = [];
  const inner = wrapped ?? {
    async attach(address) { calls.push(["attach", address]); return { session: `w-${address}` }; },
    input: (s, d) => calls.push(["input", s, d]), resize() {}, focus() {}, detach: (s) => calls.push(["detach", s]),
    onData: () => () => {}, onEnd: () => () => {},
  };
  const term = tourTerm(inner, h.tour, { schedule: h.schedule, cancel: h.cancel });
  const out = new Map(), dec = new TextDecoder();
  term.onData((s, b) => out.set(s, (out.get(s) ?? "") + dec.decode(b)));
  const events = [];
  const on = h.tour.on.bind(h.tour);
  h.tour.on = (ev) => { if (ev.type !== "op") events.push(ev); return on(ev); };
  return { term, calls, events, text: (s) => out.get(s) ?? "", clear: (s) => out.set(s, "") };
}
const menuOf = (screen) => screen.slice(screen.lastIndexOf("\x1b[2J"));

test("tour term: menu answers by number", async () => {
  const h = harness(); driveTo(h, "terminal");
  const t = termHarness(h);
  const { session } = await t.term.attach(OWN, 80, 24);
  const screen = menuOf(t.text(session));
  for (const l of lines.ownQuestion.split("\n")) assert.ok(screen.includes(l), l);
  lines.ownMenu.forEach((label, i) => assert.ok(screen.includes(`${i + 1}. ${label}`), label));
  assert.match(screen, /❯[^\n]*1\. Yes/);
  assert.doesNotMatch(screen, /[^\r]\n/);   // "\r\n" line endings only
  t.term.input(session, "2");
  assert.deepEqual(t.events, [{ type: "menu", address: OWN, choice: 2 }]);
  assert.match(t.text(session), /continuing…/);
  assert.equal(h.tour.step, "tidy");
  assert.equal(t.calls.length, 0);
});

test("tour term: menu answers by arrows + Enter", async () => {
  const h = harness(); driveTo(h, "terminal");
  const t = termHarness(h);
  const { session } = await t.term.attach(OWN, 80, 24);
  t.term.input(session, "\x1b[B"); t.term.input(session, "\x1b[B"); t.term.input(session, "\x1b[B");
  assert.match(menuOf(t.text(session)), /❯[^\n]*3\. No/);
  t.term.input(session, "\x1b[A");
  assert.match(menuOf(t.text(session)), /❯[^\n]*2\. Yes, and/);
  assert.equal(t.events.length, 0);
  t.term.input(session, "\r");
  assert.deepEqual(t.events, [{ type: "menu", address: OWN, choice: 2 }]);
});

test("tour term: menu ignores bad input", async () => {
  const h = harness(); driveTo(h, "terminal");
  const t = termHarness(h);
  const { session } = await t.term.attach(OWN, 80, 24);
  for (const bad of ["x", "4", "\x1b[A"]) {
    t.clear(session);
    t.term.input(session, bad);
    assert.match(t.text(session), /❯[^\n]*1\. Yes/, bad);   // redrawn, cursor still on 1
  }
  assert.equal(t.events.length, 0); assert.equal(h.tour.step, "terminal");
  t.term.input(session, "\r");
  assert.deepEqual(t.events, [{ type: "menu", address: OWN, choice: 1 }]);
});

test("tour term: own agent shows working before the terminal step, the menu once it comes", async () => {
  const h = harness(); driveTo(h, "find");
  const t = termHarness(h);
  const { session } = await t.term.attach(OWN, 80, 24);
  assert.match(t.text(session), /working…/); assert.doesNotMatch(t.text(session), /❯/);
  t.term.input(session, "1");
  assert.equal(t.events.length, 0);
  h.send(WELCOME.colleague, "go"); h.tick(3000); h.approve(WELCOME.colleague, "1"); h.tick(3000);
  assert.equal(h.tour.step, "terminal");
  assert.match(menuOf(t.text(session)), /❯[^\n]*1\. Yes/);
  t.term.input(session, "\x1b[B"); t.term.detach(session);
  const again = await t.term.attach(OWN, 80, 24);
  assert.match(menuOf(t.text(again.session)), /❯[^\n]*1\. Yes/);   // a re-attach starts on 1 again
});

test("tour term: shell autotypes npm run dev then reports", async () => {
  const h = harness(); driveTo(h, "dev");
  const t = termHarness(h);
  const { session } = await t.term.attach(h.tour.shell, 80, 24);
  t.term.input(session, "ls\r");
  h.advance(TYPE_DELAY_MS + 2 * TYPE_MS);
  assert.ok(t.text(session).endsWith("npm"));
  h.advance(8 * TYPE_MS);
  assert.ok(t.text(session).endsWith("npm run dev"));
  assert.equal(t.events.length, 0);
  h.advance(10000);
  assert.ok(t.text(session).includes("npm run dev\r\n"));
  assert.ok(t.text(session).trimEnd().endsWith("  ➜  Local:   http://localhost:5173/"));
  assert.doesNotMatch(t.text(session), /ls/);
  assert.deepEqual(t.events, [{ type: "autotyped", address: h.tour.shell }]);
  assert.equal(t.calls.length, 0);
  t.term.detach(session);
  const again = await t.term.attach(h.tour.shell, 80, 24);
  h.advance(10000);
  assert.ok(t.text(again.session).trimEnd().endsWith("  ➜  Local:   http://localhost:5173/"));
  assert.equal(t.events.filter((e) => e.type === "autotyped").length, 1);
});

test("tour: dev timing: nothing typed before 1500 ms; output lines 400 ms apart; own done 4000 ms after autotyped", async () => {
  assert.equal(TYPE_DELAY_MS, 1500); assert.equal(TYPE_MS, 120); assert.equal(LINE_MS, 400); assert.equal(DONE_AFTER_MS, 4000);
  const h = harness(); driveTo(h, "dev");
  const t = termHarness(h);
  const { session } = await t.term.attach(h.tour.shell, 80, 24);
  const typed = () => { const s = t.text(session).replace(/\x1b\[[0-9;]*m/g, ""); return s.slice(s.indexOf("my_office") + "my_office".length).trimStart(); };
  h.tick(TYPE_DELAY_MS - 1);
  assert.equal(typed(), "", "nothing typed before 1500 ms");
  h.tick(1); assert.equal(typed(), "n");
  h.tick(TYPE_MS - 1); assert.equal(typed(), "n");
  h.tick(1); assert.equal(typed(), "np");
  for (let i = 0; i < 9; i++) h.tick(TYPE_MS);
  assert.equal(typed(), "npm run dev");
  // then Enter, and the output one line at a time, LINE_MS apart; autotyped after the last line
  const linesOut = () => typed().split("\r\n").length - 1;
  h.tick(TYPE_MS);
  const entered = linesOut();
  assert.equal(entered, 1, "Enter");
  const counts = [];
  for (let i = 0; i < 7; i++) { h.tick(LINE_MS - 1); counts.push(linesOut()); h.tick(1); counts.push(linesOut()); }
  assert.deepEqual(counts, [1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8]);
  assert.ok(typed().trimEnd().endsWith("  ➜  Local:   http://localhost:5173/"));
  assert.deepEqual(t.events, [{ type: "autotyped", address: h.tour.shell }]);
  assert.equal(h.person(OWN).state, "working");
  h.tick(DONE_AFTER_MS - 1); assert.equal(h.tour.step, "dev");
  h.tick(1); assert.equal(h.tour.step, "done"); assert.equal(h.person(OWN).state, "done");
});

test("tour term: a shell attached before the dev step is taken over when it comes", async () => {
  const h = harness(); driveTo(h, "shell");
  const t = termHarness(h);
  const sh = "ts101";
  const { session } = await t.term.attach(sh, 80, 24);
  assert.deepEqual(t.calls, [["attach", sh]]);
  h.hire(OWN_ROOM, "shell");
  assert.equal(h.tour.shell, sh); assert.equal(h.tour.step, "dev");
  assert.deepEqual(t.calls.at(-1), ["detach", session]);
  h.tick(TYPE_DELAY_MS - 1);
  assert.doesNotMatch(t.text(session), /npm/, "waits after the take-over too");
  h.advance(10000);
  assert.ok(t.text(session).includes("npm run dev"));
  assert.deepEqual(t.events.at(-1), { type: "autotyped", address: sh });
});

test("tour term: other addresses fall through to fakeTerm", async () => {
  const h = harness(); driveTo(h, "dev");
  const t = termHarness(h, fakeTerm({ prompt: "$ " }));
  const { session } = await t.term.attach(WELCOME.blogShell, 80, 24);
  assert.equal(t.text(session), "$ ");
  t.term.input(session, "hi\r");
  assert.equal(t.text(session), "$ hi\r\n$ ");
  assert.equal(t.events.length, 0);
});

test("tour ops: posts come from the tour for its agents", async () => {
  const h = harness(); driveTo(h, "find");
  const calls = [];
  const request = tourOps(async (op, args) => { calls.push([op, args]); return op === "posts" ? ["fake"] : op === "reply" ? { markdown: "fake", source: "screen" } : null; }, h.tour);
  assert.deepEqual(await request("posts", { address: WELCOME.blogAgent }), h.tour.posts(WELCOME.blogAgent));
  assert.deepEqual(await request("posts", { address: WELCOME.colleague }), []);
  assert.deepEqual(await request("posts", { address: OWN }), h.tour.posts(OWN));
  assert.deepEqual(await request("reply", { address: OWN }), { markdown: lines.ownReply, source: "transcript" });
  assert.deepEqual(await request("reply", { address: WELCOME.colleague }), { markdown: "", source: "screen" });
  assert.equal(calls.length, 0);
  assert.deepEqual(await request("posts", { address: "someone-else" }), ["fake"]);
  assert.deepEqual(await request("reply", { address: "someone-else" }), { markdown: "fake", source: "screen" });
  assert.equal(calls.length, 2);
  await request("send", { address: WELCOME.colleague, text: "go" });   // ops reach the tour after they resolved
  assert.deepEqual(calls.at(-1), ["send", { address: WELCOME.colleague, text: "go" }]);
  h.tick(3000);
  assert.equal(h.tour.step, "ask");
});

test("tour ops: approve answers the tour's ask, else as the wrapped request", async () => {
  const h = harness(); driveTo(h, "ask");
  const calls = [];
  const request = tourOps(async (op, args) => { calls.push(op); return { ok: false, reason: "changed" }; }, h.tour);
  assert.deepEqual(await request("approve", { address: WELCOME.colleague, askId: "stale", want: "1" }), { ok: false, reason: "changed" });
  assert.equal(h.tour.step, "ask");
  const askId = h.tour.ask(WELCOME.colleague).askId;
  assert.deepEqual(await request("approve", { address: WELCOME.colleague, askId, want: "2" }), { ok: true, key: "2" });
  assert.deepEqual(calls, ["approve"]);
  assert.equal(h.tour.ask(WELCOME.colleague), null);
  h.tick(3000);
  assert.equal(h.tour.step, "terminal");
});

test("tour ops: a failed request does not reach the tour", async () => {
  const h = harness(); driveTo(h, "find");
  const request = tourOps(async () => { throw new Error("nope"); }, h.tour);
  await assert.rejects(request("send", { address: WELCOME.colleague, text: "go" }), /nope/);
  h.tick(10000);
  assert.equal(h.tour.step, "find");
});

test("tour term: a link clicked in a tour terminal opens nothing (the fake world's localhost:5173 included)", () => {
  const h = harness();
  const t = termHarness(h);
  const saved = globalThis.open, opened = [];
  globalThis.open = (u) => opened.push(u);
  try {
    assert.equal(typeof t.term.openUrl, "function");
    t.term.openUrl("http://localhost:5173/");
    assert.deepEqual(opened, []);
  } finally { globalThis.open = saved; }
});

test("tour: looking at their finished agent (mark_seen) turns it idle and takes its done entry out of the inbox, pick first or not", () => {
  for (const order of [["pick"], ["pick", "seen"], ["seen", "pick"], ["seen"]]) {
    const h = harness();
    driveTo(h, "dev");
    h.op("mark_seen", { address: OWN }, undefined);   // still working: nothing to see
    assert.equal(h.person(OWN).state, "working", order.join(","));
    h.tour.on({ type: "autotyped", address: h.tour.shell }); h.tick(DONE_AFTER_MS);
    assert.equal(h.tour.step, "done");
    h.op("mark_seen", { address: WELCOME.colleague }, undefined);   // someone else: not theirs
    assert.equal(h.person(OWN).state, "done");
    for (const s of order) {
      if (s === "pick") h.tour.on({ type: "pick", address: OWN });
      else h.op("mark_seen", { address: OWN }, undefined);
    }
    assert.equal(h.tour.step, "end", `${order.join(",")}: the done step ends either way`);
    assert.equal(h.person(OWN).state, "idle", `${order.join(",")}: no more cheering`);
    assert.ok(!h.world.inbox.some((x) => x.address === OWN && x.kind === "done"), "the done entry is gone");
    assert.equal(h.tour.ownFinished, true);
    h.tour.on({ type: "pick", address: OWN }); h.op("mark_seen", { address: OWN }, undefined);
    assert.equal(h.tour.step, "end"); assert.equal(h.finished, 0, "only the end button finishes");
  }
});

test("tour term: their agent's terminal shows the finished summary and an idle prompt once it is done (open then, or opened later)", async () => {
  const h = harness(); driveTo(h, "dev");
  const t = termHarness(h);
  const { session } = await t.term.attach(OWN, 80, 24);
  assert.match(menuOf(t.text(session)), /working…/);
  h.tour.on({ type: "autotyped", address: h.tour.shell }); h.tick(DONE_AFTER_MS);
  const plain = (x) => x.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
  const screen = plain(menuOf(t.text(session)));
  assert.doesNotMatch(screen, /working…/, "no endless working");
  assert.match(screen, /The my_office homepage is ready/);
  assert.match(screen, /index\.html/); assert.match(screen, /Open the page and tell me what to change\./);
  assert.ok(!screen.includes("##") && !screen.includes("`"), "markdown marks dropped");
  assert.match(screen, /❯ $/, "ends at an idle prompt");
  assert.doesNotMatch(screen, /[^\r]\n/);
  t.clear(session);
  h.op("mark_seen", { address: OWN }, undefined);
  assert.equal(t.text(session), "", "not redrawn again on later changes");
  const later = await t.term.attach(OWN, 80, 24);
  assert.match(plain(menuOf(t.text(later.session))), /The my_office homepage is ready[^]*❯ $/);
  t.term.input(later.session, "x");   // the prompt is only a picture: input is dropped
  assert.equal(t.calls.length, 0);
});
