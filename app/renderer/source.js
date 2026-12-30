// What the source of the office's people can do (backend/src/contracts/source.d.ts Can). The page offers nothing else.
import { t } from "./i18n.js";

const NOT_BY_ITSELF = new Set(["reveal", "groups", "projects"]);   // a world that says nothing (an older backend, a fake one) is herdr's
/** @param {any} world @param {string} what */
export function can(world, what) { const c = world?.source?.can; return c ? c[what] === true : !NOT_BY_ITSELF.has(what); }

export const SOURCES = [{ value: "herdr", label: "herdr" }, { value: "orca", label: "Orca" }];

/** Whether a space can be closed; those without a project sit together, and that is no project. */
export const canClose = (world, room) => can(world, "rooms") || (can(world, "projects") && room !== "orca:none");
/** The person let the office change Orca's groups. */
export const linked = (world) => world?.source?.link === "ok";

/** The groups somebody is in. */
export const groupsOf = (world, address) => (world?.groups ?? []).filter((g) => g.members.includes(address));

/** An agent can also be answered where it runs: what that place is called, on its buttons and in what is said of it. */
export function place(world) {
  return can(world, "terminal")
    ? { terminal: true, go: t("切到终端"), stands: t("已交给终端"), there: t("这个问题正在终端里等你回答，这里不能再选。"), give: t("交给终端回答"), answer: t("在终端里回答"), first: t("先在终端里回答，再发消息"),
      unread: t("读不准这个请求的选项，为了不按错，这里不提供按钮。请在终端里处理。"), waits: t("无法读取"), line: t("无法读取，请在终端中处理"),
      cutApproval: t("内容太长，没有全部显示，所以不能在这里放行。请在终端里看完再决定。"), cutQuestion: t("内容太长，没有全部显示。请在终端里看完再回答。") }
    : { terminal: false, go: t("在 Orca 里打开"), stands: t("已交给 Orca"), there: t("这个问题正在 Orca 里等你回答，这里不能再选。"), give: t("交给 Orca 回答"), answer: t("在 Orca 里回答"), first: t("先在 Orca 里回答，再发消息"),
      unread: t("TA 在 Orca 里等你回答，这里看不到问的是什么。"), waits: t("在等你"), line: t("在 Orca 里等你回答"),
      cutApproval: t("内容太长，没有全部显示，所以不能在这里放行。请在 Orca 里看完再决定。"), cutQuestion: t("内容太长，没有全部显示。请在 Orca 里看完再回答。") };
}
