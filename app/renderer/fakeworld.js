// Fake worlds for screenshots and perf runs (--world demo | busy | welcome | sizes:…). Same shape as the backend world
// (app/test/fixtures/world.json): rooms, people, shells, machines, inbox, forwards, secretary. Deterministic.

import { t } from "./i18n.js";
import { agentsOf, secretaryPerson } from "./secretary.js";
import { sizesOf, groupSizesOf } from "./worldname.js";

const REMOTE = "10.0.0.20";
const room = (id, name, { machine = null, online = true, folder } = {}) => ({
  id: machine ? `${machine}/${id}` : id, machine, name, folder: folder ?? `/Users/demo/work/${name}`, tabs: [{ id: `tb-${id}`, name: "" }], online,
});
let n = 0;
/** An office terminal (a shell hired from the office: embedded, so it takes a desk in its room). */
const officeShell = (r, address = "ts1") => ({ address, room: r.id, tab: r.tabs[0].id, title: "zsh", embedded: true });
const person = (r, state, name, { parent = null, app = "claude-code" } = {}) => {
  const address = r.machine ? `${r.machine}/t${++n}` : `t${++n}`;
  return { address, room: r.id, tab: r.tabs[0].id, name, app, state, parent, activity: null, title: name, since: 1796400000000 + n * 60000 };
};

function remote(people, rooms) {
  const feed = room("sp-feed", "weather-feed", { machine: REMOTE, online: false });
  const chart = room("sp-chart", "star-chart", { machine: REMOTE });
  const home = room("sp-home", "~", { machine: REMOTE, folder: "/home/demo" });
  rooms.push(chart, home, feed);
  const lead = person(chart, "working", "Star chart test data");
  people.push(lead, person(chart, "idle", "Main branch status"), person(chart, "working", "lint sweep", { parent: lead.address }), person(home, "done", "dotfiles cleanup"));
}

export function demoWorld() {
  n = 0;
  const rooms = [], people = [];
  const office = room("sp-office", "shinazabu"), app = room("sp-app", "sketchbook"), api = room("sp-api", "api-gateway");
  const docs = room("sp-docs", "docs-site"), infra = room("sp-infra", "infra-terraform", { online: false }), data = room("sp-data", "data-pipeline");
  rooms.push(office, app, api, docs, infra, data);
  const lead = person(office, "working", "F4 desk pods");
  people.push(lead, person(office, "working", "layout tests", { parent: lead.address }), person(office, "blocked", "review shaders"), person(office, "idle", "notes"));
  people.push(person(app, "working", "Sketchbook layout"), person(app, "done", "release notes"));
  const gw = person(api, "working", "rate limiter");
  people.push(gw, person(api, "idle", "load test", { parent: gw.address }));
  people.push(person(docs, "idle", "docs tidy"));
  people.push(person(data, "working", "backfill"), person(data, "blocked", "schema migration"), person(data, "working", "dbt models", { app: "codex" }));
  remote(people, rooms);
  // docs-site has a free desk: the terminal takes it; the hello-fax sample holds the near plot
  return { ...world(rooms, people, [officeShell(docs)]), mods: fakeMods(), secretary: fakeSecretary(rooms) };
}

/** Orca's bots (backend/src/sources/orca/bots.js): three projects and those without one, two groups; Lead is in both. */
export function botsWorld() {
  const at = 1796400000000, project = (id, name) => ({ id: `orca:${id}`, machine: null, name, folder: null, madeIn: null, tabs: [], online: true });
  const web = project("p1", "web-shop"), api = project("p2", "api-gateway"), docs = project("p3", "handbook"), none = { ...project("none", t("没有项目")) };
  const groups = [{ id: "g-review", name: "Release review", members: ["b-lead", "b-review", "b-test", "b-notes"] }, { id: "g-launch", name: "Launch week", members: ["b-lead", "b-writer", "b-research"] }];
  const bot = (id, name, app, room, state, focus = "home", more = []) => {
    const chat = (key, title, kind, k, group) => ({ id: key, title, kind, ...(group && { group }), state: k === focus ? state : "idle", at: at - (k === focus ? 60_000 : 3_600_000) });
    const chats = [chat(`${id}-home`, "Home", "home", "home"), ...groups.filter((g) => g.members.includes(id)).map((g) => chat(`bot-group-member-${g.id.slice(2)}-${g.members.indexOf(id)}`, g.name, "group", g.id, g.id)), ...more.map((title, i) => chat(`${id}-own${i}`, title, "own", `own${i}`))];
    const here = chats.find((c) => c.at === at - 60_000);
    return { address: id, room: room.id, tab: null, name, app, state, seenTurn: 0, turn: 1, since: here.at, created: 0, parent: null, activity: null, title: here.title, background: null, paused: false, chats, focus: here.id, at: state !== "idle" && here.group ? here.group : null };
  };
  const people = [
    bot("b-lead", "Lead", "claude-code", web, "working", "g-launch"), bot("b-review", "Reviewer", "claude-code", web, "blocked", "g-review"), bot("b-test", "Tester", "codex", web, "working", "g-review"),
    bot("b-notes", "Release notes", "claude-code", api, "done", "home"), bot("b-writer", "Writer", "claude-code", docs, "idle"), bot("b-research", "Research", "codex", none, "working", "own0", ["Prices in March"]), bot("b-errands", "Errands", "antigravity", none, "idle"),
  ];
  for (const p of people) if (BUDDIES[p.address]) { const [working, failed] = BUDDIES[p.address][0]; p.buddies = { working, failed }; }
  const can = { hire: false, terminal: false, rooms: false, ports: false, machines: false, files: false, rename: false, stop: false, secretary: false, reveal: true, groups: true, projects: true };
  return { rooms: [web, api, docs, none], people, shells: [], groups, inbox: fakeInbox(people), forwards: {}, docVersions: {}, machines: [], closed: [], source: { id: "orca", can, link: "ok", status: null } };
}

/** "bots:3,8,12": groups of these sizes instead, two of three members busy there. */
function groupedWorld(sizes) {
  const w = botsWorld(), [first, , , none] = w.rooms, like = w.people[0], people = [], groups = [];
  sizes.forEach((n, g) => {
    const id = `g-${g}`, name = ["Release review", "Launch week", "Everybody", "Prices"][g % 4], members = Array.from({ length: n }, (_, i) => `b-${g}-${i}`);
    groups.push({ id, name, members });
    members.forEach((address, i) => { const here = i % 3 !== 2, state = !here ? "idle" : i === 1 ? "blocked" : "working"; people.push({ ...like, address, name: `Bot ${g + 1}.${i + 1}`, room: (g % 2 ? none : first).id, state, at: here ? id : null, chats: [], focus: null }); });
  });
  return { ...w, people, groups, inbox: fakeInbox(people) };
}

/** 15 agents across 8 local spaces (the perf / busy screenshot world), plus the remote floor. */
export function busyWorld() {
  n = 0;
  const names = ["shinazabu", "sketchbook", "api-gateway", "data-pipeline", "mobile-app", "infra-terraform", "docs-site", "ml-eval"];
  const counts = [4, 3, 2, 2, 1, 1, 1, 1];
  const states = ["working", "working", "blocked", "idle", "done", "working", "idle", "working", "blocked", "working", "done", "idle", "working", "working", "idle"];
  const rooms = names.map((nm, i) => room(`sp-${i}`, nm));
  const people = [];
  let k = 0;
  rooms.forEach((r, i) => {
    let lead = null;
    for (let c = 0; c < counts[i]; c++) {
      const p = person(r, states[k++ % states.length], `${r.name} task ${c + 1}`, { parent: c === 1 && lead ? lead.address : null });
      if (c === 0) lead = p;
      people.push(p);
    }
  });
  remote(people, rooms);
  return { ...world(rooms, people, [officeShell(rooms[4])]), secretary: fakeSecretary(rooms) };   // mobile-app (one agent): the terminal takes its free desk
}

function world(rooms, people, shells = [], machines = [{ name: REMOTE, host: "devbox", state: "connected", temporary: false, target: REMOTE }]) {
  return { rooms, people, shells, inbox: fakeInbox(people), forwards: fakeForwards(rooms), docVersions: {}, machines };
}

/** The welcome tour's fixed addresses (fixed addresses give fixed looks: lookFor hashes the address). */
export const WELCOME = { blogRoom: "sp-blog", apiRoom: "sp-api", blogAgent: "wa-blog", colleague: "wa-api", blogShell: "ws-blog", apiShell: "ws-api", colleagueName: "Fix login timeout" };

/** The welcome tour's world: two local spaces, each with one idle Akemi Code agent and one office shell; no other floors. */
export function welcomeWorld() {
  const blog = { ...room("sp-blog", "blog", { folder: "/Users/demo/workspace/blog" }), id: WELCOME.blogRoom };
  const api = { ...room("sp-api", "api-server", { folder: "/Users/demo/workspace/api-server" }), id: WELCOME.apiRoom };
  const mk = (r, address, name) => ({ ...person(r, "idle", name, { app: "akemi-code" }), address });
  const people = [mk(blog, WELCOME.blogAgent, "Draft the release post"), mk(api, WELCOME.colleague, WELCOME.colleagueName)];
  const shells = [officeShell(blog, WELCOME.blogShell), officeShell(api, WELCOME.apiShell)];
  return world([blog, api], people, shells, []);
}

/** --world sizes:8,2,2: local spaces with that many people (how a theme looks with few and with many). */
export function sizedWorld(sizes) {
  n = 0;
  const names = ["shinazabu", "sketchbook", "api-gateway", "data-pipeline", "mobile-app", "infra-terraform", "docs-site", "ml-eval"], states = ["working", "idle", "blocked", "working", "idle", "done", "idle"];
  const rooms = sizes.map((_, i) => room(`sp-${i}`, i < names.length ? names[i] : `${names[i % names.length]}-${Math.floor(i / names.length) + 1}`));
  let k = 0; const people = rooms.flatMap((r, i) => Array.from({ length: sizes[i] }, (_, c) => person(r, states[k++ % states.length], `task ${c + 1}`)));
  return { ...world(rooms, people, [officeShell(rooms[rooms.length - 1])], []), secretary: { ...fakeSecretary([]), standup: { ...IDLE_STANDUP } } };
}

/** How many buddies the made-up bots have, step by step: some finish, some fail, new ones come. [working, failed] */
const BUDDIES = Object.freeze({ "b-lead": [[23, 0], [14, 0], [8, 0], [5, 0], [3, 0], [6, 0], [12, 0]], "b-test": [[3, 0], [2, 0], [1, 0], [3, 0], [4, 0]], "b-notes": [[6, 0], [5, 0], [3, 0], [4, 0]], "b-research": [[4, 1], [3, 1], [2, 2], [3, 0], [5, 0]] });
/** The world `step` steps on (--world bots). */
export function buddiesAt(w, step) {
  return { ...w, people: w.people.map((p) => { const l = BUDDIES[p.address], [working, failed] = l?.[step % l.length] ?? []; return l ? { ...p, buddies: { working, failed } } : p; }) };
}

export function fakeWorld(name) {
  const sizes = sizesOf(name);
  return sizes ? sizedWorld(sizes) : name === "busy" ? busyWorld() : name === "demo" ? demoWorld() : name === "welcome" ? welcomeWorld() : name === "bots" ? botsWorld() : groupSizesOf(name) ? groupedWorld(groupSizesOf(name)) : null;
}

/** --usage: made-up subscriptions, as the backend's state.usage has them. */
export function fakeUsage(name) {
  const e = (app, label, code, windows) => ({ app, name: label, code, icon: app, at: 0, stale: name === "stale", windows: Object.entries(windows).map(([span, [left, timeLeft]]) => ({ span, left, timeLeft, resetsAt: null })) });
  if (name === "low") return [e("claude", "Claude", "CLDE", { "5H": [8, 55], WK: [41, 30] }), e("kiro", "Kiro", "KIRO", { MO: [12, 20] }), e("codex", "Codex", "CODX", { "5H": [55, 70], WK: [23, 50] })];
  const all = [e("claude", "Claude", "CLDE", { "5H": [72, 40], WK: [38, 64] }), e("codex", "Codex", "CODX", { "5H": [93, 80], WK: [61, 45] }), e("kiro", "Kiro", "KIRO", { MO: [98, 20] })];
  return name === "0" ? [] : name === "1" ? all.slice(0, 1) : all;
}

/** F5 shots: the same world plus one new person in a local room with a free desk (a walk-in from the elevator). */
export function withWalkIn(world) {
  const n = (r) => world.people.filter((p) => p.room === r.id).length;
  const r = world.rooms.find((x) => !x.machine && n(x) % 2 === 1) ?? world.rooms.find((x) => !x.machine);
  if (!r) return world;
  const p = { address: "t-walkin", room: r.id, tab: r.tabs[0].id, name: "new arrival", app: "claude-code", state: "working", parent: null, activity: null, title: "new arrival", since: 1796400000000 };
  return { ...world, people: [...world.people, p] };
}

// ---- the secretary: demo and busy have one, waiting at a sample standup list (the welcome world has none) ----
const NOW = 1796400000000 + 3600_000, HOUR = 3600_000;
const APP_ID = { akemi: "akemi-code", claude: "claude-code", codex: "codex", antigravity: "antigravity", kiro: "kiro-cli", opencode: "opencode" };
// [space name, status, title, detail]; both worlds have these four spaces
const FAKE_ITEMS = [
  ["shinazabu", "done", "Desk pods fit their zones", "Layout tests cover every pod size."],
  ["shinazabu", "open", "Review the shader changes", "Waiting for a permission to run the build."],
  ["sketchbook", "done", "Release notes drafted", ""],
  ["api-gateway", "done", "Rate limiter returns Retry-After", "The load test passes at 500 requests a second."],
  ["data-pipeline", "open", "Schema migration to v2", "Dry run first, then the real database."],
  ["data-pipeline", "open", "Backfill the March partitions", ""],
];
const FAKE_LEFT_OUT = [["shinazabu", "notes", "Tidied the notes file and removed two stale links."], ["api-gateway", "load test", ""]];
const spacesByName = (rooms) => new Map(rooms.filter((r) => !r.machine).map((r) => [r.name, r]));
/** The sample list from the allowed spaces (`allowed`: id → allowedAt): as in the real one, only what is from after that. */
function fakeList(rooms, allowed) {
  const byName = spacesByName(rooms), of = (name, at) => { const r = byName.get(name); return r && Object.hasOwn(allowed, r.id) && at >= allowed[r.id] ? r : null; };
  return {
    items: FAKE_ITEMS.flatMap(([name, status, title, detail], i) => {
      const r = of(name, NOW - (i + 1) * HOUR);
      return r ? [{ id: `i${i + 1}`, status, room: r.id, space: name, title, detail, refs: [`r${i + 1}`] }] : [];
    }),
    leftOut: FAKE_LEFT_OUT.flatMap(([space, name, line], i) => {
      const at = NOW - (i + 2) * HOUR;
      return of(space, at) ? [{ id: `l${i + 1}`, space, name, at, line }] : [];
    }),
  };
}
/** report.md from the ticked items: what was finished, then what continues. */
export function fakeReport(items) {
  const part = (title, status) => {
    const lines = items.filter((x) => x.status === status).map((x) => `- **${x.space}**: ${x.title}${x.detail ? `. ${x.detail}` : ""}`);
    return lines.length ? [`## ${title}`, "", ...lines, ""] : [];
  };
  return [...part("Finished", "done"), ...part("Today", "open")].join("\n").trimEnd();
}
const IDLE_STANDUP = { id: null, phase: "idle", from: null, to: null, items: [], leftOut: [], report: null, madeAt: null, error: null, empty: null, unseen: false };
const fakeSecretaryPerson = (app) => ({ address: "tsec", room: null, tab: null, kind: "secretary", name: t("秘书"), app: APP_ID[app], state: "idle",
  turn: 2, seenTurn: 2, since: NOW, parent: null, activity: null, posts: 1, title: "" });
function fakeSecretary(rooms) {
  const byName = spacesByName(rooms);
  const spaces = Object.fromEntries([...new Set(FAKE_ITEMS.map(([name]) => name))].filter((name) => byName.has(name)).map((name) => [byName.get(name).id, NOW - 48 * HOUR]));
  return { enabled: true, app: "claude", spaces, status: "ready", error: null, person: fakeSecretaryPerson("claude"),
    standup: { ...IDLE_STANDUP, id: "20261201-demo", phase: "picking", from: NOW - 24 * HOUR, to: NOW, ...fakeList(rooms, spaces), unseen: true } };
}
const FAKE_SECRETARY_POSTS = (address, at) => [
  { id: `${address}#2`, at: at - 3 * 60e3, kind: "done", markdown: "The list is ready: **three finished**, three still open. Pick what goes into the report.", source: "transcript" },
  { id: `${address}#p2`, at: at - 4 * 60e3, kind: "prompt", markdown: "Make the standup list.", source: "office" },
  { id: `${address}#1`, at: at - 40 * 60e3, kind: "done", markdown: "Yesterday you finished the rate limiter work. The schema migration is **still open**.", source: "transcript" },
  { id: `${address}#p1`, at: at - 41 * 60e3, kind: "prompt", markdown: "What did I finish yesterday?", source: "office" },
];

// ---- F6: inbox and backend ops for the fake worlds (shots must never act on a live terminal) ----
const ASK_Q = "Bash command\n  npm run migrate -- --dry-run --schema=v2\n  Dry-run the schema migration on the test database\nDo you want to proceed?";
/** Same shape as backend/src/services/inbox.js: the first blocked person has a readable ask, the others an unreadable one. */
export function fakeInbox(people) {
  const asks = [], dones = [];
  let readable = 0;
  for (const p of people) {
    if (p.state === "blocked") {
      const ok = readable++ === 0;
      asks.push({ address: p.address, kind: "ask", since: p.since, question: ok ? ASK_Q : "", askId: ok ? `${ASK_Q}\n--\n1:Yes|2:Yes, and don't ask again for npm run migrate|3:No` : null,
        options: ok ? [{ key: "1", label: "Yes", kind: "yes" }, { key: "2", label: "Yes, and don't ask again for npm run migrate", kind: "yes" }, { key: "3", label: "No", kind: "no" }] : [], readable: ok });
    } else if (p.state === "done") dones.push({ address: p.address, kind: "done", since: p.since, question: "", options: [], readable: false });
  }
  const by = (a, b) => a.since - b.since;
  return [...asks.sort(by), ...dones.sort(by)];
}

let fakeRemote = { on: false, hub: "up", state: { on: false, broker: "up", why: "", online: true, mode: "sofa", asleep: false }, broker: { host: "192.168.1.10", port: 1883, user: "", password: false, tls: false }, private: false, agreed: false,
  voice: { on: true }, voiceState: { state: "off", why: "", by: null }, fetching: null, fetchFailed: "", paired: false, remotes: [], pairing: null, adds: { file: "~/.claude/settings.json", text: JSON.stringify({ hooks: { SessionStart: [{ matcher: "", hooks: [{ type: "command", command: "[ -r '~/.local/share/agent-remote/claude.sh' ] && … event || : # agent-remote", timeout: 5 }] }] } }, null, 2) } };
let fakeHub = { hook: "off", hub: "off", file: "~/.claude/settings.json", text: JSON.stringify({ hooks: { PermissionRequest: [{ matcher: "", hooks: [{ type: "command", command: "[ -r '~/.config/shinazabu/hub/claude.sh' ] && sh '~/.config/shinazabu/hub/claude.sh' || : # agent-remote", timeout: 130 }] }] } }, null, 2) };
/** Settings that need the person: outdated hooks,. */
export function fakeTrouble() {
  fakeHub = { ...fakeHub, hook: "partly", hub: "up", remote: true, wrong: [{ event: "PermissionRequest", what: "time", from: 130, to: 250 }, { event: "PreToolUse", what: "time", from: 130, to: 250 }] };
  fakeRemote = { ...fakeRemote, on: true };
}
/** The world with its first ask as an agent tells it itself (hub/src/ask.d.ts); name: worldname.js ASK_NAMES. */
export function fakeAsk(w, name) {
  const long = Array.from({ length: 24 }, (_, i) => `  --table=orders_${2003 + i} \\`).join("\n");
  const base = { id: `fake-${name}`, kind: "approval", app: "claude-code", origin: { terminal: null, pid: null, cwd: "/w", session: "s" }, runs: [{ label: "command", text: name === "long" || name === "tall" ? `npm run migrate -- \\\n${long}\n  --env staging` : "npm run migrate -- --env staging" }],
    says: "Runs the pending migrations", more: [{ name: "run_in_background", value: "true" }], rules: [{ kind: "rule", text: "Bash(npm run migrate:*)" }], cut: name === "long", choices: ["allow", "allow_session", "deny", "deny_note"], questions: [], until: Date.now() + 105_000 };
  const ask = name !== "question" && name !== "terminal" ? base : { ...base, kind: "question", runs: [], says: "", more: [], rules: [], choices: [], questions: [
    { header: "Database", question: "Which database should the tests use?", multi: false, freeText: true, options: [{ label: "SQLite", description: "Fast, nothing to install" }, { label: "Postgres", description: "The same as production" }] },
    { header: "Checks", question: "What should run before each commit?", multi: true, freeText: true, options: [{ label: "Lint", description: "" }, { label: "Unit tests", description: "About 40 seconds" }] }] };
  const first = w.inbox.findIndex((e) => e.kind === "ask"), remote = name === "remote", terminal = name === "terminal";
  const text = ask.kind === "question" ? ask.questions.map((q) => q.question).join("\n") : ask.runs[0].text;
  return { ...w, inbox: w.inbox.map((e, i) => (i !== first ? e : { address: e.address, kind: "ask", since: e.since, question: text, options: [], ask, ...(remote ? { askId: null, readable: false, remote } : terminal ? { askId: null, readable: false, terminal } : { askId: ask.id, open: [{ id: ask.id, question: ask.kind === "question" }], readable: true, waiting: name === "told" ? 2 : 1 }) })) };
}

export const FAKE_REPLY = [
  "## Release notes are ready",
  "",
  "I grouped the **v0.4.0** changes by area; the draft is in `docs/release-notes.md`. Highlights:",
  "",
  "| Area | Change | Status |",
  "|:--|:--|:-:|",
  "| Inbox | Approvals first, oldest wait on top | ✅ Done |",
  "| Conversation | Markdown: code blocks, tables, CJK | ✅ Done |",
  "| Port forwards | Stop when the remote port goes away | ⏳ To verify |",
  "",
  "To check the version before a release:",
  "",
  "```js",
  "const { version } = JSON.parse(await readFile(\"package.json\", \"utf8\"));",
  "if (!/^\\d+\\.\\d+\\.\\d+$/.test(version)) throw new Error(`bad version: ${version}`);",
  "```",
  "",
  "Two things need your call:",
  "",
  "1. Keep the `--legacy-floor` switch for one more release?",
  "2. Put the changelog on the [releases page](https://github.com/example/shinazabu/releases) or only in the repo?",
  "",
  "> Note: `npm run release` creates a tag, so look at the draft first.",
].join("\n");

// ---- F7: forwards, folders and the form ops for the fake worlds ----
/** Same shape as backend/src/services/forward.js #publish: per remote room { ok, mine, other, forwards }. */
export function fakeForwards(rooms) {
  const out = {};
  for (const r of rooms) {
    if (!r.machine) continue;
    if (r.online === false) { out[r.id] = { mine: [], other: [], ok: false, forwards: [] }; continue; }
    const other = [
      { port: 5432, addr: "127.0.0.1", proc: "postgres", pid: 812, cwd: "/var/lib/postgresql" },
      { port: 6379, addr: "127.0.0.1", proc: "redis-server", pid: 840, cwd: "/" },
      { port: 9090, addr: "0.0.0.0", proc: "prometheus", pid: 1201, cwd: "/opt/prometheus" },
    ];
    const mine = r.name === "star-chart" ? [
      { port: 3000, addr: "0.0.0.0", proc: "node", pid: 4411, cwd: `${r.folder}/web` },
      { port: 5173, addr: "127.0.0.1", proc: "node", pid: 4420, cwd: r.folder },
      { port: 8000, addr: "0.0.0.0", proc: "python3", pid: 4502, cwd: `${r.folder}/api` },
    ] : [];
    const forwards = r.name === "star-chart" ? [{ address: "t901", port: 5173, local: 5173 }, { address: "t902", port: 8000, local: 8000 }] : [];
    out[r.id] = { mine, other, ok: true, forwards };
  }
  return out;
}

const FAKE_DIRS = {
  "": { home: "/Users/demo", dirs: ["/Users/demo/work/", "/Users/demo/Documents/", "/Users/demo/Downloads/", "/Users/demo/Desktop/",
    ...["shinazabu", "sketchbook", "api-gateway", "docs-site", "infra-terraform", "data-pipeline", "handheld-remote", "notes-app", "sketch-garden"].map((d) => `/Users/demo/work/${d}/`),
    // the welcome world's spaces and the folder its tour types in
    "/Users/demo/workspace/", ...["blog", "api-server", "my_office"].map((d) => `/Users/demo/workspace/${d}/`)] },
  [REMOTE]: { home: "/home/demo", dirs: ["/home/demo/work/", "/home/demo/datasets/", ...["star-chart", "weather-feed", "scratch", "star-chart-infra"].map((d) => `/home/demo/work/${d}/`)] },
};
/** `ls -1dp <prefix>*` over a fixed tree (~ is that machine's home), plus recent folders and repos like listDirs. */
export function fakeListDirs(w, { machine = null, prefix = "" }) {
  const t = FAKE_DIRS[machine ?? ""] ?? { home: "/home/demo", dirs: [] };
  const pre = prefix === "~" || prefix.startsWith("~/") ? t.home + prefix.slice(1) : prefix;
  const all = [t.home + "/", ...t.dirs];
  const dirs = pre.startsWith("/") ? all.filter((d) => d.startsWith(pre) && d !== pre && !d.slice(pre.length).replace(/\/$/, "").includes("/")) : [];
  const recent = [...new Set((w.rooms ?? []).filter((r) => (r.machine ?? null) === (machine ?? null)).map((r) => r.folder).filter(Boolean)),
    ...t.dirs.filter((d) => /work\/[^/]+\/$/.test(d)).map((d) => d.replace(/\/$/, ""))];
  return { dirs, recentFolders: [...new Set(recent)] };
}

/**
 * The drawers' term client for fake worlds: attach waits 300 ms and paints a prompt, typing echoes (Enter → a new
 * prompt), `exit` + Enter ends the session ("exited"). Never reaches a backend or a real terminal.
 */
export function fakeTerm({ prompt = "demo@devbox ~ $ " } = {}) {
  const dataFns = new Set(), endFns = new Set(), lines = new Map();
  let seq = 0;
  const enc = new TextEncoder();
  const out = (session, text) => { const b = enc.encode(text); for (const f of [...dataFns]) f(session, b); };
  return {
    async attach() {
      await new Promise((r) => setTimeout(r, 300));
      const session = `fs${++seq}`;
      lines.set(session, "");
      out(session, prompt);   // the drawer keeps output that arrives while its attach is in flight
      return { session };
    },
    input(session, data) {
      if (!lines.has(session)) return;
      for (const ch of String(data)) {
        if (ch === "\r") {
          const line = lines.get(session).trim();
          lines.set(session, "");
          if (line === "exit") { out(session, "\r\n"); lines.delete(session); for (const f of [...endFns]) f(session, "exited"); return; }
          out(session, "\r\n" + prompt);
        } else if (ch === "\x7f") {
          const l = lines.get(session);
          if (l) { lines.set(session, l.slice(0, -1)); out(session, "\b \b"); }
        } else { lines.set(session, lines.get(session) + ch); out(session, ch); }
      }
    },
    resize() {}, focus() {},
    detach(session) { lines.delete(session); },
    onData: (fn) => { dataFns.add(fn); return () => dataFns.delete(fn); },
    onEnd: (fn) => { endFns.add(fn); return () => endFns.delete(fn); },
  };
}

// ---- mods: the hello-fax sample (examples/mods/hello-fax) without its process. Same shape as the backend's world
// `mods` (backend/src/mods/manager.js); manifestArea is filled from mod.json once app.js has fetched it (withManifests).
const FAX_LINES = [
  ["Lunch menu", "Today: noodles, dumplings and a very large salad."],
  ["Meeting moved", "The 3 pm sync is now at 3:30 pm, same room."],
  ["Parcel at reception", "A box with your name on it is waiting downstairs."],
  ["Coffee machine", "Fixed. Please be gentle with the steam wand."],
  ["Fire drill", "Friday at 11 am. Take the stairs, not the lift."],
];
const MAX_FAXES = 50;
export function fakeMods(opts) {
  // the mod kit's preview: one mod (folder named by --mod-dir) in the near plot, in the given state with that many unread
  if (opts) {
    const n = Math.max(0, Math.min(MAX_FAXES, Math.floor(Number(opts.unread) || 0)));
    const entries = Array.from({ length: n }, (_, i) => {
      const [title, line] = FAX_LINES[i % FAX_LINES.length];
      return { id: `msg-${n - i}`, title, line, at: 1796400000000 + (n - i) * 5 * 60000 };
    });
    return [{
      id: opts.id, name: opts.id, version: "0.0.0", icon: "icon.svg", panel: null, area: opts.slot === "meeting" ? "meeting" : "near", glass: true,
      manifestArea: null, enabled: true, consented: true, status: "running", reason: null, log: [],
      unread: n, state: opts.state || "idle", entries,
    }];
  }
  const entries = [
    { id: "fax-2", title: FAX_LINES[1][0], line: FAX_LINES[1][1], at: 1796400000000 + 40 * 60000 },
    { id: "fax-1", title: FAX_LINES[0][0], line: FAX_LINES[0][1], at: 1796400000000 + 25 * 60000 },
  ];
  return [{
    id: "hello-fax", name: "Hello Fax", version: "0.1.0", icon: "icon.svg", panel: "panel/index.html", area: "near", glass: true,
    manifestArea: null, enabled: true, consented: true, status: "running", reason: null, log: [],
    unread: entries.length, state: "unread", entries,
  }];
}
/** The world with each mod's manifestArea (and glass) taken from its mod.json: manifests is { <id>: parsed mod.json }. */
export function withManifests(w, manifests) {
  const mods = (w.mods ?? []).map((m) => {
    const a = Object.hasOwn(manifests ?? {}, m.id) ? manifests[m.id]?.area : null;
    if (!a || typeof a !== "object") return m;
    const area = { model: a.model, entry: a.entry, glass: a.glass ?? true, states: a.states ?? {}, events: a.events ?? {}, bindings: a.bindings ?? [] };
    return { ...m, glass: area.glass, manifestArea: area };
  });
  return { ...w, mods };
}

/**
 * A request(op, args) for fake worlds: answers locally and never reaches the backend or a terminal.
 * Mods: modPanel(id, msg) delivers to an open panel, modEvent(id, event) plays an area event; with modEvery (ms) a new
 * fax arrives that often, like the sample's process does (request.stop() ends it).
 */
/** What was sent to the fake groups, and who answers there. */
const fakeRooms = new Map(), fakeReplies = new Map();
export function fakeOps(getWorld, log = (...a) => console.log("[fake]", ...a), { setWorld, toast, modPanel, modEvent, modEvery = 0 } = {}) {
  let settings = { agentView: "chat", notifications: true, sound: false };
  let seq = 0;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const addPerson = (w, room, app, name) => {
    if (app === "shell") {   // an office terminal: it takes a desk in the room (embedded), like the backend's hire
      const address = `${room.machine ? room.machine + "/" : ""}ts${100 + ++seq}`;
      const sh = { address, room: room.id, tab: room.tabs?.[0]?.id ?? null, title: "zsh", embedded: true };
      return { w: { ...w, shells: [...(w.shells ?? []), sh] }, address };
    }
    const address = `${room.machine ? room.machine + "/" : ""}tf${++seq}`;
    const appId = APP_ID[app] ?? "claude-code";
    const p = { address, room: room.id, tab: room.tabs?.[0]?.id ?? null, name: name || (app === "claude" ? "claude" : app), app: appId,
      state: "working", parent: null, activity: null, title: name || app, since: Date.now() };
    return { w: { ...w, people: [...w.people, p] }, address };
  };
  const modOf = (id) => {
    const m = (getWorld().mods ?? []).find((x) => x.id === id);
    if (!m) throw new Error(`unknown mod ${String(id)}`);
    return m;
  };
  const patchMod = (id, patch) => { const now = getWorld(); setWorld?.({ ...now, mods: (now.mods ?? []).map((m) => (m.id === id ? { ...m, ...patch } : m)) }); };
  const postFaxes = (id) => modPanel?.(id, { type: "messages", entries: modOf(id).entries });
  // the sample's process (examples/mods/hello-fax/main.mjs), played here: a fax arrives, or the panel reads them all
  const faxArrives = (id) => {
    const m = (getWorld().mods ?? []).find((x) => x.id === id);
    if (!m?.enabled) return;
    const [title, line] = FAX_LINES[seq % FAX_LINES.length];
    const entries = [{ id: `fax-f${++seq}`, title, line, at: Date.now() }, ...m.entries].slice(0, MAX_FAXES);
    patchMod(id, { entries, unread: entries.length, state: "unread" });
    postFaxes(id);
    if (m.entries.length > 0) modEvent?.(id, "newMessage", entries.length);   // from idle, the unread state's enter plays it
  };
  // the secretary's ops, refusing what backend/src/secretary refuses; starting and the standup's steps take a moment
  let run = 0, boot = 0;            // a later one gives up what is still on its way
  let kept = null, folder = false;  // while off: the standup to come back to, and whether there were files
  let last = null;                  // the last report: { id, from, to, madeAt, report }
  const replaces = () => !!last && Date.now() - last.madeAt <= 30 * 60e3;   // as the backend: a new one starts from the same point
  const idle = () => ({ ...IDLE_STANDUP, from: last && (replaces() ? last.from : last.to), madeAt: last?.madeAt ?? null });
  const dropped = new Set();
  const nothing = (window) => (last ? { ...IDLE_STANDUP, ...last, phase: "ready", empty: "nothing" } : { ...IDLE_STANDUP, ...window, empty: "nothing" });
  const secretaryNow = () => {
    const s = getWorld().secretary;
    if (!s) throw new Error(t("这个办公室没有秘书"));
    return s;
  };
  const mark = () => Math.max(Date.now(), NOW + 1);   // after every sample item, whatever this machine's clock says
  const patchSec = (patch) => { const now = getWorld(); setWorld?.({ ...now, secretary: { ...now.secretary, ...patch } }); };
  const patchStandup = (patch) => patchSec({ standup: { ...secretaryNow().standup, ...patch } });
  const personState = (state) => { const p = secretaryNow().person; if (p) patchSec({ person: { ...p, state } }); };
  const later = (ms, live, fn) => setTimeout(() => { if (live()) fn(); }, ms);
  const startAgent = () => {
    const mine = ++boot;
    patchSec({ status: "starting", error: null, person: null });
    later(600, () => mine === boot, () => patchSec({ status: "ready", person: fakeSecretaryPerson(secretaryNow().app) }));
  };
  const needOn = () => { if (!secretaryNow().enabled) throw new Error(t("秘书没有打开")); };
  const needFolder = () => { if (!secretaryNow().enabled && !folder) throw new Error(t("还没有秘书的文件夹")); };
  const giveUp = () => {
    const u = secretaryNow().standup;
    if (!u || u.phase === "idle" || u.phase === "ready") return;
    run++;
    patchSec({ standup: idle() });
    personState("idle");
  };
  const secretaryOps = {
    secretary_set({ enabled, app }) {
      const was = secretaryNow(), type = app === undefined ? was.app : app, on = enabled === undefined ? was.enabled : enabled;
      if (app !== undefined && !Object.hasOwn(APP_ID, app)) throw new Error(t("不支持的 agent 类型：{app}", { app: String(app) }));
      if (typeof on !== "boolean") throw new Error("enabled must be true or false");
      if (on && !type) throw new Error(t("先选择 agent 类型"));
      if (!on) {
        if (was.enabled) { giveUp(); kept = secretaryNow().standup; folder = true; }
        boot++;
        patchSec({ enabled: false, app: type, status: "off", error: null, person: null, standup: null });
        return;
      }
      const restart = !was.enabled || type !== was.app;
      patchSec({ enabled: true, app: type, standup: was.standup ?? kept ?? idle() });
      if (restart) startAgent();
    },
    secretary_space({ roomId, allowed }) {
      needOn();
      if (typeof allowed !== "boolean") throw new Error("allowed must be true or false");
      const { spaces } = secretaryNow(), has = Object.hasOwn(spaces, roomId);
      if (!(has && !allowed) && !getWorld().rooms.some((r) => r.id === roomId)) throw new Error(t("未知房间 {id}", { id: String(roomId) }));
      if (has === allowed) return;
      if (allowed) { patchSec({ spaces: { ...spaces, [roomId]: mark() } }); return; }
      patchSec({ spaces: Object.fromEntries(Object.entries(spaces).filter(([id]) => id !== roomId)) });
      giveUp();
      startAgent();
    },
    secretary_clear({ what }) {
      if (!["soul", "memory", "records"].includes(what)) throw new Error("what must be soul, memory or records");
      needFolder();
      if (what === "records") {
        run++; dropped.clear(); kept = last = null;
        // as the backend does: every allowed space counts from now, so nothing from before is listed again
        const since = mark();
        patchSec({ spaces: Object.fromEntries(Object.keys(secretaryNow().spaces).map((id) => [id, since])) });
        if (secretaryNow().enabled) { patchSec({ standup: IDLE_STANDUP }); personState("idle"); }
      }
      if (secretaryNow().enabled) startAgent();
    },
    secretary_open({ what }) {
      if (what !== "folder" && what !== "soul") throw new Error("what must be folder or soul");
      needFolder();
    },
    secretary_watch({ on }) { if (typeof on !== "boolean") throw new Error("on must be true or false"); },   // no notifications here
    secretary_standup({ do: what, ids, itemId }) {
      needOn();
      const u = secretaryNow().standup;
      const picking = () => { if (u.phase !== "picking") throw new Error(t("现在没有等待选择的列表")); };
      switch (what) {
        case "prepare": {
          if (["collecting", "listing", "reporting"].includes(u.phase)) return;
          const mine = ++run, live = () => mine === run, to = Date.now(), { spaces } = secretaryNow();
          const window = { from: idle().from ?? to - 24 * HOUR, to, madeAt: last?.madeAt ?? null };
          const list = fakeList(getWorld().rooms, spaces), items = list.items.filter((x) => !dropped.has(x.id));
          const empty = !Object.keys(spaces).length ? "no-spaces" : !items.length && !list.leftOut.length ? "nothing" : null;
          if (empty) { patchSec({ standup: empty === "nothing" ? nothing(window) : { ...IDLE_STANDUP, ...window, empty } }); return; }
          patchSec({ standup: { ...IDLE_STANDUP, ...window, id: `fake-${mine}`, phase: "collecting" } });
          later(300, live, () => { patchStandup({ phase: "listing" }); personState("working"); });
          later(1200, live, () => { patchStandup({ phase: "picking", items, leftOut: list.leftOut, unseen: true }); personState("idle"); });
          return;
        }
        case "report": {
          picking();
          if (!Array.isArray(ids) || !ids.length) throw new Error(t("至少选一个条目"));
          if (!ids.every((id) => u.items.some((x) => x.id === id))) throw new Error(t("列表里没有这个条目"));
          const mine = ++run, report = fakeReport(u.items.filter((x) => ids.includes(x.id)));
          patchStandup({ phase: "reporting", unseen: false });
          personState("working");
          later(900, () => mine === run, () => { last = { id: u.id, from: u.from, to: u.to, madeAt: Date.now(), report }; patchStandup({ phase: "ready", report, madeAt: last.madeAt, unseen: true }); personState("idle"); });
          return;
        }
        case "drop": {
          picking();
          const item = u.items.find((x) => x.id === itemId);
          if (!item) throw new Error(t("列表里没有这个条目"));
          if (item.status !== "open") throw new Error(t("只能去掉没做完的条目"));
          dropped.add(itemId);
          const items = u.items.filter((x) => x !== item);
          if (items.length || u.leftOut.length) patchStandup({ items });
          else patchSec({ standup: nothing({ from: u.from, to: u.to, madeAt: u.madeAt }) });
          return;
        }
        case "retry":   // nothing here ever fails
          if (u.phase !== "failed") throw new Error(t("没有失败的步骤可以重试"));
          return;
        case "seen": if (u.unseen) patchStandup({ unseen: false }); return;
        default: throw new Error("do must be prepare, report, drop, retry or seen");
      }
    },
  };
  const timer = modEvery > 0 ? setInterval(() => faxArrives("hello-fax"), modEvery) : null;
  const request = async (op, args = {}) => {
    const w = getWorld();
    const p = (w.people ?? []).find((x) => x.address === args.address);
    const agent = agentsOf(w).find((x) => x.address === args.address);   // the secretary too: only to read by address
    if (Object.hasOwn(secretaryOps, op)) {
      log(op, JSON.stringify(args));
      secretaryOps[op](args);
      return null;
    }
    switch (op) {
      case "list_dirs": await wait(60); return fakeListDirs(w, args);
      case "list_sessions": {
        await wait(120);
        if (!["claude", "codex", "antigravity", "kiro"].includes(args.app)) return { sessions: [] };
        const now = Date.now();
        return { sessions: [
          { id: "fake-s1", title: "Fix the flaky rate-limiter test", time: now - 25 * 60e3 },
          { id: "fake-s2", title: "Add CSV export to the report page", time: now - 5 * 3600e3 },
          { id: "fake-s3", title: "", time: now - 3 * 86400e3 },
        ] };
      }
      case "new_room": {
        await wait(700);
        log(op, JSON.stringify(args));
        const id = `sp-new${++seq}`;
        const room = { id: args.machine ? `${args.machine}/${id}` : id, machine: args.machine ?? null, name: args.name || args.folder.split("/").filter(Boolean).pop() || "~",
          folder: args.folder, tabs: [{ id: `tb-new${seq}`, name: "" }], online: true };
        const r = addPerson({ ...w, rooms: [...w.rooms, room] }, room, args.app, args.name);
        setWorld?.(r.w);
        return { address: r.address, room: room.id };
      }
      case "hire": {
        await wait(500);
        log(op, JSON.stringify(args));
        const room = w.rooms.find((x) => x.id === args.roomId);
        if (!room) throw new Error(`未知房间 ${args.roomId}`);
        const r = addPerson(w, room, args.app, args.name);
        setWorld?.(r.w);
        return { address: r.address };
      }
      case "dismiss": {
        await wait(150);
        const known = (w.people ?? []).some((x) => x.address === args.address) || (w.shells ?? []).some((x) => x.address === args.address && x.embedded);
        if (!known) throw new Error(`unknown terminal ${args.address}`);
        log(op, JSON.stringify(args));
        setTimeout(() => {
          const now = getWorld();
          setWorld?.({ ...now, people: (now.people ?? []).filter((x) => x.address !== args.address), shells: (now.shells ?? []).filter((x) => x.address !== args.address) });
        }, 300);
        return null;
      }
      case "forward_start": {
        await wait(300);
        log(op, JSON.stringify(args));
        const f = w.forwards?.[args.roomId];
        if (!f) throw new Error("这个房间在本机，不需要转发");
        const used = new Set(Object.values(w.forwards).flatMap((x) => x.forwards.map((y) => y.local)));
        let local = args.port < 1024 ? args.port + 8000 : args.port;
        while (used.has(local)) local++;
        const address = `tfw${++seq}`;
        setTimeout(() => { const now = getWorld(); setWorld?.({ ...now, forwards: { ...now.forwards, [args.roomId]: { ...now.forwards[args.roomId], forwards: [...now.forwards[args.roomId].forwards, { address, port: args.port, local }] } } }); }, 1500);
        return { address, local };
      }
      case "forward_stop": {
        await wait(200);
        log(op, JSON.stringify(args));
        setTimeout(() => {
          const now = getWorld(), fw = {};
          for (const [k, v] of Object.entries(now.forwards ?? {})) fw[k] = { ...v, forwards: v.forwards.filter((x) => x.address !== args.address) };
          setWorld?.({ ...now, forwards: fw });
        }, 1500);
        return null;
      }
      case "set_shown": log(op, JSON.stringify(args)); return null;
      case "settings_get": await wait(80); return { ...settings };
      case "settings_set": { await wait(200); settings = { ...settings, ...(args.settings ?? args) }; log(op, JSON.stringify(args)); return { ...settings }; }
      case "reply":
        if (!agent) throw new Error("unknown person");
        if (agent === secretaryPerson(w)) return { markdown: FAKE_SECRETARY_POSTS(agent.address, Date.now())[0].markdown, source: "transcript" };
        return p.state === "done" ? { markdown: FAKE_REPLY, source: "transcript" }
          : { markdown: `OK, I'll read the code around **${p.name}** first and then report back.`, source: "screen" };
      case "put_files": await wait(300); return { paths: String(args.address).includes("/") ? args.paths.map((x) => `/home/demo/.herdr/put/${x.split("/").pop()}`) : args.paths, copied: String(args.address).includes("/") };
      case "ssh_hosts": await wait(120); return { hosts: ["buildbox", "10.0.0.21"].filter((h) => !(getWorld().machines ?? []).some((m) => m.name === h)) };
      case "add_machine": {
        await wait(900);
        if (args.target === "fail") throw new Error("没加好：Permission denied (publickey,password)。如果要输密码、确认主机指纹或安装 herdr-core，请在自己的终端里运行：hc machine add fail");
        const name = args.name || String(args.target).replace(/^.*@/, "").replace(/:\d+$/, "");
        log(op, JSON.stringify(args));
        const now = getWorld();
        setWorld?.({ ...now, machines: [...(now.machines ?? []), { name, target: args.target, state: "connected" }] });
        return { ok: true, name, target: args.target };
      }
      case "close_room": {
        await wait(400);
        const now = getWorld();
        if (!(now.rooms ?? []).some((r) => r.id === args.roomId)) throw new Error(`未知房间 ${args.roomId}`);
        log(op, JSON.stringify(args));
        setWorld?.({ ...now, rooms: now.rooms.filter((r) => r.id !== args.roomId), people: now.people.filter((x) => x.room !== args.roomId), shells: (now.shells ?? []).filter((x) => x.room !== args.roomId) });
        return { closed: 1 };
      }
      case "posts": {
        if (!agent) throw new Error("unknown person");
        const at = Date.now();
        if (agent === secretaryPerson(w)) return FAKE_SECRETARY_POSTS(agent.address, at);
        if (p.chats) {   // Orca tells no times
          const c = p.chats.find((x) => x.id === (args.chat ?? p.focus)), post = (n, kind, markdown) => ({ id: `${c.id}#${n}`, at: c.at, kind, markdown, source: "orca", noTime: true });
          return [...(c.state === "blocked" ? [post(3, "blocked", "Ship it today or on Monday?")] : c.state === "working" ? [post(3, "prompt", "Please go through the open points")] : []), post(2, "done", c.state === "done" ? FAKE_REPLY : `All done in **${c.title}**.`), post(1, "prompt", "How far are we?")];
        }
        const older = [
          { id: `${p.address}#p2`, at: at - 1.5 * 60e3, kind: "prompt", markdown: "Go on and finish the rest", source: "office" },
          { id: `${p.address}#2`, at: at - 25 * 60e3, kind: "done", markdown: `Added the tests for **${p.name}**; \`npm test\` passes.`, source: "transcript" },
          { id: `${p.address}#p1`, at: at - 26 * 60e3, kind: "prompt", markdown: `Add tests for **${p.name}**`, source: "transcript" },
          { id: `${p.address}#1`, at: at - 70 * 60e3, kind: "blocked", markdown: "```\nAllow running: npm install marked@18?\n```", source: "ask" },
        ];
        if (p.state === "working") return older;
        if (p.state === "blocked") return [{ id: `${p.address}#3`, at: at - 60e3, kind: "blocked", markdown: "```\nWaiting for your decision.\n```", source: "ask" }, ...older];
        return [{ id: `${p.address}#3`, at: at - 2 * 60e3, kind: "done", markdown: p.state === "done" ? FAKE_REPLY : `OK, I'll read the code around **${p.name}** first and then report back.`, source: "transcript" }, ...older];
      }
      case "ask_answer": {
        const e = (w.inbox ?? []).find((x) => x.address === args.address && x.ask);
        if (!e || e.askId !== args.id) return { ok: false, reason: "gone" };
        log(op, args.address, JSON.stringify(args.answer)); return { ok: true };
      }
      case "ask_release": case "ask_here": case "ask_shown": log(op, JSON.stringify(args)); return null;
      case "remote_status": return { ...fakeRemote };
      case "remote_test": return { result: args.broker?.host ? "ok" : "no-broker" };
      case "remote_on": case "remote_off": fakeRemote = { ...fakeRemote, on: op === "remote_on", state: { ...fakeRemote.state, on: op === "remote_on", broker: "up", online: true }, voiceState: { state: op === "remote_on" ? "active" : "off", why: "", by: null }, ...(args.paired && { paired: true }) }; return { ok: true };
      case "remote_save": { const { password, ...b } = args.broker ?? {}; fakeRemote = { ...fakeRemote, ...(args.broker && { broker: { user: "", ...b, password: !!password } }), ...(args.voice && { voice: { ...fakeRemote.voice, ...args.voice } }) }; return { ok: true }; }
      case "remote_model": return { ok: true };
      // pairing: 123456 are the right digits; then it asks, and two remotes are there in the end
      case "remote_pair_start": fakeRemote = { ...fakeRemote, pairing: null }; return { ok: true, code: `AR1.${"FakeCodeOfTheDemoWorld-".repeat(26)}`, until: Date.now() + 120_000, near: 47801 };
      case "remote_pair_digits": if (args.text !== "123456") return { result: "wrong" }; fakeRemote = { ...fakeRemote, pairing: { step: "asked", name: "PS Vita", device: "vita", check: "4821" } }; return { result: "ok" };
      case "remote_pair_accept": {
        const one = (pid, name, here) => ({ pid, name, device: "vita", since: Date.now(), seen: Date.now() - (here ? 0 : 7_200_000), here });
        fakeRemote = args.yes ? { ...fakeRemote, paired: true, pairing: { step: "done", pid: "a", name: "PS Vita" }, remotes: [one("a", "PS Vita", true), one("b", "Living room", false)], state: { ...fakeRemote.state, by: { pid: "a", name: "PS Vita" } } } : { ...fakeRemote, pairing: { step: "over", why: "no" } };
        return { ok: true };
      }
      case "remote_pair_stop": return { ok: true };
      case "remote_rename": fakeRemote = { ...fakeRemote, remotes: fakeRemote.remotes.map((r) => (r.pid === args.pid ? { ...r, name: args.name } : r)) }; return { ok: true };
      case "remote_remove": fakeRemote = { ...fakeRemote, remotes: fakeRemote.remotes.filter((r) => r.pid !== args.pid) }; return { ok: true };
      case "remote_give": fakeRemote = { ...fakeRemote, remotes: fakeRemote.remotes.map((r) => ({ ...r, here: r.pid === args.pid })) }; return { ok: true };
      case "hub_status": case "hub_hook": case "hub_stop": case "hub_start":
        fakeHub = { ...fakeHub, ...(op === "hub_hook" ? (args.on ? { hook: "on", hub: "up", wrong: [] } : { hook: "off" }) : op === "hub_stop" ? { hub: "stopped" } : op === "hub_start" ? { hub: "up" } : {}) };
        return { ...fakeHub };
      case "approve": {
        const e = (w.inbox ?? []).find((x) => x.address === args.address && x.kind === "ask");
        if (!e?.readable) return { ok: false, reason: "unreadable" };
        if (e.askId !== args.askId) return { ok: false, reason: "changed" };
        log("approve", args.address, args.want); return { ok: true, key: String(args.want) };
      }
      case "rename": {
        if (!p) throw new Error("unknown person");
        const name = String(args.name ?? "").trim();
        setWorld?.({ ...w, people: w.people.map((x) => (x === p ? { ...x, name: name || x.title || x.address } : x)) });
        return { name, tab: false };
      }
      case "source_set": log(op, args.id); return { restart: true };
      case "group_room": {   // Orca's group chat; in --world bots
        const g = (w.groups ?? []).find((x) => x.id === args.group), said = fakeRooms.get(args.group) ?? [], now = Date.now(); if (!g) return { ok: false, error: "gone" };
        const of = (a) => w.people.find((x) => x.address === a), first = [{ id: "m1", kind: "me", at: now - 26 * 60e3, text: "What is still open before we ship?" }, ...g.members.slice(0, 2).map((a, i) => ({ id: `m1/${a}`, kind: "said", at: now - (25 - i) * 60e3, bot: a, name: of(a).name, text: i ? "The price list. I need a decision on the **annual plan**." : "Two things:\n\n- the changelog\n- one failing test on Linux" })),
          { id: "h1", kind: "asked", at: now - 23 * 60e3, bot: g.members[1], name: of(g.members[1]).name, text: of(g.members[2]).name }, { id: "m2", kind: "me", at: now - 3 * 60e3, text: "@everyone Please finish yours today." }, ...g.members.slice(0, 3).map((a, i) => ({ id: `m2/${a}`, kind: i ? "waits" : "said", at: now - 2 * 60e3, bot: a, name: of(a).name, text: i ? "" : "Will do: the changelog is ready for review." }))];
        return { ok: true, room: { items: [...first, ...said], earlier: null, replies: fakeReplies.get(args.group) ?? "all" } };
      }
      case "group_send": await wait(300); log(op, JSON.stringify(args)); fakeRooms.set(args.group, [...(fakeRooms.get(args.group) ?? []), { id: args.id, kind: "me", at: Date.now(), text: args.text }]); return { ok: true };
      case "group_replies": log(op, JSON.stringify(args)); fakeReplies.set(args.group, args.to); return { ok: true };
      case "reveal": log(op, JSON.stringify(args)); return { ok: true };
      case "send": if (p?.chats) { log(op, JSON.stringify(args)); return { ok: true }; }   // falls through
      case "mark_seen": case "open_url": case "open_path": case "interrupt":
        log(op, JSON.stringify(args)); return null;
      case "mod_set": {
        await wait(120);
        const mod = modOf(args.id);
        if (args.enabled === true && !mod.consented && args.consent !== true) throw new Error(`mod ${args.id} needs consent before it is enabled`);
        log(op, JSON.stringify(args));
        const now = getWorld();
        setWorld?.({ ...now, mods: now.mods.map((m) => {
          if (m.id !== args.id) return args.area && m.area === args.area ? { ...m, area: null } : m;   // the old holder loses it
          const n = { ...m };
          if (args.consent === true) n.consented = true;
          if (typeof args.enabled === "boolean") n.enabled = args.enabled;
          if (args.area !== undefined) n.area = args.area;
          n.status = n.enabled ? "running" : "stopped";
          return n;
        }) });
        return null;
      }
      case "mod_rescan": case "mod_open_folder": log(op, JSON.stringify(args)); return null;
      case "mod_panel_open": case "mod_panel_close": case "mod_panel_face": case "mod_panel_visible": case "mod_inbox_pick": modOf(args.id); log(op, JSON.stringify(args)); return null;
      case "mod_panel_send": {
        modOf(args.id);
        if (args.id === "hello-fax" && args.msg?.type === "ready") postFaxes(args.id);
        else if (args.id === "hello-fax" && args.msg?.type === "readAll") { patchMod(args.id, { entries: [], unread: 0, state: "idle" }); postFaxes(args.id); }
        return null;
      }
      default: throw new Error(`fake: unknown op ${op}`);
    }
  };
  request.stop = () => clearInterval(timer);
  return request;
}
