/**
 * Every monster is a source of goods. This one list says what each gives, and what is possible in a
 * hunt. The game, the town and the server all read it. Saves and reports know a monster by its id,
 * so an id never changes, and a giant that leaves the game stays in this list for the towns it fell for.
 */
import { GOODS, type Good, type Goods } from "./goods";
import { CUTTERS } from "./weapons";

interface Giant {
  id: string;
  isGiant: true;
  name: string;
  /** In bulk, once, when it goes down. Plates and the heart pay on top of it. */
  gives: Partial<Goods>;
}
/** A small kind. Only stand-ins for the first one walk yet, in the first minute, and no text may name them. */
export interface SmallKind {
  id: string;
  isGiant: false;
  /** For each one that falls. */
  gives: Partial<Goods>;
  /** The fewest blows that bring one down, and how many of them one blow can hit. */
  blows: number;
  atOnce: number;
  /** How many of them come in one hunt at most. */
  most: number;
}
export type Source = Giant | SmallKind;

/**
 * One giant's bulk. It pays the share of stone on the first map (400), or the bronze of a forge up
 * to its third level (335), and is worth about as much as the best plates and heart together (420).
 */
const BULK = 400;

export const SOURCES: readonly Source[] = [
  { id: "breakpalm", isGiant: true, name: "Breakpalm", gives: { stone: BULK } },
  { id: "keelpicker", isGiant: true, name: "Keelpicker", gives: { bronze: BULK } },
  { id: "hushbill", isGiant: true, name: "Hushbill", gives: { oil: BULK } },
  { id: "small-timber", isGiant: false, gives: { timber: 5 }, blows: 2, atOnce: 3, most: 40 },
  { id: "small-hide", isGiant: false, gives: { hide: 5 }, blows: 2, atOnce: 3, most: 40 },
];

export const sourceOf = (id: string | undefined): Source | undefined =>
  SOURCES.find((s) => s.id === id);
export const isSmall = (s: Source | undefined): s is SmallKind => s?.isGiant === false;

/** What a giant holds most of. Its body is full of the same. */
export function mainGood(id: string | undefined): Good {
  const gives = sourceOf(id)?.gives ?? {};
  return GOODS.reduce((best, g) => ((gives[g] ?? 0) > (gives[best] ?? 0) ? g : best), "stone");
}
/** True when some giant of this list gives it. */
export const isFromGiants = (g: Good) => SOURCES.some((s) => s.isGiant && !!s.gives[g]);

/** How many of each small kind fell in a hunt, by id. */
export type Felled = Readonly<Record<string, number>>;

const quickest = Math.min(...Object.values(CUTTERS).flatMap((c) => c.chain.map((b) => b.time)));
/** The fewest seconds in which one hunter can bring these down, blow after blow, with no step between. */
export const fellSeconds = (felled: Felled) =>
  Object.entries(felled).reduce((sum, [id, n]) => {
    const kind = sourceOf(id);
    return isSmall(kind) ? sum + (n * kind.blows * quickest) / kind.atOnce : sum;
  }, 0);

/** True for a report that names small kinds only, and no more of each than come in one hunt. */
export const isFelled = (felled: unknown): felled is Felled =>
  typeof felled === "object" &&
  !!felled &&
  !Array.isArray(felled) &&
  Object.entries(felled).every(([id, n]) => {
    const kind = sourceOf(id);
    return isSmall(kind) && Number.isInteger(n) && n >= 0 && n <= kind.most;
  });
