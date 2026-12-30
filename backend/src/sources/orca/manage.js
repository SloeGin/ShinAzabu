// @ts-check
// Orca's groups and projects, changed by the person from the office. Orca lets only its owner change a group: the person makes a
// link in Orca's settings ("Local-only link") and pastes it here once. A project is only hidden: no file, bot or chat is touched.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "../../platform/run.js";
import { t } from "../../i18n.js";
import { OrcaError } from "./shapes.js";

const CHILD = fileURLToPath(new URL("./manage.cjs", import.meta.url));
/** A change that waited longer than this for those before it is not begun: the page stops waiting after 90 s (backend.js). */
const WAIT_MS = 30_000;
const NAME_MAX = 80, LINK_MAX = 8192, TEXT_MAX = 100_000, UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** @typedef {{ ok: boolean, error?: string, reason?: string, group?: string | null, room?: any }} Done */
const no = (/** @type {string} */ error, /** @type {string} */ reason = "") => ({ ok: false, error, ...(reason && { reason }) });

export class Manage {
  /** Changes are made one after the other. @type {Promise<any>} */ #line = Promise.resolve();
  /** @param {{ world: import("./world.js").BotWorld, file: string, env: NodeJS.ProcessEnv, spawn?: typeof run, now?: () => number }} deps */
  constructor({ world, file, env, spawn = run, now = Date.now }) {
    this.now = now; this.world = world; this.file = file; this.spawn = spawn;
    const { ORCA_ENVIRONMENT, ORCA_PAIRING_CODE, ORCA_REMOTE_PAIRING, ...own } = env; this.env = own;
    this.link = ""; try { const l = JSON.parse(fs.readFileSync(file, "utf8")).link; if (typeof l === "string") this.link = l; } catch { /* none */ }
    this.#tell(this.link ? "ok" : "none");
  }
  #tell(/** @type {"none" | "ok" | "broken"} */ link) { this.world.source = { ...this.world.source, link }; this.world.changed(); }

  /** @param {any} job @param {string} [link] @returns {Promise<Done>} */
  async #ask(job, link = this.link) {
    if (!link) return no(t("先在“设置 → 数据源”里连接 Orca 的组群管理"), "link");
    if (!await this.world.reachable()) return no(t("Orca 没有运行"));
    const at = path.join(path.dirname(fs.realpathSync(/** @type {any} */ (this.world.cli).bin)), "..", "app.asar.unpacked", "out");
    const client = path.join(at, "cli", "runtime", "client.js"), pairing = path.join(at, "shared", "remote-runtime", "pairing", "pairing.js");
    if (!fs.existsSync(client) || !fs.existsSync(pairing)) return no(t("这个版本的 Orca 不能从办公室管理组群，请在 Orca 里操作"));
    /** @type {any} */ let r = null;
    try { r = JSON.parse((await this.spawn([process.execPath, CHILD], { timeoutS: 40, env: { ...this.env, ELECTRON_RUN_AS_NODE: "1" }, input: JSON.stringify({ client, pairing, link, job }) })).stdout); } catch { /* no word */ }
    if (job.do !== "read") this.world.soon();
    if (r?.ok) return { ok: true, ...("group" in r && { group: r.group }), ...("room" in r && { room: r.room }) };
    if (r?.kind === "refused-link" && link === this.link) this.#tell("broken");
    return ({
      "bad-link": () => no(t("这不是 Orca 的访问链接，请复制 Access link")), "not-here": () => no(t("这个链接会用到网络。请在 Orca 里选“This computer”，新建一个 Local-only link")),
      "refused-link": () => no(t("Orca 不接受这个链接，可能已经撤销或过期，请重新连接"), "link"), gone: () => no(t("这个组群已经不在了")), last: () => no(t("最后一个成员不能退出，可以关闭组群")),
      remote: () => no(t("这个组群里有别的电脑上的 bot，请在 Orca 里修改")), refused: () => no(t("Orca 没有同意：{m}", { m: r.message })),
    }[/** @type {string} */ (r?.kind)] ?? (() => no(job.do === "try" ? t("连不上 Orca，请重新建一个链接") : job.do === "read" ? t("Orca 没有回应") : job.do === "send" ? t("没有等到回应，不确定是否已发出。可以再发一次，不会重复") : t("没有等到回应，不确定是否改好了，请在 Orca 里确认"))))();
  }
  /** @param {() => Promise<Done>} fn @returns {Promise<Done>} */
  #next(fn) {
    const at = this.now(), go = async () => (this.now() - at > WAIT_MS ? no(t("前面的操作太久了，这次没有开始，请再试一次")) : fn());
    const p = this.#line.then(go, go); this.#line = p.catch(() => {}); return p;
  }
  #group(/** @type {any} */ id) { return (this.world.scene().groups ?? []).find((g) => g.id === id); }
  /** Why this group cannot be changed. Its id is a title while Orca has not told its groups (bots.js). @param {any} id */
  #not(id) { return typeof id === "string" && id.startsWith("title:") ? no(t("Orca 刚才没有列出组群，请过一会儿再试")) : this.#group(id) ? null : no(t("这个组群已经不在了")); }
  #bot(/** @type {any} */ id) { return this.world.scene().people.some((p) => p.address === id); }

  ops = {
    orca_link: (/** @type {any} */ { link }) => this.#next(async () => {
      const l = typeof link === "string" && link.length <= LINK_MAX ? link.trim() : "";
      if (!l) return no(t("这不是 Orca 的访问链接，请复制 Access link"));
      const r = await this.#ask({ do: "try" }, l);
      if (!r.ok) return r;
      try { const f = `${this.file}.new`; fs.rmSync(f, { force: true }); fs.writeFileSync(f, JSON.stringify({ link: l }), { mode: 0o600 }); fs.renameSync(f, this.file); } catch { return no(t("没有存下来：请检查磁盘空间和权限。")); }
      this.link = l; this.#tell("ok");
      return { ok: true };
    }),
    orca_unlink: () => this.#next(async () => { fs.rmSync(this.file, { force: true }); this.link = ""; this.#tell("none"); return { ok: true }; }),
    group_new: (/** @type {any} */ { name, members }) => this.#next(async () => {
      const n = typeof name === "string" ? name.trim() : "", ids = [...new Set(Array.isArray(members) ? members : [])];
      if (!n || n.length > NAME_MAX) return no(t("给组群起个名字（最多 {n} 个字）", { n: NAME_MAX }));
      if (ids.length < 2 || !ids.every((b) => this.#bot(b))) return no(t("至少选两个 bot"));
      return this.#ask({ do: "new", name: n, members: ids });
    }),
    group_join: (/** @type {any} */ { group, address }) => this.#next(async () => (this.#not(group) ?? (!this.#bot(address) ? no(t("这个 bot 已经不在了")) : this.#ask({ do: "join", group, bot: address })))),
    group_leave: (/** @type {any} */ { group, address }) => this.#next(async () => this.#not(group) ?? this.#ask({ do: "leave", group, bot: address })),
    group_close: (/** @type {any} */ { group }) => this.#next(async () => this.#not(group) ?? this.#ask({ do: "close", group })),
    /** What was said in a group. It changes nothing, so it waits for nothing. */
    group_room: async (/** @type {any} */ { group, before }) => this.#not(group) ?? this.#ask({ do: "read", group, ...(Number.isSafeInteger(before) && before > 0 && { before }) }),
    /** To the whole group. id: the page's own for this message, the same when it is tried again. */
    group_send: (/** @type {any} */ { group, text, id }) => this.#next(async () => {
      if (typeof text !== "string" || !text.trim() || !UUID.test(String(id))) return no(t("先写点什么"));
      if (text.length > TEXT_MAX) return no(t("内容太长了"));
      return this.#not(group) ?? this.#ask({ do: "send", group, text, id });
    }),
    /** Who answers a message that names nobody: "all", "mentions" (nobody then) or one of its bots. */
    group_replies: (/** @type {any} */ { group, to }) => this.#next(async () => this.#not(group) ?? (to === "all" || to === "mentions" || this.#group(group)?.members.includes(to) ? this.#ask({ do: "replies", group, to }) : no(t("这个 bot 已经不在了")))),
    project_close: (/** @type {any} */ { room }) => this.#next(() => this.#show(room, false)),
    project_open: (/** @type {any} */ { room }) => this.#next(() => this.#show(room, true)),
    /** New bots, and the end of one, are made in Orca itself. */
    orca_open: async () => {
      if (!await this.world.reachable()) return no(t("Orca 没有运行"));
      try { await /** @type {any} */ (this.world.cli).app(); return { ok: true }; } catch { return no(t("Orca 的窗口没有打开，请自己打开 Orca")); }
    },
  };
  /** @param {any} room @param {boolean} shown @returns {Promise<Done>} */
  async #show(room, shown) {
    const repos = this.world.reposOf(room);
    if (!repos.length) return no(t("这个项目已经不在了"));
    if (!await this.world.reachable()) return no(t("Orca 没有运行"));
    let n = 0;
    try { for (const r of repos) { await /** @type {any} */ (this.world.cli).show(r, shown); n++; } return { ok: true }; } catch (e) {
      if (n && e instanceof OrcaError && e.kind === "refused") return no(t("只改好了一部分，可以再试一次。Orca：{m}", { m: e.message }));
      return no(e instanceof OrcaError && e.kind === "refused" ? t("Orca 没有同意：{m}", { m: e.message }) : t("没有等到回应，不确定是否改好了，请在 Orca 里确认"));
    } finally { this.world.soon(); }
  }
}
