// Settings → You: one card per character (you.js), the first one for no figure at all.
import { said, t } from "../i18n.js";
import { CHARACTERS_OF_YOU, HAT_AT, HAT_CELL, HAT_SCALE, drawHat } from "../you.js";
import HEADS from "../assets/characters/heads.js";

const mk = (tag, cls = "", text = null) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
/** The part of a character's 512 × 768 canvas on the card, and one picture's size in you.png (half of the canvas). */
const VIEW = { x: 64, y: -120, w: 384, h: 640 }, PIC = [256, 384];
let sheet = null;
/** The pictures, loaded once. @returns {Promise<HTMLImageElement>} */
const pictures = () => (sheet ??= new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = "./assets/characters/you.png"; }));

/** Character n of the list, dressed, onto a canvas. */
function paint(canvas, c, n) {
  const g = canvas.getContext?.("2d");
  if (!g) return;                                  // no canvas (tests): the name is enough
  pictures().then((img) => {
    const k = canvas.width / VIEW.w, [hx, hy] = HEADS[c.body].idle_front_01;
    g.setTransform(k, 0, 0, k, -VIEW.x * k, -VIEW.y * k);
    g.drawImage(img, n * PIC[0], 0, PIC[0], PIC[1], 0, 0, PIC[0] * 2, PIC[1] * 2);
    g.translate(hx - HAT_AT[0] * HAT_SCALE, hy - HAT_AT[1] * HAT_SCALE); g.scale(HAT_SCALE, HAT_SCALE);
    g.beginPath(); g.rect(0, 0, HAT_CELL, HAT_CELL); g.clip(); drawHat(g, c.hat);
  }, () => {});
}

/** → { el, value, buttons: Map<id | "", button>, set(id) } */
export function youPicker({ onChange } = {}) {
  const el = mk("div", "you-grid");
  el.setAttribute("role", "radiogroup"); el.setAttribute("aria-label", t("你的人物"));
  const p = {
    el, value: "", buttons: new Map(),
    set(v) { p.value = v; for (const [id, b] of p.buttons) { b.classList.toggle("on", id === v); b.setAttribute("aria-checked", String(id === v)); } },
  };
  const card = (id, name, pic) => {
    const b = mk("button", "you-card"); b.type = "button"; b.dataset.value = id; b.setAttribute("role", "radio");
    b.append(pic, mk("span", "you-name", name));
    b.addEventListener("click", () => { p.set(id); onChange?.(id); });
    p.buttons.set(id, b); el.append(b);
  };
  card("", t("不出现"), mk("span", "you-pic you-none", "–"));
  CHARACTERS_OF_YOU.forEach((c, n) => { const pic = mk("canvas", "you-pic"); Object.assign(pic, { width: 216, height: 360 }); card(c.id, said(c.name), pic); if (typeof Image !== "undefined" && !/jsdom/i.test(globalThis.navigator?.userAgent ?? "")) paint(pic, c, n); });
  p.set("");
  return p;
}
