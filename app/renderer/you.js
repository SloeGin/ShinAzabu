// "You": the person at the keyboard as a figure in the office (Settings → You). The one paper person that is no agent, so it always wears
// something on its head, stands on a gold ring and has a gold star above it. Pure, but for drawHat's canvas.
// The bodies are the agents' (assets/characters); what makes a character is its colours and what it wears.

/** The fixed address of the figure in the scene. */
export const YOU = "you";

const c = (id, zh, en, body, hair, clothes, hat) => Object.freeze({ id, name: Object.freeze({ zh, en }), body, hair, clothes, hat });
/** The characters to choose from, in the order Settings shows them (also the order of assets/characters/you.png). */
export const CHARACTERS_OF_YOU = Object.freeze([
  c("monarch", "君主", "Monarch", "paper_worker", "#4a3226", "#b8434e", "crown"),
  c("regent", "摄政", "Regent", "suit_ponytail", "#d9a441", "#7a4fa3", "crown"),
  c("wizard", "巫师", "Wizard", "paper_worker", "#c9cdd8", "#4a56a8", "wizard"),
  c("sorcerer", "术士", "Sorcerer", "paper_worker_female", "#8e4a8f", "#3b6f8f", "wizard"),
  c("explorer", "探险家", "Explorer", "paper_worker", "#7a4b2a", "#b99a5b", "explorer"),
  c("ranger", "护林员", "Ranger", "paper_worker_female", "#b5562f", "#5f8a4a", "explorer"),
  c("unicorn", "独角兽", "Unicorn", "paper_worker_female", "#e79ac4", "#d9d3f0", "unicorn"),
  c("stardust", "星尘", "Stardust", "paper_worker", "#7fc9d6", "#c7b6ec", "unicorn"),
  c("forest", "森林之灵", "Forest spirit", "suit_ponytail", "#4f7d4a", "#7fb08a", "flowers"),
  c("fox", "狐狸", "Fox", "paper_worker", "#d9772f", "#5a4640", "fox"),
  c("cat", "猫", "Cat", "suit_ponytail", "#3a3644", "#d98a9a", "cat"),
  c("captain", "船长", "Captain", "suit_short", "#5a4334", "#3d5a8a", "captain"),
]);
export const characterOfYou = (id) => CHARACTERS_OF_YOU.find((x) => x.id === id) ?? null;
/** config.you → the id of a character, or "" (no figure): absent, off, or one this version does not have. */
export const youId = (v) => (typeof v === "string" ? characterOfYou(v)?.id ?? "" : "");

export const HATS = Object.freeze(["crown", "wizard", "explorer", "unicorn", "flowers", "fox", "cat", "captain"]);
/** A hat's cell is HAT_CELL px square; the top of the head (assets/characters/heads.js) is at HAT_AT in it; HAT_SCALE: canvas px of a character per px of the cell. */
export const HAT_CELL = 256, HAT_AT = Object.freeze([128, 182]), HAT_SCALE = 1.3;

/** Draws one hat into its cell at (0, 0), in the stickers' manner: paper edge, dark line, flat colours. */
export function drawHat(g, hat) {
  const LINE = "#2a2230", PAPER = "#f4efe6";
  const path = (f) => { const p = () => { g.beginPath(); f(g); }; return p; };
  const parts = [];
  /** @param {(g: any) => void} f */ const shape = (f, fill) => parts.push({ p: path(f), fill });
  const poly = (...pts) => (k) => { pts.forEach(([x, y], i) => (i ? k.lineTo(x, y) : k.moveTo(x, y))); k.closePath(); };
  const oval = (x, y, a, b, r = 0) => (k) => { k.ellipse(x, y, a, b, r, 0, Math.PI * 2); };
  const ears = (outer, inner, spread, h) => { for (const s of [-1, 1]) { const x = 128 + s * spread; shape((k) => { k.moveTo(x - 27, 214); k.quadraticCurveTo(x - 14 + s * 12, 214 - h * 0.7, x + s * 14, 214 - h); k.quadraticCurveTo(x + 22 + s * 8, 214 - h * 0.6, x + 27, 214); k.closePath(); }, outer); shape((k) => { k.moveTo(x - 11, 208); k.lineTo(x + s * 11, 214 - h * 0.68); k.lineTo(x + 13, 208); k.closePath(); }, inner); } };
  const HAT = {
    crown() { shape(poly([70, 212], [60, 138], [95, 170], [128, 118], [161, 170], [196, 138], [186, 212]), "#f0bd45"); shape(poly([70, 214], [68, 194], [188, 194], [186, 214]), "#d99a2e"); for (const [x, y, r, f] of [[60, 134, 9, "#e2566a"], [128, 113, 11, "#58b8c4"], [196, 134, 9, "#e2566a"], [128, 204, 6, "#e2566a"], [98, 204, 5, "#58b8c4"], [158, 204, 5, "#58b8c4"]]) shape(oval(x, y, r, r), f); },
    wizard() { shape((k) => { k.moveTo(74, 200); k.quadraticCurveTo(104, 120, 122, 56); k.quadraticCurveTo(150, 22, 182, 46); k.quadraticCurveTo(156, 52, 156, 84); k.quadraticCurveTo(164, 150, 184, 200); k.closePath(); }, "#5a4aa8"); shape(oval(128, 204, 98, 19), "#4a3c92"); shape(poly([80, 192], [87, 172], [172, 172], [179, 192]), "#f0bd45"); for (const [x, y, r] of [[126, 128, 10], [146, 92, 7], [112, 154, 6]]) shape((k) => { for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? r * 0.45 : r; k.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } k.closePath(); }, "#ffe08a"); },
    explorer() { shape(oval(128, 200, 100, 20), "#a97f45"); shape((k) => { k.moveTo(72, 198); k.bezierCurveTo(70, 120, 104, 118, 128, 136); k.bezierCurveTo(152, 118, 186, 120, 184, 198); k.closePath(); }, "#c39a5c"); shape(poly([72, 198], [72, 178], [184, 178], [184, 198]), "#5a3f2a"); shape((k) => { k.moveTo(166, 184); k.quadraticCurveTo(176, 136, 212, 120); k.quadraticCurveTo(212, 164, 178, 190); k.closePath(); }, "#4f9a74"); },
    unicorn() { ears("#f6eef6", "#eab0cc", 52, 58); shape(poly([110, 208], [130, 78], [148, 208]), "#f5d06a"); for (const y of [118, 148, 178]) shape((k) => { const w = (y - 78) / 130 * 19; k.moveTo(129 - w * 0.95, y + 5); k.lineTo(129 + w * 0.95, y - 8); k.lineTo(129 + w, y - 2); k.lineTo(129 - w, y + 11); k.closePath(); }, "#e59ac0"); },
    flowers() { for (const [x, y, a] of [[62, 206, 0.5], [92, 192, -0.4], [128, 188, 0.4], [164, 192, -0.5], [194, 206, 0.4]]) shape(oval(x, y, 25, 13, a), "#5a9a5c"); [[74, 198, "#e88ab4"], [104, 187, "#f2c65a"], [134, 183, "#b79ae0"], [163, 188, "#ee8f6a"], [187, 200, "#7cc0dc"]].forEach(([x, y, f]) => { for (let i = 0; i < 5; i++) { const a = i * 1.257 - 1.57; shape(oval(x + Math.cos(a) * 10, y + Math.sin(a) * 10, 8, 8), f); } shape(oval(x, y, 6, 6), "#fff0b8"); }); },
    fox() { ears("#d9772f", "#f6e4d0", 46, 84); },
    cat() { ears("#3a3644", "#e79ab0", 46, 70); },
    captain() { shape((k) => { k.moveTo(56, 164); k.quadraticCurveTo(66, 120, 128, 120); k.quadraticCurveTo(190, 120, 200, 164); k.quadraticCurveTo(128, 184, 56, 164); k.closePath(); }, "#f4efe6"); shape(poly([70, 166], [186, 166], [184, 198], [72, 198]), "#2f4468"); shape((k) => { k.moveTo(72, 198); k.quadraticCurveTo(128, 186, 184, 198); k.quadraticCurveTo(200, 214, 172, 216); k.quadraticCurveTo(128, 204, 84, 216); k.quadraticCurveTo(56, 214, 72, 198); k.closePath(); }, "#22304c"); shape(oval(128, 172, 13, 13), "#f0bd45"); },
  };
  HAT[hat]?.();
  g.lineJoin = "round"; g.lineCap = "round";
  for (const { p } of parts) { p(); g.lineWidth = 15; g.strokeStyle = PAPER; g.stroke(); }
  for (const { p } of parts) { p(); g.lineWidth = 7; g.strokeStyle = LINE; g.stroke(); }
  for (const { p, fill } of parts) { p(); g.fillStyle = fill; g.fill(); }
}
