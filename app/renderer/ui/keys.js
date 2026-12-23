// F6 · Message input keys. Pure.
// Enter sends; Shift+Enter is a newline (the textarea's own default); nothing happens while an input method is composing
// (Chinese / Japanese candidates are confirmed with Enter): isComposing, the legacy keyCode 229, or our own composition flag.

/** e: a KeyboardEvent-like { key, shiftKey, altKey, ctrlKey, metaKey, isComposing, keyCode }; composing: our flag.
 *  -> "send" (prevent default and send) | null (let the textarea handle it). */
export function keyAction(e, composing = false) {
  if (!e || e.key !== "Enter") return null;
  if (composing || e.isComposing || e.keyCode === 229) return null;
  if (e.shiftKey || e.altKey) return null; // newline
  return "send";
}

/** Whether Escape may close the panel (never while composing: Esc cancels the IME candidate first). */
export const escCloses = (e, composing = false) => !!e && e.key === "Escape" && !composing && !e.isComposing && e.keyCode !== 229;

const isMac = () => /Mac/i.test(globalThis.navigator?.platform ?? "");

/**
 * Cmd+← / Cmd+→ (Alt+← / Alt+→ off the Mac) between drawers: -1 / +1, or 0 (leave the key alone). Only that one
 * modifier (Shift / Ctrl / the other select or move by word), never while an input method is composing. On the Mac,
 * Cmd+← / → in a text field is "line start / end", so it switches only when the caret is already at the field's very
 * start (←) / end (→), an empty field included; otherwise the field moves the caret first and the next press switches.
 * Alt+← / → moves no caret off the Mac, so there it always switches. el: the event target; mac: the platform.
 */
/** A text field with a caret of its own: a textarea or a text-like input; xterm's helper textarea is not (the terminal). */
const textField = (el) => !!el && (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && /^(text|search|url|email|tel|password|)$/.test(el.type ?? "")))
  && !el.classList?.contains?.("xterm-helper-textarea");

export function drawerSwitch(e, el = null, mac = isMac()) {
  const dir = drawerArrow(e, mac, "ArrowLeft", "ArrowRight");
  if (!dir || !mac) return dir;
  // xterm's helper textarea is a field too, but the terminal has no caret of its own there: it always switches
  if (textField(el)) {
    const n = String(el.value ?? "").length, a = el.selectionStart ?? 0, b = el.selectionEnd ?? 0;
    if (a !== b) return 0;
    if (dir < 0 ? a !== 0 : b !== n) return 0;
  }
  return dir;
}

/**
 * Shift+Cmd+← / Shift+Cmd+→ (Shift+Alt off the Mac) move the active drawer one place left / right: -1 / +1, or 0
 * (leave the key alone). Shift and that one modifier only (no Ctrl, not the other), never while composing. On the Mac,
 * Shift+Cmd+← / → in a text field is "select to the line start / end", so it moves only when the caret is collapsed at
 * the field's very start (←) / end (→), an empty field included; a selection, even one reaching that end, keeps the
 * key. Off the Mac it always moves; a terminal always moves.
 */
export function drawerMove(e, el = null, mac = isMac()) {
  const dir = drawerArrow(e, mac, "ArrowLeft", "ArrowRight", true);
  if (!dir || !mac || !textField(el)) return dir;
  const n = String(el.value ?? "").length, a = el.selectionStart ?? 0, b = el.selectionEnd ?? 0;
  return a === b && a === (dir < 0 ? 0 : n) ? dir : 0;
}

/**
 * Cmd+← / Cmd+→ in a text field, done by hand: the Mac's own "line start / end" stops at the line of a multi-line text,
 * so the caret goes to the start / end of the whole text instead (a selection collapses there). Once it is already
 * there nothing moves (→ false) and drawerSwitch takes the key. Off the Mac Alt+← / → moves no caret: false.
 * → true when the key was handled here.
 */
export function caretToEnd(e, el, mac = isMac()) {
  const dir = drawerArrow(e, mac, "ArrowLeft", "ArrowRight");
  if (!dir || !mac || !textField(el) || typeof el.setSelectionRange !== "function") return false;
  const n = String(el.value ?? "").length, a = el.selectionStart ?? 0, b = el.selectionEnd ?? 0;
  if (a === b && a === (dir < 0 ? 0 : n)) return false;
  return caretJump(el, dir, mac);
}

// Vertical shortcuts act immediately, including in the middle of a draft or selection.
export const drawerFlip = (e, _el = null, mac = isMac()) => drawerArrow(e, mac, "ArrowUp", "ArrowDown") < 0;
export const drawerFold = (e, _el = null, mac = isMac()) => drawerArrow(e, mac, "ArrowUp", "ArrowDown") > 0;
export const drawerFoldAll = (e, _el = null, mac = isMac()) => drawerArrow(e, mac, "ArrowUp", "ArrowDown", true) > 0;

/**
 * Cmd+↑ / Cmd+↓ in a text field, done by hand: main takes the keys before the page (so a mod panel cannot swallow
 * them), which also takes the Mac's own "caret to the start / end" from the field. dir -1: start, 1: end. Off the Mac
 * Alt+↑ / ↓ moves no caret, so nothing happens there. → true when the caret moved.
 */
export function caretJump(el, dir, mac = isMac()) {
  if (!mac || !textField(el) || typeof el.setSelectionRange !== "function") return false;
  const at = dir < 0 ? 0 : String(el.value ?? "").length;
  try { el.setSelectionRange(at, at); } catch { return false; }   // an input type without a selection
  if (el.tagName === "TEXTAREA") el.scrollTop = dir < 0 ? 0 : el.scrollHeight;
  return true;
}

/**
 * Cmd+↑ as main sends it: the active drawer turns (turn(dir) → true when it did); when nothing turns (no
 * drawer, a form or dialog open, a drawer that cannot turn), the focused text field gets its caret jump instead.
 * → "turned" | "caret" | null.
 */
export function flipKey(dir, turn, el, mac = isMac()) {
  if (turn(dir)) return "turned";
  return caretJump(el, dir, mac) ? "caret" : null;
}

/**
 * The keydown main caught for a mod page (onModKey: "ArrowLeft" | "ArrowRight" | "Escape", shift) as an event-like
 * object, so that the office's own key handlers can take it when no page has the focus after all: the arrows with Cmd
 * (Alt off the Mac), with Shift when shift; Esc plain; target: where the focus is.
 */
export function modKeyEvent(key, target = null, mac = isMac(), shift = false) {
  const arrow = key !== "Escape";
  return { type: "keydown", key, target, metaKey: arrow && mac, altKey: arrow && !mac, shiftKey: arrow && !!shift, ctrlKey: false, isComposing: false, repeat: false, preventDefault() {}, stopPropagation() {} };
}

// shift: whether Shift must be held (drawerMove) or must not be (the rest)
function drawerArrow(e, mac, back, fwd, shift = false) {
  if (!e || !!e.shiftKey !== shift || e.ctrlKey) return 0;
  if (mac ? !e.metaKey || e.altKey : !e.altKey || e.metaKey) return 0;
  if (e.isComposing || e.keyCode === 229) return 0;
  return e.key === back ? -1 : e.key === fwd ? 1 : 0;
}
