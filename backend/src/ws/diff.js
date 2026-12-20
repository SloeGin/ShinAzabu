// Pure state diff. Collections of items keyed by id/address are patched per item (path [coll, key],
// value null deletes); everything else by key path. If ordering of a collection changes, or a null
// appears inside a plain object (null means delete), the whole top-level key is replaced instead.

const KEYED = { rooms: "id", people: "address", shells: "address", machines: "name", inbox: "address" };

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const hasNull = (v) => v === null || (isObj(v) && Object.values(v).some(hasNull));

function diffObject(path, a, b, ops) {
  // returns false when a whole-key replacement is needed
  for (const k of Object.keys(a)) if (!(k in b)) ops.push({ path: [...path, k], value: null });
  for (const k of Object.keys(b)) {
    const av = a[k], bv = b[k];
    if (same(av, bv) && k in a) continue;
    if (bv === null) return false;
    if (isObj(av) && isObj(bv)) { if (!diffObject([...path, k], av, bv, ops)) return false; }
    else ops.push({ path: [...path, k], value: bv });
  }
  return true;
}

export function diff(prev, next) {
  prev = prev ?? {}; next = next ?? {};
  const ops = [];
  for (const k of Object.keys(prev)) if (!(k in next)) ops.push({ path: [k], value: null });
  for (const k of Object.keys(next)) {
    const a = prev[k], b = next[k];
    if (k in prev && same(a, b)) continue;
    const key = KEYED[k];
    if (key && Array.isArray(a) && Array.isArray(b)) {
      const ids = (l) => l.map((x) => x?.[key]);
      const bi = new Set(ids(b));
      const kept = ids(a).filter((i) => bi.has(i));
      const bOrderKept = ids(b).filter((i) => new Set(ids(a)).has(i));
      const dup = new Set(ids(b)).size !== b.length || new Set(ids(a)).size !== a.length || ids(b).some((i) => typeof i !== "string");
      // new items must come after kept ones in `b` for item-level appends to reproduce the order
      const appendOnly = ids(b).slice(0, kept.length).join("\u0000") === kept.join("\u0000") && kept.join("\u0000") === bOrderKept.join("\u0000");
      if (dup || !appendOnly) { ops.push({ path: [k], value: b }); continue; }
      const am = new Map(a.map((x) => [x[key], x]));
      for (const x of a) if (!bi.has(x[key])) ops.push({ path: [k, x[key]], value: null });
      for (const x of b) if (!am.has(x[key]) || !same(am.get(x[key]), x)) ops.push({ path: [k, x[key]], value: x });
    } else if (isObj(a) && isObj(b)) {
      const sub = [];
      if (diffObject([k], a, b, sub)) ops.push(...sub); else ops.push({ path: [k], value: b });
    } else ops.push({ path: [k], value: b });
  }
  return ops;
}

/** Apply ops to `state` (mutates and returns it). The client-side applier mirrors this. */
export function applyPatch(state, ops) {
  for (const { path, value } of ops) {
    const [top, ...rest] = path;
    if (rest.length === 0) { if (value === null) delete state[top]; else state[top] = value; continue; }
    const key = KEYED[top];
    if (key && Array.isArray(state[top]) && rest.length === 1) {
      const list = state[top];
      const i = list.findIndex((x) => x?.[key] === rest[0]);
      if (value === null) { if (i >= 0) list.splice(i, 1); }
      else if (i >= 0) list[i] = value; else list.push(value);
      continue;
    }
    let cur = state[top] ??= {};
    for (const p of rest.slice(0, -1)) cur = cur[p] ??= {};
    const last = rest[rest.length - 1];
    if (value === null) delete cur[last]; else cur[last] = value;
  }
  return state;
}
