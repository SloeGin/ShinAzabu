import { execFile } from "node:child_process";
import { t } from "../i18n.js";
import { agentsIn } from "../model/world.js";

const SOUNDS = {
  darwin: { done: "/System/Library/Sounds/Glass.aiff", blocked: "/System/Library/Sounds/Ping.aiff" },
  linux: {
    done: "/usr/share/sounds/freedesktop/stereo/complete.oga",
    blocked: "/usr/share/sounds/freedesktop/stereo/dialog-warning.oga",
  },
};

// AppleScript string literal: escape backslash first, then double quote.
const asString = (s) => `"${String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

const defaultExec = (cmd, args) => new Promise((resolve, reject) => {
  execFile(cmd, args, (err, stdout) => (err ? reject(err) : resolve(stdout)));
});

/**
 * Desktop notifications and sounds for agent transitions.
 * notify() runs the platform commands; observe(worldState) is called on every World "change"
 * and notifies only when a known person moves into "blocked" or "done".
 * passive: never notifies or plays a sound (a second, read-only backend).
 * post({title, body, address, entryId?}): the host app shows the notification itself (Electron: it is Shin Azabu's, and a
 * click opens that person); without it, osascript (whose notifications belong to Script Editor) or notify-send.
 * Failures are swallowed: notifications are best-effort and must never break the backend.
 */
export function notifier({ platform = process.platform, exec = defaultExec, settings = {}, passive = false, post = null } = {}) {
  // read live: the caller may mutate `settings` (settings_set)
  const on = { get notifications() { return settings.notifications !== false; }, get sound() { return settings.sound !== false; } };
  const sounds = SOUNDS[platform];
  const last = new Map();

  const run = (cmd, args) => {
    try {
      return Promise.resolve(exec(cmd, args)).catch(() => {});
    } catch {
      return Promise.resolve();
    }
  };

  function notify({ title, body = "", sound, address = null, entryId } = {}) {
    const jobs = [];
    if (passive) return Promise.resolve(); // --shot / --perf next to a running office: that one notifies
    if (post && on.notifications) {
      try { post({ title, body, address, ...(entryId !== undefined && { entryId }) }); } catch {}
    }
    if (platform === "darwin") {
      if (on.notifications && !post) jobs.push(run("osascript", ["-e", `display notification ${asString(body)} with title ${asString(title)}`]));
      if (on.sound && sounds && sound) jobs.push(run("afplay", [sounds[sound]]));
    } else if (platform === "linux") {
      if (on.notifications && !post) jobs.push(run("notify-send", [title, body]));
      if (on.sound && sounds && sound) jobs.push(run("paplay", [sounds[sound]]));
    }
    return Promise.all(jobs).then(() => undefined);
  }

  const needs = (p, rooms) => notify({ title: p.plan ? t("{name} 的计划等你批准", { name: p.name }) : t("{name} 需要你", { name: p.name }), body: roomName(rooms, p.room), sound: "blocked", address: p.address });
  /** An ask came back from the remote: its person was blocked before, so observe() sees no change. */
  function called(state, address) {
    const p = agentsIn(state).find((x) => x.address === address);
    if (p) needs(p, state?.rooms ?? []);
  }

  function observe(state) {
    const people = agentsIn(state);
    const rooms = state?.rooms ?? [];
    const seen = new Set();
    for (const p of people) {
      seen.add(p.address);
      const prev = last.get(p.address);
      const now = p.plan ? "plan" : p.state;
      last.set(p.address, now);
      if (prev === undefined || prev === now) continue;
      if (prev === "plan" && p.state === "done") continue;   // its panel was closed: no turn finished
      if (p.state === "blocked") {
        needs(p, rooms);
      } else if (p.state === "done" && p.kind !== "secretary") {   // its finished turns are no news
        notify({ title: t("{name} 完成了", { name: p.name }), body: roomName(rooms, p.room), sound: "done", address: p.address });
      }
    }
    for (const addr of [...last.keys()]) if (!seen.has(addr)) last.delete(addr);
  }

  return { notify, observe, called };
}

const roomName = (rooms, id) => rooms.find((r) => r.id === id)?.name ?? "";
