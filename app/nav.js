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
 * this floor. Off the Mac they are Alt, as Cmd+arrows are: Ctrl+W / Ctrl+O stay the shell's (delete a word, …). Shift+Esc: fold every drawer (a terminal sends
 * the same as for Esc, so it loses nothing). F11: full screen, on the Mac too (Ctrl+Cmd+F still works; Cmd+F stays
 * the page's find).
 */
export function windowKey(input, platform) {
  if (input?.type !== "keyDown") return null;
  const key = String(input.key ?? "").toLowerCase();
  const mac = platform === "darwin";
  // off the Mac: Alt alone (no Ctrl / Shift / Meta) + W / O
  if (!mac && input.alt && !input.control && !input.meta && !input.shift) return key === "w" ? "close-panel" : key === "o" ? "new-room" : null;
  if (input.alt) return null;
  const plain = !input.control && !input.meta;
  if (key === "escape") return plain && input.shift ? "fold-panels" : null;
  if (input.shift) return null;
  const cmd = mac && input.meta && !input.control;
  if (cmd && key === "w") return "close-panel";
  if (cmd && key === "o") return "new-room";
  if (key === "f11" && plain) return "fullscreen";
  return null;
}
