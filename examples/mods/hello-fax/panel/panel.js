// Hello Fax panel. It runs in a sandboxed frame with no network: everything comes from the mod's process.
//   to the office:   parent.postMessage({ type: "shinazabu", msg }, "*")    msg: { type: "ready" } | { type: "readAll" }
//   from the office: { type: "shinazabu", msg }                              msg: { type: "messages", entries }
//                    { type: "shinazabu-open", entryId, lang, theme }         on load, and when an inbox entry is picked
"use strict";

const TEXT = {
  en: { title: "Faxes", readAll: "Mark all read", empty: "No faxes. A new one arrives every few minutes." },
  zh: { title: "传真", readAll: "全部已读", empty: "没有传真。每隔几分钟会来一份新的。" },
};
const $ = (id) => document.getElementById(id);
let entries = [];
let picked = null;
let lang = "en";

const send = (msg) => parent.postMessage({ type: "shinazabu", msg }, "*");
const time = (at) => new Date(at).toLocaleTimeString(lang === "zh" ? "zh-CN" : "en", { hour: "2-digit", minute: "2-digit" });

function render() {
  const text = TEXT[lang] ?? TEXT.en;
  document.documentElement.lang = lang;
  $("title").textContent = text.title;
  $("readAll").textContent = text.readAll;
  $("readAll").disabled = entries.length === 0;
  $("empty").textContent = text.empty;
  $("empty").hidden = entries.length > 0;
  $("list").replaceChildren(...entries.map((e) => {
    const li = document.createElement("li");
    if (e.id === picked) li.className = "picked";
    const head = document.createElement("div");
    head.className = "head";
    const title = document.createElement("span");
    title.textContent = e.title;
    const at = document.createElement("span");
    at.className = "at";
    at.textContent = time(e.at);
    head.append(title, at);
    const line = document.createElement("div");
    line.className = "line";
    line.textContent = e.line;
    li.append(head, line);
    return li;
  }));
  document.querySelector(".picked")?.scrollIntoView({ block: "nearest" });
}

addEventListener("message", (e) => {
  const d = e.data;
  if (e.source !== parent || !d || typeof d !== "object") return;
  if (d.type === "shinazabu-open") {
    lang = String(d.lang ?? "").startsWith("zh") ? "zh" : "en";
    document.documentElement.classList.toggle("dark", d.theme === "dark");
    picked = d.entryId ?? null;
    render();
    send({ type: "ready" });   // the list comes back as a "messages" message
  } else if (d.type === "shinazabu" && d.msg?.type === "messages" && Array.isArray(d.msg.entries)) {
    entries = d.msg.entries;
    render();
  }
});

$("readAll").addEventListener("click", () => send({ type: "readAll" }));
render();
