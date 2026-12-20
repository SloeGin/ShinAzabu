// The welcome tour's term client: their agent's terminal draws Akemi Code's permission menu, their office shell types
// `npm run dev` by itself, every other address goes to the wrapped term (fakeTerm). A session attached through the
// wrapped term before its address became the tour's (the drawer can beat the tour to a new agent or shell) is taken over.
import * as lines from "./lines.js";

const CLEAR = "\x1b[2J\x1b[H", BOLD = "\x1b[1m", DIM = "\x1b[2m", CYAN = "\x1b[36m", GREEN = "\x1b[32m", RESET = "\x1b[0m";
const crlf = (s) => s.split("\n").join("\r\n");
const PROMPT = `${GREEN}➜${RESET}  ${CYAN}my_office${RESET} `;
const COMMAND = "npm run dev";
const DEV_OUTPUT = [
  "",
  `${DIM}> my_office@0.1.0 dev${RESET}`,
  `${DIM}> vite${RESET}`,
  "",
  `  ${GREEN}${BOLD}VITE${RESET} ${GREEN}v5.4.0${RESET}  ${DIM}ready in 312 ms${RESET}`,
  "",
  "  ➜  Local:   http://localhost:5173/",
];
/** npm run dev's pace, slow enough to watch: a pause once the shell is on screen, then keystrokes, then output lines. */
export const TYPE_DELAY_MS = 1500;
export const TYPE_MS = 120;
export const LINE_MS = 400;

/** tourTerm(term, tour, { delayMs, typeMs, lineMs, schedule, cancel }) → a term client with fakeTerm's interface. */
export function tourTerm(term, tour, { delayMs = TYPE_DELAY_MS, typeMs = TYPE_MS, lineMs = LINE_MS,
  schedule = (ms, fn) => setTimeout(fn, ms), cancel = clearTimeout } = {}) {
  const dataFns = new Set(), endFns = new Set(), enc = new TextEncoder();
  const sessions = new Map();   // session → { address, mode: "wrapped" | "own" | "shell", cursor }
  const timers = new Set();
  let seq = 0, typed = 0, entered = false, printed = 0, typing = false, autotyped = false;

  const out = (session, text) => { const b = enc.encode(text); for (const f of [...dataFns]) f(session, b); };
  const wrappedOnly = (s) => { const x = sessions.get(s); return !x || x.mode === "wrapped"; };
  term.onData((s, b) => { if (wrappedOnly(s)) for (const f of [...dataFns]) f(s, b); });
  term.onEnd((s, reason) => { if (wrappedOnly(s)) { sessions.delete(s); for (const f of [...endFns]) f(s, reason); } });
  const later = (ms, fn) => { const t = schedule(ms, () => { timers.delete(t); fn(); }); timers.add(t); };
  const each = (mode, fn) => { for (const [s, x] of sessions) if (x.mode === mode) fn(s, x); };

  // their finished agent: its last reply (lines.ownDone without the markdown marks) and an idle prompt
  const finished = () => {
    const body = lines.ownDone.split("\n").map((l) => {
      const plain = l.replace(/`/g, "");
      if (plain.startsWith("## ")) return `${GREEN}⏺${RESET} ${BOLD}${plain.slice(3)}${RESET}`;
      if (plain.startsWith("- ")) return `  ${DIM}•${RESET} ${plain.slice(2)}`;
      return plain && `  ${plain}`;
    });
    return `${CLEAR}${BOLD}✻ Akemi Code${RESET}\r\n\r\n${body.join("\r\n")}\r\n\r\n${DIM}✓ Done · waiting for your next message${RESET}\r\n\r\n${CYAN}❯${RESET} `;
  };
  const drawOwn = (s, x) => {
    if (tour.ownFinished) { x.finished = true; return out(s, finished()); }
    if (tour.step !== "terminal") return out(s, `${CLEAR}${BOLD}✻ Akemi Code${RESET}\r\n\r\n${DIM}working…${RESET}\r\n`);
    const [head, ...rest] = lines.ownQuestion.split("\n");
    const menu = lines.ownMenu.map((label, i) => (i === x.cursor ? `${CYAN}❯ ${i + 1}. ${label}${RESET}` : `  ${i + 1}. ${label}`));
    out(s, `${CLEAR}${BOLD}${head}${RESET}\r\n${crlf(rest.join("\n"))}\r\n\r\n${menu.join("\r\n")}\r\n\r\n${DIM}Enter to confirm · ↑/↓ to move · 1-3 to choose${RESET}\r\n`);
  };
  const outputLine = (l) => l + "\r\n";
  const drawShell = (s) => out(s, CLEAR + PROMPT + COMMAND.slice(0, typed)
    + (entered ? "\r\n" + DEV_OUTPUT.slice(0, printed).map(outputLine).join("") : ""));
  // the command a keystroke every typeMs, Enter typeMs later, then the output a line every lineMs; reported after the last
  const typeNext = () => {
    if (typed < COMMAND.length) {
      const ch = COMMAND[typed++];
      each("shell", (s) => out(s, ch));
      return later(typeMs, typeNext);
    }
    if (!entered) {
      entered = true;
      each("shell", (s) => out(s, "\r\n"));
      return later(lineMs, typeNext);
    }
    const line = DEV_OUTPUT[printed++];
    each("shell", (s) => out(s, outputLine(line)));
    if (printed < DEV_OUTPUT.length) return later(lineMs, typeNext);
    typing = false; autotyped = true;
    tour.on({ type: "autotyped", address: tour.shell });
  };
  const autotype = () => { if (typing || autotyped) return; typing = true; later(delayMs, typeNext); };

  /** What a session to `address` is now: the tour's agent, the tour's shell (once it is typing or typed) or neither. */
  const modeOf = (address) => {
    if (address != null && address === tour.own) return "own";
    if (address != null && address === tour.shell && (tour.step === "dev" || typing || autotyped)) return "shell";
    return "wrapped";
  };
  const show = (s, x) => (x.mode === "own" ? drawOwn(s, x) : drawShell(s));

  tour.onChange(({ step }) => {
    for (const [s, x] of sessions) {
      if (x.mode !== "wrapped") continue;
      const mode = modeOf(x.address);
      if (mode === "wrapped") continue;
      try { term.detach(s); } catch { /* gone */ }
      x.mode = mode; x.cursor = 0; show(s, x);
    }
    if (step === "terminal") each("own", (s, x) => { x.cursor = 0; drawOwn(s, x); });
    if (tour.ownFinished) each("own", (s, x) => { if (!x.finished) drawOwn(s, x); });   // once, when it finishes
    if (step === "dev" && [...sessions.values()].some((x) => x.mode === "shell")) autotype();
    if (step === "end") { for (const t of timers) cancel(t); timers.clear(); }
  });

  const pick = (s, x, data) => {
    if (tour.step !== "terminal") return;
    for (const key of String(data).match(/\x1b\[[AB]|[^]/g) ?? []) {
      let choice = null;
      if (key === "\x1b[A") x.cursor = Math.max(0, x.cursor - 1);
      else if (key === "\x1b[B") x.cursor = Math.min(lines.ownMenu.length - 1, x.cursor + 1);
      else if (key === "\r") choice = x.cursor + 1;
      else if (/^[1-9]$/.test(key) && Number(key) <= lines.ownMenu.length) choice = Number(key);
      if (choice != null) {
        out(s, `\r\n${DIM}continuing…${RESET}\r\n`);
        tour.on({ type: "menu", address: x.address, choice });
        return;
      }
    }
    drawOwn(s, x);
  };

  return {
    async attach(address, cols, rows) {
      const mode = modeOf(address);
      if (mode === "wrapped") {
        const r = await term.attach(address, cols, rows);
        const now = modeOf(address);   // the tour may have taken the address while the attach was in flight
        if (now === "wrapped") { sessions.set(r.session, { address, mode, cursor: 0 }); return r; }
        try { term.detach(r.session); } catch { /* gone */ }
      }
      const session = `tour${++seq}`, x = { address, mode: modeOf(address), cursor: 0 };
      sessions.set(session, x);
      show(session, x);
      if (x.mode === "shell") autotype();
      return { session };
    },
    input(session, data) {
      const x = sessions.get(session);
      if (!x || x.mode === "wrapped") return term.input(session, data);
      if (x.mode === "own") pick(session, x, data);   // the shell is busy typing or serving: input is dropped
    },
    resize(session, ...a) { if (wrappedOnly(session)) term.resize(session, ...a); },
    focus(session, ...a) { if (wrappedOnly(session)) term.focus(session, ...a); },
    detach(session) {
      const x = sessions.get(session);
      sessions.delete(session);
      if (!x || x.mode === "wrapped") term.detach(session);
    },
    onData: (fn) => { dataFns.add(fn); return () => dataFns.delete(fn); },
    openUrl() { /* a link in a tour terminal (npm run dev's localhost:5173): nothing leaves the welcome world */ },
    onEnd: (fn) => { endFns.add(fn); return () => endFns.delete(fn); },
  };
}
