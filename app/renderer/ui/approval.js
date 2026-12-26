// F6 · Approval block logic (review focus 5). Pure: no DOM.
// The backend only presses a key for the askId the UI displayed (question + option lines) and rejects a mismatch.
// Here: an unreadable ask gets no key buttons at all; a click carries the askId of the block it was drawn with, and
// is refused locally when the inbox already holds a different ask for that person (it changed under the pointer).
import { t } from "../i18n.js";

/** The ask entry for this person in the world's inbox, or null. */
export function askFor(inbox, address) {
  return (Array.isArray(inbox) ? inbox : []).find((e) => e && e.kind === "ask" && e.address === address) ?? null;
}

/**
 * What the block shows. entry: inbox ask (or null); local: { busy, answeredAskId, note }.
 * -> { mode: "none" | "ask" | "plan" | "unreadable" | "answered", askId, question, buttons: [{ want, label, kind }], busy, note }
 * Buttons exist only in "ask" mode: a readable entry with an askId and at least one option.
 */
export function approvalView(entry, local = {}) {
  const note = local.note ?? null, busy = !!local.busy;
  if (!entry) return { mode: "none", askId: null, question: "", buttons: [], busy, note };
  if (entry.plan === true) return { mode: "plan", askId: null, question: "", buttons: [], busy, note };
  const readable = entry.readable === true && typeof entry.askId === "string" && entry.askId.length > 0 && Array.isArray(entry.options) && entry.options.length > 0;
  if (!readable) return { mode: "unreadable", askId: null, question: String(entry.question ?? ""), buttons: [], busy, note };
  if (local.answeredAskId && local.answeredAskId === entry.askId) return { mode: "answered", askId: entry.askId, question: String(entry.question ?? ""), buttons: [], busy, note };
  const buttons = entry.options.map((o) => ({ want: String(o.key), label: String(o.label ?? ""), kind: o.kind === "yes" || o.kind === "no" ? o.kind : "other" }));
  return { mode: "ask", askId: entry.askId, question: String(entry.question ?? ""), buttons, busy, note };
}

/**
 * The approve request for a click. shownAskId: the askId the clicked block was drawn with; current: the inbox entry now.
 * -> { args: { address, want, askId } } or { refuse: reason } (nothing is sent).
 */
export function approveRequest(address, want, shownAskId, current) {
  if (!shownAskId) return { refuse: "no-ask-id" };
  if (!current || current.readable !== true || !current.askId) return { refuse: "unreadable" };
  if (current.askId !== shownAskId) return { refuse: "changed" };
  if (!(current.options ?? []).some((o) => String(o.key) === String(want))) return { refuse: "no-option" };
  return { args: { address, want: String(want), askId: shownAskId } };
}

const REASONS = () => ({
  changed: t("这个请求刚刚变了，没有按任何键。请看清新的选项再选。"),
  unreadable: t("现在读不出这个请求，没有按任何键。请在终端中处理。"),
  busy: t("上一个回答还在处理中，请稍等。"),
  "no-option": t("屏幕上已经没有这个选项，没有按任何键。"),
  "no-ask-id": t("没有可回答的请求。"),
});
/** Polite text for a refused answer: only for the backend's {ok:false, reason} result or a local refusal (no key was pressed). */
export const reasonText = (reason) => REASONS()[reason] ?? t("没有送达（{reason}），没有按任何键。", { reason: String(reason ?? t("未知原因")) });

/** A rejected request (connection closed, timeout): it may already have reached the backend and pressed the key. Never claim it didn't. */
export const transportText = (err) => t("连接中断，不确定是否已按键，请在终端里确认。") + (err?.message ? ` (${String(err.message)})` : "");
