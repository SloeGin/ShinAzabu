// Test mod: writes one 300 KiB line, then a normal message, then waits to be stopped.
const { office } = await import(process.env.SHINAZABU_SDK);

process.stdout.write(JSON.stringify({ t: "log", text: "x".repeat(300 * 1024) }) + "\n");
office.panel.post({ after: true });
setInterval(() => {}, 1 << 30);
