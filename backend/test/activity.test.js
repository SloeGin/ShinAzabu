import { test } from "node:test";
import assert from "node:assert/strict";
import { currentActivity, currentModel } from "../src/screen/activity.js";

test("screen with a tool bullet: returns the newest bullet line", () => {
  const s = "❯ fix the bug\n● Read(src/a.js)\n● Update(src/a.js)\n✻ Working…\n\n────────────────────────────────\n❯ \n────────────────────────────────\n";
  assert.equal(currentActivity(s), "Update(src/a.js)");
});
test("fresh prompt only: returns the prompt", () => {
  assert.equal(currentActivity("❯ write a test\n"), "write a test");
});
test("plain shell: null", () => {
  assert.equal(currentActivity("$ ls\nfoo bar\n$ "), null);
});

test("Codex reads the newest wrapped update and running tool above the spinner", () => {
  const screen = [
    "› 三个小修改", "• 我先检查快捷键。", "    ▸ 6 tool calls · Ran ls -la assets",
    "• 找到了大堂标牌的金色 S 矢量源文件。我会直接复用这个图形和深青色底，导出各",
    "  平台图标。欢迎语第二行沿用原来的东京地址，切回聊天时也会恢复原来的光标位",
    "  置或选区。", "    ▸ 6 tool calls · Running npm --prefix app test", "",
    "• Working (1m 32s • esc to interrupt) · 1 background terminal running · /ps",
    "  ⚠ 5h limit: 29% left · /status", "› Ask Codex to do anything",
    "  GPT-6.3-Astra medium · ~/Workspace/herdr-office · 修复升级状态与截图误读", "← for agents · ? for shortcuts",
  ].join("\n");
  assert.equal(currentActivity(screen, "codex"),
    "找到了大堂标牌的金色 S 矢量源文件。我会直接复用这个图形和深青色底，导出各平台图标。欢迎语第二行沿用原来的东京地址，切回聊天时也会恢复原来的光标位置或选区。\nRunning npm --prefix app test");
});

test("Codex ignores prior turns, drafts, completed commands and the working indicator", () => {
  const start = "• previous answer\n› new question\n";
  const end = "\n• Working (12s • esc to interrupt)\n› private draft\n• also a draft";
  assert.equal(currentActivity(start + end, "codex"), null);
  assert.equal(currentActivity(start + "  ▸ 1 tool call · Running npm test" + end, "codex"), "Running npm test");
  assert.equal(currentActivity(start + "• Checking the\n  build now.\n  ▸ 2 tool calls · Ran ls" + end, "codex"), "Checking the build now.");
  assert.equal(currentActivity("• Latest progress\n› Ask Codex to do anything\nGPT-6", "codex"), "Latest progress");
});

test("currentModel: Claude Code's /model line, not other \"Switched to\" output", () => {
  assert.equal(currentModel("  ⎿  Set model to Opus 5.6 (default)", "claude-code").model, "Opus 5.6");
  assert.equal(currentModel("  ⎿  Set model to Fable 5.2", "claude-code").model, "Fable 5.2");
  assert.equal(currentModel("  ⎿  Switched to branch 'main'", "claude-code"), null);
});
