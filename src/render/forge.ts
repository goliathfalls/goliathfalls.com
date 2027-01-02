import { Hollow } from "../sim/hollow";
import { Inside, type Way } from "../sim/inside";
import { hunterShapes } from "./hunter";
import { countryShapes } from "./look/country";
import { flowerShapes, heartShapes } from "./look/heart";
import { spiritShapes } from "./look/spirits";
import { lungShapes } from "./lung";
import { saltShapes } from "./salt";
import type { Made, Steps } from "./steps";
import { streetShapes } from "./street";

/** Which hall it is. The shapes in it depend on nothing else. */
export interface Place {
  way: Way;
  /** A small dungeon in the giant on the shore. */
  hollow: boolean;
}

export function placeOf(hall: Inside): Place {
  const way = hall.salt ? "salt" : hall.street ? "street" : hall.lung ? "lung" : null;
  return { way, hollow: hall instanceof Hollow };
}

/** A hall to measure. Any seed will do. */
const hallOf = ({ way, hollow }: Place) =>
  hollow ? new Hollow(1, 1, 1) : new Inside(1, 1, 1, way);

/**
 * How each group of shapes is made. A recipe gives plain numbers and never touches the page, so it
 * also runs in a worker.
 */
const RECIPES = {
  country: (place: Place) => countryShapes(hallOf(place)),
  spirits: (place: Place) => spiritShapes(place.hollow),
  *hunter() {
    yield;
    return hunterShapes();
  },
  *flower() {
    yield;
    return flowerShapes();
  },
  heart: () => heartShapes(),
  salt: (place: Place) => saltShapes(hallOf(place), true),
  /** The picture may get lighter until the hunter goes in, so both are made ready. */
  saltLight: (place: Place) => saltShapes(hallOf(place), false),
  street: (place: Place) => streetShapes(hallOf(place).street!),
  lung: (place: Place) => lungShapes(hallOf(place).lung!),
};
export type Name = keyof typeof RECIPES;
export type Result<N extends Name = Name> = Made<(typeof RECIPES)[N]>;
/** What the worker says: one result at a time, and at last that there are no more. */
export type Forged = { name: Name; result: Result } | { done: true };

/** What a hall asks for, the slowest first. */
export function namesFor({ way, hollow }: Place): Name[] {
  const names: Name[] = ["country"];
  if (way) names.push(way);
  if (way === "salt") names.push("saltLight");
  names.push("spirits");
  if (!hollow) names.push("heart");
  names.push("hunter", "flower");
  return names;
}

/** Makes one group of shapes in steps. */
export const forge = <N extends Name>(name: N, place: Place) =>
  RECIPES[name](place) as unknown as Steps<Result<N>>;

/** The memory behind a result. Handing it over copies nothing. */
export function buffersOf(result: unknown, found = new Set<ArrayBuffer>()) {
  if (ArrayBuffer.isView(result)) found.add(result.buffer as ArrayBuffer);
  else if (result && typeof result === "object")
    for (const part of Object.values(result)) buffersOf(part, found);
  return found;
}

/** The shapes of one hall: what is ready, and the rest made here in steps. */
export class Shapes {
  constructor(
    readonly place: Place,
    private readonly ready: ReadonlyMap<Name, Result> = new Map(),
  ) {}

  /** Whether a worker is still making shapes. */
  isComing = () => false;
  /** The build waits for the worker. */
  isWaiting = false;
  /** Parts of the hall that stand, out of `parts`. */
  stood = 0;
  parts = 0;

  *of<N extends Name>(name: N): Steps<Result<N>> {
    while (!this.ready.has(name) && this.isComing()) {
      this.isWaiting = true;
      yield;
    }
    this.isWaiting = false;
    const made = this.ready.get(name) as Result<N> | undefined;
    return made ?? (yield* forge(name, this.place));
  }
}
