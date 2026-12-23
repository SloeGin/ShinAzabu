// Hello Fax: the sample mod. Every few minutes a fax arrives: an inbox entry, a sheet on the area's tray and the
// newMessage animation. Its panel lists the faxes; "Mark all read" clears them.
//
// The office starts this file with Node and passes the helper's path in SHINAZABU_SDK. Everything is kept in
// memory: a restart begins again with the welcome fax. stdout belongs to the office (use office.log or console.error).

import { pathToFileURL } from "node:url";

const { office } = await import(pathToFileURL(process.env.SHINAZABU_SDK).href);

const LINES = [
  ["Lunch menu", "Today: noodles, dumplings and a very large salad."],
  ["Meeting moved", "The 3 pm sync is now at 3:30 pm, same room."],
  ["Parcel at reception", "A box with your name on it is waiting downstairs."],
  ["Coffee machine", "Fixed. Please be gentle with the steam wand."],
  ["Fire drill", "Friday at 11 am. Take the stairs, not the lift."],
];
const MAX = 50;
let faxes = [];   // newest first: { id, title, line, at }
let seq = 0;

/** Tells the office (inbox, unread count, area state) and an open panel about the current list. */
function publish() {
  office.inbox.set(faxes);
  office.unread(faxes.length);
  office.panel.post({ type: "messages", entries: faxes });
}

function receive(title, line) {
  const wasIdle = faxes.length === 0;
  faxes = [{ id: `fax-${Date.now()}-${++seq}`, title, line, at: Date.now() }, ...faxes].slice(0, MAX);
  publish();
  // the unread state plays "print" as it starts; after that every new fax plays it as an event
  if (wasIdle) office.state("unread"); else office.trigger("newMessage");
}

function readAll() {
  faxes = [];
  publish();
  office.state("idle");
}

/** The next fax in 3 to 6 minutes. */
function schedule() {
  setTimeout(() => {
    const [title, line] = LINES[seq % LINES.length];
    receive(title, line);
    schedule();
  }, (3 + Math.random() * 3) * 60_000);
}

office.on("panel.message", (msg) => {
  if (msg?.type === "ready") office.panel.post({ type: "messages", entries: faxes });
  else if (msg?.type === "readAll") readAll();
});

receive("Welcome to Hello Fax", "A new fax arrives every few minutes. Open the fax to read them.");
schedule();
