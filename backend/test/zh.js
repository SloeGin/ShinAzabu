// Import first in a test file that asserts Chinese messages: the backend speaks Chinese when config.language is "zh".
import { setLangSource } from "../src/i18n.js";
setLangSource(() => "zh");
