import { test } from "node:test";
import assert from "node:assert/strict";
import { shellQuote } from "../src/platform/shell.js";

test("shellQuote", () => {
  assert.equal(shellQuote("abc"), "abc");
  assert.equal(shellQuote("vps/t7"), "'vps/t7'");
  assert.equal(shellQuote("it's"), `'it'\\''s'`);
  assert.equal(shellQuote(""), "''");
});
