// @ts-check
import { t } from "../i18n.js";
import { agentsIn } from "../model/world.js";

const DISPLAY = { bg: "#11151c", fg: "#d8dee9", cursor: "#e6e1d7" };
const size = (n) => Number.isInteger(n) && n > 0 && n <= 1000;

/** Terminal sessions for the UI's drawers: attach to an office terminal or an agent through a stream of the core. Never kills a terminal. */
export class TermSessions {
  /** @param {{ world: import("../model/world.js").World, terminals: import("../contracts/terminals.d.ts").Terminals, log?: (...a: any[]) => void }} deps */
  constructor({ world, terminals, log = () => {} }) {
    this.world = world; this.terminals = terminals; this.log = log;
    this.sessions = new Map(); // id -> { stream, client }
    this.n = 0;
  }

  async attach(/** @type {any} */ { address, cols, rows } = {}, client) {
    const w = this.world.get();
    const ok = w.shells.some((s) => s.address === address && s.embedded) || agentsIn(w).some((p) => p.address === address);
    if (!ok) throw new Error(t("{address} 不是办公室的终端", { address }));
    if (!size(cols) || !size(rows)) throw new Error(t("终端大小不对"));
    const stream = this.terminals.openStream();
    const session = `s${++this.n}`;
    let ended = false;
    // Listen before open resolves: the first paint can arrive in the same chunk as the attach reply.
    const onData = (buf) => {
      client.send({ type: "term", session, data: Buffer.from(buf).toString("base64") });
      stream.credit(buf.length);
    };
    const onEnd = (info) => {
      ended = true;
      this.sessions.delete(session);
      if (info?.reason !== "detached") client.send({ type: "term_end", session, reason: info?.reason ?? "ended" });
    };
    stream.on("data", onData);
    stream.on("end", onEnd);
    try {
      await stream.open({ address, cols, rows, display: DISPLAY });
    } catch (/** @type {any} */ e) {
      stream.off("data", onData);
      stream.off("end", onEnd);
      throw e;
    }
    if (!ended) this.sessions.set(session, { stream, client });
    client.onClose(() => this.#drop(session));
    return { session };
  }

  #get(session, client) {
    const s = this.sessions.get(session);
    if (!s || s.client.id !== client?.id) throw new Error(t("没有这个终端会话"));
    return s.stream;
  }
  #drop(session) {
    const s = this.sessions.get(session);
    if (!s) return;
    this.sessions.delete(session);
    try { s.stream.close(); } catch (/** @type {any} */ e) { this.log("term close", e?.message ?? e); }
  }

  input(/** @type {any} */ { session, data } = {}, client) {
    const stream = this.#get(session, client);
    if (typeof data !== "string") throw new Error(t("终端大小不对"));
    stream.write(data);
    return null;
  }
  resize(/** @type {any} */ { session, cols, rows } = {}, client) {
    const stream = this.#get(session, client);
    if (!size(cols) || !size(rows)) throw new Error(t("终端大小不对"));
    stream.resize(cols, rows);
    return null;
  }
  focus(/** @type {any} */ { session, on } = {}, client) { this.#get(session, client).focus(!!on); return null; }
  detach(/** @type {any} */ { session } = {}, client) { this.#get(session, client); this.#drop(session); return null; }
}
