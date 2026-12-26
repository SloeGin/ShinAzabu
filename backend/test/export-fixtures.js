// Regenerates app/test/fixtures/*.json (the renderer store tests) from the same data the diff tests use.
// Run: node test/export-fixtures.js
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { diff } from "../src/ws/diff.js";
import { roomsFromRaw as roomsFrom } from "./over-herdr.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = (n) => JSON.parse(fs.readFileSync(path.join(here, "fixtures", n), "utf8"));
const out = path.join(here, "..", "..", "app", "test", "fixtures");
fs.mkdirSync(out, { recursive: true });
const write = (n, v) => fs.writeFileSync(path.join(out, n), JSON.stringify(v, null, 2) + "\n");

const clone = (x) => JSON.parse(JSON.stringify(x));
const { secretary: _own, ...s } = roomsFrom({ docs: { "": fx("doc-local.json").value, vps: fx("doc-remote.json").value }, terminals: fx("core-snapshot.json"), machines: fx("machines.json").machines });
const world = { ...s, machines: fx("machines.json").machines, inbox: [], forwards: {}, docVersions: {} };
const empty = { rooms: [], people: [], shells: [], machines: [], inbox: [], forwards: {}, docVersions: {} };

const cases = [];
const add = (name, prev, next) => cases.push({ name, prev, next, ops: diff(prev, next) });
add("empty_to_world", empty, world);
const renamed = clone(world); if (renamed.rooms[0]) renamed.rooms[0].name = "房间 一";
add("rename_room_cjk", world, renamed);
const act = clone(world); if (act.people[0]) { act.people[0].state = "blocked"; act.people[0].activity = null; }
add("person_blocked", world, act);
const rem = clone(world); rem.people.shift(); rem.rooms.reverse();
add("remove_person_reorder_rooms", world, rem);
const fw = clone(world); fw.forwards = { "vps/sp1": { ok: true, mine: [], other: [], forwards: [] } }; fw.docVersions = { "": 4 };
add("forwards_and_versions", world, fw);
write("world.json", world);
write("patch_cases.json", cases);
console.log(`wrote ${cases.length} cases`);
