// @ts-check
// The first theme: the Azabu office on a high floor, with Tokyo outside.
import { arrange, SLOTS, GROUPS } from "./arrange.js";
import { look } from "./look.js";
import { buildFloor } from "./floor.js";
import { buildBalloons } from "./balloons.js";
import { buildZones } from "./zones.js";

/** On top of the shared views (scene/camera.js VIEWS), for screenshots. */
const views = Object.freeze({
  skyline: { az: 0, polar: 1.4, dist: 1 },        // a flat look over the city to the horizon (Tokyo Tower whole; screenshots)
  tower: { az: 0.88, polar: 1.5, dist: 3 },        // a flat look west, straight at Tokyo Tower (screenshots of the landmark)
});

export default Object.freeze({
  id: "azabu", name: { zh: "麻布办公室", en: "Azabu office" },
  slotNames: { near: { zh: "近处角落", en: "Near corner" }, meeting: { zh: "会议室", en: "Meeting room" } },
  weatherHint: { zh: "窗外的雨、雪、雾跟着所在地此刻的天气；天空和光照仍按本地时间", en: "Rain, snow and fog outside follow the weather where you are now; sky and light still follow local time" },
  slots: SLOTS, groups: GROUPS, arrange, look, views,
  shellKey: (p) => `${p.floor.w}x${p.floor.d}@${p.center.x},${p.center.z}`,
  buildShell: (ctx, p, { detail }) => buildFloor(ctx, { w: p.floor.w, d: p.floor.d, center: p.center, detail }),
  buildDesks: buildZones, buildBuddies: buildBalloons,
});
