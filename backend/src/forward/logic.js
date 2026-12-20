// port-forward: the parts that decide things, without Herdr (tested by logic.test.mjs with node --test).

// Run with sh on the remote machine. First line: $HOME. Then one line per listening TCP socket owned by
// this user (ss shows users:(...) only for our own processes): port, bound address, process, pid, its cwd.
// ss gives the thread name; Node 24 calls its main thread MainThread, so such a socket takes its executable's name.
export const REMOTE_SCAN = `echo "$HOME"
ss -ltnpH 2>/dev/null | while read -r _ _ _ l _ u; do
  case "$u" in *pid=*) ;; *) continue ;; esac
  p=\${u#*pid=}; p=\${p%%,*}; n=\${u#*'(("'}; n=\${n%%'"'*}
  case "$n" in MainThread) e=$(readlink "/proc/$p/exe" 2>/dev/null) && n=\${e##*/} ;; esac
  printf '%s\\t%s\\t%s\\t%s\\t%s\\n' "\${l##*:}" "\${l%:*}" "$n" "$p" "$(readlink /proc/$p/cwd 2>/dev/null)"
done`;

const IGNORED_PROCS = new Set(["claude", "sshd", "ssh"]);
const IGNORED_PORTS = new Set([22]);

export function parseScan(text) {
  const lines = String(text ?? "").split("\n");
  const home = (lines.shift() ?? "").trim();
  const seen = new Set(), ports = [];
  for (const line of lines) {
    const [p, addr, proc, pid, cwd] = line.split("\t");
    const port = Number(p);
    if (!Number.isInteger(port) || port <= 0 || addr == null || proc == null) continue;
    if (IGNORED_PORTS.has(port) || IGNORED_PROCS.has(proc) || seen.has(port)) continue;
    seen.add(port);
    ports.push({ port, addr, proc, pid: Number(pid) || null, cwd: (cwd ?? "").trim() });
  }
  ports.sort((a, b) => a.port - b.port);
  return { home, ports };
}

// Where ssh connects on the remote side: the address the socket is bound to; a wildcard bind takes IPv4
// loopback (0.0.0.0, *) or IPv6 loopback ([::]). IPv6 addresses keep their brackets for -L.
export function forwardHost(addr) {
  const a = String(addr ?? "").replace(/%[^\]]*/, "");
  if (!a || a === "0.0.0.0" || a === "*") return "127.0.0.1";
  if (a === "[::]" || a === "::") return "[::1]";
  if (a.includes(":") && !a.startsWith("[")) return `[${a}]`;
  return a;
}

// Ports whose process runs inside one of the space's folders are "mine"; home and / are too broad to count.
export function splitPorts(ports, dirs, home) {
  const roots = [...new Set((dirs ?? []).filter(Boolean).map((d) => d.replace(/\/+$/, "")))]
    .filter((d) => d && d !== home && d !== "/");
  const under = (cwd) => !!cwd && roots.some((d) => cwd === d || cwd.startsWith(d + "/"));
  const mine = [], other = [];
  for (const p of ports) (under(p.cwd) ? mine : other).push(p);
  return { mine, other };
}

export const localStart = (port) => (port < 1024 ? port + 8000 : port);

export function forwardsFrom(terminals) {
  const out = [];
  for (const t of terminals ?? []) {
    const l = t?.labels ?? {};
    if (!l["office.forward"] || String(t.address).includes("/")) continue;
    out.push({
      address: t.address, space: l["office.forward"], machine: l["office.forward.machine"] ?? null,
      port: Number(l["office.forward.port"]), local: Number(l["office.forward.local"]),
      boot: l["office.forward.boot"] ?? null, live: (t.state ?? "live") === "live",
    });
  }
  return out;
}

// Which live forwards to stop: started by an earlier Herdr run (crash), their space is gone (only trusted
// when that machine's layout is ready), or their remote port was missing from two scans in a row.
export function toKill({ forwards, spaceIds, readyMachines, boot, missing }) {
  const out = [];
  for (const f of forwards) {
    if (!f.live) continue;
    if (f.boot !== boot) out.push({ address: f.address, reason: "boot" });
    else if (!spaceIds.has(f.space) && readyMachines.has(f.machine)) out.push({ address: f.address, reason: "space" });
    else if ((missing?.[f.address] ?? 0) >= 2) out.push({ address: f.address, reason: "remote" });
  }
  return out;
}
