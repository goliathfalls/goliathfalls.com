import { Vector3 } from "three";
import type { Box } from "./boxes";
import type { Fighter } from "./fighter";
import type { Felled } from "./monsters";

/** The first thing people own here, on the shore where every hunt for Breakpalm begins. */
export const CAMP = {
  /** Between the two feet, so that the giant steps over it. */
  at: new Vector3(0, 0, -470),
  /** With this much wood it builds itself, as soon as somebody brings it this near. */
  needs: 5,
  near: 33,
  /** Whoever comes this near with less finds the company there with the rest. */
  short: 28,
  /** Seconds from the first log to the last, and how much stands when the small ones attack it. */
  time: 3,
  raid: 0.36,
} as const;

/** What stands there, from one corner to the other, seen from the fire. */
export const BUILDINGS = {
  left: [new Vector3(-10.4, 0, -1.9), new Vector3(-6.6, 3.1, 4.3)],
  right: [new Vector3(6.6, 0, -3.7), new Vector3(10.4, 3.1, 2.5)],
  rack: [new Vector3(3, 0, -5.5), new Vector3(6.2, 2.1, -4.7)],
  mast: [new Vector3(-7.5, 0, -11.7), new Vector3(-4, 8.8, -10.5)],
} as const;
export type Building = keyof typeof BUILDINGS;
const NAMES = Object.keys(BUILDINGS) as Building[];
const spot = new Vector3();
const inside = new Vector3();

/** The finished camp under the feet of the giant. Only the fire lies in the lane between them. */
export class Camp {
  /** What is broken, and from where it was struck. */
  readonly broken = new Map<Building, Vector3>();

  /** Returns what broke in this step. */
  step(parts: readonly Box[]) {
    const now: Building[] = [];
    for (const name of NAMES) {
      if (this.broken.has(name)) continue;
      const part = parts.find((p) => touches(p, name));
      if (!part) continue;
      this.broken.set(name, part.pos.clone());
      now.push(name);
    }
    return now;
  }
}
/** Whether this part of the giant reaches into the building, looked at in 27 places of it. */
function touches(part: Box, name: Building) {
  if (Math.abs(part.pos.z - CAMP.at.z) > 45 || part.pos.y - part.half.length() > 9) return false;
  const [low, high] = BUILDINGS[name];
  for (let i = 0; i < 27; i++) {
    spot.set((i % 3) / 2, (Math.floor(i / 3) % 3) / 2, Math.floor(i / 9) / 2);
    spot.multiply(inside.copy(high).sub(low)).add(low).add(CAMP.at);
    const p = part.toLocal(spot, inside);
    const { half } = part;
    if (Math.abs(p.x) < half.x && Math.abs(p.y) < half.y && Math.abs(p.z) < half.z) return true;
  }
  return false;
}

/** Where one of the company stands while the camp is attacked: on both sides of it, toward the giant. */
export function post(n: number, out: Vector3) {
  const k = Math.floor(n / 2);
  const row = Math.floor(k / 10);
  return out
    .copy(CAMP.at)
    .add(spot.set((n % 2 ? 1 : -1) * (13 + (k % 10) * 3.1 + (row % 2) * 1.5), 0, -7 - row * 4.2));
}

/** What the town gets for the logs. They count once, however often somebody plays the opening again. */
export const woodFor = (hunts: number, held = 0): Felled =>
  hunts || !held ? {} : { "small-timber": held };

const LOG = {
  /** It jumps out of whoever carried it, and floats. */
  toss: 0.45,
  high: 2.2,
  /** Nearer than this it flies to the hunter, in `fly` seconds. */
  reach: 5,
  fly: 0.3,
};

export interface Log {
  readonly pos: Vector3;
  mood: "toss" | "float" | "fly" | "held";
  clock: number;
  readonly from: Vector3;
}

/** The wood that lies in the surf until the hunter runs past it. */
export class Logs {
  readonly all: Log[] = [];
  held = 0;

  drop(at: Vector3) {
    const from = at.clone();
    this.all.push({ pos: from.clone(), mood: "toss", clock: 0, from });
  }

  /** Returns how many reached the hunter in this step. */
  step(me: Fighter, dt: number) {
    let more = 0;
    for (const log of this.all) {
      log.clock += dt;
      if (log.mood === "toss") {
        const k = Math.min(1, log.clock / LOG.toss);
        log.pos.copy(log.from);
        log.pos.y = log.from.y * (1 - k) + LOG.high * 4 * k * (1 - k);
        if (k >= 1) this.set(log, "float");
      } else if (log.mood === "float") {
        if (Math.hypot(log.pos.x - me.pos.x, log.pos.z - me.pos.z) < LOG.reach && me.pos.y < 6)
          this.set(log, "fly");
      } else if (log.mood === "fly") {
        const k = Math.min(1, log.clock / LOG.fly);
        log.pos.lerpVectors(log.from, me.pos, k * k);
        log.pos.y += 1.2 * k;
        if (k < 1) continue;
        this.set(log, "held");
        more++;
      }
    }
    this.held += more;
    return more;
  }

  /** What nobody has fetched drifts away. */
  leave() {
    for (const log of this.all) if (log.mood !== "fly") log.mood = "held";
  }

  private set(log: Log, mood: Log["mood"]) {
    log.mood = mood;
    log.clock = 0;
    log.from.copy(log.pos);
  }
}
