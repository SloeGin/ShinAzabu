// @ts-check
// Run a program on this computer: no shell, a limit in time, and with it everything the program started.
import { spawn } from "node:child_process";

/**
 * @param {string[]} argv
 * @param {{ timeoutS?: number, env?: NodeJS.ProcessEnv, maxBytes?: number, input?: string }} [opts] input: what it reads on stdin
 * @returns {Promise<{ code: number | null, stdout: string }>} code null: it did not start, or was ended for taking too long
 */
export function run(argv, { timeoutS = 30, env = process.env, maxBytes = 16 * 1024 * 1024, input } = {}) {
  return new Promise((resolve) => {
    const child = spawn(argv[0], argv.slice(1), { env, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "ignore"], detached: true });
    if (input !== undefined && child.stdin) { child.stdin.on("error", () => {}); child.stdin.end(input); }
    /** @type {Buffer[]} */ const got = []; let size = 0, over = false;
    const end = () => { over = true; try { if (child.pid) process.kill(-child.pid, "SIGKILL"); } catch { /* gone */ } };
    const timer = setTimeout(end, timeoutS * 1000);
    child.stdout?.on("data", (d) => { size += d.length; if (size > maxBytes) end(); else got.push(d); });
    child.on("error", () => { clearTimeout(timer); resolve({ code: null, stdout: "" }); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code: over ? null : code, stdout: Buffer.concat(got).toString("utf8") }); });
  });
}
