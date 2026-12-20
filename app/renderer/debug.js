// Debug list: machines -> rooms -> people, inbox count, connection status. textContent only (agent text is untrusted).
import { t } from "./i18n.js";
const mk = (cls, text, tag = "div") => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

export function renderDebug(root, s, status) {
  const rooms = s.rooms ?? [], people = s.people ?? [], machines = s.machines ?? [], inbox = s.inbox ?? [];
  const frag = document.createDocumentFragment();
  const head = mk("head");
  head.append(mk(null, "Shin Azabu debug", "b"),
    ` — backend: ${status}  rooms: ${rooms.length}  people: ${people.length}  inbox: `, mk(null, String(inbox.length), "b"));
  frag.append(head);
  const names = [null, ...machines.map((m) => m.name)];
  for (const r of rooms) if (!names.includes(r.machine ?? null)) names.push(r.machine ?? null);
  for (const mn of names) {
    const mrooms = rooms.filter((r) => (r.machine ?? null) === mn);
    if (!mrooms.length && mn === null) continue;
    const m = machines.find((x) => x.name === mn);
    frag.append(mk("machine", `${mn === null ? t("本机") : mn} ${m?.state ?? ""}`));
    for (const r of mrooms) {
      const online = r.online !== false;
      const name = r.name || String(r.folder ?? "").split("/").filter(Boolean).pop() || r.id;
      const row = mk("room" + (online ? "" : " off"), `${online ? "●" : "○"} ${name}`);
      row.append(mk("folder", r.folder ?? "", "span"));
      frag.append(row);
      for (const p of people.filter((x) => x.room === r.id)) {
        const line = mk("person", null);
        line.append(mk(`s-${p.state}`, `◆ ${p.name ?? p.address}  ${p.state}`, "span"));
        if (p.activity) line.append(mk("act", `  — ${p.activity}`, "span"));
        frag.append(line);
      }
    }
  }
  root.replaceChildren(frag);
}
