/**
 * The town behind the hunt. Time passes in it while nobody looks, so every function takes the
 * current time in milliseconds. The browser and the server run this same file.
 */
import { fromLance, type Gear, isGear, MAX_PART, newGear, type PartId, partPrice } from "./gear";
import { addGoods, COST_GOODS, type Cost, GOODS, type Good, type Goods, noGoods } from "./goods";
import { type Felled, sourceOf } from "./monsters";
import {
  bulkOf,
  fillUp,
  GIANTS,
  giantFell,
  give,
  isDone,
  isRound,
  newRound,
  type Round,
  stepThrough,
} from "./round";

export const DYES = {
  storm: "#213552",
  moss: "#39453a",
  rust: "#5c3a30",
  ash: "#4b4d50",
} as const;
export type Dye = keyof typeof DYES;

export interface Hunter {
  name: string;
  dye: Dye;
}

export type BuildingId = "sawmill" | "quarry" | "store" | "longhouse" | "forge" | "bell";
interface Building {
  name: string;
  about: string;
  /** What one level gives, in the words the player reads. */
  gives: (level: number) => string;
  cost: Cost;
  seconds: number;
}

/** What the town gives to the company in a hunt. */
export interface Perks {
  reserves: number;
  tear: number;
  cooldown: number;
}
export const NO_PERKS: Perks = { reserves: 0, tear: 1, cooldown: 0 };

const RULES = {
  maxLevel: 5,
  queue: 3,
  /** Each level costs and takes this much more than the one before. */
  costGrowth: 1.7,
  timeGrowth: 2,
  /** What people bring home by hand, every second, before anything is built. */
  byHand: 0.5,
  perLevel: 0.6,
  store: 400,
  storePerLevel: 400,
  reserves: 15,
  tear: 0.08,
  cooldown: 2,
  plate: 30,
  take: 150,
  spare: 250,
};
export const MAX_LEVEL = RULES.maxLevel;
export const QUEUE = RULES.queue;
/** Every plate that the giant with the most of them wears. tests/limits.test.ts compares it with the giants. */
export const MOST_PLATES = 9;

export const BUILDINGS: Record<BuildingId, Building> = {
  sawmill: {
    name: "Sawmill",
    about: "Cuts the pines that fell when the giants stood up.",
    gives: (l) => `${rate(l).toFixed(1)} timber a second`,
    cost: { timber: 40, stone: 30, bronze: 0 },
    seconds: 15,
  },
  quarry: {
    name: "Quarry",
    about: "Breaks slate out of the shore at low tide.",
    gives: (l) => `${rate(l).toFixed(1)} stone a second`,
    cost: { timber: 50, stone: 20, bronze: 0 },
    seconds: 15,
  },
  store: {
    name: "Storehouse",
    about: "Keeps more, for the hours you are away.",
    gives: (l) => `Holds ${room(l)} of each`,
    cost: { timber: 90, stone: 90, bronze: 0 },
    seconds: 25,
  },
  longhouse: {
    name: "Longhouse",
    about: "Beds for hunters who lost their own town.",
    gives: (l) => `${l * RULES.reserves} more hunters in reserve`,
    cost: { timber: 110, stone: 60, bronze: 30 },
    seconds: 30,
  },
  forge: {
    name: "Forge",
    about: "Turns torn plates into better hooks. Improve your own on the hunter page.",
    gives: (l) => `Plates tear ${Math.round(l * RULES.tear * 100)}% faster`,
    cost: { timber: 60, stone: 120, bronze: 60 },
    seconds: 30,
  },
  bell: {
    name: "Bell tower",
    about: "The company hears your call sooner.",
    gives: (l) => `Call the company ${l * RULES.cooldown} s sooner`,
    cost: { timber: 90, stone: 90, bronze: 45 },
    seconds: 30,
  },
};
export const BUILDING_IDS = Object.keys(BUILDINGS) as BuildingId[];

export interface Job {
  id: BuildingId;
  starts: number;
  ends: number;
}
export type Ending = "take" | "spare" | "lost";
export interface Town {
  version: 1;
  hunter: Hunter | null;
  goods: Goods;
  levels: Record<BuildingId, number>;
  queue: Job[];
  /** Everything up to this moment is already counted. */
  at: number;
  hunts: number;
  taken: number;
  spared: number;
  /** How far this town is on its way to the next map. */
  round: Round;
  gear: Gear;
  /** How often each giant has fallen for this town, by id. It may hold ids this version does not know. */
  fallen: Record<string, number>;
  /** All that ever came in, with what the town began with. Spending takes nothing off it. */
  ever: Goods;
}

/** From how much of each good on, ever brought home, the village has come one step further. */
const STEPS: Record<Good, readonly [number, number, number]> = {
  // A store without an upgrade fills to 400 by itself, so waiting alone never gets to the first step.
  timber: [500, 1500, 4000],
  stone: [500, 1500, 4000],
  bronze: [300, 1200, 3000],
  hide: [100, 400, 1200],
  oil: [50, 400, 1200],
};
/** How far the village has come in each good, from 0 to 3. */
export const progressOf = ({ ever }: Town): Goods => {
  const steps = noGoods();
  for (const g of GOODS) steps[g] = STEPS[g].filter((from) => ever[g] >= from).length;
  return steps;
};
/** Goods come in. Everything that does passes here, so nothing is missing from `ever`. */
function bringIn(t: Town, more: Partial<Goods>) {
  addGoods(t.goods, more);
  addGoods(t.ever, more);
}

const START: Goods = { ...noGoods(), timber: 120, stone: 90 };
export function newTown(now: number): Town {
  return {
    version: 1,
    hunter: null,
    goods: { ...START },
    levels: { sawmill: 0, quarry: 0, store: 0, longhouse: 0, forge: 0, bell: 0 },
    queue: [],
    at: now,
    hunts: 0,
    taken: 0,
    spared: 0,
    round: newRound(),
    gear: newGear(),
    fallen: {},
    ever: { ...START },
  };
}

const rate = (level: number) => RULES.byHand + level * RULES.perLevel;
const room = (level: number) => RULES.store + level * RULES.storePerLevel;

/** Goods the town makes by itself, every second. */
export const income = (t: Town): Goods => ({
  ...noGoods(),
  timber: rate(t.levels.sawmill),
  stone: rate(t.levels.quarry),
});
export const capacity = (t: Town) => room(t.levels.store);

function gather(t: Town, until: number) {
  const seconds = Math.max(0, until - t.at) / 1000;
  const more = income(t);
  const cap = capacity(t);
  // A reward may go over the limit. The town then just stops adding.
  for (const g of GOODS) {
    const space = cap - t.goods[g];
    if (space > 0 && more[g] > 0) bringIn(t, { [g]: Math.min(space, more[g] * seconds) });
  }
  t.at = Math.max(t.at, until);
}

/** Lets time pass: goods come in and finished buildings stand from the second they are done. */
export function settle(t: Town, now: number) {
  while (t.queue.length && t.queue[0].ends <= now) {
    const job = t.queue.shift()!;
    gather(t, job.ends);
    t.levels[job.id]++;
  }
  gather(t, now);
  return t;
}

/** The level this building reaches once everything in the queue is done. */
export const planned = (t: Town, id: BuildingId) =>
  t.levels[id] + t.queue.filter((j) => j.id === id).length;

export function price(id: BuildingId, level: number): Cost {
  const k = RULES.costGrowth ** level;
  const c = BUILDINGS[id].cost;
  const round = (n: number) => Math.round((n * k) / 5) * 5;
  return { timber: round(c.timber), stone: round(c.stone), bronze: round(c.bronze) };
}
export const buildSeconds = (id: BuildingId, level: number) =>
  BUILDINGS[id].seconds * RULES.timeGrowth ** level;

/** Why a building cannot be ordered now, or an empty string when it can. */
export function refusal(t: Town, id: BuildingId): string {
  const level = planned(t, id);
  if (level >= RULES.maxLevel) return "Fully built";
  if (t.queue.length >= RULES.queue) return "The builders are busy";
  return missing(t, price(id, level));
}
function missing(t: Town, cost: Cost) {
  const short = COST_GOODS.filter((g) => t.goods[g] < cost[g]);
  const last = short.pop();
  return last ? `Needs more ${short.length ? `${short.join(", ")} and ${last}` : last}` : "";
}

/** Why a part of the hook in hand cannot be improved now, or an empty string when it can. */
export function partRefusal(t: Town, id: PartId): string {
  const level = t.gear.hook[id];
  if (level >= MAX_PART) return "Fully improved";
  if (!t.levels.forge) return "Needs a forge in your town";
  return missing(t, partPrice(level));
}

/** Improves one part of the hook in hand. It is ready at once. */
export function improve(t: Town, id: PartId, now: number): string {
  settle(t, now);
  const why = partRefusal(t, id);
  if (why) return why;
  const { hook } = t.gear;
  const cost = partPrice(hook[id]);
  for (const g of COST_GOODS) t.goods[g] -= cost[g];
  hook[id]++;
  return "";
}

export function build(t: Town, id: BuildingId, now: number): string {
  settle(t, now);
  const why = refusal(t, id);
  if (why) return why;
  const level = planned(t, id);
  const cost = price(id, level);
  for (const g of COST_GOODS) t.goods[g] -= cost[g];
  const starts = t.queue.at(-1)?.ends ?? now;
  t.queue.push({ id, starts, ends: starts + buildSeconds(id, level) * 1000 });
  return "";
}

/** Letters of any language, spaces, hyphens and apostrophes. Empty when nothing is left. */
export const cleanName = (name: string) =>
  name
    .normalize("NFC")
    .replace(/[^\p{L}\p{M} '-]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 16)
    .trim();

/** Nobody has hunted for this town yet. The name comes after the first hunt, so it may be missing. */
export const isUntried = (t: Town) => !t.hunter && t.hunts === 0;

export function setHunter(t: Town, name: string, dye: string): string {
  const clean = cleanName(name);
  if (clean.length < 2) return "A name needs at least two letters";
  if (!Object.hasOwn(DYES, dye)) return "Unknown coat";
  t.hunter = { name: clean, dye: dye as Dye };
  return "";
}

/** What plates and the heart bring home. Plates count even when the hunt is lost. */
export function reward(plates: number, ending: Ending): Goods {
  const won = noGoods();
  won.bronze = Math.max(0, Math.min(MOST_PLATES, Math.floor(plates))) * RULES.plate;
  if (ending === "take") won.bronze += RULES.take;
  if (ending === "spare") addGoods(won, { timber: RULES.spare, stone: RULES.spare });
  return won;
}

/** Small monsters count like plates: also when the hunt is lost. */
export function finishHunt(
  t: Town,
  plates: number,
  ending: Ending,
  now: number,
  felled: Felled = {},
): Goods {
  settle(t, now);
  const won = reward(plates, ending);
  for (const [id, n] of Object.entries(felled)) addGoods(won, sourceOf(id)?.gives ?? {}, n);
  const giant = GIANTS[t.round.map];
  if (ending !== "lost" && giant) {
    addGoods(won, bulkOf(t.round.map));
    t.fallen[giant] = (t.fallen[giant] ?? 0) + 1;
  }
  bringIn(t, won);
  t.hunts++;
  if (ending === "take") t.taken++;
  if (ending === "spare") t.spared++;
  if (ending !== "lost") giantFell(t.round, 1, ending === "spare");
  return won;
}

/** More of one good than any trip through the body holds. tests/limits.test.ts compares it with the trips. */
export const MOST_HAUL = 400;
/** Nobody carries goods out of the body faster than this, each second. */
export const HAUL_SPEED = 3;
/** What people carry out of the giant's body after the hunt. It is theirs, and the first trip also opens the portal. */
export function bringHaul(t: Town, haul: Goods, now: number): Goods {
  settle(t, now);
  const won = noGoods();
  for (const g of GOODS) won[g] = Math.max(0, Math.min(MOST_HAUL, Math.floor(haul[g]) || 0));
  bringIn(t, won);
  fillUp(t.round);
  return won;
}

/** Gives everything the portal still needs, as far as the stock goes. */
export function giveAll(t: Town, now: number) {
  settle(t, now);
  return give(t.round, t.goods, t.goods);
}

/** A hunt begins. A town that has been through every land starts over, with all that it built. */
export function setOut(t: Town, now: number): string {
  settle(t, now);
  if (isDone(t.round)) t.round = newRound();
  return "";
}

/** Through the portal. The town and its stock come along. */
export function walkOn(t: Town, now: number): string {
  settle(t, now);
  const next = stepThrough(t.round);
  if (!next) return "The portal is not open yet";
  t.round = next;
  return "";
}

export const perks = (t: Town): Perks => ({
  reserves: t.levels.longhouse * RULES.reserves,
  tear: 1 + t.levels.forge * RULES.tear,
  cooldown: t.levels.bell * RULES.cooldown,
});

const count = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0;
/** Numbers by name, whatever the names are. */
const isTally = (t: unknown) =>
  typeof t === "object" && !!t && !Array.isArray(t) && Object.values(t).every(count);
const isCostGood = (g: Good) => (COST_GOODS as readonly Good[]).includes(g);

/** The giants there were when towns did not write down yet which ones had fallen. This list is history. */
const FIRST_GIANTS = ["breakpalm", "keelpicker", "hushbill"];
/**
 * Writes down the giants that fell while nobody kept a list: in a town from before `fallen`, or one
 * that an older version has played on with since. The won hunts say how many are missing, and the
 * map says which: the last ones on the way here first. Before those came an earlier way through all
 * lands, if there were enough hunts for one. Otherwise they were hunts on the first map, from
 * before there was a second.
 */
function recall(t: Town) {
  const isOld = t.fallen === undefined;
  const giants = isOld ? FIRST_GIANTS : GIANTS;
  t.fallen ??= {};
  const won = Math.floor(t.taken + t.spared);
  const here = Math.min(giants.length, t.round.map) + (t.round.phase === "hunt" ? 0 : 1);
  const hasBeenThrough = won - here >= giants.length;
  // The way here proves a fallen giant too, should a town have lost count of its hunts.
  let missing =
    (isOld ? Math.max(won, here) : won) - Object.values(t.fallen).reduce((sum, n) => sum + n, 0);
  const add = (id: string, n = 1) => {
    t.fallen[id] = (t.fallen[id] ?? 0) + n;
    missing -= n;
  };
  for (let place = here - 1; missing > 0 && place >= 0; place--) add(giants[place]);
  if (hasBeenThrough) for (let i = giants.length - 1; missing > 0 && i >= 0; i--) add(giants[i]);
  if (missing > 0) add(giants[0], missing);
}

/** All that is in the town now: its stock, what it built and orders, and the hook. */
function worth(t: Town): Goods {
  const sum = { ...t.goods };
  for (const id of BUILDING_IDS)
    for (let l = Math.min(MAX_LEVEL, planned(t, id)) - 1; l >= 0; l--) addGoods(sum, price(id, l));
  for (const level of Object.values(t.gear.hook))
    for (let l = level - 1; l >= 0; l--) addGoods(sum, partPrice(l));
  return sum;
}
/**
 * A town from before `ever` gets more than it can have had: all that is in it, and its won hunts
 * once more with every plate and the giant's bulk. Later reads only make up for what an older
 * version brought in meanwhile, so the town never counts for less than what stands in it.
 */
function remember(t: Town) {
  const there = worth(t);
  const before = t.ever as Partial<Goods> | undefined;
  const most = { ...there };
  if (GOODS.some((g) => before?.[g] === undefined)) {
    addGoods(most, reward(MOST_PLATES, "take"), t.taken);
    addGoods(most, reward(MOST_PLATES, "spare"), t.spared);
    for (const [id, n] of Object.entries(t.fallen)) addGoods(most, sourceOf(id)?.gives ?? {}, n);
  }
  // A good of a later version stays as it is.
  t.ever = { ...before } as Goods;
  for (const g of GOODS) t.ever[g] = Math.max(before?.[g] ?? most[g], Math.floor(there[g]));
}

/** Reads a saved town. Returns null for anything that is not one. */
export function readTown(text: string | null): Town | null {
  try {
    return mendTown(JSON.parse(text ?? "null"));
  } catch {
    return null;
  }
}
/** The same for a town that is not text any more, such as one in an answer of an older server. */
export function mendTown(saved: unknown): Town | null {
  try {
    const t = saved as Town | null;
    if (t?.goods) for (const g of GOODS) if (!isCostGood(g)) t.goods[g] ??= 0;
    if (t && t.round === undefined) t.round = newRound();
    if (t?.round && t.round.friends === undefined) t.round.friends = [];
    if (t) t.gear = t.gear === undefined ? newGear() : (fromLance(t.gear) as Gear);
    const whole =
      t?.version === 1 &&
      [t.at, t.hunts, t.taken, t.spared].every(count) &&
      GOODS.every((g) => count(t.goods[g])) &&
      BUILDING_IDS.every((id) => Number.isInteger(t.levels[id]) && count(t.levels[id])) &&
      isRound(t.round) &&
      isGear(t.gear) &&
      Array.isArray(t.queue) &&
      t.queue.every((j) => Object.hasOwn(BUILDINGS, j.id) && count(j.starts) && count(j.ends)) &&
      (t.hunter === null || setHunter({ ...t }, t.hunter.name, t.hunter.dye) === "") &&
      (t.fallen === undefined || isTally(t.fallen)) &&
      (t.ever === undefined || isTally(t.ever));
    if (!whole) return null;
    recall(t);
    remember(t);
    return t;
  } catch {
    return null;
  }
}
