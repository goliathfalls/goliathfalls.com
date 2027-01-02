import { Quaternion, Vector3 } from "three";
import { type Axis, type Box, type Face, faceNormal, nearestFace, random, rayBox } from "./boxes";
import { hang, haste, link, tame } from "./cable";
import { type Building, CAMP, Camp } from "./camp";
import { type Contact, contact, Solids } from "./collide";
import type { Colossus } from "./colossus";
import { Fighter, type Input, idle } from "./fighter";
import { type Friend, type FriendEvent, friendOf } from "./friend";
import { PLAIN_RIG } from "./gear";
import { Giant, type GiantEvent, type Plate } from "./giant";
import { Hushbill } from "./hushbill";
import { Keelpicker } from "./keelpicker";
import type { Act, Footing } from "./moves";
import { HERE, Opening, type OpeningEvent } from "./opening";
import { addArmour, faceOf, findWay, type Hold, type Route, routeOf, sideOf } from "./route";
import { bite, canWrench, type Feel, feelOf, hangOff, mark, type Stage, stageOf } from "./stages";
import { NO_PERKS, type Perks } from "./town";
import { T } from "./tuning";
import type { Move } from "./weapons";

export interface Ring {
  id: number;
  at: Vector3;
  radius: number;
  max: number;
  damage: number;
}

/** What of the giant came down. */
type Hit = Extract<GiantEvent, { type: "impact" }>["kind"];

export type WorldEvent =
  | { type: "impact"; kind: Hit; at: Vector3; size: number }
  /** The hook leaves the belt. */
  | { type: "throw"; who: number }
  | { type: "hook"; at: Vector3; plate: boolean }
  | { type: "miss" }
  | { type: "rip"; plate: Plate; at: Vector3 }
  | { type: "mend"; plate: Plate }
  /** The first hunt: the giant has come close to the town. */
  | { type: "near" }
  | { type: "breath"; part: "whistle" | "gulp" | "hush" }
  | { type: "snap"; who: number }
  | { type: "hurt"; who: number; damage: number }
  | { type: "fell"; who: number; at: Vector3 }
  | { type: "haul"; who: number; at: Vector3; caught: boolean }
  | { type: "strike"; who: number; at: Vector3; hit: boolean }
  // What happens in a fight with moves, each thing as its own event.
  /** The wind-up of a held blow begins, and is full. */
  | { type: "windup"; who: number; move: Move }
  | { type: "wound"; who: number; move: Move }
  /** A move begins. `index` counts the blows of a chain. */
  | { type: "begin"; who: number; move: Move; index: number; weight: number }
  /** A move hits. `speed` is how fast the fighter flew into it. */
  | {
      type: "blow";
      who: number;
      move: Move;
      at: Vector3;
      on: "armour" | "stone";
      weight: number;
      feel: Feel;
      speed: number;
      /** Cut through an open seam. */
      seam: boolean;
    }
  /** A move hits nothing. */
  | { type: "whiff"; who: number; move: Move; at: Vector3 }
  /** The last blow of a chain opened a seam in a plate. */
  | { type: "seam"; who: number; plate: Plate; at: Vector3 }
  /** A blow of the giant just missed this fighter. */
  | { type: "evaded"; who: number }
  /** A plate changes its state. */
  | { type: "stage"; plate: Plate; from: Stage; to: Stage }
  | Extract<GiantEvent, { type: "warn" }>
  | Extract<GiantEvent, { type: "bared" }>
  | Extract<GiantEvent, { type: "wiped" }>
  /** Its hand came down on its own body. */
  | { type: "slap"; at: Vector3 }
  | { type: "thrown"; who: number }
  | { type: "flow"; who: number; part: Flow; speed: number }
  | { type: "roar" }
  | { type: "knees" }
  | { type: "call" }
  /** A giant you spared on an earlier map. */
  | ({ type: "friend" } & FriendEvent)
  /** A giant that hunts by sound turns toward this noise. */
  | { type: "heard"; at: Vector3; loud: number; fresh: boolean }
  | { type: "takeover"; who: number }
  /** Someone found a way into the body on the shore. */
  | { type: "enter"; who: number }
  /** Someone walked through the portal. */
  | { type: "onward"; who: number }
  | OpeningEvent
  /** Breakpalm stepped or fell on something of the camp. */
  | { type: "crush"; what: Building }
  | { type: "won" }
  | { type: "lost"; why: "town" | "company" };

/** What a fast hunter just did. The sound and the picture follow it. */
export type Flow = "launch" | "chain" | "release" | "run" | "vault" | "leap" | "land";

export interface Aim {
  box: Box;
  plate: Plate | null;
  face: Face;
  point: Vector3;
  distance: number;
}

const UP = new Vector3(0, 1, 0);
const a = new Vector3();
const b = new Vector3();
const c = new Vector3();
const n = new Vector3();
const fwd = new Vector3();
const right = new Vector3();

/**
 * One battle. It holds every rule, needs no graphics and advances in fixed steps, so the same
 * code can run in the browser, in a test or on a server that hosts one instance of the hunt.
 */
export class World {
  readonly giant: Colossus;
  readonly fighters: Fighter[] = [];
  /** The giants you spared. Each answers the horn once, and only in the last hunt. */
  readonly friends: Friend[] = [];
  rings: Ring[] = [];
  events: WorldEvent[] = [];
  time = 0;
  reserves: number = T.company.reserves;
  /** "calm": the giant lies on the shore, dead or spared, and people walk and climb it as they like. */
  outcome: "fighting" | "won" | "lost" | "calm" = "fighting";
  callLeft = 0;
  callWait = 0;
  /** The first minute of a first visit, or null in every other hunt. */
  opening: Opening | null = null;
  private perks: Perks = NO_PERKS;
  private ringId = 0;
  private onBody = 0;
  private ringWait = 0;
  private attacks = 0;
  private readonly rand: () => number;
  private readonly inputs = new Map<number, Input>();

  /** Set from outside, once everyone has gathered enough. */
  portalOpen = false;
  /** Seconds the company has been bringing goods to the portal. */
  private carried = 0;
  private readonly side: number;
  /** Stone and armour as every movement meets them. */
  private readonly solids: Solids;
  /** The same with the wider room a body needs in free flight. */
  private readonly wide: Solids;
  private isStale = true;

  /** `map` picks the giant: 0 is Breakpalm, 1 is Keelpicker, 2 is Hushbill. */
  constructor(
    seed = 1,
    readonly map = 0,
    size: number = T.company.size,
    /** The first hunt of a village against Breakpalm is milder. See `T.first`. */
    readonly isFirst = false,
  ) {
    this.side = seed % 2 ? 1 : -1;
    this.giant = map === 2 ? new Hushbill() : map === 1 ? new Keelpicker() : new Giant(isFirst);
    this.rand = random(seed);
    // In a fight built around cutting the whole body stays in the open, where the camera finds it.
    const { off, tall } = this.giant.isDirect ? T.cut : T.fighter.hug;
    this.solids = new Solids(off, tall);
    this.camp = this.giant instanceof Giant ? new Camp() : null;
    this.wide = new Solids(T.fighter.room, tall);
    for (let i = 0; i < size; i++) {
      const f = new Fighter(i);
      this.place(f, true);
      f.brain.nerve = this.rand();
      this.fighters.push(f);
    }
  }

  /** Plays the opening. Only before the first step, and only against Breakpalm. */
  playOpening() {
    const me = this.fighters.find((f) => f.driver === "person");
    if (this.time === 0 && me && this.giant instanceof Giant)
      this.opening ??= new Opening(this, me);
  }

  /** Ends the first part of the opening at once. */
  skipOpening() {
    this.opening?.skip();
  }
  /** What people built on this shore. Only the first one has a camp. */
  readonly camp: Camp | null;
  /** Who knows the hunt already begins at the camp, before the first step. */
  startAtCamp() {
    const me = this.fighters.find((f) => f.driver === "person");
    if (this.time === 0 && me && !this.opening && this.giant instanceof Giant)
      me.pos.copy(CAMP.at).add(HERE);
  }

  /** What the town gives. It may grow during the hunt, when a building is finished. */
  supply(perks: Perks) {
    this.reserves += perks.reserves - this.perks.reserves;
    this.perks = perks;
  }

  /** Brings the giants spared on these maps into the last hunt. */
  invite(maps: number[]) {
    if (!(this.giant instanceof Hushbill)) return;
    for (const map of maps) {
      const friend = friendOf(map);
      if (friend && !this.friends.some((f) => f.map === map)) this.friends.push(friend);
    }
  }
  /** The one that would come if you called now. They never come both at once. */
  get nextFriend() {
    if (this.friends.some((f) => f.state === "coming" || f.state === "helping")) return null;
    return this.friends.find((f) => f.state === "away") ?? null;
  }
  private stepFriends(dt: number) {
    if (!(this.giant instanceof Hushbill)) return;
    for (const f of this.friends) {
      f.step(this.giant, dt);
      for (const e of f.events.splice(0)) this.events.push({ type: "friend", ...e });
    }
  }
  /** Everything a hook bites into and nobody walks through. */
  private *stones() {
    yield* this.giant.parts;
    for (const f of this.friends) yield* f.parts;
  }

  /** The solids where they are now. */
  private get solid() {
    if (this.isStale) this.refresh();
    return this.solids;
  }
  private refresh() {
    this.isStale = false;
    const g = this.giant;
    for (const s of [this.solids, this.wide]) {
      s.clear();
      for (const box of this.stones()) if (!g.strikes(box)) s.add(box);
      for (const p of g.plates) if (!p.broken && !g.strikes(p.part)) addArmour(s, p, g.isDirect);
    }
  }
  private get air() {
    if (this.isStale) this.refresh();
    return this.wide;
  }

  /** A person takes over a computer fighter. Returns null when every slot has a person. */
  join(): Fighter | null {
    const f =
      this.fighters.find((x) => x.driver === "computer" && x.alive) ??
      this.fighters.find((x) => x.driver === "computer");
    if (!f) return null;
    f.driver = "person";
    f.release();
    f.brain.plate = null;
    this.inputs.set(f.id, idle());
    return f;
  }
  /** The person leaves and the computer carries on with the same fighter. */
  leave(id: number) {
    const f = this.fighters[id];
    f.driver = "computer";
    f.rig = PLAIN_RIG;
    f.moves.drop();
    f.course = null;
    f.release();
    if (f.state === "tether") f.state = "air";
    this.inputs.delete(id);
  }
  send(id: number, input: Input) {
    if (this.fighters[id]?.driver === "person") this.inputs.set(id, input);
  }

  private place(f: Fighter, start = false) {
    const g = this.giant.body.z;
    const z = start
      ? this.giant.start + this.rand() * 34
      : Math.min(T.field.town - 10, g + 130 + this.rand() * 30);
    f.pos.set((this.rand() - 0.5) * 130, 0, z);
    f.vel.set(0, 0, 0);
    f.state = "ground";
    f.health = 100;
    f.on = null;
    f.route = f.left = null;
    f.facing = Math.PI;
    f.sinceHurt = 99;
    f.release();
  }

  /** What a hook thrown from `from` toward `dir` would catch. */
  aimAt(
    from: Vector3,
    dir: Vector3,
    range: number = T.hook.range,
    assist: number = T.hook.assist,
  ): Aim | null {
    let best: Aim | null = null;
    const face: Face = { axis: 0, sign: 1 };
    const test = (box: Box, plate: Plate | null) => {
      const t = rayBox(from, dir, box, range, face);
      if (t >= 0 && (!best || t < best.distance))
        best = {
          box,
          plate,
          face: { ...face },
          point: new Vector3().copy(from).addScaledVector(dir, t),
          distance: t,
        };
    };
    for (const p of this.stones()) if (!this.giant.strikes(p)) test(p, null);
    for (const p of this.giant.plates) if (!p.broken && !this.giant.strikes(p.part)) test(p.box, p);
    const hit = best as Aim | null;
    if (hit?.plate || assist <= 0) return hit;
    // A little help: a plate just beside the crosshair wins over bare stone.
    let helped: Aim | null = null;
    let closest = assist;
    for (const p of this.giant.plates) {
      if (p.broken || this.giant.strikes(p.part)) continue;
      a.copy(p.box.pos).sub(from);
      const dist = a.length();
      if (dist > range) continue;
      const along = a.dot(dir);
      b.copy(from).addScaledVector(dir, along);
      p.open(p.box.toLocal(b, c));
      c.clamp(n.copy(p.box.half).negate(), p.box.half);
      p.box.toWorld(c, b);
      a.copy(b).sub(from);
      const d = a.length();
      const angle = a.divideScalar(d || 1).angleTo(dir);
      if (angle > closest) continue;
      // The plate has to be visible from here.
      const wall = this.firstPart(from, a, d - 0.5);
      if (wall) continue;
      closest = angle;
      helped = {
        box: p.box,
        plate: p,
        face: nearestFace(c, p.box.half),
        point: b.clone(),
        distance: d,
      };
    }
    return helped ?? hit;
  }

  /**
   * What a hook catches when thrown by someone who clings to `own`. The part under them and its
   * plate only count further along, so a throw up the body gets past the edge beside the hand.
   */
  aimPast(own: Box, from: Vector3, dir: Vector3, range: number): Aim | null {
    const start = from.clone().addScaledVector(dir, T.cut.past);
    const isOwn = (box: Box) =>
      box === own || this.giant.plates.some((p) => p.box === box && p.part === own);
    const near = this.aimAt(from, dir, range);
    if (near && (!isOwn(near.box) || near.distance > T.cut.past)) return near;
    // Plates further on, close to the line of the throw and with an open way to them, come first.
    let best: Aim | null = null;
    let least: number = T.cut.along;
    const feet = from.clone().setY(from.y - 1.7);
    for (const p of this.giant.plates) {
      if (p.broken || p.part === own || this.giant.strikes(p.part)) continue;
      const at = this.seat(p, from, new Vector3());
      const way = at.clone().sub(from);
      const d = way.length();
      if (d > range || d < T.cut.past) continue;
      const angle = way.divideScalar(d).angleTo(dir);
      // Of two plates in one line, the nearer one.
      const score = angle + d / 200;
      if (angle >= T.cut.along || score >= least || !this.isClear(from, at, p, own)) continue;
      // Behind the limb held: only when there is a way round it.
      if (!this.plan(feet, p.part, p, at, 1)) continue;
      least = score;
      best = {
        box: p.box,
        plate: p,
        face: nearestFace(p.box.toLocal(at, c), p.box.half),
        point: at,
        distance: d,
      };
    }
    if (best) return best;
    if (this.met(start, 0)) return null;
    const far = this.aimAt(start, dir, range - T.cut.past);
    if (far && !this.plan(feet, far.plate?.part ?? far.box, far.plate, far.point, 1)) return null;
    if (far) far.distance += T.cut.past;
    return far;
  }

  /** Stone just beside the crosshair, for a throw in full flight that would miss. */
  grabAt(from: Vector3, dir: Vector3, range: number): Aim | null {
    for (const wide of [0.5, 1])
      for (let i = 0; i < 8; i++) {
        const turned = (i / 8) * Math.PI * 2;
        a.copy(dir).cross(UP).normalize();
        b.copy(a).cross(dir);
        const way = new Vector3()
          .copy(dir)
          .addScaledVector(a, Math.cos(turned) * wide * T.swing.assist)
          .addScaledVector(b, Math.sin(turned) * wide * T.swing.assist)
          .normalize();
        const aim = this.aimAt(from, way, range, 0);
        if (aim) return aim;
      }
    return null;
  }

  private firstPart(from: Vector3, dir: Vector3, range: number) {
    for (const p of this.stones()) if (rayBox(from, dir, p, range) >= 0) return p;
    return undefined;
  }

  /** The hunt is over. The body, dead or spared, stays on the map, and the hunt becomes a place to explore. */
  rest(spared = false) {
    this.outcome = "calm";
    this.rings = [];
    this.callLeft = 0;
    this.giant.lieDown(spared ? "asleep" : "dead");
    this.isStale = true;
    for (const f of this.fighters) {
      this.place(f);
      f.brain.plate = null;
      f.brain.think = 0;
      if (f.driver === "computer") f.pos.x = (this.rand() - 0.5) * 2 * T.field.halfWidth;
      else this.stepOut(f);
    }
  }
  /** Stand in front of the open chest, looking up at what you brought down. */
  stepOut(f: Fighter) {
    f.pos.set(this.giant.body.x, 0, this.giant.body.z + this.giant.front);
    f.vel.set(0, 0, 0);
    f.state = "ground";
    f.on = null;
    f.release();
  }
  /** The way into the body: a split on its back that can only be reached by climbing. */
  mouth(out: Vector3) {
    return this.giant.split(out);
  }

  /** The company runs the last stretch to the portal with what it found in the body. */
  fillPortal() {
    const C = T.carry;
    const gate = this.portal(new Vector3());
    const way = b.set(this.giant.body.x, 0, this.giant.body.z + this.giant.front).sub(gate);
    const far = way.setY(0).length() - C.ahead - C.near;
    way.normalize();
    const crew = this.fighters.filter((f) => f.driver === "computer").slice(0, C.people);
    for (const [i, f] of crew.entries()) {
      f.release();
      f.vel.set(0, 0, 0);
      f.state = "ground";
      f.isCarrying = true;
      f.pos.copy(gate).addScaledVector(way, C.near + (far * i) / (C.people - 1));
      f.pos.x += way.z * ((i % 3) - 1) * C.wide;
      f.pos.z -= way.x * ((i % 3) - 1) * C.wide;
      f.brain.goal.copy(gate);
      f.brain.think = C.most;
    }
    this.carried = 0;
  }
  /** How much of it is there, from 0 to 1. */
  get filled() {
    return 1 - this.fighters.filter((f) => f.isCarrying).length / T.carry.people;
  }
  private unload(dt: number) {
    this.carried += dt;
    for (const f of this.fighters) {
      if (!f.isCarrying) continue;
      if (flat(f.pos, f.brain.goal) > T.carry.drop && this.carried < T.carry.most) continue;
      f.isCarrying = false;
      f.brain.think = 1;
    }
  }

  /** The foot of the portal. It hides on one of the two sides of the body. */
  portal(out: Vector3) {
    return this.giant.gate(this.side, out);
  }

  step() {
    const dt = T.step;
    this.events = [];
    this.isStale = true;
    if (this.outcome === "calm") {
      this.time += dt;
      if (this.giant.mood === "asleep") this.giant.step(dt);
      this.unload(dt);
      for (const f of this.fighters) {
        if (f.driver === "person") {
          this.stepPerson(f, this.inputs.get(f.id) ?? idle(), dt);
          if (f.state === "climb" && f.pos.distanceTo(this.mouth(a)) < T.body.reach)
            this.events.push({ type: "enter", who: f.id });
          if (this.portalOpen && f.pos.distanceTo(this.portal(a)) < T.portal.reach)
            this.events.push({ type: "onward", who: f.id });
        } else this.stepComputer(f, dt);
      }
      return;
    }
    if (this.outcome !== "fighting") {
      this.giant.step(dt);
      this.tread();
      // Nobody moves any more, so nobody hangs on a cable either.
      for (const f of this.fighters) {
        if (f.hook) f.letGo();
        f.course = f.route = null;
      }
      return;
    }
    this.time += dt;
    this.callLeft = Math.max(0, this.callLeft - dt);
    this.callWait = Math.max(0, this.callWait - dt);
    this.opening?.before(dt);
    this.giant.step(dt);
    this.stepFriends(dt);
    this.hearGiant();
    this.stepRings(dt);
    for (const f of this.fighters) {
      if (f.state === "down") this.stepDown(f, dt);
      else if (f.driver === "person") {
        const input = this.inputs.get(f.id) ?? idle();
        this.stepPerson(f, this.opening?.steer(f, input) ?? input, dt);
      } else if (!this.opening?.gathers(f, dt)) this.stepComputer(f, dt);
    }
    if (this.giant.spills)
      for (const f of this.fighters) if (f.driver === "person" && f.onGiant) this.throwOff(f, 15);
    this.blow(dt);
    this.sweepHits();
    this.opening?.after(dt);
    this.tread();
    this.listen(dt);
    this.remind();
    this.giant.feel(this.fighters, this.callLeft > 0);
    this.decide(dt);
    // Again, for what the hunters and its own decision made the giant do.
    this.hearGiant();
    this.isStale = true;
    if (this.giant.mood === "arrived") this.finish("lost", "town");
  }

  /** What of the camp the giant steps or falls on breaks. It changes nothing in the fight. */
  private tread() {
    for (const what of this.camp?.step(this.giant.parts) ?? [])
      this.events.push({ type: "crush", what });
  }

  private finish(outcome: "won" | "lost", why: "town" | "company" = "town") {
    if (this.outcome !== "fighting") return;
    this.outcome = outcome;
    this.events.push(outcome === "won" ? { type: "won" } : { type: "lost", why });
  }

  /** Takes what the giant has said since the last time, so that each call is heard once. */
  private hearGiant() {
    for (const e of this.giant.events.splice(0)) {
      if (e.type === "roar") this.events.push({ type: "roar" });
      else if (e.type === "fall") this.events.push({ type: "knees" });
      else if (
        e.type === "mend" ||
        e.type === "breath" ||
        e.type === "warn" ||
        e.type === "bared" ||
        e.type === "near"
      )
        this.events.push(e);
      else if (e.type === "wiped") {
        this.events.push(e);
        for (const f of this.fighters) this.evade(f, e.at);
      } else if (e.type === "slap") this.slapped(e.at, e.hand, e.out, e.on);
      else {
        const h = T.hit[e.kind];
        this.events.push({ type: "impact", kind: e.kind, at: e.at, size: h.ring });
        this.rings.push({
          id: this.ringId++,
          at: e.at,
          radius: h.radius,
          max: h.ring,
          damage: h.ringDamage,
        });
        for (const f of this.fighters) {
          if (f.alive && f.pos.y < 3 && !f.safe && flat(f.pos, e.at) < h.radius)
            this.hurt(f, h.damage, e.at, 24);
          else if (this.cuts && (e.kind === "stomp" || e.kind === "slam")) this.evade(f, e.at);
        }
        // Walking shakes nobody off a giant you are meant to stick to. Only a stomp does.
        const isCalm = e.kind === "step" && this.giant.isDirect;
        if (!isCalm && e.kind !== "slam" && e.kind !== "stab" && e.kind !== "knuckle")
          this.jolt(e.at);
      }
    }
  }

  /** Its own hand. Whoever is gone in time lets it break its own armour. */
  private slapped(at: Vector3, hand: Box, out: Vector3, on: Box) {
    const S = T.hit.slap;
    this.events.push({ type: "slap", at });
    let isCaught = false;
    for (const f of this.fighters) {
      if (!f.alive || f.driver !== "person") continue;
      if (f.pos.distanceTo(at) < S.radius) {
        isCaught = true;
        // Off the body and into the open, never through it.
        this.hurt(f, S.damage, f.pos.clone().addScaledVector(out, -5), 22);
        if (f.alive) this.escape(f, f.vel).multiplyScalar(22);
      } else this.evade(f, at);
    }
    // It only breaks its own armour when it misses.
    if (isCaught) return;
    for (const p of this.giant.plates)
      if (!p.broken && p.part !== hand && this.edge(p, at, b).distanceTo(at) < S.radius * 0.8)
        this.tear(p, S.tear);
    this.giant.missed(on);
  }

  private evade(f: Fighter, at: Vector3) {
    if (!f.alive || f.driver !== "person" || f.sinceHurt < 0.5 || !f.moves.hasLeapt) return;
    if (f.on && this.giant.jolts(f.on.box, at)) return;
    if (flat(f.pos, at) > T.slap.near || f.moves.isClose) return;
    f.moves.missed();
    this.events.push({ type: "evaded", who: f.id });
  }

  /** A step shakes whoever hangs on that leg without bracing. */
  private jolt(at: Vector3) {
    for (const f of this.fighters) {
      if (f.state !== "climb" || !f.on || f.driver !== "person") continue;
      if (!this.giant.jolts(f.on.box, at)) continue;
      if (!this.inputs.get(f.id)?.brace) this.throwOff(f, this.cuts ? T.hit.thrown : 9);
    }
  }

  private stepRings(dt: number) {
    for (const r of this.rings) {
      const before = r.radius;
      r.radius += T.hit.ringSpeed * dt;
      for (const f of this.fighters) {
        if (!f.alive || f.pos.y > 1.5 || f.onGiant) continue;
        const d = flat(f.pos, r.at);
        if (d < before - 1 || d > r.radius || f.lastRing === r.id) continue;
        f.lastRing = r.id;
        if (!f.safe) this.hurt(f, r.damage, r.at, 11);
        else if (this.cuts) this.evade(f, f.pos);
      }
    }
    this.rings = this.rings.filter((r) => r.radius < r.max);
  }

  /** Its breath drags along whoever has not planted the lance or hooked something. */
  private blow(dt: number) {
    const { gullet } = this.giant;
    if (!gullet) return;
    for (const f of this.fighters) {
      if (f.state !== "ground" && f.state !== "air") continue;
      const planted =
        f.driver === "person" ? !!this.inputs.get(f.id)?.brace : f.brain.nerve < T.company.brave;
      if ((planted && f.state === "ground") || f.safe || !this.giant.wind(f.pos, a)) continue;
      gone.copy(f.pos).addScaledVector(a, dt);
      // The limbs have moved already in this step: only where they are now counts.
      const share = f.state === "air" && f.driver === "person" ? this.solid.cast(f.pos, gone) : 1;
      f.pos.lerp(gone, share);
      if (f.sinceHurt > 0.8 && f.pos.y < 12 && flat(f.pos, gullet.at) < gullet.radius)
        this.hurt(f, gullet.damage, gullet.at, 30);
    }
  }

  private sweepHits() {
    const hand = this.giant.sweeper;
    if (!hand) return;
    hand.velocityAt(a.set(0, 0, 0), T.step, b);
    if (b.length() < 22 || hand.pos.y > 12) return;
    for (const f of this.fighters)
      if (f.alive && f.pos.y < 9 && !f.safe && !f.onGiant && f.sinceHurt > 0.8)
        if (flat(f.pos, hand.pos) < this.giant.sweep.radius)
          this.hurt(f, this.giant.sweep.damage, hand.pos, 26);
  }

  private decide(dt: number) {
    const g = this.giant;
    const people = this.fighters.filter((f) => f.driver === "person" && f.alive);
    this.onBody = people.some((f) => f.onGiant) ? this.onBody + dt : Math.max(0, this.onBody - dt);
    if (g.mood === "walk" && g.crippled > g.kneels) {
      g.kneels++;
      g.setMood("kneel");
      return;
    }
    if (this.opening?.holdsBack) {
      this.onBody = 0;
      return;
    }
    // Whoever cuts it is answered in mid stride, without waiting for its turn to attack.
    if (g.isDirect && g.answerRiders(people, this.onBody)) this.onBody = 0;
    if (!g.canAct) return;
    if (!g.isDirect && g.answerRiders(people, this.onBody)) return;
    if (!g.isDirect && this.onBody > T.giant.patienceOnBody) {
      this.onBody = 0;
      g.setMood("shake");
      return;
    }
    this.attacks++;
    if (g.tired(this.attacks)) {
      g.setMood("rest");
      return;
    }
    const target = this.pickTarget(people);
    if (target) g.answer(target, this.rand);
  }

  /** A noise only counts when it is louder than what the giant still remembers. */
  private noise(at: Vector3, loud: number, who: number, call = false) {
    const g = this.giant;
    if (!g.listens) return;
    const near = loud / (1 + flat(at, g.body) / T.noise.half);
    const h = g.heard;
    // The same one again only has to keep it up. Another one has to drown it out.
    if (near < h.loud * (who === h.who ? 1 : 1.2)) return;
    const moved = flat(at, h.at) > 12 || who !== h.who;
    if (call || this.ringWait <= 0 || (moved && loud >= 1 && this.ringWait < T.noise.ring / 2)) {
      this.ringWait = T.noise.ring;
      this.events.push({ type: "heard", at: at.clone().setY(0), loud, fresh: true });
    }
    h.at.copy(at).setY(0);
    h.loud = near;
    h.who = who;
    h.call = call;
  }

  private listen(dt: number) {
    const h = this.giant.heard;
    this.ringWait -= dt;
    h.loud *= 0.5 ** (dt / T.noise.forget);
    if (!this.giant.listens) h.loud = 0;
    for (const f of this.fighters) {
      if (f.state !== "ground") continue;
      const loud =
        f.driver === "computer" ? T.noise.company : f.dodge > 0 ? T.noise.dodge : T.noise.run;
      // Anything faster than a quiet walk splashes.
      if (Math.hypot(f.vel.x, f.vel.z) > T.fighter.quiet + 1) this.noise(f.pos, loud, f.id);
    }
  }

  /** While it remembers a person's noise, a ring marks the spot it will strike at. */
  private remind() {
    const h = this.giant.heard;
    const person = this.fighters.some((f) => f.id === h.who && f.driver === "person");
    if (!person || h.loud < 0.15 || this.ringWait > 0) return;
    this.ringWait = T.noise.ring;
    const loud = h.call ? T.noise.call / 2 : T.noise.run;
    this.events.push({ type: "heard", at: h.at.clone(), loud, fresh: false });
  }

  private pickTarget(people: Fighter[]): Vector3 | null {
    const g = this.giant;
    if (g.listens) return g.heard.loud > 0.02 && g.reaches(g.heard.at) ? b.copy(g.heard.at) : null;
    const pool =
      this.callLeft > 0 || this.rand() < 0.3 || people.length === 0
        ? this.fighters.filter((f) => f.alive && f.driver === "computer")
        : people;
    const near = pool.filter((f) => f.pos.y < 6 && this.giant.reaches(f.pos));
    const pick = near[Math.floor(this.rand() * near.length)];
    return pick ? b.copy(pick.pos) : null;
  }

  private hurt(f: Fighter, damage: number, from: Vector3, push: number) {
    const held = f.on;
    f.health -= damage;
    f.sinceHurt = 0;
    f.loose = 99;
    f.moves.drop();
    f.course = null;
    f.route = null;
    f.release();
    f.on = null;
    this.events.push({ type: "hurt", who: f.id, damage });
    if (f.health <= 0) {
      f.state = "down";
      f.downFor = 0;
      this.events.push({ type: "fell", who: f.id, at: f.pos.clone() });
      return;
    }
    a.copy(f.pos).sub(from).setY(0).normalize();
    f.vel
      .copy(a)
      .multiplyScalar(push)
      .setY(push * 0.42);
    f.state = "air";
    f.airTime = 0;
    if (held) this.kickOff(f, held);
  }

  /** Where a body was, taken along by `box` since the last step. */
  private takenAlong(p: Vector3, box: Box, to: Vector3) {
    to.copy(p).sub(box.prevPos).applyQuaternion(undo.copy(box.prevQuat).invert());
    return box.toWorld(to, to);
  }

  /** The limb has moved on in this step. Whoever lets go of it now goes along first. */
  private goAlong(f: Fighter, box: Box, dt: number) {
    began.copy(f.pos);
    this.takenAlong(began, box, f.pos);
    this.solid.move(began, f.pos, null, dt, met);
  }

  private throwOff(f: Fighter, damage: number) {
    const held = f.on;
    const face = f.on ? faceNormal(f.on.face, f.on.box, n) : n.set(0, 0, 1);
    f.on = null;
    f.release();
    f.moves.drop();
    f.course = null;
    f.vel.copy(face).multiplyScalar(13).addScaledVector(UP, 7);
    f.state = "air";
    f.airTime = 0;
    this.kickOff(f, held);
    f.health = Math.max(5, f.health - damage);
    f.sinceHurt = 0;
    this.events.push({ type: "thrown", who: f.id });
  }

  /**
   * Off the limb `held` into the air. The way leads away from it, and where stone is close ahead
   * it bends toward the open.
   */
  private kickOff(f: Fighter, held: Fighter["on"]) {
    f.route = null;
    if (!held) return;
    f.left = held.box;
    const speed = f.vel.length();
    if (speed < 1e-3) return;
    const away = faceNormal(held.face, held.box, new Vector3());
    // Never back into what was just left.
    const least = Math.min(speed * 0.4, 5);
    const outward = f.vel.dot(away);
    if (outward < least) f.vel.addScaledVector(away, least - outward).setLength(speed);
    this.open(f, f.vel, away);
  }

  /** Bends the velocity `vel` of a take-off toward open air when stone stands right ahead. */
  private open(f: Fighter, vel: Vector3, away: Vector3) {
    const s = this.air;
    const speed = vel.length();
    const want = vel.clone().divideScalar(speed);
    const reach = 6;
    const room = (way: Vector3) =>
      s.cast(f.pos, gone.copy(f.pos).addScaledVector(way, reach)) * reach;
    let most = room(want);
    if (most >= reach / 2) return;
    let best = want;
    const side = new Vector3().crossVectors(away, UP);
    if (side.lengthSq() < 0.05) side.set(1, 0, 0);
    side.normalize();
    const up = new Vector3().crossVectors(side, away).normalize();
    for (const tilt of [0.5, 1, 1.6])
      for (let i = 0; i < 8; i++) {
        const turn = (i / 8) * Math.PI * 2;
        const way = away
          .clone()
          .addScaledVector(side, Math.cos(turn) * tilt)
          .addScaledVector(up, Math.sin(turn) * tilt)
          .normalize();
        // The nearest open way to the one wanted.
        const score = room(way) + 3 * way.dot(want) - 3;
        if (score > most) {
          most = score;
          best = way;
        }
      }
    vel.copy(best).multiplyScalar(speed);
  }

  private stepDown(f: Fighter, dt: number) {
    f.downFor += dt;
    f.pos.y = Math.max(0, f.pos.y - 20 * dt);
    if (f.driver === "person") {
      // Carry on as the nearest computer fighter: the company is everyone's second life.
      if (f.downFor < 2) return;
      const next = this.fighters
        .filter((x) => x.driver === "computer" && x.alive)
        .sort((p, q) => flat(p.pos, f.pos) - flat(q.pos, f.pos))[0];
      if (next) {
        a.copy(f.pos);
        f.pos.copy(next.pos);
        f.vel.set(0, 0, 0);
        f.health = 100;
        f.state = "ground";
        f.sinceHurt = 99;
        f.facing = next.facing;
        next.pos.copy(a);
        next.release();
        next.state = "down";
        next.downFor = 0;
        this.events.push({ type: "takeover", who: f.id });
      } else this.finish("lost", "company");
      return;
    }
    if (f.downFor > T.company.respawn && this.reserves > 0) {
      this.reserves--;
      this.place(f);
    }
  }

  // ---------------------------------------------------------------- people

  private stepPerson(f: Fighter, input: Input, dt: number) {
    const F = T.fighter;
    const press = {
      hook: input.hook && !f.held.hook,
      strike: input.strike && !f.held.strike,
      dodge: input.dodge && !f.held.dodge,
      call: input.call && !f.held.call,
    };
    f.held = { hook: input.hook, strike: input.strike, dodge: input.dodge, call: input.call };
    f.dodge = Math.max(0, f.dodge - dt);
    f.dodgeWait = Math.max(0, f.dodgeWait - dt);
    f.strike = Math.max(0, f.strike - dt);
    f.transferWait = Math.max(0, f.transferWait - dt);
    f.loose += dt;
    f.sinceHurt += dt;
    if (f.sinceHurt > F.regenDelay) f.health = Math.min(100, f.health + F.regen * dt);

    if (press.call && this.callWait <= 0) {
      this.callLeft = T.call.time;
      this.callWait = T.call.cooldown - this.perks.cooldown;
      this.events.push({ type: "call" });
      if (this.giant instanceof Hushbill && !this.giant.low)
        // It comes from the other side, where you can see it.
        this.nextFriend?.answer(f.pos.x > this.giant.body.x ? -1 : 1, this.giant);
      this.noise(f.pos, T.noise.call, f.id, true);
    }
    if (press.hook && f.state !== "tether") {
      if (this.cuts) {
        f.moves.cancel();
        f.course = null;
      }
      this.throwHook(f, input);
    }
    if (f.hook && f.hook.flight > 0) {
      f.hook.flight -= dt;
      if (f.hook.flight <= 0) this.hookLands(f);
    } else if (f.hook && !input.hook && f.state === "tether") {
      if (f.hook.hanging) {
        f.letGo();
        this.flow(f, "release");
      } else {
        f.state = "ground";
        f.release();
      }
    } else if (f.hook?.isSet && f.hook.plate) {
      // It holds until you leap, throw again, or climb out of reach of the plate.
      if (
        f.state === "climb" &&
        this.edge(f.hook.plate, f.pos, b).distanceTo(f.pos) > f.cutter.reach
      )
        f.release();
    }
    const cuts = this.cuts;
    if (
      !cuts &&
      press.strike &&
      f.strike <= 0 &&
      f.state !== "zip" &&
      f.state !== "swing" &&
      f.state !== "tether"
    )
      this.hit(f, input);
    fwd.copy(input.look).setY(0).normalize();
    right.copy(fwd).cross(UP);
    if (cuts) {
      if (this.cutting(f, input, press.strike, press.dodge, dt)) press.dodge = false;
      f.strike = f.moves.busy;
      if (this.travel(f, input, dt)) {
        const w = T.field.halfWidth;
        f.pos.x = Math.min(w, Math.max(-w, f.pos.x));
        return;
      }
    }
    switch (f.state) {
      case "ground":
        this.walk(f, input, press.dodge, dt);
        break;
      case "air":
        this.fly(f, input, dt);
        break;
      case "zip":
        this.zip(f, press.dodge, dt);
        break;
      case "swing":
        this.swing(f, input, dt);
        break;
      case "climb":
        this.climb(f, input, press.dodge, dt);
        break;
      case "tether":
        this.pull(f, input, press.strike && !cuts, dt);
        break;
    }
    const w = T.field.halfWidth;
    f.pos.x = Math.min(w, Math.max(-w, f.pos.x));
    if (cuts) this.passing(f);
  }

  // ---------------------------------------------------------------- cutting

  /** Only a fight built around cutting has moves. After it the shore is as it was. */
  private get cuts() {
    return this.giant.isDirect && this.outcome === "fighting";
  }

  /** Reads the move the buttons ask for and carries it out. True when the leap was used up. */
  private cutting(f: Fighter, input: Input, press: boolean, leap: boolean, dt: number) {
    const { moves } = f;
    const w = f.cutter;
    const footing: Footing =
      f.state === "zip"
        ? "pulled"
        : f.state === "air"
          ? "air"
          : f.state === "swing" || (f.state === "tether" && f.hook?.hanging)
            ? "cable"
            : "firm";
    const held = f.hook?.plate;
    const speed = f.vel.length();
    // On the cable of a plate a strike pulls you in: fly to it, and cut when you arrive.
    if (
      press &&
      f.state === "tether" &&
      held &&
      !moves.isClose &&
      this.edge(held, f.pos, b).distanceTo(f.pos) > w.reach
    ) {
      f.vel.set(0, 0, 0);
      this.takeOff(f);
      f.state = "zip";
      f.on = null;
      f.strain = 0;
      this.flow(f, "launch");
      moves.draw();
      this.events.push({
        type: "begin",
        who: f.id,
        move: "arrive",
        index: 0,
        weight: w.arrive.weight,
      });
      return false;
    }
    const isLoose = !!held && f.hook!.flight <= 0 && canWrench(held);
    const isFar = isLoose && this.edge(held!, f.pos, b).distanceTo(f.pos) > w.reach;
    // From far off, the leap first draws you in. The kick that takes the plate comes there.
    if (leap && isFar && f.state !== "zip") {
      this.takeOff(f);
      f.state = "zip";
      f.on = null;
      f.strain = f.taut = 0;
      this.flow(f, "launch");
      moves.fetch();
      return true;
    }
    const sweeps = footing === "air" && !!this.sweepAt(f, input.look);
    const wasDrawn = moves.isDrawn;
    const passes = moves.passes;
    const landed = moves.step(
      input.strike,
      leap,
      {
        footing,
        speed,
        canDive:
          footing !== "firm" &&
          f.pos.y > T.cut.diveFrom &&
          (f.vel.y < 0 || input.look.y < -0.5) &&
          !(footing === "cable" && !!held && this.inReach(f, input.look) !== null),
        canRise: footing === "air" && !!this.wallNear(f, 14),
        canWrench: isLoose && !isFar,
        canSweep: sweeps,
        isAcross: Math.abs(input.x) > 0.5,
        // A hop from within reach is no flight in: the tap waits and lands as a blow.
        canArrive:
          footing === "pulled" &&
          !!held &&
          moves.run + this.edge(held, f.pos, b).distanceTo(f.pos) > w.reach,
        isComing: moves.isFleeing && this.giant.threatens(f),
      },
      dt,
    );
    const who = f.id;
    if (moves.isSpent) this.events.push({ type: "whiff", who, move: "pass", at: f.pos.clone() });
    if (moves.isDrawn && !wasDrawn)
      this.events.push({ type: "begin", who, move: "arrive", index: 0, weight: w.arrive.weight });
    if (moves.passes !== passes && !moves.started)
      this.events.push({ type: "begin", who, move: "pass", index: 0, weight: w.pass.weight });
    if (moves.isBegun) this.events.push({ type: "windup", who, move: "heavy" });
    if (moves.isFilled) this.events.push({ type: "wound", who, move: "heavy" });
    const { started } = moves;
    if (started) {
      const { move, index, weight } = started;
      this.events.push({ type: "begin", who, move, index, weight });
      this.set(f, started, input);
    }
    if (landed) this.lands(f, landed, input);
    if (!moves.act) f.course = null;
    return started?.move === "wrench";
  }

  /** Where a move that just began will carry the fighter. */
  private set(f: Fighter, act: Act, input: Input) {
    const w = f.cutter;
    const from = eye(f, new Vector3());
    f.course = null;
    f.route = null;
    const toward = (plate: Plate, to = from) => {
      const at = this.seat(plate, to, new Vector3());
      f.course = {
        box: plate.part,
        plate,
        local: plate.part.toLocal(at, new Vector3()),
        way: new Vector3(),
        from: f.pos.y,
      };
    };
    if (act.move === "dive") {
      const plate = this.ahead(f, input.look, w.dive.far, true) ?? this.under(f);
      // Down onto the lower half of it, so that the height counts.
      if (plate) {
        const { pos, half } = plate.box;
        const low = pos.y - Math.max(4, Math.max(half.x, half.y, half.z) * 0.7);
        toward(plate, from.clone().setY(Math.min(from.y, low)));
      } else {
        const way = input.look.clone();
        // A dive plunges: always steeper down than out.
        way.setY(Math.min(way.y, -1.2 * Math.max(0.3, Math.hypot(way.x, way.z))));
        f.course = {
          box: null,
          plate: null,
          local: new Vector3(),
          way: way.normalize(),
          from: f.pos.y,
        };
      }
      this.free(f);
      if (plate) this.aimFor(f, plate, f.course!);
    } else if (act.move === "pass") {
      const plate = this.sweepAt(f, input.look);
      if (!plate) {
        f.moves.arrive();
        return;
      }
      this.sweep(f, plate, input);
    } else if (act.move === "counter") {
      const plate = act.isClose
        ? this.back(f, input.look)
        : (this.inReach(f, input.look, w.reach * 2)?.plate ?? null);
      if (!plate || (f.state !== "air" && this.inReach(f, input.look))) {
        if (plate) toward(plate);
        f.moves.arrive();
        if (f.state === "ground") f.dodge = 0;
        return;
      }
      toward(plate);
      this.free(f);
      this.aimFor(f, plate, f.course!);
    } else if (act.move === "rise") {
      const plate = this.inReach(f, input.look, w.reach + 8)?.plate ?? null;
      const box = plate?.part ?? this.wallNear(f, 14);
      if (plate) {
        toward(plate);
        // Above the upper edge it slows, so that you end beside the plate.
        f.course!.from = plate.box.pos.y + Math.max(plate.box.half.y, 4);
        const face = faceOf(plate);
        if (face) {
          faceNormal(face, plate.box, f.course!.way);
          if (f.course!.way.y < 0.5) f.course!.from = plate.box.pos.y + plate.box.half.y * 0.6;
          else f.course!.way.set(0, 0, 0);
        }
      } else if (box) {
        const at = this.edgeOf(box, from, new Vector3());
        f.course = {
          box,
          plate: null,
          local: box.toLocal(at, new Vector3()),
          way: new Vector3(),
          from: f.pos.y,
        };
      }
      f.release();
    } else if (act.move === "wrench" && f.hook?.plate) {
      const { plate, local } = f.hook;
      const at = plate.box.toWorld(local, new Vector3());
      f.course = {
        box: plate.part,
        plate,
        local: plate.part.toLocal(at, new Vector3()),
        way: new Vector3(),
        from: f.pos.y,
      };
      // Kick off, away from the plate and up.
      const away = f.on ? faceNormal(f.on.face, f.on.box, new Vector3()) : from.clone().sub(at);
      if (away.lengthSq() < 0.5) plate.outward(from, away);
      away.normalize();
      const held = f.on;
      f.vel.copy(away).setY(Math.max(away.y, 0.3));
      this.escape(f, f.vel).multiplyScalar(w.wrench.speed);
      f.vel.y += 8;
      f.on = null;
      f.state = "air";
      this.kickOff(f, held);
      f.airTime = 0;
      f.loose = 0;
      f.strain = f.taut = 0;
      this.flow(f, "leap");
    }
  }

  /** The plate a tap in the air sweeps past: the one just left while it is near, else the one looked at. */
  private sweepAt(f: Fighter, look: Vector3) {
    const { far } = f.cutter.pass;
    const last = f.cut?.plate;
    if (last && !last.broken && !this.giant.strikes(last.part)) {
      const at = this.seat(last, f.pos, a);
      if (at.distanceTo(f.pos) < far && this.isClear(f.pos, at, last)) return last;
    }
    return this.ahead(f, look, far, false, T.cut.sweepAssist);
  }

  /** Lays out a flight across the face of a plate, just outside it. */
  private sweep(f: Fighter, plate: Plate, input: Input) {
    const { box } = plate;
    const { pass } = f.cutter;
    const face = faceOf(plate);
    const out = face
      ? faceNormal(face, box, new Vector3())
      : f.pos.clone().sub(box.pos).setY(0).normalize();
    if (out.lengthSq() < 0.5) out.set(0, 0, 1);
    const across = new Vector3().crossVectors(out, UP);
    if (across.lengthSq() < 0.05) across.set(input.look.x, 0, input.look.z);
    across.normalize();
    // The way the keys point, else on the way you already fly.
    const keys = fwd.clone().multiplyScalar(input.y).addScaledVector(right, input.x);
    const lean =
      keys.lengthSq() > 0.1 ? keys.dot(across) : f.vel.dot(across) + input.look.dot(across) * 5;
    if (lean < 0) across.negate();
    const wide = face ? Math.max(box.half.x, box.half.y, box.half.z) * 0.8 : box.half.x;
    // Over the middle of what is open.
    const at = plate.middle(new Vector3());
    at.y += Math.max(-box.half.y * 0.5, Math.min(box.half.y * 0.5, f.pos.y - at.y));
    at.addScaledVector(out, (face ? 0 : box.half.x) + 5);
    // Sloping down a little on the way out.
    across.y -= 0.25;
    across.normalize();
    const s = this.air;
    // Begin where there is room, on the side the hunter comes from if the middle has none.
    if (s.space(at, 1) < 0.5) {
      const seat = this.seat(plate, f.pos, new Vector3());
      const way = f.pos.clone().sub(seat).normalize();
      for (let k = 5; k >= 1.5; k -= 1) {
        at.copy(seat).addScaledVector(way, k);
        if (s.space(at, 1) >= 0.5) break;
      }
    }
    const end = (k: number) => at.clone().addScaledVector(across, k * (wide + 8));
    const ahead = s.cast(at, end(1));
    if (ahead < 1 && s.cast(at, end(-1)) > ahead) across.set(-across.x, across.y, -across.z);
    f.route = routeOf(findWay(s, f.pos, at, plate.part, undefined, this.offFrom(f.pos)) ?? []);
    f.course = {
      box: plate.part,
      plate,
      local: plate.part.toLocal(at, new Vector3()),
      way: across,
      from: f.pos.y,
      sweep: { speed: Math.min(T.swing.fast, Math.max(pass.speed, f.vel.length())), on: wide + 10 },
    };
    this.free(f);
  }

  /** The open way nearest to `want`, as a unit vector. */
  private escape(f: Fighter, want: Vector3) {
    want.normalize();
    const s = this.air;
    const start = f.pos.clone();
    const level = Math.atan2(want.x, want.z);
    let best = want.clone();
    let most = -1;
    for (const lift of [want.y, 0, -0.5, 0.5, -1.2])
      for (const turn of [0, 0.7, -0.7, 1.4, -1.4]) {
        const way = new Vector3(Math.sin(level + turn), lift, Math.cos(level + turn)).normalize();
        const room = 18 * s.cast(start, b2.copy(start).addScaledVector(way, 18));
        if (room >= 18) return want.copy(way);
        if (room > most) {
          most = room;
          best = way;
        }
      }
    return want.copy(best);
  }

  private free(f: Fighter) {
    if (f.on) f.left = f.on.box;
    f.release();
    f.on = null;
    f.state = "air";
    f.dodge = 0;
  }

  /** Where an answer to a missed blow goes: back to the plate you were cutting, if it is near. */
  private back(f: Fighter, look: Vector3) {
    const { far } = f.cutter.counter;
    const last = f.cut && this.giant.answerAt(f.cut.plate);
    // Back the way you came. Stone in between ends the flight there.
    if (last && !last.broken && this.seat(last, f.pos, a).distanceTo(f.pos) < far) return last;
    return this.ahead(f, look, far);
  }

  /** The plate just left behind, when it lies below and close. */
  private under(f: Fighter) {
    const last = f.cut?.plate;
    if (!last || last.broken) return null;
    const at = this.seat(last, f.pos, a);
    return at.y < f.pos.y + 4 && at.distanceTo(f.pos) < 40 && this.isClear(f.pos, at, last)
      ? last
      : null;
  }

  /** The plate nearest the crosshair that a move can carry you to. A dive only goes down. */
  private ahead(f: Fighter, look: Vector3, far: number, isDown = false, most = 4) {
    const from = eye(f, new Vector3());
    let best: Plate | null = null;
    let least: number = isDown ? T.cut.assist : most;
    for (const p of this.giant.plates) {
      if (p.broken || this.giant.strikes(p.part)) continue;
      if (isDown && this.edge(p, from, a).y > from.y + 4) continue;
      const at = this.seat(p, from, a);
      b.copy(at).sub(from);
      const d = b.length();
      if (d > far) continue;
      // Close by, almost any look will do.
      const angle = b.divideScalar(d || 1).angleTo(look) * Math.min(1, d / 20);
      if (angle >= least || !this.isClear(f.pos, at, p)) continue;
      least = angle;
      best = p;
    }
    return best;
  }

  /** Where on a plate to land, coming from `from`: on its outer side and clear of its edges. */
  private seat(plate: Plate, from: Vector3, out: Vector3) {
    const { box } = plate;
    const { half } = box;
    box.toLocal(from, out);
    const face = faceOf(plate) ?? nearestFace(out, half);
    for (const ax of [0, 1, 2] as const) {
      const h = half.getComponent(ax);
      out.setComponent(
        ax,
        ax === face.axis
          ? face.sign * h
          : Math.max(-h * 0.7, Math.min(h * 0.7, out.getComponent(ax))),
      );
    }
    return box.toWorld(plate.open(out), out);
  }

  /** No other part stands between `from` and the point `at` of a plate. */
  private isClear(from: Vector3, at: Vector3, plate: Plate, own?: Box) {
    const dir = sight.copy(at).sub(from);
    // What is this close to the plate can be cut from.
    const d = dir.length() - 5;
    if (d <= 0) return true;
    dir.normalize();
    for (const part of this.giant.parts)
      if (
        part !== plate.part &&
        part !== own &&
        !this.giant.strikes(part) &&
        rayBox(from, dir, part, d) >= 0
      )
        return false;
    return true;
  }

  /** The nearest part of the giant within `far`. */
  private wallNear(f: Fighter, far: number) {
    return this.wallAt(f.pos, far);
  }
  private wallAt(p: Vector3, far: number, skip?: Box) {
    let best: Box | null = null;
    let least = far;
    for (const box of this.giant.parts) {
      if (box === skip || this.giant.strikes(box)) continue;
      const d = this.edgeOf(box, p, a).distanceTo(p);
      if (d >= least) continue;
      least = d;
      best = box;
    }
    return best;
  }

  /** One step of a move that carries the fighter. False when none does. */
  private travel(f: Fighter, input: Input, dt: number) {
    const act = f.moves.act;
    const { course } = f;
    if (!act || !course || f.state !== "air") return false;
    const w = f.cutter;
    const s = this.air;
    if (act.move === "rise") {
      const { box, plate } = course;
      if (!box) return false;
      if (act.age > act.time * 0.8) {
        f.course = null;
        if (input.strike && f.pos.y > T.cut.diveFrom) {
          // Still holding at the top: push off, and the hold becomes a dive from here.
          if (course.way.lengthSq() > 0) f.vel.copy(course.way).setY(0.3);
          else f.vel.copy(f.pos).sub(box.pos).setY(0).normalize().setY(0.3);
          this.escape(f, f.vel);
          f.vel.multiplyScalar(12);
          f.route = null;
          f.left = box;
          f.airTime = 0;
          f.moves.cancel();
          f.moves.follow();
          return true;
        }
        const hold = f.route?.hold ?? this.holdNear(box, f.pos, plate);
        f.route = null;
        f.vel.set(0, 0, 0);
        if (hold && this.perch(hold, hold.local, goal).distanceTo(f.pos) < 1.5) this.land(f, hold);
        else f.left = box;
        return true;
      }
      // Back to the body, then up along it, around whatever bulges out above.
      const to = this.edgeOf(box, f.pos, a).sub(f.pos).setY(0);
      const gap = to.length();
      if (gap < 0.1) to.copy(box.pos).sub(f.pos).setY(0);
      to.normalize();
      f.facing = Math.atan2(to.x, to.z);
      const up = w.rise.speed * (1 - (act.age / act.time) * 0.6);
      const isHigh = !!plate && f.pos.y > course.from;
      f.vel.copy(to).multiplyScalar(Math.max(-20, Math.min(40, (gap - 2.4) * 8)));
      f.vel.y = isHigh ? up * 0.25 : up;
      if (plate && course.way.lengthSq() > 0) {
        // Up the face of a flat plate, staying in front of it and below what overhangs it.
        const face = faceOf(plate)!;
        const out = faceNormal(face, plate.box, b);
        const { half } = plate.box;
        plate.box.toLocal(f.pos, c);
        const off = face.sign * c.getComponent(face.axis) - half.getComponent(face.axis);
        const isTop = c.y > half.y * 0.5;
        f.vel
          .copy(UP)
          .addScaledVector(out, -out.y)
          .normalize()
          .multiplyScalar(isTop ? up * 0.15 : up);
        f.vel.addScaledVector(out, (2.5 - off) * 8);
        f.facing = Math.atan2(-out.x, -out.z);
      }
      const left = act.time * 0.8 - act.age;
      if (!input.strike && left < 0.15) {
        // Over the last moment, in to the place where the hands take hold.
        if (!f.route) {
          // As high as the rise would still have gone.
          const top = f.pos.clone();
          top.y += f.vel.y * left;
          const hold = this.holdNear(box, top, plate) ?? this.holdNear(box, f.pos, plate);
          f.route = routeOf([], hold);
        }
        const hold = f.route.hold;
        if (hold) {
          this.perch(hold, hold.local, goal);
          const gap = goal.distanceTo(f.pos);
          const pace = Math.min(60, gap / Math.max(dt, left));
          f.vel.subVectors(goal, f.pos).setLength(pace);
          this.glide(f, dt, true);
          return true;
        }
      }
      // Around whatever bulges out above: out and on.
      gone.copy(f.pos).addScaledVector(f.vel, 4 * dt);
      if (s.cast(f.pos, gone, null, met) < 1 && met.normal.y < -0.3) {
        b.copy(f.pos).sub(met.limb!.pos).setY(0).normalize();
        f.vel
          .copy(b)
          .multiplyScalar(up * 0.8)
          .setY(up * 0.5);
      }
      this.glide(f, dt);
      return true;
    }
    if (!act.isCarried) return false;
    if (course.sweep && course.box && course.plate) {
      const { sweep, box, plate } = course;
      const to = box.toWorld(course.local, a);
      if (!act.hasLanded) this.next(f, to, sweep.speed * dt);
      to.sub(f.pos);
      const d = to.length();
      const step = sweep.speed * dt;
      f.airTime += dt;
      if (!act.hasLanded) {
        f.vel.copy(to).setLength(sweep.speed);
        if (d < step + 1 && !f.route?.via.length) {
          act.hasLanded = true;
          f.passed.set(plate, f.moves.passes);
          if (!plate.broken)
            this.cutPast(f, plate, this.edge(plate, f.pos, new Vector3()), sweep.speed, false);
        }
      } else {
        f.vel.copy(course.way).setLength(sweep.speed);
        sweep.on -= step;
      }
      f.facing = Math.atan2(f.vel.x, f.vel.z);
      gone.copy(f.pos).addScaledVector(f.vel, dt);
      s.move(f.pos, gone, flown.copy(f.vel), dt, met);
      // Grazing along is no wall. Meeting it head on, or getting nowhere, is.
      const route = f.route;
      if (route && !act.hasLanded) {
        const left = gone.distanceTo(box.toWorld(course.local, onward));
        if (left < route.nearest - 0.05) {
          route.nearest = left;
          route.stalled = 0;
        } else if (met.box) route.stalled += dt;
      }
      const isStuck = !!route && !act.hasLanded && route.stalled > T.hook.stall;
      const wall = met.box && (met.into > sweep.speed * 0.6 || isStuck) ? met.limb : null;
      if (isStuck && !wall) sweep.on = 0;
      b2.copy(gone);
      if (wall || isStuck) f.pos.copy(gone);
      if (wall || sweep.on <= 0 || b2.y < 1) {
        const edge = this.edge(plate, f.pos, new Vector3());
        if (!act.hasLanded && !plate.broken && edge.distanceTo(f.pos) < w.pass.reach * 1.5) {
          f.passed.set(plate, f.moves.passes);
          this.cutPast(f, plate, edge, sweep.speed, false);
        } else if (!act.hasLanded)
          this.events.push({ type: "whiff", who: f.id, move: "pass", at: f.pos.clone() });
        // Fly on, braking, ready for the next move.
        if (wall) {
          // Slide off what was met, keeping some of the speed along it.
          f.vel.addScaledVector(met.normal, -Math.min(0, f.vel.dot(met.normal)));
          f.vel.multiplyScalar(0.5);
          f.left = wall;
        } else f.vel.multiplyScalar(0.4);
        f.vel.y = Math.max(f.vel.y, 8);
        f.route = null;
        f.course = null;
        f.moves.arrive();
        return true;
      }
      f.pos.copy(b2);
      return true;
    }
    const speed = act.move === "dive" ? w.dive.speed : w.counter.speed;
    return this.carryTo(f, input, speed, dt);
  }

  /** The plate a blow would meet now, for the screen. */
  plateNear(f: Fighter, look: Vector3) {
    return this.inReach(f, look)?.plate ?? null;
  }
  /** How far the nearest point of a plate is from a fighter. */
  gap(plate: Plate, f: Fighter) {
    const from = eye(f, new Vector3());
    return this.edge(plate, from, new Vector3()).distanceTo(from);
  }
  /** The nearest plate a blow would meet. Generous: it only has to be near, not under the crosshair. */
  private inReach(
    f: Fighter,
    look: Vector3,
    reach = f.cutter.reach,
  ): { plate: Plate; at: Vector3 } | null {
    const from = eye(f, new Vector3());
    let best: { plate: Plate; at: Vector3 } | null = null;
    let least = Number.POSITIVE_INFINITY;
    for (const plate of this.giant.plates) {
      if (plate.broken || this.giant.strikes(plate.part)) continue;
      const at = this.edge(plate, from, new Vector3());
      const d = at.distanceTo(from);
      if (d > reach) continue;
      // What you look at comes first, and then the plate on the part you cling to.
      b.copy(plate.box.pos).sub(from).normalize();
      const score = d - 6 * b.dot(look) - (f.on?.box === plate.part ? 3 : 0);
      if (score >= least) continue;
      least = score;
      best = { plate, at };
    }
    return best;
  }

  /** The point of a plate that is nearest to `p`, where loose armour hangs out from its seat. */
  private edge(plate: Plate, p: Vector3, out: Vector3) {
    const { box } = plate;
    const { half } = box;
    plate.open(box.toLocal(p, out));
    if (!this.giant.isDirect || stageOf(plate) !== "loose")
      return box.toWorld(out.clamp(n.copy(half).negate(), half), out);
    const more = hangs(plate, out);
    const face = faceOf(plate);
    for (const ax of [0, 1, 2] as const) {
      const h = half.getComponent(ax);
      let low = -h,
        high = h;
      if (!face && ax !== 1) {
        low -= more;
        high += more;
      } else if (face?.axis === ax) {
        if (face.sign > 0) high += more;
        else low -= more;
      }
      out.setComponent(ax, Math.max(low, Math.min(high, out.getComponent(ax))));
    }
    return box.toWorld(out, out);
  }
  private edgeOf(box: Box, p: Vector3, out: Vector3) {
    box.toLocal(p, out).clamp(n.copy(box.half).negate(), box.half);
    return box.toWorld(out, out);
  }

  private lands(f: Fighter, act: Act, input: Input) {
    const w = f.cutter;
    const { move } = act;
    const aimed = f.course?.plate;
    const reach = move === "dive" ? w.dive.reach : move === "rise" ? w.reach + 4 : w.reach;
    const from = eye(f, new Vector3());
    let near = this.inReach(f, input.look, reach);
    if (aimed && !aimed.broken) {
      const at = this.edge(aimed, from, new Vector3());
      if (move === "wrench" || at.distanceTo(from) <= reach + 4) near = { plate: aimed, at };
    }
    const aim = near ? null : this.aimAt(from, input.look, w.reach);
    // A rise runs up the stone beside it, wherever you look.
    const wall = move === "rise" ? f.course?.box : null;
    const along = !near && !aim && wall ? this.edgeOf(wall, from, new Vector3()) : null;
    const at =
      near?.at ??
      aim?.point ??
      along ??
      (move === "dive" ? f.pos.clone() : from.clone().addScaledVector(input.look, w.reach * 0.5));
    const hit = !!near || !!aim || !!along || move === "dive";
    const share = near ? bite(near.plate, move, w.bite) : 1;
    if (hit)
      this.events.push({
        type: "blow",
        who: f.id,
        move,
        at,
        on: near ? "armour" : "stone",
        weight: act.weight,
        feel: near ? feelOf(share) : "fair",
        speed: f.vel.length(),
        seam: !!near?.plate.seam && move !== "quick",
      });
    else this.events.push({ type: "whiff", who: f.id, move, at });
    if (hit) this.noise(f.pos, T.noise.strike, f.id);
    if (move === "wrench") {
      f.course = null;
      if (near) {
        f.cut = { plate: near.plate, time: this.time };
        // Loose armour comes away in one piece.
        this.tearOff(near.plate);
      }
      if (f.hook) f.letGo();
      return;
    }
    if (near) {
      const { plate } = near;
      const had = plate.seam;
      mark(plate, move, act.isFinish);
      const stage = stageOf(plate);
      const isEased = this.isFirst && move === "heavy" && stage !== "gone";
      const weight = isEased ? T.first.heavy[stage] : 1;
      this.slice(f, plate, act.cut * share * weight * this.helped(f, plate, move));
      if (plate.seam && !had && !plate.broken)
        this.events.push({ type: "seam", who: f.id, plate, at: near.at });
    } else if (aim?.box === this.giant.head) {
      this.giant.lightHits += act.weight > 0.5 ? 3 : 1;
      if (this.giant.lightHits < 14 || this.giant.low) return;
      this.giant.lightHits = 0;
      this.giant.setMood("blind");
    }
  }

  /**
   * Better barbs bite deeper into the plate the hook last held: blows there tear more, and so do
   * the cuts that come out of flight.
   */
  private helped(f: Fighter, plate: Plate, move: Move) {
    const more = f.rig.haul - 1;
    if (move === "pass" || move === "arrive" || move === "dive") return 1 + more;
    return f.bitten === plate ? 1 + more * T.cut.barbs : 1;
  }

  /**
   * In flight with the edge out: what you pass is cut once, and you do not slow down. The same
   * plate can be cut again after you have left it, or with a new strike.
   */
  private passing(f: Fighter) {
    const { pass } = f.cutter;
    const { moves } = f;
    if (!moves.isOut && f.passed.size === 0) return;
    const flies = f.state === "air" || f.state === "swing" || f.state === "tether";
    b2.copy(f.pos).setY(f.pos.y + 1);
    for (const p of this.giant.plates) {
      if (p.broken || this.edge(p, b2, a).distanceTo(b2) > pass.reach) {
        f.passed.delete(p);
        continue;
      }
      if (!moves.isOut || !flies || f.passed.get(p) === moves.passes) continue;
      const at = a.clone();
      p.box.velocityAt(p.box.toLocal(at, c), T.step, b);
      const speed = b.sub(f.vel).length();
      if (speed < pass.from) continue;
      f.passed.set(p, moves.passes);
      this.cutPast(f, p, at, speed, false);
    }
  }

  private cutPast(f: Fighter, p: Plate, at: Vector3, speed: number, arrives: boolean) {
    const move = arrives ? "arrive" : "pass";
    const share = bite(p, move, f.cutter.bite);
    this.events.push({
      type: "blow",
      who: f.id,
      move,
      at,
      on: "armour",
      weight: f.cutter[move].weight,
      feel: feelOf(share),
      speed,
      seam: p.seam,
    });
    mark(p, move, false);
    const cut = arrives ? f.moves.arriveCut() : f.moves.passCut(speed);
    this.slice(f, p, cut * share * this.helped(f, p, move));
  }

  private slice(f: Fighter, plate: Plate, cut: number) {
    f.cut = { plate, time: this.time };
    this.tear(plate, cut, plate === this.giant.chest && !this.giant.gives ? T.cut.standing : 1);
  }

  private throwHook(f: Fighter, input: Input) {
    const from = eye(f, a).clone();
    this.events.push({ type: "throw", who: f.id });
    // Clinging to loose armour, the hook goes into it: one leap and it comes away. Thrown again,
    // or aimed at another plate far off, it flies on as usual.
    const under = this.cuts && f.state === "climb" && !f.hook ? this.inReach(f, input.look) : null;
    // Clinging, the armour and stone right under you do not catch a hook meant for further on.
    const own = this.cuts && f.state === "climb" ? f.on?.box : undefined;
    const seen = own
      ? this.aimPast(own, from, input.look, f.rig.range)
      : this.aimAt(from, input.look, f.rig.range);
    const isElsewhere = !!seen?.plate && seen.plate !== under?.plate && seen.distance > 20;
    if (under && canWrench(under.plate) && !isElsewhere) {
      const { plate, at } = under;
      f.hook = {
        flight: 0,
        box: plate.box,
        plate,
        local: plate.box.toLocal(at, new Vector3()),
        length: at.distanceTo(from),
        hanging: false,
        isSet: true,
      };
      this.events.push({ type: "hook", at, plate: true });
      return;
    }
    const aim =
      seen ??
      (f.state === "ground" ? null : this.grabAt(from, input.look, f.rig.range)) ??
      (own ? this.aimAt(from, input.look, f.rig.range) : null);
    if (!aim) {
      this.events.push({ type: "miss" });
      return;
    }
    // Thrown again on the way: keep flying until the new one bites.
    if (f.state === "zip") f.letGo();
    f.hook = {
      flight: this.cuts ? Math.max(0.01, aim.distance / T.hook.speed) : aim.distance / T.hook.speed,
      box: aim.box,
      plate: aim.plate,
      local: aim.box.toLocal(aim.point, new Vector3()),
      length: aim.distance,
      hanging: false,
    };
    f.strain = 0;
  }

  private hookLands(f: Fighter) {
    const h = f.hook!;
    h.flight = 0;
    if (h.plate?.broken) {
      f.release();
      return;
    }
    const at = h.box.toWorld(h.local, new Vector3());
    this.events.push({ type: "hook", at, plate: !!h.plate });
    if (link(f)) this.flow(f, "chain");
    if (h.plate) {
      if (this.cuts) f.bitten = h.plate;
      if (!f.held.hook) {
        // A quick tap on a plate is a pull toward it, like on stone.
        this.takeOff(f);
        f.state = "zip";
        f.on = null;
        return;
      }
      h.hanging = f.state !== "ground";
      h.length = f.pos.distanceTo(at);
      f.airTime = 0;
      if (h.hanging && f.on) {
        faceNormal(f.on.face, f.on.box, n);
        f.vel.copy(n).multiplyScalar(6);
        this.kickOff(f, f.on);
      }
      f.on = null;
      f.state = "tether";
    } else {
      if (f.held.hook) this.launch(f, at);
      else {
        this.takeOff(f);
        f.state = "zip";
      }
      f.on = null;
    }
  }

  private flow(f: Fighter, part: Flow) {
    this.events.push({ type: "flow", who: f.id, part, speed: f.vel.length() });
  }

  /** Off your feet and onto the cable, with the speed you have. */
  private launch(f: Fighter, at: Vector3) {
    const S = T.swing;
    if (f.on) {
      faceNormal(f.on.face, f.on.box, n);
      f.vel.add(this.toss(f.on.box, f.on.local, c)).addScaledVector(n, 7);
    }
    if (f.state !== "air") {
      f.vel.addScaledVector(b.copy(at).sub(f.pos).normalize(), S.launch);
      f.vel.y += S.lift;
      this.flow(f, "launch");
    }
    if (f.on) this.kickOff(f, f.on);
    f.hook!.length = f.pos.distanceTo(at);
    f.state = "swing";
    f.airTime = 0;
  }

  /** Holding on to stone: a swing on a real arc around the hook. */
  private swing(f: Fighter, input: Input, dt: number) {
    const S = T.swing;
    const h = f.hook;
    if (!h) {
      f.state = "air";
      return;
    }
    // A new hook is on its way while the old one is gone: keep flying.
    f.airTime += dt;
    if (!input.hook) {
      if (f.airTime < S.tap) {
        f.state = "zip";
        return;
      }
      f.letGo();
      this.flow(f, "release");
      return;
    }
    const at = h.box.toWorld(h.local, a);
    h.box.velocityAt(h.local, dt, c);
    b.set(0, 0, 0).addScaledVector(fwd, input.y).addScaledVector(right, input.x);
    // The open wound draws you in by itself. Anywhere else only your keys move you.
    const isWay = this.outcome === "fighting" && this.giant.chest.broken && this.isWound(at);
    faceNormal(nearestFace(h.local, h.box.half), h.box, n);
    if (isWay) f.wound = S.hold;
    const brisk = this.cuts && !isWay ? T.cut.brisk : 1;
    began.copy(f.pos);
    const leaving =
      input.dodge || isWay || f.airTime < S.tap ? 0 : this.leaving(f, at, c, b, this.air, dt);
    hang(f, at, c, n, b, input.dodge || isWay, input.brace && !isWay, 0, dt, brisk);
    if (Math.hypot(f.vel.x, f.vel.z) > 2) f.facing = Math.atan2(f.vel.x, f.vel.z);
    // Skim over the water instead of crashing into it.
    if (f.pos.y < 0.4) {
      f.pos.y = 0.4;
      f.vel.y = Math.max(0, f.vel.y);
    }
    flown.copy(f.vel);
    this.ride(f, at, c, leaving, this.air, dt);
    this.forget(f);
    const far = f.pos.distanceTo(at);
    if (isWay && far < 2.2 + this.air.room(-1)) {
      this.finish("won");
      return;
    }
    if (!met.box) {
      if (far < 2.2) this.arrive(f, at);
      return;
    }
    b.set(0, 0, 0).addScaledVector(fwd, input.y).addScaledVector(right, input.x);
    const out = met.normal;
    // Onto the stone when you steer or reel into it. Hands off, or just past it, you slide along it.
    const means =
      far < 2.2 + this.air.tall ||
      (met.limb !== f.left &&
        (b.dot(out) < -0.5 ||
          (b.lengthSq() > 0.04 && met.into > S.flow) ||
          (input.dodge && b2.copy(at).sub(f.pos).normalize().dot(out) < -0.7)));
    if (means && !this.giant.spills) this.landOn(f, met, flown);
  }

  /**
   * Before a steered swing: how fast it leaves its hook where stone beside the body lies between
   * the two, so that going on along the stone means going further from the hook. Else zero, as
   * for a tap or a small step sideways.
   */
  private leaving(f: Fighter, at: Vector3, drift: Vector3, steer: Vector3, s: Solids, dt: number) {
    const S = T.swing;
    if (steer.lengthSq() < 0.04 || f.hook!.length >= f.rig.range) return 0;
    if (f.push < S.press && swung.subVectors(f.vel, drift).length() < S.flow) return 0;
    if (s.space(f.pos, 1) > 0.6) return 0;
    heading.subVectors(f.pos, at).normalize();
    onward.copy(f.pos).addScaledVector(heading, -Math.min(1, f.pos.distanceTo(at)));
    if (s.cast(f.pos, onward, null, met) >= 1) return 0;
    swung
      .copy(f.vel)
      .sub(drift)
      .addScaledVector(steer, T.swing.steer * dt);
    swung.y -= T.fighter.gravity * dt;
    swung.addScaledVector(met.normal, -Math.min(0, swung.dot(met.normal)));
    return Math.max(0, swung.dot(heading));
  }

  /**
   * Moves someone on the cable from `began` to where the cable took them. Whoever steers on along
   * stone that lies before the hook swings round it, and the cable gives the length that takes.
   */
  private ride(f: Fighter, at: Vector3, drift: Vector3, leaving: number, s: Solids, dt: number) {
    if (leaving <= 0) return s.move(began, f.pos, f.vel, dt, met);
    const h = f.hook!;
    heading.subVectors(began, at).normalize();
    const lost = leaving - swung.subVectors(f.vel, drift).dot(heading);
    if (lost > 0) {
      f.vel.addScaledVector(heading, lost);
      f.pos.copy(began).addScaledVector(f.vel, dt);
      if (f.state === "swing" && f.pos.y < 0.4) {
        f.pos.y = 0.4;
        f.vel.y = Math.max(0, f.vel.y);
      }
    }
    s.move(began, f.pos, f.vel, dt, met);
    h.length = Math.max(h.length, Math.min(f.pos.distanceTo(at), f.rig.range));
    return met;
  }

  /** At the hook itself: take hold where the body really is. */
  private arrive(f: Fighter, at: Vector3, planned: Hold | null = null) {
    const h = f.hook!;
    const part = h.plate ? h.plate.part : h.box;
    const input = this.inputs.get(f.id);
    const hold = planned ?? this.holdNear(part, f.pos, h.plate);
    f.route = null;
    const take = () => {
      if (hold && this.perch(hold, hold.local, goal).distanceTo(f.pos) < 2.5) this.land(f, hold);
      else {
        f.release();
        f.state = "air";
        f.vel.multiplyScalar(0.3);
      }
    };
    if (this.cuts && h.plate) {
      const plate = h.plate;
      const speed = f.vel.length();
      const kick = f.moves.kick();
      if (kick && input) {
        this.events.push({
          type: "begin",
          who: f.id,
          move: "wrench",
          index: 0,
          weight: kick.weight,
        });
        take();
        f.hook = h;
        this.set(f, kick, input);
        return;
      }
      if (f.moves.isDrawn) {
        const spot = at.clone();
        this.cutPast(f, plate, spot, speed, true);
        at.copy(spot);
      }
      if (!input?.x && !input?.y) f.vel.set(0, 0, 0);
    }
    take();
  }

  private hit(f: Fighter, input: Input) {
    f.strike = T.fighter.strikeTime;
    const aim = this.aimAt(eye(f, a), input.look, T.fighter.strikeReach);
    const at = aim?.point ?? eye(f, new Vector3()).addScaledVector(input.look, 3);
    this.events.push({ type: "strike", who: f.id, at, hit: !!aim });
    if (aim) this.noise(f.pos, T.noise.strike, f.id);
    if (!aim) return;
    if (aim.plate) this.tear(aim.plate, T.fighter.strikeTear);
    else if (aim.box === this.giant.head) {
      this.giant.lightHits++;
      if (this.giant.lightHits >= 6 && !this.giant.low) {
        this.giant.lightHits = 0;
        this.giant.setMood("blind");
      }
    }
  }

  private tear(
    p: Plate,
    pull: number,
    share = p === this.giant.chest && !this.giant.gives ? T.hook.chestStanding : 1,
  ) {
    if (p.broken) return;
    const was = stageOf(p);
    p.tear += pull * this.perks.tear * share;
    if (p.tear >= p.toughness) {
      this.tearOff(p, was);
      return;
    }
    const now = stageOf(p);
    if (now !== was) {
      this.isStale = true;
      this.giant.wounded(now);
    }
    if (this.giant.isDirect && now !== was)
      this.events.push({ type: "stage", plate: p, from: was, to: now });
  }

  private tearOff(p: Plate, was = stageOf(p)) {
    p.tear = p.toughness;
    p.broken = true;
    this.isStale = true;
    p.seam = false;
    this.giant.wounded("gone");
    if (this.giant.isDirect) this.events.push({ type: "stage", plate: p, from: was, to: "gone" });
    this.events.push({ type: "rip", plate: p, at: p.box.pos.clone() });
    for (const f of this.fighters) {
      if (f.hook?.plate !== p) continue;
      f.release();
      if (f.state === "tether") {
        f.letGo();
        f.airTime = 0;
        // In full swing you fly on. Braced against the armour, it throws you clear.
        if (f.vel.length() > T.swing.flow) f.vel.y = Math.max(f.vel.y, 0) + 5;
        else f.vel.set(f.vel.x * 0.5, 8, f.vel.z * 0.5 + 9);
      }
    }
    if (p === this.giant.chest) this.giant.setMood("open");
  }

  private walk(f: Fighter, input: Input, dodge: boolean, dt: number) {
    const F = T.fighter;
    a.set(0, 0, 0).addScaledVector(fwd, input.y).addScaledVector(right, input.x);
    if (a.lengthSq() > 1) a.normalize();
    if (dodge && f.dodgeWait <= 0) {
      f.dodge = F.dodgeTime;
      f.dodgeWait = F.dodgeCooldown;
      if (this.cuts) {
        f.moves.leapt(false);
        f.course = null;
      }
      if (a.lengthSq() < 0.01) a.copy(fwd).negate();
      f.vel.copy(a.normalize()).multiplyScalar(F.dodgeSpeed);
    } else if (f.dodge <= 0) {
      a.multiplyScalar(input.brace ? F.quiet : f.strike > 0 ? F.run * 0.45 : F.run);
      b.copy(a).sub(f.vel).setY(0);
      // Landed fast: slide out of it instead of stopping dead.
      f.isSliding &&= !input.brace && Math.hypot(f.vel.x, f.vel.z) > F.run;
      const max = (f.isSliding ? T.swing.slide : F.accel) * dt;
      if (b.length() > max) b.setLength(max);
      f.vel.add(b);
    }
    f.vel.y = 0;
    if (Math.hypot(f.vel.x, f.vel.z) > 1) f.facing = Math.atan2(f.vel.x, f.vel.z);
    f.pos.addScaledVector(f.vel, dt);
    f.pos.y = 0;
    this.keepOut(f);
  }

  /** What rests on the ground is solid. Some of it can be run up, which starts a climb. */
  private keepOut(f: Fighter) {
    if (this.outcome === "calm") {
      this.keepOff(f);
      return;
    }
    if (this.offLimbs(f)) return;
    const { walls } = this.giant;
    // Off a wall against a limb, and off that against the wall again: they close in from two sides.
    for (let i = 0; i < 4; i++) {
      if (!this.solid.aside(f.pos, walls, tried)) return;
      f.pos.copy(tried);
      if (this.offLimbs(f)) return;
    }
    if (this.solid.aside(f.pos, walls, tried)) this.squeezeOut(f);
  }

  /** Between walls and limbs that close in, out to the nearest free spot. */
  private squeezeOut(f: Fighter) {
    const { solids, walls } = this.giant;
    const all = [...solids, ...walls];
    const { x, z } = f.pos;
    for (let far = 0.25; far < SQUEEZED; far += 0.25)
      for (let i = 0; i < 16; i++) {
        const turn = (i / 16) * Math.PI * 2;
        b.set(x + Math.sin(turn) * far, 0, z + Math.cos(turn) * far);
        if (this.solid.aside(b, all, tried)) continue;
        f.pos.copy(b);
        return;
      }
  }

  /** Hands, feet and shins push aside whoever stands there. True for whoever runs up one. */
  private offLimbs(f: Fighter) {
    for (const box of this.giant.solids) {
      box.toLocal(b.copy(f.pos).setY(1), c);
      if (
        Math.abs(c.x) > box.half.x + 0.6 ||
        Math.abs(c.y) > box.half.y + 0.9 ||
        Math.abs(c.z) > box.half.z + 0.6
      )
        continue;
      if (this.giant.ramp(box) && f.driver === "person" && f.dodge <= 0 && this.board(f, box, c))
        return true;
      // Out through the nearest side.
      const x = box.half.x + 0.6 - Math.abs(c.x);
      const z = box.half.z + 0.6 - Math.abs(c.z);
      if (x < z) c.x += Math.sign(c.x || 1) * x;
      else c.z += Math.sign(c.z || 1) * z;
      box.toWorld(c, b);
      f.pos.x = b.x;
      f.pos.z = b.z;
    }
    return false;
  }

  /** The body is one big obstacle. Slide along it, or hook it to get up. */
  private keepOff(f: Fighter) {
    const solid = (x: number, z: number) => !!this.touching(b.set(x, 1.2, z), 0.5);
    const { x, z } = f.pos;
    if (!solid(x, z)) return;
    const wasX = x - f.vel.x * T.step;
    const wasZ = z - f.vel.z * T.step;
    if (!solid(x, wasZ)) f.pos.z = wasZ;
    else if (!solid(wasX, z)) f.pos.x = wasX;
    else if (!solid(wasX, wasZ)) {
      f.pos.x = wasX;
      f.pos.z = wasZ;
    } else {
      // A breathing flank can press against someone who stands still.
      // Step to the nearest free spot, starting with the one away from its face.
      for (let i = 0; i < 160; i++) {
        const turn = (i % 8) * (Math.PI / 4);
        const far = 0.1 * (1 + Math.floor(i / 8));
        f.pos.x = x + Math.sin(turn) * far;
        f.pos.z = z + Math.cos(turn) * far;
        if (!solid(f.pos.x, f.pos.z)) return;
      }
    }
  }

  private fly(f: Fighter, input: Input, dt: number) {
    const F = T.fighter;
    f.airTime += dt;
    f.vel
      .addScaledVector(fwd, input.y * F.airAccel * dt)
      .addScaledVector(right, input.x * F.airAccel * dt);
    this.bank(f, input, dt);
    f.vel.y -= F.gravity * dt;
    tame(f.vel, dt);
    // Fleeing a blow, you brake in the air, ready to strike back, and glance off stone.
    const flees = this.cuts && f.moves.isFleeing;
    began.copy(f.pos);
    f.pos.addScaledVector(f.vel, dt);
    if (flees) {
      const keep = Math.exp(-T.moves.brake * dt);
      f.vel.x *= keep;
      f.vel.z *= keep;
      f.vel.y += F.gravity * T.moves.hang * dt;
    }
    flown.copy(f.vel);
    this.air.move(began, f.pos, f.vel, dt, met);
    this.forget(f);
    // Whoever flies into stone takes hold of it. Grazing the limb just left is no landing, and
    // there is no hold on what throws everyone off.
    const holds = !flees && !this.giant.spills && met.limb !== f.left;
    if (met.box && holds && this.landOn(f, met, flown)) return;
    if (f.pos.y <= 0) {
      f.pos.y = 0;
      const speed = -f.vel.y;
      if (speed > F.fallSafe) {
        f.health = Math.max(5, f.health - (speed - F.fallSafe) * 2);
        f.sinceHurt = 0;
        this.events.push({ type: "hurt", who: f.id, damage: speed - F.fallSafe });
      }
      f.state = "ground";
      f.links = 0;
      f.left = null;
      // Knocked down is not landed.
      f.isSliding = f.loose <= f.airTime + F.clear && Math.hypot(f.vel.x, f.vel.z) > F.run + 2;
      if (f.isSliding) this.flow(f, "land");
    }
  }

  /** In fast flight the keys turn your path instead of only pushing at it. */
  private bank(f: Fighter, input: Input, dt: number) {
    const speed = Math.hypot(f.vel.x, f.vel.z);
    if (speed < T.swing.flow || Math.hypot(input.x, input.y) < 0.2) return;
    b.set(0, 0, 0).addScaledVector(fwd, input.y).addScaledVector(right, input.x);
    const turned = Math.atan2(b.x, b.z) - Math.atan2(f.vel.x, f.vel.z);
    const left = Math.atan2(Math.sin(turned), Math.cos(turned));
    // Straight back is a brake, not a turn.
    if (Math.abs(left) > 2.4) return;
    const most = T.swing.turn * dt;
    f.vel.applyAxisAngle(UP, Math.max(-most, Math.min(most, left)));
  }

  touching(p: Vector3, pad: number, skip?: Box): Box | null {
    return this.among(p, pad, skip, false);
  }
  /** What a fighter runs into. A limb that strikes hits by its blow and carries nobody off. */
  private met(p: Vector3, pad: number, skip?: Box) {
    return this.among(p, pad, skip, true);
  }
  private among(p: Vector3, pad: number, skip: Box | undefined, isMet: boolean) {
    for (const box of this.stones()) {
      if (box === skip || (isMet && this.giant.strikes(box))) continue;
      box.toLocal(p, c);
      if (
        Math.abs(c.x) < box.half.x + pad &&
        Math.abs(c.y) < box.half.y + pad &&
        Math.abs(c.z) < box.half.z + pad
      )
        return box;
    }
    return null;
  }

  /**
   * Where the feet are of someone who clings to this spot: out from the stone until the body is
   * clear of it and of the armour it wears. Loose armour takes whoever clings to it along.
   */
  private perch({ box, face }: NonNullable<Fighter["on"]>, local: Vector3, at: Vector3) {
    const s = this.solid;
    box.toWorld(local, at);
    faceNormal(face, box, out);
    at.addScaledVector(out, s.room(out.y));
    return at.addScaledVector(out, s.exit(at, out, box));
  }

  // ---------------------------------------------------------------- moving past stone and armour

  /** One step along the velocity, stopped or turned by whatever is in the way. */
  private glide(f: Fighter, dt: number, stops = false) {
    began.copy(f.pos);
    f.pos.addScaledVector(f.vel, dt);
    return this.solid.move(began, f.pos, f.vel, dt, met, stops);
  }

  /** A pull begins. Its way is laid out on its first step. */
  private takeOff(f: Fighter) {
    f.route = null;
    if (f.on) f.left = f.on.box;
  }

  /** Once clear of the limb just left, it can be landed on again. */
  private forget(f: Fighter) {
    if (!f.left) return;
    const s = this.solid;
    if (s.spaceOn(f.pos, f.left, T.fighter.away) >= T.fighter.away) f.left = null;
  }

  /** Can a body cling here, with nothing else in the way? */
  private isOpen(hold: Hold, at = tried) {
    this.perch(hold, hold.local, at);
    return at.y > 0.3 && this.solid.space(at, 1) > -0.05;
  }

  /** Takes hold here. The body closes what little is left between on the next steps. */
  private land(f: Fighter, hold: Hold) {
    f.on = { box: hold.box, face: { ...hold.face }, local: hold.local.clone() };
    f.state = "climb";
    f.route = null;
    f.left = null;
    this.perch(f.on, f.on.local, goal);
    const gap = f.pos.distanceTo(goal);
    f.pos.lerp(goal, gap > 1e-6 ? Math.min(1, (T.fighter.settle * T.step) / gap) : 1);
    this.carry(f);
    f.transferWait = 0.3;
    if (f.hook && f.hook.flight <= 0) f.release();
  }

  /** The hold where the body met stone or armour, or null when there is no room to cling there. */
  private holdAt(f: Fighter, hit: Contact) {
    const limb = hit.limb!;
    const local = limb.toLocal(f.pos, new Vector3());
    const flat = hit.plate && faceOf(hit.plate);
    const face = flat || (hit.plate ? sideOf(limb, local) : { ...hit.face });
    return this.holdNear(limb, f.pos, hit.plate, face, 3);
  }
  private landOn(f: Fighter, hit: Contact, vel?: Vector3) {
    const hold = this.holdAt(f, hit);
    if (!hold) return false;
    if (vel) f.vel.copy(vel);
    this.land(f, hold);
    return true;
  }

  /** The free hold on `limb` nearest to `p`, no further than `far` from it. */
  private holdNear(limb: Box, p: Vector3, plate: Plate | null, face?: Face, far = 9): Hold | null {
    const local = limb.toLocal(p, new Vector3());
    const side = (plate && faceOf(plate)) || face || sideOf(limb, local);
    const hold = holdOf(limb, local, side);
    if (this.isOpen(hold) && tried.distanceTo(p) <= far) return hold;
    const found = this.search(
      hold,
      Math.min(far, 6),
      (h) => this.isOpen(h) && tried.distanceTo(p) <= far,
    );
    if (found || far <= 6) return found;
    const other = this.wallAt(p, far, limb);
    if (!other) return null;
    const l = other.toLocal(p, new Vector3());
    const next = holdOf(other, l, sideOf(other, l));
    return this.isOpen(next) && tried.distanceTo(p) <= far ? next : null;
  }

  /** Looks over the same side in growing rings for a hold that `fits`. */
  private search(hold: Hold, most: number, fits: (h: Hold) => boolean): Hold | null {
    const { box, face, local } = hold;
    const u = ((face.axis + 1) % 3) as Axis,
      w = ((face.axis + 2) % 3) as Axis;
    const hu = box.half.getComponent(u),
      hw = box.half.getComponent(w);
    for (let r = 1; r <= most; r += r < 4 ? 1 : 2) {
      const count = r < 4 ? 8 : 12;
      for (let i = 0; i < count; i++) {
        const turn = (i / count) * Math.PI * 2;
        const at = local.clone();
        at.setComponent(u, Math.max(-hu, Math.min(hu, local.getComponent(u) + Math.cos(turn) * r)));
        at.setComponent(w, Math.max(-hw, Math.min(hw, local.getComponent(w) + Math.sin(turn) * r)));
        const h = { box, face, local: at };
        if (fits(h)) return h;
      }
    }
    return null;
  }

  /**
   * Lays out a flight from `from` to a hold on `limb` near `at`: a free place to cling and a way
   * there, straight or round what is in between. Null when there is none.
   */
  private plan(from: Vector3, limb: Box, plate: Plate | null, at: Vector3, most = 3): Route | null {
    const s = this.solid;
    const flat = plate && faceOf(plate);
    const local = limb.toLocal(at, new Vector3());
    const here = limb.toLocal(from, new Vector3());
    const options: { hold: Hold; end: Vector3; cost: number }[] = [];
    const offer = (p: Vector3, side: Face, extra: number, reach = 8) => {
      const first = holdOf(limb, p, side);
      const hold = this.isOpen(first) ? first : this.search(first, reach, (o) => this.isOpen(o));
      if (!hold) return;
      const end = this.perch(hold, hold.local, new Vector3());
      if (options.some((o) => o.end.distanceTo(end) < 1.5)) return;
      options.push({ hold, end, cost: end.distanceTo(at) + extra });
    };
    if (plate && !flat && this.cuts) {
      // Armour round a limb is held from its sides, never from its rim.
      const { box } = plate;
      const aim = box.toLocal(at, new Vector3());
      const eyeAt = box.toLocal(from, new Vector3());
      const sides: Face[] = [
        { axis: 0, sign: 1 },
        { axis: 0, sign: -1 },
        { axis: 2, sign: 1 },
        { axis: 2, sign: -1 },
      ];
      const facing = (f: Face, p: Vector3) =>
        (f.sign * p.getComponent(f.axis)) / box.half.getComponent(f.axis);
      // A hook in the rim says little about the side: the one facing the hunter counts.
      const onRim = Math.abs(aim.y) > box.half.y - 0.1;
      const score = (f: Face) =>
        onRim ? facing(f, eyeAt) : facing(f, aim) + 0.3 * Math.min(2, facing(f, eyeAt));
      sides.sort((p, q) => score(q) - score(p));
      const y = Math.max(-0.75, Math.min(0.75, aim.y / box.half.y)) * box.half.y;
      sides.forEach((side, i) => {
        const k = side.axis === 0 ? 2 : 0;
        const w = box.half.getComponent(k) * 0.7;
        const p = aim.clone().setY(y);
        p.setComponent(k, Math.max(-w, Math.min(w, (i || onRim ? eyeAt : aim).getComponent(k))));
        p.setComponent(side.axis, side.sign * box.half.getComponent(side.axis));
        offer(limb.toLocal(box.toWorld(p, p), p), side, i * 3);
      });
    } else if (plate && flat) {
      offer(local, flat, 0, 14);
      const { box } = plate;
      const u = ((flat.axis + 1) % 3) as Axis,
        w = ((flat.axis + 2) % 3) as Axis;
      for (const [i, j] of [
        [0, 0],
        [0, -0.6],
        [0, 0.6],
        [-0.6, 0],
        [0.6, 0],
        [-0.6, -0.6],
        [0.6, -0.6],
      ]) {
        const p = new Vector3()
          .setComponent(u, i * box.half.getComponent(u))
          .setComponent(w, j * box.half.getComponent(w))
          .setComponent(flat.axis, flat.sign * box.half.getComponent(flat.axis));
        const hold = holdOf(limb, limb.toLocal(box.toWorld(p, p), p), flat);
        if (!this.isOpen(hold)) continue;
        options.push({ hold, end: tried.clone(), cost: tried.distanceTo(at) + 4 });
      }
    } else {
      const side = sideOf(limb, local);
      offer(local, side, 0, 14);
      const mine = sideOf(limb, here);
      if (mine.axis !== side.axis || mine.sign !== side.sign) offer(local, mine, 6);
      // Where that spot is shut in, as between two jaws, any open side near it will do.
      if (!options.some((o) => !s.blocks(from, o.end)))
        for (const axis of [0, 1, 2] as const)
          for (const sign of [1, -1] as const) {
            if (axis === side.axis && sign === side.sign) continue;
            const other: Face = { axis, sign };
            // Only sides that face the hunter.
            if (sign * here.getComponent(axis) < -limb.half.getComponent(axis) && axis !== 1)
              continue;
            for (const k of [0, 0.5]) offer(local.clone().lerp(here, k), other, 8, 6);
          }
    }
    options.sort((p, q) => p.cost - q.cost);
    const direct = options.find((o) => !s.blocks(from, o.end));
    let best: Route | null = direct ? routeOf([], direct.hold) : null;
    // A short way round to the spot aimed at is better than a straight one far from it.
    if (direct && direct.cost - options[0].cost < 6) return best;
    let least = direct ? direct.cost + from.distanceTo(direct.end) : Infinity;
    const off = this.offFrom(from);
    for (const o of options.slice(0, most)) {
      if (o === direct || o.cost + from.distanceTo(o.end) >= least) continue;
      const via = findWay(s, from, o.end, limb, faceNormal(o.hold.face, limb, new Vector3()), off);
      if (!via) continue;
      let len = o.cost,
        last = from;
      for (const m of via) {
        const p = m.box.toWorld(m.local, new Vector3());
        len += last.distanceTo(p);
        last = p;
      }
      len += last.distanceTo(o.end);
      if (len < least) {
        least = len;
        best = routeOf(via, o.hold);
      }
    }
    return best;
  }

  /** The way out from the nearest surface, when one is close. */
  private offFrom(p: Vector3) {
    const limb = this.wallAt(p, 5);
    if (!limb) return undefined;
    const local = limb.toLocal(p, new Vector3());
    return faceNormal(sideOf(limb, local), limb, new Vector3());
  }

  /** Before a carried move sets out: where it will really end, and how it gets there. */
  private aimFor(f: Fighter, plate: Plate, course: NonNullable<Fighter["course"]>) {
    const at = plate.part.toWorld(course.local, new Vector3());
    f.route = this.plan(f.pos, plate.part, plate, at);
    if (f.route?.hold) course.local.copy(f.route.hold.local);
    // With no way there the flight goes as far as it can and ends where it meets stone.
    else f.route = routeOf();
  }

  /** Replaces `end` with the next point on the way there. */
  private next(f: Fighter, end: Vector3, step: number) {
    const via = f.route?.via;
    if (!via?.length) return end;
    const s = this.solid;
    while (via.length) {
      const p = via[0].box.toWorld(via[0].local, passed);
      const after = via[1] ? via[1].box.toWorld(via[1].local, beyond) : end;
      if (p.distanceTo(f.pos) > step + 0.5 && s.blocks(f.pos, after)) return end.copy(p);
      via.shift();
    }
    return end;
  }

  /**
   * One step of a flight to the end of its route. Returns "there" on arrival, "met" when something
   * stopped it for good, else "on".
   */
  private follow(f: Fighter, end: Vector3, speed: number, dt: number, again: () => Route | null) {
    const s = this.solid;
    const route = f.route!;
    const target = this.next(f, goal.copy(end), speed * dt);
    const way = heading.subVectors(target, f.pos);
    const d = way.length();
    const isLast = !route.via.length;
    way.divideScalar(d || 1);
    if (Math.hypot(way.x, way.z) > 0.1) f.facing = Math.atan2(way.x, way.z);
    f.vel.copy(way).multiplyScalar(speed);
    began.copy(f.pos);
    const step = Math.min(d, speed * dt);
    const ahead = onward.copy(f.pos).addScaledVector(way, step);
    ahead.y = Math.max(0, ahead.y);
    s.move(began, f.pos.copy(ahead), flown.copy(f.vel), dt, met, true);

    const left = route.via.length
      ? f.pos.distanceTo(target) + target.distanceTo(end)
      : f.pos.distanceTo(end);
    if (left < route.nearest - 0.05) {
      route.nearest = left;
      route.stalled = 0;
    } else route.stalled += dt;
    route.wait -= dt;

    if (isLast && f.pos.distanceTo(end) < 0.35) return "there";
    if (!met.box) return route.stalled > T.hook.stall ? "met" : "on";
    const isOwn = !!route.hold && met.limb === route.hold.box;
    if (isLast && isOwn && f.pos.distanceTo(end) < 4) return "met";
    // Something moved into the way: look for another.
    if (route.wait <= 0) {
      const other = again();
      route.wait = 0.25;
      if (other) {
        other.wait = 0.25;
        other.stalled = route.stalled;
        f.route = other;
        return "on";
      }
    }
    if (route.stalled > T.hook.stall) return "met";
    // Slide on along it.
    s.move(began, f.pos.copy(ahead), flown.copy(f.vel), dt, met);
    if (!met.box) return "on";
    const gained = d - f.pos.distanceTo(target);
    // Head on into what will not move aside: the flight ends here.
    if (gained < step * 0.2 && (isOwn || !route.hold || met.push < 2)) return "met";
    return "on";
  }

  /** A dive or an answer to a dodge on its way. */
  private carryTo(f: Fighter, input: Input, speed: number, dt: number) {
    const course = f.course!;
    f.airTime += dt;
    let done = false;
    if (course.box && course.plate) {
      const plate = course.plate;
      if (!f.route) this.aimFor(f, plate, course);
      const hold = f.route!.hold;
      const end = hold
        ? this.perch(hold, hold.local, new Vector3())
        : course.box.toWorld(course.local, new Vector3());
      const now = this.follow(f, end, speed, dt, () => this.plan(f.pos, plate.part, plate, end));
      if (now === "there" && f.route!.hold) {
        f.vel.set(0, 0, 0);
        this.land(f, f.route!.hold!);
        done = true;
      } else if (now !== "on") {
        f.vel.set(0, 0, 0);
        done = true;
        if (!met.box || !this.landOn(f, met)) f.left = met.limb;
      }
    } else {
      f.vel.copy(course.way).multiplyScalar(speed);
      if (Math.hypot(course.way.x, course.way.z) > 0.1)
        f.facing = Math.atan2(course.way.x, course.way.z);
      this.glide(f, dt, true);
      if (met.box) {
        f.vel.set(0, 0, 0);
        this.landOn(f, met);
        done = true;
      }
    }
    if (!done && f.pos.y > 0) return true;
    const drop = course.from - f.pos.y;
    if (f.state !== "climb" && f.pos.y <= 0) {
      f.pos.y = 0;
      f.state = "ground";
      f.links = 0;
      f.left = null;
    }
    f.route = null;
    f.vel.set(0, 0, 0);
    const landed = f.moves.arrive(drop);
    if (landed) {
      this.lands(f, landed, input);
      f.course = null;
    }
    return true;
  }

  /** What the giant adds when you jump off it: its own speed there, up to a limit. */
  private toss(box: Box, local: Vector3, out: Vector3) {
    return box.velocityAt(local, T.step, out).clampLength(0, T.swing.toss);
  }

  /** Arriving fast turns into a run along the stone. What drove you into it helps you along it. */
  private carry(f: Fighter) {
    const S = T.swing;
    const on = f.on!;
    const input = this.inputs.get(f.id);
    // Only your own speed counts. A hand that sweeps into you is no run.
    if (f.vel.length() < S.flow || !input || input.brace) {
      f.vel.set(0, 0, 0);
      return;
    }
    f.vel.sub(on.box.velocityAt(on.local, T.step, b));
    const face = faceNormal(on.face, on.box, new Vector3());
    const into = Math.max(0, -f.vel.dot(face));
    f.vel.addScaledVector(face, -f.vel.dot(face)).multiplyScalar(0.9);
    this.along(input, face, b);
    f.vel.addScaledVector(b, into * 0.5);
    if (f.vel.length() > S.run) f.vel.setLength(S.run);
    if (f.vel.length() > T.fighter.climbTop) this.flow(f, "run");
  }

  /** Where the keys point on a face. On a wall, forward means up. On top, it means where you look. */
  private along(input: Input, face: Vector3, out: Vector3) {
    if (face.y > 0.55) out.copy(fwd).multiplyScalar(input.y).addScaledVector(right, input.x);
    else {
      b2.copy(UP).addScaledVector(face, -UP.dot(face)).normalize();
      across.copy(b2).cross(face).normalize();
      if (across.dot(right) < 0) across.negate();
      out.copy(b2).multiplyScalar(input.y).addScaledVector(across, input.x);
    }
    out.addScaledVector(face, -out.dot(face));
    if (out.lengthSq() > 1) out.normalize();
    return out;
  }

  private zip(f: Fighter, leap: boolean, dt: number) {
    const h = f.hook;
    if (!h) {
      f.state = "air";
      f.route = null;
      return;
    }
    const at = h.box.toWorld(h.local, a);
    b.copy(at).sub(f.pos);
    const d = b.length();
    b.divideScalar(d || 1);
    f.facing = Math.atan2(b.x, b.z);
    if (leap) {
      if (this.cuts) f.moves.cancel();
      f.vel.copy(b.multiplyScalar(Math.max(26, f.vel.length() * 0.85))).addScaledVector(UP, 9);
      f.route = null;
      f.letGo();
      f.airTime = 0;
      this.flow(f, "release");
      return;
    }
    // Round a bend the pull keeps the speed it has.
    const speed = f.route ? haste(f.vel, heading.copy(f.vel).normalize(), dt) : haste(f.vel, b, dt);
    this.draw(f, at.clone(), speed, dt);
  }

  /** One step of a pull along its way. */
  private draw(f: Fighter, at: Vector3, speed: number, dt: number) {
    const h = f.hook!;
    const isWay = this.outcome === "fighting" && this.giant.chest.broken && this.isWound(at);
    const part = h.plate ? h.plate.part : h.box;
    const lay = () => this.plan(f.pos, part, h.plate, at);
    f.route ??= lay() ?? routeOf();
    const hold = f.route.hold;
    const end = hold ? this.perch(hold, hold.local, new Vector3()) : at;
    if (isWay && f.pos.distanceTo(at) < 3 + speed * dt) {
      this.finish("won");
      return;
    }
    const now = this.follow(f, end, speed, dt, lay);
    if (now === "on") return;
    if (isWay && (now === "there" || this.isWound(f.pos) || f.pos.distanceTo(at) < 8)) {
      this.finish("won");
      return;
    }
    const route = f.route!;
    if (now === "there" && route.hold) {
      this.arrive(f, at, route.hold);
      return;
    }
    const isNear =
      met.limb === part ||
      (h.plate
        ? this.edge(h.plate, f.pos, b2).distanceTo(f.pos) < f.cutter.reach
        : f.pos.distanceTo(at) < 6);
    const here = met.box ? this.holdAt(f, met) : null;
    if (isNear && here) {
      this.arrive(f, at, here);
      return;
    }
    // Stopped short by something else: hold on there.
    f.route = null;
    f.moves.cancel();
    if (here) this.land(f, here);
    else {
      f.left = met.limb;
      f.letGo();
      f.vel.multiplyScalar(0.3);
    }
  }

  /** Is this point on the open chest? */
  isWound(p: Vector3) {
    const chest = this.giant.chest;
    chest.box.toLocal(p, c);
    return (
      Math.abs(c.x) < chest.box.half.x + 1 &&
      Math.abs(c.y) < chest.box.half.y + 1 &&
      Math.abs(c.z) < chest.box.half.z + 2.7
    );
  }

  private climb(f: Fighter, input: Input, leap: boolean, dt: number) {
    const F = T.fighter;
    const on = f.on;
    if (!on) {
      f.state = "air";
      return;
    }
    const g = this.giant;
    if (f.route?.via.length) {
      this.hold(f, dt);
      return;
    }
    faceNormal(on.face, on.box, n);
    if (this.isWiped(f, input)) return;
    const flatTop = n.y > 0.55;
    if (leap) {
      this.goAlong(f, on.box, dt);
      const isFleeing = this.cuts && this.giant.threatens(f);
      if (this.cuts) {
        f.moves.leapt(true, isFleeing);
        f.course = null;
        if (f.hook?.plate) f.release();
      }
      // Kicking off keeps your run, and a rising arm throws you.
      f.vel
        .add(this.toss(on.box, on.local, b))
        .addScaledVector(n, flatTop ? 3 : F.leap)
        .addScaledVector(UP, F.leap);
      // Off a top there is no wall to kick from.
      if (isFleeing && flatTop && !input.x && !input.y)
        f.vel.addScaledVector(b.copy(f.pos).sub(g.body).setY(0).normalize(), F.leap);
      f.vel.addScaledVector(fwd, input.y * F.leap).addScaledVector(right, input.x * F.leap);
      // Away from a blow you take the open way, and fast.
      if (isFleeing) {
        const speed = Math.max(T.slap.flee, f.vel.length());
        this.giant.aside(f.pos, b);
        f.vel.addScaledVector(b, speed);
        this.escape(f, f.vel).multiplyScalar(Math.min(speed, T.swing.fast));
        f.vel.y += 6;
      }
      this.kickOff(f, on);
      f.on = null;
      f.state = "air";
      f.airTime = 0;
      f.loose = 0;
      this.flow(f, "leap");
      return;
    }
    const shaking = g.heaves;
    if (input.brace && f.grip > 0) {
      f.vel.set(0, 0, 0);
      if (shaking) f.grip = Math.max(0, f.grip - dt);
    } else {
      f.grip = Math.min(F.grip, f.grip + dt * 1.5);
      if (shaking) {
        this.goAlong(f, on.box, dt);
        this.throwOff(f, this.cuts ? T.hit.thrown : 10);
        return;
      }
      if (this.pace(f, input, flatTop, dt).lengthSq() > 0.0001 && this.creep(f, input, dt)) return;
    }
    if (f.on) this.hold(f, dt);
    if (f.pos.y < 0.1) {
      f.pos.y = 0;
      f.on = null;
      f.state = "ground";
    } else if (this.outcome === "fighting" && g.chest.broken && this.isWound(f.pos))
      this.finish("won");
  }

  /**
   * A hand that wipes along the body takes whoever it meets off with it. Whoever climbs toward it
   * gets over its edge and onto its back.
   */
  private isWiped(f: Fighter, input: Input) {
    const on = f.on!;
    const { wipers } = this.giant;
    if (wipers.includes(on.box)) return false;
    for (const box of wipers) {
      if (this.solid.spaceOn(f.pos, box, 2) > T.wipe.near) continue;
      const [hand] = wipers;
      const way = hand.velocityAt(new Vector3(), T.step, new Vector3());
      // As seen by whoever clings to the body, which walks on meanwhile.
      way.sub(on.box.velocityAt(on.local, T.step, b)).normalize();
      if (box === hand && this.along(input, n, a).dot(way) < -0.3 && this.mount(f, hand))
        return true;
      const out = n.clone();
      this.goAlong(f, on.box, T.step);
      // One wipe hurts once, also when you caught hold again right in front of it.
      this.throwOff(f, f.sinceHurt < T.wipe.slide ? 0 : T.hit.wiped);
      // Thrown by the hand, you do not land on it again at once.
      f.left = hand;
      f.vel.copy(way).multiplyScalar(T.wipe.throws).addScaledVector(out, 12);
      f.vel.y += 4;
      return true;
    }
    return false;
  }

  /** Over the fingertips and onto the back of a hand that lies on the body. */
  private mount(f: Fighter, hand: Box) {
    const { half } = hand;
    const local = hand.toLocal(f.pos, new Vector3());
    const edge = local.clone().setComponent(2, half.z - 2);
    const first = holdOf(hand, edge, { axis: 1, sign: 1 });
    const hold = this.isOpen(first) ? first : this.search(first, 8, (h) => this.isOpen(h));
    if (!hold) return false;
    const top = hand.toLocal(this.perch(hold, hold.local, new Vector3()), new Vector3());
    const ahead = half.z + this.solid.room(-1) + 0.3;
    const via = [Math.max(local.y, -half.y), top.y].map((y) => ({
      box: hand,
      local: new Vector3(top.x, y, ahead),
    }));
    f.release();
    f.route = routeOf(via, hold);
    f.on = { box: hand, face: { ...hold.face }, local: hold.local.clone() };
    f.left = null;
    f.vel.set(0, 0, 0);
    f.transferWait = 0.3;
    return true;
  }

  /** From the ground up onto a hand or a foot: out to its nearest edge, up beside it and over. */
  private board(f: Fighter, box: Box, local: Vector3) {
    const s = this.solid;
    const { half } = box;
    const alongX = half.x - Math.abs(local.x) < half.z - Math.abs(local.z);
    const ax: Axis = alongX ? 0 : 2;
    // Caught underneath, there is no edge to take: step out first.
    if (half.getComponent(ax) - Math.abs(local.getComponent(ax)) > 1.5) return false;
    const sign = local.getComponent(ax) < 0 ? -1 : 1;
    const edge = local.clone().setComponent(ax, sign * (half.getComponent(ax) - 1));
    const first = holdOf(box, edge, { axis: 1, sign: 1 });
    const hold = this.isOpen(first) ? first : this.search(first, 8, (h) => this.isOpen(h));
    if (!hold) return false;
    const top = this.perch(hold, hold.local, new Vector3());
    const beside = box.toLocal(top, new Vector3());
    beside.setComponent(ax, sign * (half.getComponent(ax) + s.radius + 0.6));
    box.toWorld(beside, beside);
    const foot = beside.clone().setY(Math.max(0, f.pos.y));
    const via = [foot, beside].map((p) => ({ box, local: box.toLocal(p, new Vector3()) }));
    f.route = routeOf(via, hold);
    f.on = { box, face: { ...hold.face }, local: hold.local.clone() };
    f.state = "climb";
    f.left = null;
    f.vel.set(0, 0, 0);
    f.transferWait = 0.3;
    if (f.hook && f.hook.flight <= 0) f.release();
    return true;
  }

  /**
   * Keeps a clinging body at its hold. Where the hold shifts, over an edge, onto armour or with
   * armour that comes loose, the body travels after it. A limb that presses in pushes the hold
   * aside along the face.
   */
  private hold(f: Fighter, dt: number) {
    const on = f.on!;
    const s = this.solid;
    const { box } = on;
    this.perch(on, on.local, goal);
    const via = f.route?.via;
    if (via?.length) {
      // Still on the way up, and taken along by what it leads over.
      this.takenAlong(f.pos, box, f.pos);
      const p = via[0].box.toWorld(via[0].local, passed);
      p.y = Math.max(0, p.y);
      const gap = p.distanceTo(f.pos);
      const most = T.fighter.settle * 1.5 * dt;
      if (gap <= most) {
        f.pos.copy(p);
        via.shift();
      } else f.pos.lerp(p, most / gap);
      if (!via.length) f.route = null;
      return;
    }
    if (s.space(goal, 1, box) < -0.2) {
      const free = this.search(on, 12, (h) => this.isOpen(h));
      if (free) {
        const gap = free.local.distanceTo(on.local);
        on.local.lerp(free.local, Math.min(1, (T.fighter.settle * dt) / (gap || 1)));
        this.perch(on, on.local, goal);
      }
    }
    // Where the body was, carried along by the limb.
    this.takenAlong(f.pos, box, carried);
    const gap = carried.distanceTo(goal);
    const most = Math.max(T.fighter.settle, f.vel.length() * 1.5) * dt;
    if (gap <= most) {
      f.pos.copy(goal);
      return;
    }
    f.pos.copy(carried).lerp(goal, most / gap);
    // Round the edge of what is held, never through it.
    if (s.depth(f.pos) > 0) {
      const way = s.exit(f.pos, faceNormal(on.face, box, heading), box);
      if (way < most * 2) f.pos.addScaledVector(heading, Math.min(way, most));
    }
  }

  /** From one limb across to the next. */
  private cross(f: Fighter, other: Box, dt: number) {
    const on = f.on!;
    const hold = this.holdNear(other, f.pos, null, undefined, 3);
    if (!hold) return false;
    f.vel.add(on.box.velocityAt(on.local, dt, b));
    this.land(f, hold);
    return true;
  }

  /** One step along the stone. True when the hunter left it. */
  private creep(f: Fighter, input: Input, dt: number) {
    const on = f.on!;
    const { box } = on;
    const s = this.solid;
    const step = f.vel.clone().multiplyScalar(dt);
    f.facing = n.y > 0.55 ? Math.atan2(step.x, step.z) : Math.atan2(-n.x, -n.z);
    const was = on.local.clone();
    const face = on.face;
    const out0 = n.clone();
    const to = box.toLocal(box.toWorld(was, new Vector3()).add(step), new Vector3());
    to.setComponent(face.axis, face.sign * box.half.getComponent(face.axis));
    let next = face;
    for (const ax of [0, 1, 2] as const) {
      const h = box.half.getComponent(ax);
      const p = to.getComponent(ax);
      if (ax === face.axis || Math.abs(p) <= h) continue;
      next = { axis: ax, sign: p > 0 ? 1 : -1 };
      if (f.vel.length() > T.swing.vault && this.overEdge(f, next)) return true;
      to.setComponent(ax, next.sign * h);
      break;
    }
    const hold = holdOf(box, to, next);
    const may = f.transferWait <= 0 && (!this.cuts || input.x || input.y);
    this.perch(hold, hold.local, tried);
    const other = s.holder(tried, 0.05, box);
    if (other) {
      const room = s.space(tried, 1, box);
      // Walked into another part: step across onto it, or stay.
      if (may && this.cross(f, other, dt)) return false;
      if (room < s.space(this.perch(on, was, perch), 1, box)) {
        // Along the obstacle, if one of the two ways is open.
        for (const ax of [0, 1, 2] as const) {
          if (ax === face.axis || next !== face) continue;
          const side = holdOf(box, was.clone().setComponent(ax, to.getComponent(ax)), face);
          if (side.local.distanceTo(was) > 1e-4 && this.isOpen(side)) {
            on.local.copy(side.local);
            return false;
          }
        }
        f.vel.set(0, 0, 0);
        return false;
      }
    } else if (may) {
      // Another part right beside the way.
      box.toWorld(hold.local, b).addScaledVector(out0, 0.8);
      const near = this.met(b, 0.1, box);
      if (near && this.cross(f, near, dt)) return false;
    }
    on.face = hold.face;
    on.local.copy(hold.local);
    return false;
  }

  /** Speed along the stone: a climb, or a run that wears off when you arrived faster than that. */
  private pace(f: Fighter, input: Input, flatTop: boolean, dt: number) {
    const S = T.swing;
    const usual = flatTop ? T.fighter.climbTop : T.fighter.climbWall;
    this.along(input, n, a);
    const isDriven = a.lengthSq() > 0.01;
    f.vel.addScaledVector(n, -f.vel.dot(n));
    const speed = f.vel.length();
    if (speed < usual + 0.5) return f.vel.copy(a).multiplyScalar(isDriven ? usual : 0);
    if (isDriven) f.vel.addScaledVector(a, speed * 3.5 * dt);
    const worn = (isDriven ? S.wear : S.stop) + Math.max(0, f.vel.y / speed) * S.climbing;
    return f.vel.setLength(Math.max(0, speed - worn * dt));
  }

  /** A fast run meets an edge. Up over the top it vaults on, anywhere else it flies. */
  private overEdge(f: Fighter, next: Face) {
    const on = f.on!;
    if (faceNormal(next, on.box, b).y > 0.55) {
      const speed = f.vel.length();
      f.vel.addScaledVector(n, -speed).addScaledVector(b, -f.vel.dot(b));
      f.vel.setLength(speed * 0.9);
      this.flow(f, "vault");
      return false;
    }
    this.goAlong(f, on.box, T.step);
    f.vel.add(this.toss(on.box, on.local, c)).addScaledVector(n, 5);
    f.vel.y += 6;
    f.left = on.box;
    f.on = null;
    f.letGo();
    f.airTime = 0;
    this.flow(f, "leap");
    return true;
  }

  /** Holding a plate. The giant does the work; you decide how long to hold on. */
  private pull(f: Fighter, input: Input, haul: boolean, dt: number) {
    const h = f.hook;
    if (!h?.plate) {
      f.state = "air";
      return;
    }
    const H = T.hook;
    const at = h.box.toWorld(h.local, a);
    h.box.velocityAt(h.local, dt, c);
    n.copy(at).sub(f.pos);
    const d = n.length();
    n.divideScalar(d || 1);
    f.facing = Math.atan2(n.x, n.z);
    // Moving toward the plate eases the cable, moving away strains it.
    b.set(0, 0, 0).addScaledVector(fwd, input.y).addScaledVector(right, input.x);
    const toward = b.dot(c.y === 0 && c.x === 0 ? n : b2.copy(n).setY(0).normalize());
    let pulled: number;
    if (h.hanging) {
      pulled = c.length() * H.tearHanging;
      f.airTime += dt;
      b.copy(right).multiplyScalar(input.x);
      const brisk = this.cuts ? T.cut.brisk : 1;
      began.copy(f.pos);
      const leaving = input.dodge ? 0 : this.leaving(f, at, c, b, this.solid, dt);
      hang(f, at, c, h.plate.outward(f.pos, b2), b, input.dodge, input.brace, H.near, dt, brisk);
      this.ride(f, at, c, leaving, this.solid, dt);
      this.forget(f);
      if (f.pos.y < 0) {
        f.pos.y = 0;
        h.hanging = false;
        h.length = f.pos.distanceTo(at);
      }
    } else {
      pulled = Math.max(0, c.dot(n)) * H.tearPerMetre;
      if (d > h.length) {
        // Dragged across the flats.
        const slip = Math.min(d - h.length, 14 * dt);
        f.pos.addScaledVector(b2.copy(n).setY(0).normalize(), slip);
        h.length += (d - h.length) * 0.6 * dt;
      } else h.length = Math.max(d, 6);
      if (toward > 0.2) f.pos.addScaledVector(b2.copy(n).setY(0).normalize(), toward * 5 * dt);
      f.pos.y = 0;
      this.keepOut(f);
      if (f.state !== "tether") return;
      if (d > f.rig.range * 1.5) {
        f.release();
        f.state = "ground";
        return;
      }
    }
    // The moment the giant pulls the cable tight is the best moment to haul.
    f.taut = pulled > H.taut ? f.taut + dt : 0;
    if (haul && f.strike <= 0) {
      const caught = f.taut > 0 && f.taut < H.catchTime;
      f.strike = H.haulTime;
      f.strain += (caught ? H.catchStrain : H.haulStrain) * f.rig.strain;
      this.events.push({ type: "haul", who: f.id, at: at.clone(), caught });
      this.noise(f.pos, T.noise.haul, f.id);
      this.tear(h.plate, (caught ? H.catchTear : H.haulTear) * f.rig.haul);
      if (!f.hook) return;
    }
    const ease = Math.max(0, toward);
    const lean = Math.max(0, -toward);
    const torn = pulled * (1 - 0.45 * ease) * (1 + 0.35 * lean) + 1.2 + lean * 2.5;
    this.tear(h.plate, torn * dt);
    if (!f.hook) return;
    f.strain +=
      pulled * H.strain * f.rig.strain * (1 + 0.4 * lean) * dt -
      (H.ease + ease * H.easeIn) * dt * (pulled > 6 ? 0.55 : 1);
    f.strain = Math.max(0, f.strain);
    if (f.strain < 1) return;
    this.events.push({ type: "snap", who: f.id });
    f.health = Math.max(5, f.health - H.snapDamage);
    f.sinceHurt = 0;
    f.vel.copy(n).multiplyScalar(-16).addScaledVector(UP, 8);
    f.release();
    f.state = "air";
    f.airTime = 0;
  }

  // ---------------------------------------------------------------- computer fighters

  private stepComputer(f: Fighter, dt: number) {
    const mind = f.brain;
    const g = this.giant;
    f.sinceHurt += dt;
    f.dodge = Math.max(0, f.dodge - dt);
    if (f.sinceHurt > T.fighter.regenDelay)
      f.health = Math.min(100, f.health + T.fighter.regen * dt);
    mind.think -= dt;
    if (f.state === "air") {
      f.vel.y -= T.fighter.gravity * dt;
      f.pos.addScaledVector(f.vel, dt);
      if (f.pos.y <= 0) {
        f.pos.y = 0;
        f.state = "ground";
      }
      return;
    }
    if (f.state !== "ground" && f.state !== "tether") {
      f.on = null;
      f.state = "air";
      return;
    }
    if (mind.think <= 0) {
      mind.think = 0.5 + this.rand() * 0.7;
      if (f.state === "ground") {
        const calm = this.outcome === "calm";
        const open = calm ? [] : g.holds.filter((p) => !p.broken);
        let best: Plate | null = null;
        let far: number = this.callLeft > 0 ? 60 : 36;
        for (const p of open) {
          const d = flat(p.box.pos, f.pos);
          const taken = this.fighters.filter((x) => x.brain.plate === p).length;
          const room = T.company.maxAiHooksPerPlate * (this.callLeft > 0 ? 2 : 1);
          if (d < far && taken < room) {
            best = p;
            far = d;
          }
        }
        if (best && this.rand() < (this.callLeft > 0 ? 0.9 : 0.35)) {
          mind.plate = best;
          f.state = "tether";
          f.hook = {
            flight: 0,
            box: best.box,
            plate: best,
            local: new Vector3((this.rand() - 0.5) * 8, (this.rand() - 0.5) * 10, best.box.half.z),
            length: 0,
            hanging: false,
          };
          mind.think = 2.5 + this.rand() * 3;
        } else {
          const angle = (f.id * 2.4 + this.time * 0.04) % (Math.PI * 2);
          g.post(f, angle, calm, mind.goal);
        }
      } else {
        f.state = "ground";
        f.release();
        mind.plate = null;
      }
    }
    if (f.state === "tether") {
      const h = f.hook;
      if (!h?.plate || h.plate.broken) {
        f.release();
        mind.plate = null;
        f.state = "ground";
        return;
      }
      h.box.toWorld(h.local, a);
      h.box.velocityAt(h.local, dt, c);
      b.copy(a).sub(f.pos);
      const d = b.length();
      b.divideScalar(d || 1);
      f.facing = Math.atan2(b.x, b.z);
      if (h.plate.tear < h.plate.toughness * T.company.aiLimit)
        this.tear(h.plate, Math.max(0, c.dot(b)) * T.company.aiTear * dt);
      if (d > 50) mind.think = 0;
      return;
    }
    mind.plate = null;
    // Brave fighters react late to a ring. That is why some of them fall.
    for (const r of this.rings) {
      const gap = flat(f.pos, r.at) - r.radius;
      if (gap > 0 && gap < 3.5 && f.dodge <= 0 && f.lastRing !== r.id) {
        f.lastRing = this.rand() < 0.9 ? r.id : f.lastRing;
        f.dodge = T.fighter.dodgeTime;
      }
    }
    b.copy(mind.goal).sub(f.pos).setY(0);
    const d = b.length();
    const run = f.isCarrying ? T.carry.speed : T.fighter.run * (0.86 + mind.nerve * 0.16);
    const speed = d > 3 ? run : 0;
    b.divideScalar(d || 1).multiplyScalar(f.dodge > 0 ? 20 : speed);
    f.vel.lerp(b, 1 - Math.exp(-7 * dt)).setY(0);
    f.pos.addScaledVector(f.vel, dt);
    f.pos.y = 0;
    if (speed > 0) f.facing = Math.atan2(f.vel.x, f.vel.z);
    this.keepOut(f);
  }
}

/** As far as it looks for a free spot between closing limbs: further than any of them is wide. */
const SQUEEZED = 40;
const b2 = new Vector3();
const met = contact();
const swung = new Vector3();
const gone = new Vector3();
const began = new Vector3();
const flown = new Vector3();
const onward = new Vector3();
const goal = new Vector3();
const passed = new Vector3();
const beyond = new Vector3();
const heading = new Vector3();
const carried = new Vector3();
const undo = new Quaternion();
/** A hold on this side of a box, at the point of it nearest to `local`. */
function holdOf(box: Box, local: Vector3, face: Face): Hold {
  const at = local.clone().clamp(new Vector3().copy(box.half).negate(), box.half);
  at.setComponent(face.axis, face.sign * box.half.getComponent(face.axis));
  return { box, face: { axis: face.axis, sign: face.sign }, local: at };
}
const out = new Vector3();
const sight = new Vector3();
const perch = new Vector3();
const tried = new Vector3();
const across = new Vector3();
/** How far loose armour stands out from its seat at the point `local` of it. */
function hangs(plate: Plate, local: Vector3) {
  if (stageOf(plate) !== "loose") return 0;
  const { half } = plate.box;
  const face = faceOf(plate);
  if (!face) return hangOff(plate, 0, half.x, true);
  return face.axis === 1
    ? hangOff(plate, -local.z / half.z, half.z, false)
    : hangOff(plate, local.y / half.y, half.y, false);
}
const flat = (p: Vector3, q: Vector3) => Math.hypot(p.x - q.x, p.z - q.z);
export const eye = (f: Fighter, out: Vector3) => out.copy(f.pos).setY(f.pos.y + 1.7);
