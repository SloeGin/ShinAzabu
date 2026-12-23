// The chat face's timeline: which messages belong together, and drawing them without disturbing what is there already.

const GROUP_MS = 5 * 60 * 1000;

/** Does m go on from prev (the same person, within 5 minutes)? Then it is drawn without avatar and name. */
export function continues(prev, m) {
  return !!prev && !!m.user && prev.user === m.user && m.at - prev.at <= GROUP_MS;
}

/**
 * The timeline's rows, in time order: each first message with its thread's replies. extra: threads read by name
 * (thread → messages), for replies whose first message is older than what is loaded; such a thread sits where its first
 * loaded reply was. root is null while that first message is not known; partial: it is not among messages.
 * @returns {{ key: string, thread: string|null, root: object|null, partial: boolean, replies: object[], at: number }[]}
 */
export function threads(messages, extra = new Map()) {
  const rows = [];
  const byThread = new Map();
  const rowOf = (m) => {
    let r = byThread.get(m.thread);
    if (!r) {
      r = { key: `t:${m.thread}`, thread: m.thread, root: null, partial: true, replies: [], at: m.at };
      byThread.set(m.thread, r);
      rows.push(r);
    }
    return r;
  };
  for (const m of messages) {
    if (m.thread && m.inThread) rowOf(m).replies.push(m);
    else if (m.thread && !byThread.get(m.thread)?.root) Object.assign(rowOf(m), { root: m, partial: false, at: m.at });
    else rows.push({ key: `m:${m.id}`, thread: null, root: m, partial: false, replies: [], at: m.at });
  }
  for (const r of byThread.values()) {
    if (!extra.has(r.thread)) continue;
    const have = new Set(r.replies.map((m) => m.id));
    for (const m of extra.get(r.thread)) {
      if (!m.inThread) r.root ??= m;
      else if (!have.has(m.id)) r.replies.push(m);
    }
    r.replies.sort((a, b) => a.at - b.at);
  }
  return rows.sort((a, b) => a.at - b.at);
}

/**
 * Makes parent's children these items, in this order. A child whose key and sig are as before keeps its node and stays
 * attached (the focus, a caret, a composition and pictures in it are not disturbed); the others are made, replaced or
 * removed. update(el), when given, is called for every item, kept or new.
 * @param {Element} parent @param {{ key: string, sig?: string, make: () => Element, update?: (el: Element) => void }[]} items
 */
export function reconcile(parent, items) {
  const have = new Map([...parent.children].map((el) => [el.dataset.key, el]));
  const keep = new Set();
  for (const it of items) {
    const el = have.get(it.key);
    if (el && el.dataset.sig === (it.sig ?? "")) keep.add(el);
  }
  for (const el of [...parent.children]) if (!keep.has(el)) el.remove();
  let cur = parent.firstElementChild;
  for (const it of items) {
    let el = have.get(it.key);
    if (el && keep.has(el)) {
      if (el === cur) cur = cur.nextElementSibling;
      else move(parent, el, cur);
    } else {
      el = it.make();
      el.dataset.key = it.key;
      el.dataset.sig = it.sig ?? "";
      parent.insertBefore(el, cur);
    }
    it.update?.(el);
  }
}

/** Moves an attached child; moveBefore (Chromium) keeps the focus and what plays in it, elsewhere the focus is put back. */
function move(parent, el, before) {
  if (typeof parent.moveBefore === "function") { parent.moveBefore(el, before); return; }
  const at = el.ownerDocument.activeElement;
  parent.insertBefore(el, before);
  if (el.contains(at)) at.focus();
}
