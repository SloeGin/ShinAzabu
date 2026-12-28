// Mystic Jungle: a forest clearing where the agents work on toadstools, with unicorns, animals and fairies around them.
import { arrange, SLOTS } from "./arrange.js";
import { makeLook } from "./look.js";
import { makeShell } from "./shell.js";
import { makeDesks } from "./desks.js";

export default function (sdk) {
  return {
    slotNames: { near: { zh: "仙女环", en: "Fairy ring" }, meeting: { zh: "独角兽的窝", en: "Unicorn's bed" } },
    weatherHint: { zh: "所在地的雨、雪和雾也会落在丛林里", en: "Rain, snow and fog where you are come to the jungle too" },
    slots: SLOTS, arrange, shellKey: (p) => `${p.floor.w}@${p.center.x},${p.center.z}`, look: makeLook(sdk), buildShell: makeShell(sdk), buildDesks: makeDesks(sdk),
  };
}
