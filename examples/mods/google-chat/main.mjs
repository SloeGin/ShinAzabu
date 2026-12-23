// The Google Chat mod's process: wires the office's SDK, the data folder, fetch and the clock into the logic in
// lib/process.mjs (which is tested without the SDK).

import { pathToFileURL } from "node:url";
import * as auth from "./lib/auth.mjs";
import { ChatApi } from "./lib/api.mjs";
import { Sync } from "./lib/sync.mjs";
import { createChatMod } from "./lib/process.mjs";

const { office } = await import(pathToFileURL(process.env.SHINAZABU_SDK).href);

await createChatMod({
  office,
  dataDir: process.env.SHINAZABU_MOD_DATA,
  auth,
  ChatApi,
  Sync,
  fetch: globalThis.fetch,
}).start();
