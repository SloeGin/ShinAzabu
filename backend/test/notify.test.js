import "./zh.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { notifier } from "../src/platform/notify.js";

const recorder = () => {
  const calls = [];
  const exec = async (cmd, args) => { calls.push([cmd, args]); };
  return { calls, exec };
};
const person = (address, state, extra = {}) => ({ address, name: "Ann", state, room: "sp1", ...extra });
const snap = (people, rooms = [{ id: "sp1", name: "Work" }]) => ({ people, rooms });

test("startup snapshot sends nothing", () => {
  const r = recorder();
  const n = notifier({ platform: "darwin", exec: r.exec, settings: {} });
  n.observe(snap([person("t1", "done"), person("t2", "blocked")]));
  assert.deepEqual(r.calls, []);
});

test("working to done sends one done notification", async () => {
  const r = recorder();
  const n = notifier({ platform: "darwin", exec: r.exec, settings: {} });
  n.observe(snap([person("t1", "working")]));
  n.observe(snap([person("t1", "done")]));
  await new Promise((res) => setImmediate(res));
  const notes = r.calls.filter(([c]) => c === "osascript");
  assert.equal(notes.length, 1);
  assert.equal(notes[0][1][0], "-e");
  assert.equal(notes[0][1][1], 'display notification "Work" with title "Ann 完成了"');
  const sounds = r.calls.filter(([c]) => c === "afplay");
  assert.deepEqual(sounds, [["afplay", ["/System/Library/Sounds/Glass.aiff"]]]);
});

test("working to blocked notifies with needs-you and Ping sound", async () => {
  const r = recorder();
  const n = notifier({ platform: "darwin", exec: r.exec, settings: {} });
  n.observe(snap([person("t1", "working")]));
  n.observe(snap([person("t1", "blocked")]));
  await new Promise((res) => setImmediate(res));
  assert.equal(r.calls.find(([c]) => c === "osascript")[1][1], 'display notification "Work" with title "Ann 需要你"');
  assert.deepEqual(r.calls.find(([c]) => c === "afplay"), ["afplay", ["/System/Library/Sounds/Ping.aiff"]]);
});

test("no change, idle, and new person never notify; body empty when room unknown", async () => {
  const r = recorder();
  const n = notifier({ platform: "darwin", exec: r.exec, settings: {} });
  n.observe(snap([person("t1", "working")]));
  n.observe(snap([person("t1", "working"), person("t2", "idle")]));
  n.observe(snap([person("t1", "idle"), person("t3", "done", { room: "gone" })]));
  n.observe(snap([person("t1", "idle"), person("t3", "done", { room: "gone" })]));
  await new Promise((res) => setImmediate(res));
  assert.deepEqual(r.calls, []);
});

test("body is empty when room is unknown", async () => {
  const r = recorder();
  const n = notifier({ platform: "darwin", exec: r.exec, settings: {} });
  n.observe(snap([person("t1", "working", { room: "x" })], []));
  n.observe(snap([person("t1", "done", { room: "x" })], []));
  await new Promise((res) => setImmediate(res));
  assert.equal(r.calls.find(([c]) => c === "osascript")[1][1], 'display notification "" with title "Ann 完成了"');
});

test("AppleScript strings escape quotes and backslashes", async () => {
  const r = recorder();
  const n = notifier({ platform: "darwin", exec: r.exec, settings: { sound: false } });
  const rooms = [{ id: "sp1", name: 'a "b" \\c' }];
  n.observe(snap([person("t1", "working", { name: 'Q"\\' })], rooms));
  n.observe(snap([person("t1", "done", { name: 'Q"\\' })], rooms));
  await new Promise((res) => setImmediate(res));
  assert.equal(r.calls[0][1][1], 'display notification "a \\"b\\" \\\\c" with title "Q\\"\\\\ 完成了"');
});

test("settings can turn notifications or sound off", async () => {
  const r = recorder();
  const off = notifier({ platform: "darwin", exec: r.exec, settings: { notifications: false, sound: true } });
  off.notify({ title: "t", body: "b", sound: "done" });
  await new Promise((res) => setImmediate(res));
  assert.deepEqual(r.calls.map(([c]) => c), ["afplay"]);
  r.calls.length = 0;
  const mute = notifier({ platform: "darwin", exec: r.exec, settings: { notifications: true, sound: false } });
  mute.notify({ title: "t", body: "b", sound: "blocked" });
  await new Promise((res) => setImmediate(res));
  assert.deepEqual(r.calls.map(([c]) => c), ["osascript"]);
});

test("linux shapes: notify-send and paplay with freedesktop sounds", async () => {
  const r = recorder();
  const n = notifier({ platform: "linux", exec: r.exec, settings: {} });
  n.notify({ title: "Ann 完成了", body: "Work", sound: "done" });
  n.notify({ title: "Ann 需要你", body: "", sound: "blocked" });
  await new Promise((res) => setImmediate(res));
  assert.deepEqual(r.calls, [
    ["notify-send", ["Ann 完成了", "Work"]],
    ["paplay", ["/usr/share/sounds/freedesktop/stereo/complete.oga"]],
    ["notify-send", ["Ann 需要你", ""]],
    ["paplay", ["/usr/share/sounds/freedesktop/stereo/dialog-warning.oga"]],
  ]);
});

test("a failing exec does not throw out of observe or notify", async () => {
  const exec = async () => { throw new Error("no osascript"); };
  const n = notifier({ platform: "darwin", exec, settings: {} });
  n.observe(snap([person("t1", "working")]));
  assert.doesNotThrow(() => n.observe(snap([person("t1", "blocked")])));
  await assert.doesNotReject(n.notify({ title: "t", body: "", sound: "done" }));
});

test("unknown platform does nothing", async () => {
  const r = recorder();
  const n = notifier({ platform: "win32", exec: r.exec, settings: {} });
  n.notify({ title: "t", body: "b", sound: "done" });
  n.observe(snap([person("t1", "working")]));
  n.observe(snap([person("t1", "done")]));
  await new Promise((res) => setImmediate(res));
  assert.deepEqual(r.calls, []);
});

test("notifier reads settings live (settings_set mutates the shared object)", async () => {
  const calls = [];
  const settings = { notifications: true };
  const n = notifier({ platform: "darwin", exec: (c, a) => { calls.push(c); }, settings });
  await n.notify({ title: "x" });
  assert.equal(calls.length, 1);
  settings.notifications = false;
  await n.notify({ title: "x" });
  assert.equal(calls.length, 1);
});

test("passive: transitions to blocked / done and direct notify() never run a command", async () => {
  for (const platform of ["darwin", "linux"]) {
    const r = recorder();
    const n = notifier({ platform, exec: r.exec, settings: {}, passive: true });
    n.observe(snap([person("t1", "working"), person("t2", "working")]));
    n.observe(snap([person("t1", "done"), person("t2", "blocked")]));
    await n.notify({ title: "t", body: "b", sound: "done" });
    await new Promise((res) => setImmediate(res));
    assert.deepEqual(r.calls, []);
  }
});

// Inside the app the notification is shown by Electron (Shin Azabu's own, a click opens that person); osascript's
// belongs to Script Editor, so a click opened Script Editor
test("post: the notification goes to the host with the person's address, the sound still plays here", async () => {
  for (const platform of ["darwin", "linux"]) {
    const r = recorder(), posted = [];
    const n = notifier({ platform, exec: r.exec, settings: {}, post: (x) => posted.push(x) });
    n.observe(snap([person("t1", "working")]));
    n.observe(snap([person("t1", "blocked")]));
    await new Promise((res) => setImmediate(res));
    assert.deepEqual(posted, [{ title: "Ann 需要你", body: "Work", address: "t1" }]);
    assert.deepEqual(r.calls.map(([c]) => c), [platform === "darwin" ? "afplay" : "paplay"]);
  }
});

test("post: an entryId travels with the notification, and only when given", async () => {
  const posted = [];
  const n = notifier({ platform: "darwin", exec: async () => {}, settings: {}, post: (x) => posted.push(x) });
  await n.notify({ title: "a", address: "mod:m", entryId: "spaces/A" });
  await n.notify({ title: "b", address: "mod:m" });
  assert.deepEqual(posted, [{ title: "a", body: "", address: "mod:m", entryId: "spaces/A" }, { title: "b", body: "", address: "mod:m" }]);
});

test("post: notifications off posts nothing; passive posts nothing", async () => {
  const posted = [];
  const off = notifier({ platform: "darwin", exec: async () => {}, settings: { notifications: false }, post: (x) => posted.push(x) });
  await off.notify({ title: "t", body: "b", address: "a" });
  const passive = notifier({ platform: "darwin", exec: async () => {}, settings: {}, passive: true, post: (x) => posted.push(x) });
  await passive.notify({ title: "t", body: "b", address: "a" });
  assert.deepEqual(posted, []);
});

test("post: a throwing host does not throw out of notify", async () => {
  const n = notifier({ platform: "darwin", exec: async () => {}, settings: {}, post: () => { throw new Error("closed"); } });
  await assert.doesNotReject(n.notify({ title: "t" }));
});

test("secretary: its ask notifies, its finished turn does not", async () => {
  const r = recorder(), posted = [];
  const n = notifier({ platform: "darwin", exec: r.exec, settings: {}, post: (x) => posted.push(x) });
  const see = (state) => n.observe({ ...snap([]), secretary: { person: person("s1", state, { name: "秘书", kind: "secretary", room: null }) } });
  see("working"); see("done"); see("working"); see("blocked");
  await new Promise((res) => setImmediate(res));
  assert.deepEqual(posted, [{ title: "秘书 需要你", body: "", address: "s1" }]);
  assert.equal(r.calls.length, 1);
});

test("a waiting plan says so; closing its panel is no finished turn", async () => {
  const posted = [];
  const n = notifier({ platform: "darwin", exec: async () => {}, settings: { sound: false }, post: (x) => posted.push(x.title) });
  n.observe(snap([person("t1", "idle")]));
  n.observe(snap([person("t1", "blocked", { plan: true })]));
  n.observe(snap([person("t1", "done")]));
  assert.deepEqual(posted, ["Ann 的计划等你批准"]);
});

test("a person whose ask came back from the remote is announced again, though the state is the same", async () => {
  const r = recorder(), n = notifier({ platform: "darwin", exec: r.exec, settings: {} }), s = snap([person("t1", "blocked")]);
  n.observe(s); n.observe(s); n.called(s, "t1"); n.called(s, "gone");
  await new Promise((res) => setImmediate(res));
  assert.equal(r.calls.find(([c]) => c === "osascript")[1][1], 'display notification "Work" with title "Ann 需要你"');
  assert.deepEqual(r.calls.filter(([c]) => c === "afplay"), [["afplay", ["/System/Library/Sounds/Ping.aiff"]]]);
});
