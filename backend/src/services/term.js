import { t } from "../i18n.js";

const DISPLAY = { bg: "#11151c", fg: "#d8dee9", cursor: "#e6e1d7" };
const size = (n) => Number.isInteger(n) && n > 0 && n <= 1000;

/** Terminal sessions for the UI's drawers: attach to an office terminal or an agent through an AttachStream. Never kills a terminal. */
export class TermSessions {
  constructor({ world, openStream, log = () => {} }) {
    this.world = world; this.openStream = openStream; this.log = log;
    this.sessions = new Map(); // id -> { stream, client }
    this.n = 0;
  }

  async attach({ address, cols, rows } = {}, client) {
    const w = this.world.get();
    const ok = w.shells.some((s) => s.address === address && s.embedded) || (w.people ?? []).some((p) => p.address === address);
    if (!ok) throw new Error(t("{address} 不是办公室的终端", { address }));
    if (!size(cols) || !size(rows)) throw new Error(t("终端大小不对"));
    const stream = this.openStream();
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
      await stream.open({ terminal: address, cols, rows, display: DISPLAY });
    } catch (e) {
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
    try { s.stream.close(); } catch (e) { this.log("term close", e?.message ?? e); }
  }

  input({ session, data } = {}, client) {
    const stream = this.#get(session, client);
    if (typeof data !== "string") throw new Error(t("终端大小不对"));
    stream.write(data);
    return null;
  }
  resize({ session, cols, rows } = {}, client) {
    const stream = this.#get(session, client);
    if (!size(cols) || !size(rows)) throw new Error(t("终端大小不对"));
    stream.resize(cols, rows);
    return null;
  }
  focus({ session, on } = {}, client) { this.#get(session, client).focus(!!on); return null; }
  detach({ session } = {}, client) { this.#get(session, client); this.#drop(session); return null; }
}
