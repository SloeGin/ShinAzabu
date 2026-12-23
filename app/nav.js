// Pure navigation guards (no Electron imports so node --test can run them).
export function isAllowedNav(url, appUrl) {
  try { return new URL(url).href === new URL(appUrl).href; } catch { return false; }
}
export function isExternalHttp(url) {
  try { const p = new URL(url).protocol; return p === "http:" || p === "https:"; } catch { return false; }
}

/**
 * A window shortcut main handles before the page sees it (so it works in a terminal drawer too), or null.
 * Cmd+W (Alt+W off the Mac): close the top panel, never the window. Cmd+O (Alt+O off the Mac): the New space form for
 * this floor. Off the Mac they are Alt, as Cmd+arrows are: Ctrl+W / Ctrl+O stay the shell's (delete a word, …). Shift+Cmd+↓ (Shift+Alt+↓ off the Mac): fold every drawer. Cmd+↑ turns the active drawer; Cmd+↓ folds it (Alt off the Mac), also while a mod panel's page has the focus (never while composing); when nothing turns or folds, the renderer gives a focused text field the caret jump the key would have made (keys.js caretJump). F11: full screen, on the Mac too (Ctrl+Cmd+F still works; Cmd+F stays
 * the page's find).
 * modFocus: a mod panel's page has the keyboard focus (the renderer tells main). Then Cmd+← / Cmd+→ (Alt off the Mac,
 * no Ctrl / other modifier), the same with Shift, and plain Esc, never while composing, go to the office instead
 * ("mod-key-left" / "mod-key-right", "mod-key-shift-left" / "mod-key-shift-right", "mod-key-escape"), which asks the
 * page whether it uses the key before it switches drawers, moves the active drawer, or handles Esc.
 */
export function windowKey(input, platform, modFocus = false) {
  if (input?.type !== "keyDown") return null;
  const key = String(input.key ?? "").toLowerCase();
  const mac = platform === "darwin";
  if (modFocus && !input.isComposing) {
    if ((key === "arrowleft" || key === "arrowright") && !input.control && (mac ? input.meta && !input.alt : input.alt && !input.meta)) return `mod-key-${input.shift ? "shift-" : ""}${key === "arrowleft" ? "left" : "right"}`;
    if (key === "escape" && !input.shift && !input.control && !input.meta && !input.alt) return "mod-key-escape";
  }
  // Cmd+↑ flips; Cmd+↓ folds one drawer; Shift+Cmd+↓ folds all (Alt off the Mac).
  if (!input.isComposing && !input.control && (mac ? input.meta && !input.alt : input.alt && !input.meta)) {
    if (key === "arrowdown") return input.shift ? "fold-panels" : "fold-panel";
    if (key === "arrowup" && !input.shift) return "flip-prev";
  }
  // off the Mac: Alt alone (no Ctrl / Shift / Meta) + W / O
  if (!mac && input.alt && !input.control && !input.meta && !input.shift) return key === "w" ? "close-panel" : key === "o" ? "new-room" : null;
  if (input.alt) return null;
  const plain = !input.control && !input.meta;
  if (key === "escape") return null;
  if (input.shift) return null;
  const cmd = mac && input.meta && !input.control;
  if (cmd && key === "w") return "close-panel";
  if (cmd && key === "o") return "new-room";
  if (key === "f11" && plain) return "fullscreen";
  return null;
}
