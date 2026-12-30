// What a theme is: the office's floor plan as data, and everything that is drawn. Shared code (seating, walking, people,
// camera, mods) reads only what is declared here; a theme's own data travels in the `own` fields, which nobody else reads.
//
// Positions are world [x, z] in metres. Facing is a yaw: φ looks along (sin φ, cos φ), 0 = +z.
// A paper person is always an agent or the secretary: a theme draws nothing else shaped like a person.

export type XZ = [number, number];
export interface Rect { name?: string; x0: number; x1: number; z0: number; z1: number }
/** `near` takes models up to 1.2 m high, `meeting` up to 2.6 m; both hold a box 3.8 wide and 3.0 deep, seen from
 * its front: 3.8 (x) × 3.0 (z) for a facing of 0 or π, 3.0 × 3.8 for ±π/2. */
export type ModSlotName = "near" | "meeting";

/** A text of the theme's own, in the languages of the office. */
export interface Text { zh: string; en: string }

export interface Theme {
  id: string;
  /** In Settings. */
  name: Text;
  /** What Settings calls the two mod places. */
  slotNames: Record<ModSlotName, Text>;
  /** The line under "Follow the real weather" in Settings: what rain, snow and fog look like here. */
  weatherHint: Text;
  slots: SlotRules;
  /**
   * Places for groups: a table, a compartment, a carriage, whatever suits the theme. most: how many places there can be; seats: the
   * most seats one can have. Without it groups have no place, and somebody busy in one has its mark over the head.
   */
  groups?: { most: number; seats: number };
  /** Where everything stands. Pure: no THREE, no DOM, no clock; the same input gives the same result. */
  arrange(spaces: SpaceNeed[], prev: Plan | null, opts: ArrangeOpts): Arrangement;
  /** The shell is rebuilt when this changes. */
  shellKey(plan: Plan): string;
  look: Look;
  /** Named camera views of this theme, on top of the shared ones. */
  views?: Record<string, CameraView>;
  /** Floor, furniture and the view outside. Reads the plan's floor, places and `own`, never its spaces or seats. */
  buildShell(ctx: SceneCtx, plan: Plan, opts: BuildOpts): Shell;
  buildDesks(ctx: SceneCtx, plan: Plan, opts: BuildOpts): Desks;
  /** The helpers people have at work: balloons, drones, whatever suits the theme. Without it a number stands beside the person. */
  buildBuddies?(ctx: SceneCtx): Buddies;
}

/** One person with buddies. working and failed: how many, 0 … 999, not both 0; which ones is not known. */
export interface BuddyPlace { address: string; working: number; failed: number; chair: XZ; /** Where they stand to wave or cheer: keep it free. */ stand: XZ; facing: number; seatY: number }
export interface Buddies {
  /** Everybody at a desk who has some, on every change; a person who is not in the list has none any more. */
  set(list: BuddyPlace[]): void;
  /** head: where the top of a person's head is now, null while they are not drawn; they may be on their way. */
  update(dt: number, t: number, head: (address: string) => { x: number; y: number; z: number } | null): void;
  /** Whose buddy a ray (THREE.Raycaster) hits, not counting those that leave. Without it they cannot be clicked. */
  pick?(ray: any): { address: string; distance: number } | null;
  dispose(): void;
}

/** How a space's desks are numbered: slots 0 … desks − 1. */
export interface SlotRules {
  /** The most desks one space can have. */
  max: number;
  /** Desks are added this many at a time. */
  step: number;
  /** How far apart two slots are: a sub-agent sits at the free slot nearest its parent. */
  distance(a: number, b: number): number;
}

export interface SpaceNeed {
  id: string;
  desks: number;
  /** Where this theme last put the space, if it did. */
  own?: unknown;
}
export interface ArrangeOpts {
  center: { x: number; z: number };
  page: number;
  /** The smallest floor to use (the --floor override). */
  minFloor?: { w: number; d: number } | null;
  /** Spaces that left recently: keep their place free while that costs nothing. */
  away: SpaceNeed[];
  /** The groups to give a place, never more than the theme's `groups.most`. The same on every page. */
  groups: GroupNeed[];
}
export interface GroupNeed {
  id: string;
  /** Seats wanted, never more than the theme's `groups.seats`. */
  members: number;
  /** Where this theme last put the group, if it did. */
  own?: unknown;
}

/** What a theme returns. It is never written to: plan() (layout.js) makes its own copy with names, colours and people (Plan). */
export interface Arrangement {
  floor: { w: number; d: number };
  center: { x: number; z: number };
  page: number;
  pages: number;
  /** The spaces on this page. */
  zones: Record<string, ArrangedZone>;
  /** Where the groups are. */
  groups?: Record<string, ArrangedGroup>;
  /** Nobody walks through these, walls included. */
  obstacles: Rect[];
  /** At least one. People appear at `inside` and walk on from `outside`. */
  doors: { i: number; inside: XZ; outside: XZ }[];
  /** For people without a desk, best first; places that are not free are skipped. */
  waiting: { pos: XZ; facing: number }[];
  /** Where idle agents go. May be empty. */
  spots: Spot[];
  secretary: { pos: XZ; facing: number; seatY: number; stand: XZ };
  modSlots: Record<ModSlotName, { box: Rect; facing: number; plot: Rect }>;
  scale?: Scale;
  /** Where every space is, the other pages' too: comes back as `own` in the next SpaceNeed. Without it only this page's spaces have one. */
  places?: Record<string, unknown>;
  /** The theme's own data for the whole floor. */
  own?: unknown;
}

/** A space as the plan has it: where the theme put it, and what the world says about it. */
export interface Zone extends ArrangedZone {
  name: string;
  machine: string | null;
  online: boolean;
  /** The space's colour (sign, name tag). */
  color: number;
  deskList: Desk[];
}
export interface ArrangedZone {
  id: string;
  rect: Rect;
  desks: number;
  sign: { pos: XZ; facing: number };
  deskList: ArrangedDesk[];
  own?: unknown;
  /** Further fields are the theme's own. */
  [k: string]: any;
}
export interface ArrangedGroup {
  id: string;
  rect: Rect;
  sign: { pos: XZ; facing: number };
  /** At least as many as were wanted. A seat keeps its number when the place grows. */
  seats: GroupSeat[];
  own?: unknown;
  /** Further fields are the theme's own. */
  [k: string]: any;
}
/** As a desk's: chair and seatY to sit, stand to wave or cheer, approach a free point beside it. */
export interface GroupSeat { chair: XZ; facing: number; seatY: number; stand: XZ; approach: XZ }
export interface Group extends ArrangedGroup {
  name: string;
  color: number;
  /** Everybody in the group. seat: the number of theirs, null when there are more members than seats. here: they sit there, or are on their way. name may be empty. */
  members: { address: string; name: string; seat: number | null; here: boolean }[];
}
export interface Desk extends ArrangedDesk { occupant: string | null }
export interface ArrangedDesk {
  slot: number;
  pos: XZ;
  facing: number;
  /** Where the person sits, and how high the seat is. */
  chair: XZ;
  seatY: number;
  /** Where the person stands to wave or cheer. */
  stand: XZ;
  /** A free point in the lane that leads to the chair. */
  approach: XZ;
  [k: string]: any;
}
export type Spot = SpotAt & ({ sit: true; /** How high the seat is. */ seatY: number } | { sit: false; seatY?: undefined });
interface SpotAt {
  id: string;
  kind: string;
  pos: XZ;
  facing: number;
  /** In front of the thing, on free floor: people walk here, then along `via`, then to `pos`. */
  front: XZ;
  via: XZ[];
}
/** Without it the longer side of the floor sets all of this (scene/bounds.js). Every field may be left out. */
export interface Scale {
  /** The first view: camera position and target. */
  home?: { position: [number, number, number]; target: [number, number, number] };
  minDistance?: number;
  maxDistance?: number;
  /** The distance that close-up views are a fraction of. */
  closeUp?: number;
  /** The floor's size as fog, sky and particles see it. */
  size?: number;
  /** Half the width of the area with shadows. */
  shadow?: number;
}

export interface Plan extends Omit<Arrangement, "zones" | "groups"> {
  zones: Record<string, Zone>;
  groups: Record<string, Group>;
  /** The theme that arranged it. */
  theme: string;
  order: string[];
  seats: Record<string, Seat>;
  overflow: string[];
  gen: number;
  /** Seating's memory of every space and seat, on all pages. */
  dealt: { rooms: Record<string, { desks: number; own?: unknown }>; seats: Record<string, { zone: string; slot: number }> };
  /** Seating's memory of who and what left recently. */
  retired: { rooms: Record<string, any>; seats: Record<string, any> };
}
export interface Seat { zone: string; slot: number; pos: XZ; facing: number; chair: XZ; desk: XZ; approach: XZ; seatY: number; stand: XZ; color: number }

export interface Look {
  /** Light, sky, fog and particles by name (scene/weather.js). */
  presets: Record<string, any>;
  aliases: Record<string, string>;
  /** real: the backend's weather. forced: a preset asked for, which wins. */
  choose(q: { minutes: number; real?: any; forced?: string | null }): { name: string; overlay: any };
  /** How strong indoor lamps are, by preset. */
  daylight: Record<string, number>;
  /** The light on paper people, by preset. */
  sticker: Record<string, readonly [number, number, number]>;
  /** The colour of every `pal:` key a mod may use. */
  modPalette: Record<string, number>;
}
export interface CameraView { az: number; polar: number | null; dist: number }

export interface SceneCtx { scene: any; lights: any; fader: any; weather: any; now?: () => Date; look: Look }
export interface BuildOpts { detail: 1 | 2 | 3 }

/** A subscription. code: like a stock ticker. windows: one or two, in the order 5 hours, week, month; left: percent. stale: not read for a while. */
export interface Usage {
  app: string; name: string; code: string;
  /** A loaded image, or null until it has come (scene/usage.js drawIcon). */
  icon: any;
  windows: { span: "5H" | "WK" | "MO"; left: number; /** Percent of the window's time that is left, null when not known. Less `left` than this: at this pace it is used up early. */ timeLeft: number | null; /** ms */ resetsAt: number | null }[];
  stale: boolean;
}
export interface Shell {
  group: any;
  /** Where rain and snow may fall. */
  outdoor: any;
  setDoorOpen(i: number, open: boolean): void;
  /** Take a slot for a mod, or give it back (null): then the theme's own furniture stands there. */
  setModSlot(which: ModSlotName, spec: { glass: boolean } | null): any;
  /** The empty group a mod's model goes into, while the slot is taken. */
  modSlotGroup(which: ModSlotName): any;
  /** The object that shows the office's logo (scene/logo.js): every theme has exactly one, in the first view. */
  readonly logo: any;
  /**
   * Show the mods without a slot, most unread first; called when the shell stands and whenever one of them changes. Without it a
   * marker with the unread ones floats over modEntry.
   */
  showMods?(mods: { id: string; name: string; /** A loaded image. */ icon: any; unread: number }[]): void;
  /** The weather where the person is, for a theme that shows it its own way (its look.choose then gives no overlay); called when the shell stands and on every change. */
  setWeather?(real: { kind: "rain" | "snow" | "fog" | null; fog: "light" | "medium" | "heavy" | null } | null): void;
  /**
   * Show how much is left of the agent subscriptions: none to three, the tightest first; called when the shell stands and on every
   * change (an icon may come later). A theme without it shows nothing.
   */
  setUsage?(list: Usage[]): void;
  /** The object that opens the mods without a slot. */
  readonly modEntry: any;
  pickModEntry(ray: any): { distance: number } | null;
  update(dt: number, t: number): void;
  dispose(): void;
}
export interface Desks {
  detail: number;
  setState(plan: Plan, people: any[], opts?: { force?: boolean }): { built: string[]; removed: string[] };
  seatAnchor(address: string, out?: any): any;
  deskAnchor(zone: string, slot: number): any;
  pickScreen(ray: any): { address: string; distance: number } | null;
  pickSign(ray: any): { room: string; distance: number } | null;
  /** A group's place or its sign. */
  pickGroup?(ray: any): { group: string; distance: number } | null;
  outline(target: any): { x: number; y: number; z: number }[] | null;
  readonly desks: number;
  update(dt: number, t: number): void;
  dispose(): void;
}
