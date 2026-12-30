// Inside the sandboxed frame: an imported theme with the office's scene and floor planning around it. The page (remote.js) sends calls; this
// sends back where the camera and the heads are, each frame, clicks, and where things stand. Whatever the theme does, it does to this
// frame: the page believes nothing from here that protocol.js has not checked.
import { createOffice } from "../scene/office.js";
import { parseFloor } from "../scene/bounds.js";
import { seekHead } from "../scene/seek.js";
import { FloorPlans } from "../floor-plans.js";
import { createSdk, makeTheme } from "../themes/sdk.js";

/** The error in one line, with the theme's file and line when the stack knows them. */
const why = (e) => { const at = /\/theme\/([\w./-]+:\d+)/.exec(e?.stack ?? "")?.[1]; return `${String(e?.message ?? e).split("\n")[0]}${at ? ` (${at})` : ""}`; };
let port = null;
const say = (m) => port.postMessage(m), fail = (e) => { console.error("theme:", e); say({ k: "failed", why: why(e) }); };

addEventListener("message", async (e) => {
  if (port || e.source !== parent || e.data?.k !== "init") return;
  port = e.ports[0];
  addEventListener("error", (ev) => fail(ev.error ?? ev.message)); addEventListener("unhandledrejection", (ev) => fail(ev.reason));
  try { await open(e.data); } catch (x) { fail(x); }
});
for (const t of ["dragover", "drop"]) addEventListener(t, (e) => e.preventDefault());

async function open({ options, manifest }) {
  const { default: make } = await import("/theme/index.js");
  const theme = makeTheme(make, manifest, createSdk({ texture: (path) => new THREE.TextureLoader().load(`/theme/${path}`) }));
  const office = createOffice(document.getElementById("office"), options, theme), fb = parseFloor(options.floor);
  let selected = null, gen = 0, told = "";
  const plans = new FloorPlans({ theme, office, minFloor: fb ? { w: fb.maxX - fb.minX, d: fb.maxZ - fb.minZ } : null, selection: () => selected });
  const tellPlan = () => { const plan = plans.digest(), now = JSON.stringify([gen, plan]); if (now !== told) { told = now; say({ k: "plan", gen, plan }); } };
  plans.onChange(tellPlan);
  const on = { office: { ...Object.fromEntries(["setView", "glideBy", "modEvent", "setSecretary", "setMods", "setUsage", "setRealWeather"].map((k) => [k, (...a) => office[k](...a)])), seek: (address, ring, size) => seekHead(office, address, ring, size) }, people: office.people, plans };
  // the pointer, as the page tells it (remote.js): this page never gets a real press
  const canvas = office.core.canvas; let cursor = "";
  const input = ({ k, type, ...e }) => canvas.dispatchEvent(new (type === "wheel" ? WheelEvent : PointerEvent)(type, { bubbles: type !== "pointerleave", cancelable: true, isPrimary: true, ...e }));
  port.onmessage = ({ data: m }) => {
    if (m.k === "input") return input(m);
    if (m.k === "ping") return say({ k: "pong", n: m.n });
    if (m.k !== "call") return;
    if (m.gen != null) gen = m.gen;
    if (m.fn === "select") selected = m.args[0];
    try { on[m.on][m.fn](...m.args); } catch (x) { fail(x); }
  };
  office.onAreaResult((r) => say({ k: "area", id: r.id, ...(r.error ? { error: why(r.error) } : { fits: r.fits }) }));
  for (const type of ["person", "buddies", "sign", "group", "thing"]) addEventListener(`${type}-click`, ({ detail: d }) => say({ k: "click", type, address: d.address, room: d.room, group: d.group, thing: d.thing, x: d.x, y: d.y }));
  say({ k: "ready", meta: { slotNames: theme.slotNames, weatherHint: theme.weatherHint } });
  const each = () => {
    requestAnimationFrame(each);
    const c = office.camera, p = office.people, recs = {}; c.updateMatrixWorld();
    if (canvas.style.cursor !== cursor) say({ k: "cursor", cursor: cursor = canvas.style.cursor });
    for (const [a, r] of p.records) if (!r.removed) recs[a] = { x: r.px, y: r.py, z: r.pz, zone: r.home?.zone ?? null };
    say({ k: "state", proj: Float32Array.from(c.projectionMatrix.elements), world: Float32Array.from(c.matrixWorld.elements), heads: p.heads(), secretary: p.secretaryHead(), recs });
  };
  each();
}
