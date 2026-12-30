// @ts-check
// The themes by id. Only this file reaches into themes/: everything else gets its theme passed in.
import azabu from "./azabu/index.js";
import ship from "./ship/index.js";
import train from "./train/index.js";

export const DEFAULT_THEME = "azabu";
export const THEMES = Object.freeze({ azabu, ship, train });
