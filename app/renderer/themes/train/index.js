// @ts-check
// The third theme: a slow train of the Taisho years on a calm sea. Look and rules: docs/development.md, Themes.
import { arrange, SLOTS, GROUPS, shellKey } from "./arrange.js";
import { look } from "./look.js";
import { buildShell } from "./shell.js";
import { buildDesks } from "./desks.js";
import { buildBuddies } from "./buddies.js";

/** @type {import("../../contracts/theme.d.ts").Theme} */
export default Object.freeze({
  id: "train", name: { zh: "海上列车", en: "Sea Train" }, slotNames: { near: { zh: "餐厅", en: "Dining corner" }, meeting: { zh: "行李架", en: "Luggage rack" } },
  weatherHint: { zh: "所在地下雨时，海面起涟漪；下雪时，雪落在水上就消失；起雾时，远处的鸟居只剩影子。车厢里不会淋到", en: "Rain where you are draws rings on the sea, snow vanishes on the water, and in fog the torii far away is only a shadow; none of it falls into the train" },
  slots: SLOTS, groups: GROUPS, arrange, look, shellKey, buildShell, buildDesks, buildBuddies,
});
