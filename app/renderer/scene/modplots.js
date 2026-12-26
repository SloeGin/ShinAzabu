// Mod areas on the office floors: which mod takes the near plot and the meeting room, its model (loaded once per mod
// version; every floor gets its own clone sharing geometry and materials, with its own animator), the entry object's
// pick and hover light, and the unread marker above it. The mods without an area share a marker above the reception computer:
// the icon and count of each that has something unread.
//
// The floor (floor.js setModSlot / modSlotGroup) owns the plot; this module owns the models. A floor rebuild drops its plot
// state: detach the old floor and attach the new one, and the areas are applied again.
//
// THREE (r128 global) is read lazily, like style.js, so this module imports under node --test.
import { loadArea, AreaAnimator, disposeArea } from "./modarea.js";
import { ctex, FONT_SANS } from "./style.js";
import { receptionMods, unreadOf, unreadText, modIconUrl } from "./modlist.js";

const R = () => globalThis.THREE;
export const AREAS = Object.freeze(["near", "meeting"]);
/** Unread marker: a paper-sticker bubble (white edge, ink outline, the inbox badge's teal) above the entry object. */
export const MARKER = Object.freeze({ px: [192, 128], h: 0.36, gap: 0.12, fill: "#5fd0b8", ink: "#2a2230" });
/** The one over the reception computer: larger and higher, clear of the brightly lit counter behind it. */
export const RECEPTION_MARKER = Object.freeze({ px: [640, 128], h: 0.52, gap: 0.34, max: 3 });
/** Hover light on the entry object's meshes: added to their emissive (screens: colour × 1.3). */
export const HOVER_LIFT = Object.freeze([0.2, 0.17, 0.12]);

const modelKey = (m) => `${m.id}@${m.version}:${m.manifestArea?.model}`;
/** A mod whose model should be loaded: enabled, given an area, has an area model, not invalid. */
export const wantsModel = (m) => !!m && m.enabled === true && AREAS.includes(m.area) && m.status !== "invalid" && typeof m.manifestArea?.model === "string";
export const modelUrl = (m) => `shinazabu-mod://${m.id}/${m.manifestArea.model}`;
/** The nearest of several { thing, distance } hits (nulls skipped), or null. */
export function nearestThing(...hits) {
  let best = null;
  for (const h of hits) if (h && (!best || h.distance < best.distance)) best = h;
  return best;
}

const DIGIT = 30, ICON = 52, ICON_GAP = 8, PART_GAP = 22;
const partWidth = (p) => (p.mod ? ICON + ICON_GAP : 0) + DIGIT * p.text.length;
/** An image for a canvas texture (CORS: a tainted canvas is no texture), or null. */
export const loadImage = (url) => new Promise((done) => {
  if (typeof globalThis.Image !== "function") { done(null); return; }
  const img = new globalThis.Image();
  img.crossOrigin = "anonymous";
  img.onload = () => done(img); img.onerror = () => done(null);
  img.src = url;
});

/** Draw the marker bubble into its canvas: parts [{ text, mod?: its name, icon?: image | null }] in a row. */
function drawMarker(g, w, h, parts) {
  if (!g.beginPath) return;
  g.clearRect?.(0, 0, w, h);
  const round = (x, y, bw, bh, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + bw, y, x + bw, y + bh, r); g.arcTo(x + bw, y + bh, x, y + bh, r); g.arcTo(x, y + bh, x, y, r); g.arcTo(x, y, x + bw, y, r); g.closePath(); };
  const inner = parts.reduce((n, p) => n + partWidth(p), 0) + PART_GAP * (parts.length - 1);
  const bw = 64 + inner, bx = (w - bw) / 2, by = 14, bh = 78, cx = w / 2;
  const tail = () => { g.beginPath(); g.moveTo(cx - 14, by + bh - 2); g.lineTo(cx, by + bh + 26); g.lineTo(cx + 14, by + bh - 2); };
  for (const [lw, col] of [[14, "#ffffff"], [5, MARKER.ink]]) {
    g.lineJoin = "round"; g.lineWidth = lw; g.strokeStyle = col;
    round(bx, by, bw, bh, 36); g.stroke(); tail(); g.stroke();
  }
  g.fillStyle = MARKER.fill; round(bx, by, bw, bh, 36); g.fill(); tail(); g.closePath(); g.fill();
  g.fillStyle = MARKER.ink; g.textAlign = "center"; g.textBaseline = "middle";
  const cy = by + bh / 2;
  let x = cx - inner / 2;
  for (const p of parts) {
    if (p.mod) {
      if (p.icon) {
        const iw = p.icon.naturalWidth || 1, ih = p.icon.naturalHeight || 1, k = ICON / Math.max(iw, ih);
        g.drawImage(p.icon, x + (ICON - iw * k) / 2, cy - (ih * k) / 2, iw * k, ih * k);
      } else {
        round(x + 3, cy - ICON / 2 + 3, ICON - 6, ICON - 6, 12); g.fill();
        g.fillStyle = MARKER.fill; g.font = `900 32px ${FONT_SANS}`;
        g.fillText([...p.mod][0].toUpperCase(), x + ICON / 2, cy + 2);
        g.fillStyle = MARKER.ink;
      }
      x += ICON + ICON_GAP;
    }
    g.font = `900 56px ${FONT_SANS}`;
    g.fillText(p.text, x + (DIGIT * p.text.length) / 2, cy + 3);
    x += DIGIT * p.text.length + PART_GAP;
  }
}

/**
 * createModPlots({ load?, loadIcon?, onResult? }) → { attach(floor), detach(floor), setMods(mods), modEvent(id, event), update(dt),
 *   pick(raycaster) → { thing: "mod:<id>", distance } | null, hover(thing | null), marker(floor, which), placement(floor, which),
 *   settled() → Promise, dispose() }
 *   loadIcon(url) → Promise of an image | null, asked once per mod version. load(url, area, { modPalette }) → { root, animator, fits } | { error } (modarea.js loadArea); onResult({ id, fits } | { id, error }) once per load.
 */
export function createModPlots({ load = loadArea, loadIcon = loadImage, onResult = null, modPalette = undefined } = {}) {
  const models = new Map();     // id → { key, area, status: "loading" | "ready" | "error", root, clips, fits, hoverMats }
  const floors = new Map();     // floor → { near, meeting: placement | null, taken: { near, meeting }, glass: { near, meeting }, reception: marker | null }
  const icons = new Map();      // id@version:icon → an image, or null (still loading, or none)
  const pending = new Set();
  let mods = [], hovered = null, disposed = false;

  const placements = function* () { for (const s of floors.values()) for (const w of AREAS) if (s[w]) yield s[w]; };

  // ---- models
  function ensureModel(m) {
    const key = modelKey(m);
    let rec = models.get(m.id);
    if (rec?.key === key) return rec;
    if (rec) unloadModel(m.id);
    rec = { key, area: m.manifestArea, status: "loading", root: null, clips: [], fits: [], hoverMats: new Map() };
    models.set(m.id, rec);
    const p = Promise.resolve()
      .then(() => load(modelUrl(m), m.manifestArea, { modPalette }))
      .catch((e) => ({ error: String(e?.message ?? e) }))
      .then((res) => {
        pending.delete(p);
        if (models.get(m.id) !== rec) { if (res?.root) { res.animator?.dispose?.(); disposeArea(res.root); } return; }   // unloaded meanwhile
        if (!res?.root) {
          rec.status = "error";
          onResult?.({ id: m.id, error: res?.error ?? "model did not load" });
        } else {
          rec.status = "ready"; rec.root = res.root; rec.clips = res.animator?.clips ?? [];
          res.animator?.dispose?.();                              // the template is never shown: every floor gets a clone
          rec.fits = [...(res.fits ?? [])];
          onResult?.({ id: m.id, fits: [...rec.fits] });
        }
        refresh();
      });
    pending.add(p);
    return rec;
  }
  function unloadModel(id) {
    const rec = models.get(id);
    if (!rec) return;
    for (const s of floors.values()) for (const w of AREAS) if (s[w]?.rec === rec) { drop(s[w]); s[w] = null; }
    models.delete(id);
    if (rec.root) disposeArea(rec.root);
    for (const hm of rec.hoverMats.values()) hm.dispose();
    rec.hoverMats.clear();
  }

  // ---- placements (one per floor and area)
  function desired(which) {
    const m = mods.find((x) => x.area === which && wantsModel(x));
    const rec = m ? models.get(m.id) : null;
    if (!rec || rec.status !== "ready" || rec.key !== modelKey(m) || !rec.fits.includes(which)) return null;
    return { m, rec };
  }
  function place(group, { m, rec }) {
    const clone = rec.root.clone(true);                         // meshes share geometry and materials with the template
    group.add(clone);
    const animator = new AreaAnimator(clone, rec.clips, rec.area);
    const entry = (rec.area.entry && clone.getObjectByName(rec.area.entry)) || clone;
    const meshesOf = (o) => { const out = []; o.traverse((x) => { if (x.isMesh && !x.userData.outline && !Array.isArray(x.material)) out.push(x); }); return out; };
    let meshes = meshesOf(entry);
    if (!meshes.length) meshes = meshesOf(clone);              // an entry node without geometry: the whole model is the entry
    const p = { id: m.id, key: rec.key, rec, group, clone, animator, entry, meshes, marker: null, state: "idle", unread: -1, lit: false };   // unread -1: the first sync always applies the binding (authored visibility is not trusted)
    if (hovered === `mod:${m.id}`) light(p, true);
    return p;
  }
  function drop(p) {
    light(p, false);
    p.animator.dispose();
    p.clone.parent?.remove(p.clone);
    p.marker = dropMarker(p.marker);
  }
  function sync(p, m) {
    const st = m.status === "running" ? (typeof m.state === "string" && m.state ? m.state : "idle") : "idle";
    if (st !== p.state) { p.state = st; p.animator.setState(st); }
    const n = Math.max(0, Math.floor(Number(m.unread) || 0));
    if (n !== p.unread) { p.unread = n; p.animator.setCount("unread", n); p.marker = setMarker(p.marker, n > 0 ? [{ text: unreadText(n) }] : [], "mod-unread", p.clone, p.meshes); }
  }
  function applyFloor(floor, s) {
    const computer = floor.modEntry;
    if (floor.showMods) tell(floor, s);
    else if (computer) s.reception = setMarker(s.reception, receptionParts(), "reception-unread", computer.parent, [computer], RECEPTION_MARKER);
    for (const which of AREAS) {
      const want = desired(which);
      let cur = s[which];
      if (cur && (!want || cur.rec !== want.rec)) { drop(cur); s[which] = cur = null; }
      if (!want) {
        if (s.taken[which]) { floor.setModSlot(which, null); s.taken[which] = false; s.glass[which] = null; }
        continue;
      }
      const glass = want.m.glass !== false;
      if (!s.taken[which] || s.glass[which] !== glass) { floor.setModSlot(which, { glass }); s.taken[which] = true; s.glass[which] = glass; }
      const group = floor.modSlotGroup(which);
      if (!group) continue;                                     // a disposed floor
      if (cur && cur.group !== group) { drop(cur); s[which] = cur = null; }
      if (!cur) cur = s[which] = place(group, want);
      sync(cur, want.m);
    }
  }
  function refresh() {
    if (disposed) return;
    for (const [floor, s] of floors) applyFloor(floor, s);
  }

  /** A shell that shows the mods itself: the ones without an area, when anything it would draw has changed. */
  function tell(floor, s) {
    const list = receptionMods(mods).map((m) => ({ id: m.id, name: String(m.name || m.id), icon: iconOf(m), unread: unreadOf(m) }));
    const shown = JSON.stringify(list.map((m) => ({ ...m, icon: m.icon ? modIconUrl(mods.find((x) => x.id === m.id)) : null })));
    if (shown !== s.shown) { s.shown = shown; floor.showMods(list); }
  }

  // ---- unread marker
  /** The reception marker's parts: the mods with something unread, most first; past RECEPTION_MARKER.max only "…". */
  function receptionParts() {
    const some = receptionMods(mods).filter((m) => unreadOf(m) > 0);
    const parts = some.slice(0, RECEPTION_MARKER.max).map((m) => ({ id: m.id, mod: String(m.name || m.id), icon: iconOf(m), text: unreadText(unreadOf(m)) }));
    if (some.length > parts.length) parts.push({ text: "…" });
    return parts;
  }
  function iconOf(m) {
    const url = modIconUrl(m), key = `${m.id}@${m.version}:${m.icon}`;
    if (!url) return null;
    if (!icons.has(key)) {
      icons.set(key, null);
      const p = Promise.resolve().then(() => loadIcon(url)).catch(() => null).then((img) => {
        pending.delete(p);
        if (img) { icons.set(key, img); refresh(); }
      });
      pending.add(p);
    }
    return icons.get(key);
  }
  /** The marker (null: none yet, made when first needed) showing parts (drawMarker), hidden without any: in `parent`, above the meshes. → the marker */
  function setMarker(marker, parts, name, parent, meshes, { px: [w, h], h: high, gap } = MARKER) {
    if (!parts.length) { if (marker) marker.sprite.visible = false; return marker; }
    const T = R(), text = parts.map((p) => (p.id ? `${p.id} ${p.text}` : p.text)).join(" · ");
    const drawn = JSON.stringify(parts.map((p) => [p.mod, p.text, !!p.icon]));
    if (!marker) {
      const tex = ctex(w, h, (g) => drawMarker(g, w, h, parts));
      const sprite = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
      sprite.scale.set(high * (w / h), high, 1);
      sprite.renderOrder = 4; sprite.name = name;
      marker = { sprite, tex, text, drawn };
      parent.add(sprite);
      // above the entry object's bounding box (parent space: world-aligned, so only a translation)
      parent.updateWorldMatrix(true, true);
      const box = new T.Box3();
      for (const mesh of meshes) box.expandByObject(mesh);
      if (box.isEmpty()) box.setFromObject(parent);
      const c = box.getCenter(new T.Vector3()); c.y = box.max.y + gap + high / 2;
      sprite.position.copy(parent.worldToLocal(c));
    } else if (marker.drawn !== drawn) {
      drawMarker(marker.tex.image.getContext("2d"), w, h, parts);
      marker.tex.needsUpdate = true;
      marker.text = text; marker.drawn = drawn;
    }
    marker.sprite.visible = true;
    return marker;
  }
  function dropMarker(marker) {
    if (!marker) return null;
    marker.sprite.parent?.remove(marker.sprite);
    marker.sprite.material.dispose(); marker.tex.dispose();
    return null;
  }

  // ---- hover light (per mesh: the shared toon material is swapped for a lit copy, cached per model)
  function litMaterial(rec, m) {
    let hm = rec.hoverMats.get(m);
    if (!hm) {
      const T = R();
      hm = m.clone();
      if (hm.emissive) hm.emissive.add(new T.Color(...HOVER_LIFT)); else if (hm.color) hm.color.multiplyScalar(1.3);
      rec.hoverMats.set(m, hm);
    }
    return hm;
  }
  function light(p, on) {
    if (p.lit === on) return;
    p.lit = on;
    for (const mesh of p.meshes) {
      if (on) { mesh.userData.unlit = mesh.material; mesh.material = litMaterial(p.rec, mesh.material); }
      else if (mesh.userData.unlit) { mesh.material = mesh.userData.unlit; delete mesh.userData.unlit; }
    }
  }

  return {
    /** Show the areas on a floor (a freshly built one: its plots hold their default content). */
    attach(floor) {
      if (!floor || floors.has(floor)) return;
      const s = { near: null, meeting: null, taken: { near: false, meeting: false }, glass: { near: null, meeting: null }, reception: null, shown: null };
      floors.set(floor, s);
      applyFloor(floor, s);
    },
    /** Forget a floor (before it is disposed): its clones are removed; its plots are left as they are. */
    detach(floor) {
      const s = floors.get(floor);
      if (!s) return;
      for (const w of AREAS) if (s[w]) { drop(s[w]); s[w] = null; }
      s.reception = dropMarker(s.reception);
      floors.delete(floor);
    },
    /** World `mods`: loads what is newly wanted, places or clears each area on every floor, frees what is no longer used. */
    setMods(list) {
      if (disposed) return;
      mods = Array.isArray(list) ? list : [];
      for (const m of mods) if (wantsModel(m)) ensureModel(m);
      refresh();
      for (const id of [...models.keys()]) if (!mods.some((m) => m.id === id && wantsModel(m))) unloadModel(id);
    },
    /** A mod's one-shot event (broadcast mod_event): its animation trigger on every floor. */
    modEvent(id, event, count) { for (const p of placements()) if (p.id === id) p.animator.trigger(event, count); },
    update(dt) { for (const p of placements()) p.animator.update(dt); },
    /** The mod entry object the ray hits first: { thing: "mod:<id>", distance } or null. */
    pick(raycaster) {
      let best = null;
      for (const p of placements()) {
        if (!p.meshes.length) continue;
        const hit = raycaster.intersectObjects(p.meshes, false)[0];
        if (hit && (!best || hit.distance < best.distance)) best = { thing: `mod:${p.id}`, distance: hit.distance };
      }
      return best;
    },
    /** Light the hovered mod's entry object ("mod:<id>"); anything else (null, "reception") lights none. */
    hover(thing) {
      if (thing === hovered) return;
      hovered = thing ?? null;
      for (const p of placements()) light(p, hovered === `mod:${p.id}`);
    },
    marker(floor, which) { const m = floors.get(floor)?.[which]?.marker; return m ? { visible: m.sprite.visible, text: m.text } : null; },
    receptionMarker(floor) { const m = floors.get(floor)?.reception; return m ? { visible: m.sprite.visible, text: m.text } : null; },
    placement(floor, which) { return floors.get(floor)?.[which] ?? null; },
    /** Resolves when every model load started so far has finished (tests, shots). */
    async settled() { while (pending.size) await Promise.all([...pending]); },
    dispose() {
      if (disposed) return;
      for (const floor of [...floors.keys()]) this.detach(floor);
      for (const id of [...models.keys()]) unloadModel(id);
      disposed = true;
    },
  };
}
