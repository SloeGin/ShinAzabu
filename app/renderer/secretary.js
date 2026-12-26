// The secretary as the UI finds them in the world. They are in state.secretary, never in `people`, so that counts, floors
// and name lists leave them out; an older backend publishes no `secretary` at all.

import { t } from "./i18n.js";

/** The fixed address of the figure and of their panel's front. */
export const SECRETARY = "secretary";
export const secretaryPerson = (state) => state?.secretary?.person ?? null;
/** The people plus the secretary: only for looking an agent up by its address. */
export const agentsOf = (state) => {
  const people = state?.people ?? [], p = secretaryPerson(state);
  return p ? [...people, p] : people;
};
export const isSecretaryAddress = (state, a) => a === SECRETARY || (a != null && a === secretaryPerson(state)?.address);
export const secretaryOn = (state) => state?.secretary?.enabled === true;

/** Their figure at reception (scene/people.js setSecretary) → { state, attention: a list or report not looked at yet } | null:
 *  there while they are switched on, also while they start; not when the start failed. */
export function secretaryFigure(state) {
  const s = state?.secretary;
  return secretaryOn(state) && s.status !== "failed" ? { state: s.person?.state ?? null, attention: s.standup?.unseen === true } : null;
}

/** What of theirs waits for the person: { ask: bool, standup: "list" | "report" | null }. */
export function secretaryWaits(state) {
  const p = secretaryPerson(state), u = state?.secretary?.standup;
  return { ask: !!p && (state.inbox ?? []).some((e) => e?.kind === "ask" && e.address === p.address), standup: u?.unseen ? (u.phase === "ready" ? "report" : "list") : null };
}
/** The most urgent of it: "ask" | "list" | "report" | null. */
export function secretaryNews(state) { const { ask, standup } = secretaryWaits(state); return ask ? "ask" : standup; }
export const newsTitle = (news) => (news === "ask" ? t("请求权限") : news === "list" ? t("Standup 列表准备好了") : t("报告准备好了"));
/** The side or tab that a click on them, on their inbox entry or on their notification opens; undefined: the one used last.
 *  "blocked" counts before the inbox has read the question: the notification comes at once. */
export function secretaryPick(state) {
  const news = secretaryNews(state);
  return news === "ask" || secretaryPerson(state)?.state === "blocked" ? "chat" : news ? "standup" : undefined;
}
/** The reminder on a folded drawer's strip → { kind: "ask" | "done" | "", title }. */
export function unreadOf(state, address) {
  if (isSecretaryAddress(state, address)) {
    const news = secretaryNews(state);
    if (news) return { kind: news === "ask" ? "ask" : "done", title: newsTitle(news) };
  }
  const e = (state?.inbox ?? []).find((x) => x?.address === address && (x.kind === "ask" || x.kind === "done"));
  return { kind: e?.kind ?? "", title: e?.plan ? t("计划写好了，等你批准") : e?.kind === "ask" ? t("请求权限") : e ? t("完成了，有新回复") : "" };
}
/** Their state in the header, the same on both sides of their panel. */
export const stateText = (state) => ({ working: t("工作中"), blocked: t("等你批准"), done: t("空闲"), idle: t("空闲") })[state] ?? t("不在");
