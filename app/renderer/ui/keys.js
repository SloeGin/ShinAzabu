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
export function drawerSwitch(e, el = null, mac = isMac()) {
  const dir = drawerArrow(e, mac, "ArrowLeft", "ArrowRight");
  if (!dir || !mac) return dir;
  const field = el && (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && /^(text|search|url|email|tel|password|)$/.test(el.type ?? "")));
  // xterm's helper textarea is a field too, but the terminal has no caret of its own there: it always switches
  if (field && !el.classList?.contains?.("xterm-helper-textarea")) {
    const n = String(el.value ?? "").length, a = el.selectionStart ?? 0, b = el.selectionEnd ?? 0;
    if (a !== b) return 0;
    if (dir < 0 ? a !== 0 : b !== n) return 0;
  }
  return dir;
}

// A vertical shortcut flips immediately, including in the middle of a draft or selection.
export const drawerFlip = (e, _el = null, mac = isMac()) => drawerArrow(e, mac, "ArrowUp", "ArrowDown") !== 0;

function drawerArrow(e, mac, back, fwd) {
  if (!e || e.shiftKey || e.ctrlKey) return 0;
  if (mac ? !e.metaKey || e.altKey : !e.altKey || e.metaKey) return 0;
  if (e.isComposing || e.keyCode === 229) return 0;
  return e.key === back ? -1 : e.key === fwd ? 1 : 0;
}
