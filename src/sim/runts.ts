import { Vector3 } from "three";
import { random } from "./boxes";
import type { Fighter } from "./fighter";
import { T } from "./tuning";
import type { Move } from "./weapons";

/**
 * Stand-ins for the small monsters, until the real ones come. Everything about how they move and
 * fall is in this file, and how they look in `render/runts.ts`. They do not hurt anybody yet.
 */
export const RUNTS = {
  count: 16,
  /** So many cross the way first, then some attack the camp, and the rest wait on the way to the giant. */
  waves: [9, 3, 4],
  /** The last one only comes when the way to the plate is longer than this, as it is after Skip. */
  far: 155,
  /**
   * Where those of the second wave come up, before the fire, and how far from it they hop about.
   * Once one has seen the hunter it goes after them with leaps of `long`, faster than anybody runs.
   * Whoever passes the camp farther than `wide` to the side meets them there.
   */
  raid: { before: 13.5, apart: 5, round: 3.4, sees: 9, long: 9.5, wide: 25 },
  /**
   * Seconds between one coming out of the water and the next, in the first two waves. Of the last
   * wave each comes up once the one before it has fallen, or the hunter has run past it.
   */
  apart: [0.16, 1, 0],
  /** They come up this far ahead of the hunter, and to the sides of the way. */
  ahead: [17, 30],
  beside: [5, 15],
  rise: 0.45,
  hop: { time: 0.4, long: 5.2, high: 1.3, rest: 0.16 },
  /** Nearer than this they stop, look up and then cross in front of the hunter. */
  close: 3.4,
  stay: 0.75,
  /** Nearer than this one of them is an attack, and nothing sends the hunter elsewhere. */
  near: 31,
  /** How far a blow reaches them, in metres from the hunter. */
  reach: 5.2,
  /** What a light blow takes, and a heavy one. The small ones fall after two light ones, the big after three. */
  light: 1,
  heavy: 3,
  sink: 0.7,
} as const;

export interface Runt {
  readonly pos: Vector3;
  mood: "under" | "rise" | "hop" | "stay" | "struck" | "dead" | "sink" | "gone";
  clock: number;
  health: number;
  readonly size: number;
  /** Which of `RUNTS.waves` it belongs to, and its place in there. */
  readonly wave: number;
  readonly place: number;
  /** It attacks the camp and has seen the hunter. */
  isAfter: boolean;
  yaw: number;
  readonly from: Vector3;
  readonly to: Vector3;
}

const way = new Vector3();
const side = new Vector3();

export class Runts {
  readonly all: Runt[] = [];
  private readonly rand = random(4127);
  private time = 0;
  /** When each wave comes. */
  private readonly when = [0, Infinity, Infinity];
  /** What the second wave attacks. */
  private readonly goal = new Vector3();
  private readonly look = new Vector3(0, 0, -1);

  constructor() {
    const places = RUNTS.waves.flatMap((many, wave) =>
      Array.from({ length: many }, (_, place) => ({ wave, place })),
    );
    for (const [i, { wave, place }] of places.entries()) {
      const isBig = wave === 1 || i % 3 === 2;
      this.all.push({
        pos: new Vector3(0, -9, 0),
        mood: "under",
        clock: 0,
        // Those at the camp take a while: a heavy blow and a light one.
        health: wave === 1 ? 4 : isBig ? 3 : 2,
        size: isBig ? 0.92 : 0.62 + this.rand() * 0.12,
        wave,
        place,
        isAfter: false,
        yaw: 0,
        from: new Vector3(),
        to: new Vector3(),
      });
    }
  }

  /** Those that can be struck. */
  get standing() {
    return this.all.filter((r) => r.health > 0 && !["under", "sink", "gone"].includes(r.mood));
  }

  private set(r: Runt, mood: Runt["mood"]) {
    r.mood = mood;
    r.clock = 0;
  }

  /** `look` is where the hunter looks. They stay on that side, out of the way of the picture. */
  step(me: Fighter, look: Vector3, dt: number) {
    this.look.copy(look).setY(0).normalize();
    this.time += dt;
    for (const r of this.all) {
      r.clock += dt;
      switch (r.mood) {
        case "under":
          if (this.time >= this.when[r.wave] + r.place * RUNTS.apart[r.wave] && this.isNext(r, me))
            this.comeUp(r, me);
          break;
        case "rise":
          r.pos.y = -2 * (1 - Math.min(1, r.clock / RUNTS.rise));
          if (r.clock >= RUNTS.rise) this.leap(r, me);
          break;
        case "hop": {
          const k = Math.min(1, r.clock / RUNTS.hop.time);
          r.pos.lerpVectors(r.from, r.to, k);
          r.pos.y = Math.sin(Math.PI * k) * RUNTS.hop.high;
          if (r.clock >= RUNTS.hop.time + RUNTS.hop.rest) {
            if (flat(r.pos, me.pos) < RUNTS.close) this.set(r, "stay");
            else this.leap(r, me);
          }
          break;
        }
        case "stay":
          r.yaw = Math.atan2(me.pos.x - r.pos.x, me.pos.z - r.pos.z);
          if (r.clock > RUNTS.stay) this.leap(r, me, true);
          break;
        case "struck":
        case "dead": {
          const isDead = r.mood === "dead";
          const time = isDead ? RUNTS.sink : 0.32;
          const k = Math.min(1, r.clock / time);
          r.pos.lerpVectors(r.from, r.to, 1 - (1 - k) ** 2);
          r.pos.y = Math.sin(Math.PI * Math.min(1, k * 1.15)) * (isDead ? 1.6 : 0.7);
          if (isDead && k > 0.75) r.pos.y = -3 * (k - 0.75) * 4;
          if (k >= 1) this.set(r, isDead ? "gone" : "stay");
          break;
        }
        case "sink":
          r.pos.y = -2.4 * Math.min(1, r.clock / RUNTS.sink);
          if (r.clock >= RUNTS.sink) this.set(r, "gone");
          break;
      }
    }
  }

  /** Those of the last wave come one after the other. */
  private isNext(r: Runt, me: Fighter) {
    if (r.wave !== 2 || !r.place) return true;
    const last = this.all[this.all.indexOf(r) - 1];
    if (last.mood === "under") return false;
    return last.health <= 0 || way.copy(last.pos).sub(me.pos).dot(me.vel) < 0;
  }

  /** Out of the surf, ahead of wherever the hunter is going. */
  private comeUp(r: Runt, me: Fighter) {
    if (r.wave === 1 && !this.isWide(me)) {
      const { before, apart } = RUNTS.raid;
      r.pos.copy(this.goal).add(way.set((r.place - 1) * apart, -2, -before));
      r.yaw = 0;
      this.set(r, "rise");
      return;
    }
    r.isAfter = r.wave === 1;
    way.copy(me.vel).setY(0);
    if (way.length() < 3) way.set(Math.sin(me.facing), 0, Math.cos(me.facing));
    way.normalize();
    side.set(-way.z, 0, way.x);
    const [near, far] = RUNTS.ahead;
    const [close, wide] = RUNTS.beside;
    // The last ones come one by one, so each of them comes up nearer.
    const k = (r.place / (RUNTS.waves[r.wave] - 1)) * (r.wave === 2 ? 0.8 : 1);
    r.pos
      .copy(me.pos)
      .addScaledVector(way, near + (far - near) * k)
      .addScaledVector(side, (r.place % 2 ? 1 : -1) * (close + this.rand() * (wide - close)))
      .setY(-2);
    const w = T.field.halfWidth;
    r.pos.x = Math.min(w, Math.max(-w, r.pos.x));
    r.yaw = Math.atan2(me.pos.x - r.pos.x, me.pos.z - r.pos.z);
    this.set(r, "rise");
  }

  /** The hunter passes the camp at the side. */
  private isWide(me: Fighter) {
    const { goal } = this;
    return Math.abs(me.pos.x - goal.x) > RUNTS.raid.wide && me.pos.z - goal.z < 50;
  }

  /** One hop toward a place in front of the hunter, or on from there to the other side. */
  private leap(r: Runt, me: Fighter, isPast = false) {
    if (r.wave === 1 && !r.isAfter) {
      r.isAfter = flat(r.pos, me.pos) < RUNTS.raid.sees;
      if (!r.isAfter) {
        this.storm(r);
        return;
      }
    }
    const long = r.isAfter ? RUNTS.raid.long : RUNTS.hop.long;
    const { look } = this;
    side.set(-look.z, 0, look.x);
    const beside = way.copy(r.pos).sub(me.pos).dot(side);
    const to = isPast ? -Math.sign(beside || 1) * 2.6 : Math.max(-2.2, Math.min(2.2, beside));
    r.from.copy(r.pos).setY(0);
    r.to.copy(me.pos).addScaledVector(look, 2.1).addScaledVector(side, to).setY(0);
    // To where a running hunter will be, so that it lands before them and not at their heels.
    if (r.isAfter) r.to.addScaledVector(way.copy(me.vel).setY(0), RUNTS.hop.time);
    way.copy(r.to).sub(r.from);
    const far = way.length();
    way.divideScalar(far || 1);
    // Whoever is behind the hunter comes round and not through them.
    if (far > long) r.to.copy(r.from).addScaledVector(way, long);
    const room = 1.7;
    side.copy(r.to).sub(me.pos).setY(0);
    const gap = side.length();
    if (gap < room) r.to.addScaledVector(side.divideScalar(gap || 1), room - gap);
    r.yaw = Math.atan2(way.x, way.z);
    this.set(r, "hop");
  }

  /** With no hunter near it hops about the fire, each time to another side of it. */
  private storm(r: Runt) {
    const turn = Math.atan2(r.pos.x - this.goal.x, r.pos.z - this.goal.z) + 1.9;
    r.from.copy(r.pos).setY(0);
    r.to
      .copy(this.goal)
      .add(side.set(Math.sin(turn), 0, Math.cos(turn)).multiplyScalar(RUNTS.raid.round));
    way.copy(r.to).sub(r.from);
    const far = way.length();
    if (far > RUNTS.hop.long) r.to.copy(r.from).addScaledVector(way, RUNTS.hop.long / far);
    r.yaw = Math.atan2(way.x, way.z);
    this.set(r, "hop");
  }

  /** A blow of the hunter. Returns those it met: the nearest, or with a heavy one all in front. */
  struck(me: Fighter, move: Move, look: Vector3) {
    const isHeavy = move !== "quick";
    way.copy(look).setY(0).normalize();
    const near = this.standing
      .map((r) => ({ r, far: flat(r.pos, me.pos) }))
      .filter(({ r, far }) => {
        if (far > RUNTS.reach || me.pos.y - r.pos.y > 5) return false;
        side.copy(r.pos).sub(me.pos).setY(0).normalize();
        return far < 2 || side.dot(way) > 0.2;
      })
      .sort((p, q) => p.far - q.far)
      .slice(0, isHeavy ? RUNTS.count : 1);
    return near.map(({ r }) => {
      r.health -= isHeavy ? RUNTS.heavy : RUNTS.light;
      side.copy(r.pos).sub(me.pos).setY(0).normalize();
      r.from.copy(r.pos).setY(0);
      r.to.copy(r.from).addScaledVector(side, r.health > 0 ? 1.8 : isHeavy ? 7 : 4);
      this.set(r, r.health > 0 ? "struck" : "dead");
      return r;
    });
  }

  /** Three come up out of the surf before this place, and go for it. */
  raid(at: Vector3) {
    this.goal.copy(at);
    this.when[1] = this.time;
  }
  /** More of a wave that has begun are about to come up. */
  get isComing() {
    return this.all.some((r) => r.mood === "under" && this.time > this.when[r.wave]);
  }
  /** None of those that attack the camp is left. */
  get isBeaten() {
    return this.all.every((r) => r.wave !== 1 || r.health <= 0);
  }
  /** The last ones come up after `wait` seconds, on the way to a plate that is this `far`. */
  moveOn(wait: number, far: number) {
    if (far < RUNTS.far) this.set(this.all[this.all.length - 1], "gone");
    this.when[2] = this.time + wait;
  }
  /** Those up to this wave go back under. */
  leave(wave = 2) {
    for (const r of this.all)
      if (r.wave <= wave && r.health > 0 && r.mood !== "gone" && r.mood !== "sink")
        this.set(r, r.mood === "under" ? "gone" : "sink");
  }
}

const flat = (p: Vector3, q: Vector3) => Math.hypot(p.x - q.x, p.z - q.z);
