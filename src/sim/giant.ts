import { Euler, Quaternion, Vector3 } from "three";
import { Box, joint } from "./boxes";
import { Colossus } from "./colossus";
import type { Fighter } from "./fighter";
import { type Stage, stageOf, worn } from "./stages";
import { T } from "./tuning";
import { Arm, type Stroke, smooth, strokeOf } from "./wipe";

export { smooth } from "./wipe";

export type PlateKind =
  | "leg"
  | "shoulder"
  | "chest"
  | "hand"
  | "guardian"
  | "coil"
  | "collar"
  | "ring"
  | "hub"
  | "shutter"
  | "reed";

/** A piece of armour. `tear` runs from 0 to `toughness`, then it comes off. */
export class Plate {
  readonly box: Box;
  tear = 0;
  broken = false;
  seam = false;
  /** How hard a hand presses it back onto its seat, 0 to 1, now and one step ago. */
  pressed = 0;
  wasPressed = 0;
  readonly toughness: number;
  /** The half under a hand that guards it, by the sign of its own x. 0 when all of it is open. */
  covered: -1 | 0 | 1 = 0;
  constructor(
    readonly name: string,
    readonly kind: PlateKind,
    readonly part: Box,
    readonly local: Vector3,
    half: Vector3,
    readonly side: 0 | 1,
  ) {
    this.box = new Box(name, half);
    this.toughness = T.plate[kind];
  }
  /** Moves a point, given in the plate's own space, onto the part that no hand covers. */
  open(local: Vector3) {
    if (this.covered * local.x > 0) local.x = 0;
    return local;
  }
  /** The middle of what no hand covers. */
  middle(out: Vector3) {
    return this.box.toWorld(out.set(-this.covered * this.box.half.x * 0.5, 0, 0), out);
  }
  /** Level direction from the plate into open air, where a fighter can hang and a camera can be. */
  outward(from: Vector3, out: Vector3) {
    if (this.kind === "leg" || this.kind === "coil" || this.kind === "collar")
      out.copy(from).sub(this.box.pos);
    else if (this.kind === "chest" || this.kind === "hand")
      out.set(0, 0, 1).applyQuaternion(this.part.quat);
    else out.set(this.side ? 1 : -1, 0, 0).applyQuaternion(this.part.quat);
    return out.setY(0).normalize();
  }
  follow() {
    this.part.toWorld(this.local, this.box.pos);
    this.box.quat.copy(this.part.quat);
  }
}

export type Mood =
  | "walk"
  | "stomp"
  | "slam"
  | "sweep"
  | "bite"
  | "brace"
  | "roll"
  | "eat"
  | "breathe"
  | "stab"
  | "shake"
  | "kneel"
  | "rest"
  | "blind"
  | "open"
  | "arrived"
  | "dead"
  | "asleep";

/**
 * `set` is the moment the hand that followed you stops following. `wipe` is its hand drawing back
 * to wipe along its own body. `roll` is Keelpicker curling up, and `dig` its claws going in before
 * it heaves the wheel back.
 */
export type Warning =
  | "stomp"
  | "slam"
  | "sweep"
  | "slap"
  | "set"
  | "wipe"
  /** Its head swings back to beat its own chest. */
  | "bell"
  | "roll"
  | "dig";

export type GiantEvent =
  | { type: "impact"; kind: "step" | "knuckle" | "stomp" | "slam" | "stab"; at: Vector3 }
  | { type: "roar" }
  /** It announces a blow. `who` is the one it is meant for, when that is someone on its body. */
  | { type: "warn"; kind: Warning; at: Vector3; who: number | null }
  /** Its hand came down on its own body. */
  | { type: "slap"; at: Vector3; hand: Box; out: Vector3; on: Box }
  /** Its hand has wiped over this place. */
  | { type: "wiped"; at: Vector3 }
  /** The hand on its wound comes off. Cut or tricked, the chest gives fully for a while too. */
  | { type: "bared"; way: Way }
  | { type: "fall" }
  /** One part of a breath begins. */
  | { type: "breath"; part: "whistle" | "gulp" | "hush" }
  /** It put on new armour. */
  | { type: "mend"; plate: Plate }
  /** The first hunt: it has come close to the town. */
  | { type: "near" };

/** How the hand came off its wound: cut off, struck by the other hand, or drawn over. */
export type Way = "cut" | "trick" | "over";

/** What it does about somebody who clings to it. */
type Rebuff = "stomp" | "slap" | "wipe" | "bell";

const NOBODY: readonly Box[] = [];
const FRONT = new Vector3(0, 0, 1);
/** Seconds from lifting the foot until a stomp lands. */
const STOMP = 1.74;
/** A hand lies flat on the water when its middle is this high. */
const PALM = 5;
/** The middle of the hand lies this far in front of the wrist. */
const FINGERS = 9;
/** Where the middle of a guarding hand lies on the torso: fingertips at the middle of the chest plate. */
const GUARD = new Vector3(16.5, -7.5, 24.5);
/** While a hand lies on its chest the head is up, ahead of it, and turns hardly toward that hand. */
const CLEAR = { up: 2, ahead: 1.5, lift: 1.3, turn: 0.05 };
/** How far it turns its head to either side. */
const TURN = 1.1;
/** Half the length and half the thickness of a hand. */
const LONG = 16.5;
const THICK = 5;
/** Armour and a clinging body just fit under a hand that wipes over a leg. */
const ARMOUR = 1.5;
/** How far its head swings out before it beats its chest, and how far in. */
const BELL = [1.9, -0.55] as const;
/** How far it leans onto its hands. */
const LEAN = 0.24;
const held = new Quaternion();
const lay = new Vector3();
const reach = new Vector3();
const ELBOW_BEND = new Vector3(0, 0.2, -1).normalize();
const bend = new Vector3();
const outward = new Vector3();
const legFront = new Vector3();
const v = new Vector3();
const hip = new Vector3();
const knee = new Vector3();
const e = new Euler();
const q = new Quaternion();

/** A walking piece of coastline. It always heads for the town, toward +Z. */
export class Giant extends Colossus {
  readonly torso = new Box("torso", new Vector3(12, 14, 17));
  readonly ridge = new Box("ridge", new Vector3(16, 8, 21));
  readonly flankAngle = 0.61;
  readonly flanks = [0, 1].map((i) => new Box(`flank${i}`, new Vector3(97, 11, 19)));
  readonly back = new Box("back", new Vector3(18, 6, 40));
  readonly haunches = [0, 1].map((i) => new Box(`haunch${i}`, new Vector3(14, 5, 35)));
  readonly shoulders = [0, 1].map((i) => new Box(`shoulder${i}`, new Vector3(13, 8, 12)));
  readonly arches = [0, 1].flatMap((i) => [
    new Box(`rib${i}`, new Vector3(24, 3, 4)),
    new Box(`spur${i}`, new Vector3(38, 5, 6)),
  ]);
  readonly head = new Box("head", new Vector3(10, 14, 10));
  readonly thigh = [0, 1].map((i) => new Box(`thigh${i}`, new Vector3(7.5, 15, 7.5)));
  readonly shin = [0, 1].map((i) => new Box(`shin${i}`, new Vector3(7, 14, 7)));
  readonly foot = [0, 1].map((i) => new Box(`foot${i}`, new Vector3(9, 4, 13)));
  readonly upper = [0, 1].map((i) => new Box(`upper${i}`, new Vector3(5.5, 21, 5.5)));
  readonly fore = [0, 1].map((i) => new Box(`fore${i}`, new Vector3(7.5, 21, 7.5)));
  readonly hand = [0, 1].map((i) => new Box(`hand${i}`, new Vector3(12, 5, 16.5)));
  readonly parts: Box[];
  readonly plates: Plate[];

  readonly feet = [0, 1].map(
    (i) => new Vector3(i ? T.giant.stance : -T.giant.stance, 0, T.field.giantStart),
  );
  readonly hands = [new Vector3(), new Vector3()];
  private readonly handGoal = [new Vector3(), new Vector3()];
  /** Where each hand rests on the water. It carries weight until the body has passed over it. */
  private readonly planted = [new Vector3(), new Vector3()];
  private readonly reachFrom = new Vector3();
  private reachLanded = false;
  drop = 0;
  pitch = LEAN;
  roll = 0;
  twist = 0;
  /** It lifts its head when it is down, which bares the chest plate. */
  lift = 0.1;
  /** Its head turns toward what it hears. */
  turn = 0;

  private stepFoot: 0 | 1 = 0;
  private readonly stepFrom = new Vector3();
  private readonly stepTo = new Vector3();
  private stepsLeft: number = T.giant.stepsBetweenAttacks;
  attackSide: 0 | 1 = 0;
  readonly aim = new Vector3();
  /** The share of a full stride it walks with. */
  pace = 1;
  /** Its next blow comes from a hand, also against someone on or near a leg. */
  lendsHand = false;
  readonly front = T.body.out;

  /** `isFirst`: the first hunt of a village, with the rules in `T.first`. */
  constructor(readonly isFirst = false) {
    super();
    this.body.y = T.giant.hip;
    // Leg plates wrap the whole leg, so they can be hooked from any side.
    const leg = (i: 0 | 1) => [
      new Plate(
        `thigh plate ${i}`,
        "leg",
        this.thigh[i],
        new Vector3(0, -2, 0),
        new Vector3(8.5, 9.5, 8.5),
        i,
      ),
      new Plate(
        `shin plate ${i}`,
        "leg",
        this.shin[i],
        new Vector3(0, 0, 0),
        new Vector3(8, 10, 8),
        i,
      ),
    ];
    const shoulder = (i: 0 | 1) =>
      new Plate(
        `shoulder plate ${i}`,
        "shoulder",
        this.upper[i],
        new Vector3(i ? 6.2 : -6.2, 9, 0),
        new Vector3(1.2, 10, 7.5),
        i,
      );
    this.plates = [
      ...leg(0),
      ...leg(1),
      shoulder(0),
      shoulder(1),
      new Plate(
        "chest plate",
        "chest",
        this.torso,
        new Vector3(0, -5, 17.6),
        new Vector3(12, 9.5, 1.3),
        0,
      ),
      ...([0, 1] as const).map(
        (i) =>
          new Plate(
            `hand plate ${i}`,
            "hand",
            this.hand[i],
            new Vector3(0, 5.2, 1),
            new Vector3(9.5, 1.3, 11),
            i,
          ),
      ),
    ];
    this.parts = [
      this.torso,
      this.ridge,
      this.head,
      ...this.thigh,
      ...this.shin,
      ...this.foot,
      ...this.upper,
      ...this.fore,
      ...this.hand,
      ...this.flanks,
      this.back,
      ...this.arches,
      ...this.shoulders,
      ...this.haunches,
    ];
    for (const i of [0, 1] as const) {
      this.toField(this.planted[i].set(i ? 37 : -37, PALM, i ? 2 : 14));
      this.hands[i].copy(this.planted[i]);
    }
    this.beginStep();
    this.solve();
    this.remember();
  }

  /** Stands this far under its usual height, before its first step. */
  sink(drop: number) {
    this.drop = drop;
    this.body.y = T.giant.hip - drop;
    this.solve();
    this.remember();
  }
  get chest() {
    return this.plates[6];
  }
  get holds() {
    return this.plates.slice(0, 4);
  }
  get solids() {
    return [...this.foot, ...this.hand, ...this.shin];
  }
  /** Its flanks and the arches beside them hang into the water, its forearms when it kneels. */
  override readonly walls: readonly Box[] = [
    ...this.flanks,
    this.arches[1],
    this.arches[3],
    ...this.fore,
  ];
  get crippled() {
    return this.legsBroken;
  }
  get gives() {
    return this.low || this.bareFor > 0;
  }
  /** Once both legs are wounded it has to rest now and then, so the chest stays reachable. */
  tired(attacks: number) {
    return this.legsBroken === 2 && attacks % 3 === 0;
  }
  /** It has no eyes. The bell it has for a head catches every sound. */
  override get listens() {
    return this.mood !== "blind";
  }
  reaches(p: Vector3) {
    return flat(p, this.body) < 72;
  }
  answer(target: Vector3, rand: () => number) {
    const near = Math.min(flat(target, this.feet[0]), flat(target, this.feet[1]));
    const ahead = target.z > this.body.z + 12 && flat(target, this.body) < 72;
    if (near < 30 && !(ahead && this.heard.call)) {
      if (!this.lendsHand) this.attack("stomp", target);
    } else if (ahead && !this.isSore(target.x > this.body.x ? 1 : 0)) {
      // It sweeps after running feet and brings its whole hand down on the horn.
      const mood = this.heard.call || rand() < 0.25 ? "slam" : "sweep";
      // Only the horn makes it take the hand off its wound.
      if (!this.heard.call && this.arms[target.x > this.body.x ? 1 : 0].stroke) return;
      const x = Math.min(this.body.x + 50, Math.max(this.body.x - 50, target.x));
      this.attack(mood, v.copy(target).setX(x));
    }
  }
  jolts(part: Box, at: Vector3) {
    // Only the leg that comes down throws you off. The other one is a way out.
    const leg = this.stomping;
    if (leg !== null) return this.legOf(part) === leg;
    return /shin|foot|thigh/.test(part.name) && flat(part.pos, at) <= 20;
  }
  private legOf(part: Box) {
    return ([0, 1] as const).find((i) =>
      [this.thigh[i], this.shin[i], this.foot[i]].includes(part),
    );
  }
  get sweeper() {
    return this.mood === "sweep" ? this.hand[this.attackSide] : null;
  }
  ramp(part: Box) {
    return this.mood !== "walk" && this.hand.includes(part);
  }

  /** Under an arm, where the falls meet the sea. */
  gate(side: number, out: Vector3) {
    return out.set(this.body.x + side * T.portal.side, 0, this.body.z + T.portal.front);
  }

  post(f: Fighter, angle: number, calm: boolean, out: Vector3) {
    const r = (calm ? 75 : 27) + f.brain.nerve * 26;
    // Afterwards they gather in front of the body, on the side of the town.
    const z = calm ? 72 + Math.abs(Math.cos(angle)) * 40 : 16 + Math.cos(angle) * r * 0.8;
    out.set(this.body.x + Math.sin(angle) * r, 0, this.body.z + z);
  }
  get legsBroken() {
    const bare = [0, 1].filter((i) =>
      this.plates.every((p) => p.kind !== "leg" || p.side !== i || p.broken),
    ).length;
    if (!this.isFirst) return bare;
    // Cuts all over its legs count together, so that nobody has to know which plate comes next.
    const lost = this.holds.reduce((sum, p) => sum + (p.broken ? 1 : worn(p)), 0);
    return Math.max(bare, Math.min(2, Math.floor(lost / T.first.knees)));
  }
  /** In the first hunt every wound costs it ground: it stops, and turns on whoever cuts it. */
  override wounded(to: Stage) {
    if (this.isFirst) this.stands = Math.max(this.stands, T.first.stands[to]);
  }
  /** On the last stretch to the town, where the first hunt gives a last chance. */
  get isLate() {
    return this.isFirst && T.field.town - this.body.z < T.first.near;
  }
  get canAct() {
    return this.mood === "walk" && this.stepsLeft <= 0 && !this.rebuff;
  }
  override get isDirect() {
    return true;
  }
  /** Close enough that the first cut comes within seconds. */
  override get start() {
    return T.field.giantStart + T.cut.start;
  }
  /** A hand without its plate is too sore to strike with. */
  isSore(side: 0 | 1) {
    return this.plates[7 + side].broken;
  }
  /**
   * What it does about whoever clings to it. It does this while it walks on: the next step of that
   * leg comes down hard, a hand leaves the ground to strike or to wipe along the body, or its head beats its chest.
   */
  private rebuff: {
    kind: Rebuff;
    side: 0 | 1;
    /** A stomp on the spot, out of turn, so that the legs keep their order afterwards. */
    isAside: boolean;
    clock: number;
    landed: boolean;
    rider: Fighter;
  } | null = null;
  private readonly spot = { box: this.torso, local: new Vector3(), out: new Vector3() };
  private rebuffs = 0;
  private bares = false;
  /** The people at its chest. */
  private near: Fighter[] = [];
  /** How far each elbow is turned outward, to reach the body from the side. */
  private readonly elbows = [0, 0];

  // ---------------------------------------------------------------- guarding its wound

  /** The hand that lies on the cracked chest plate, or is on its way there. */
  guarding: 0 | 1 | null = null;
  /** What each hand does on its own body. */
  readonly arms = [new Arm(), new Arm()];
  /** Seconds until it covers the wound again. */
  private guardIn = 0;
  /** Seconds the chest still gives fully because the hand was got rid of. */
  bareFor = 0;
  /** Seconds since its own hand struck the other one. */
  private reels: number = T.guard.reel;
  /** How long it has felt somebody at the open half. */
  private felt = 0;
  private hasRoared = false;
  /** Seconds it still stands after its last wound, in the first hunt. */
  private stands = 0;
  private hasWarned = false;

  /** The hand that lies still on the chest. */
  get resting() {
    const i = this.guarding;
    return i !== null && this.arms[i].isResting ? this.hand[i] : null;
  }
  /** True while a hand covers its half of the chest plate. */
  get isGuarded() {
    return this.chest.covered !== 0;
  }
  /** The arm that draws back to wipe, or null. */
  get drawn() {
    return this.arms.find((a) => a.left !== null) ?? null;
  }
  /** Seconds until a hand begins to wipe, or null. */
  get wipeIn() {
    return this.drawn?.left ?? null;
  }
  override get wipers() {
    const i = this.arms.findIndex((a) => a.isMoving);
    return i < 0 ? NOBODY : [this.hand[i], this.fore[i], this.upper[i]];
  }

  /** The hand comes off, and stays off for `seconds`. */
  private unguard(seconds: number) {
    if (this.guarding !== null) this.arms[this.guarding].drop();
    this.guarding = null;
    this.guardIn = seconds;
    this.felt = 0;
  }
  private bare(way: "cut" | "trick", seconds: number) {
    this.bareFor = Math.max(this.bareFor, seconds);
    this.events.push({ type: "bared", way });
  }
  private wipe(side: 0 | 1, stroke: Stroke, who: Fighter | undefined) {
    this.arms[side].begin(stroke, this.slowOf(side));
    const at = stroke.box.toWorld(stroke.end, new Vector3());
    this.events.push({ type: "warn", kind: "wipe", at, who: who?.id ?? null });
  }
  /** From the side of this hand in over the chest: to the middle, or all across it. */
  private overChest(side: 0 | 1, isAcross: boolean, stays: boolean) {
    const sx = side ? 1 : -1;
    const end = new Vector3(sx * GUARD.x, GUARD.y, GUARD.z);
    const more = { from: 22, beyond: isAcross ? 12 : 0, stays };
    return strokeOf(this.torso, { axis: 2, sign: 1 }, new Vector3(-sx, 0, 0), end, more);
  }
  /**
   * Across the side of the leg somebody clings to: over the front or the back from outside, over
   * the outside from the front. Between the legs there is no room for a hand.
   */
  private overLeg(side: 0 | 1, on: NonNullable<Fighter["on"]>) {
    const { box, face } = on;
    const sx = side ? 1 : -1;
    if (face.axis === 1 || (face.axis === 0 && face.sign !== sx) || this.foot.includes(box))
      return null;
    const way = face.axis === 2 ? new Vector3(-sx, 0, 0) : new Vector3(0, 0, -1);
    const wide = face.axis === 2 ? box.half.x : box.half.z;
    const end = new Vector3()
      .setComponent(face.axis, face.sign * (box.half.getComponent(face.axis) + ARMOUR + THICK))
      .addScaledVector(way, wide + 3 - LONG);
    end.y = Math.max(-5, Math.min(5, on.local.y));
    return strokeOf(box, face, way, end, { from: 2 * wide + 8 });
  }
  /** The hand comes over its half of the wound and stays there. */
  private cover(side: 0 | 1, isAcross = false) {
    this.guarding = side;
    this.felt = 0;
    const under = this.near.find((f) => isAcross || this.halfOf(f) === side);
    this.wipe(side, this.overChest(side, isAcross, true), under);
  }
  /** Its own blow came down on a part of itself, and nobody was there any more. */
  override missed(part: Box) {
    const i = this.guarding;
    if (i === null || part !== this.hand[i]) return;
    this.unguard(T.guard.reel);
    this.reels = 0;
    this.events.push({ type: "roar" });
    this.bare("trick", T.guard.reel);
  }

  /** From the hand that was struck, straight on to the chest it has laid bare. */
  override answerAt(plate: Plate) {
    return plate.kind === "hand" && this.bareFor > 0 ? this.chest : plate;
  }

  /** The half of its chest this hunter is at, or null. */
  private halfOf(f: Fighter): 0 | 1 | null {
    const { chest } = this;
    const p = chest.box.toLocal(f.pos, v);
    if (Math.abs(p.y) > chest.box.half.y + 12 || p.z < -3 || p.z > 22) return null;
    return Math.abs(p.x) > chest.box.half.x + 8 ? null : p.x > 0 ? 1 : 0;
  }
  private get isWounded() {
    const stage = stageOf(this.chest);
    return stage === "cracked" || stage === "loose";
  }

  /**
   * Once its chest plate is cracked it keeps a hand on the wound, and wipes with the other one over
   * whoever works at the open half. Everything here follows from the state of the armour, so a hand
   * whose plate is whole again could guard again.
   */
  private guard(dt: number) {
    const G = T.guard;
    this.guardIn = Math.max(0, this.guardIn - dt);
    this.bareFor = Math.max(0, this.bareFor - dt);
    this.reels += dt;
    const side = this.guarding;
    // Down on its knees it holds itself up with both hands, until it stands again.
    if (!this.isWounded || this.low || this.lying || this.mood === "blind") {
      if (side !== null) this.unguard(0);
    } else if (side !== null && this.isSore(side)) {
      this.unguard(G.sore);
      this.bare("cut", G.sore);
      this.events.push({ type: "roar" });
    } else if (side === null) {
      // The hand of the half where nobody is, so that nobody is struck without having done anything.
      const first = this.near.some((f) => this.halfOf(f) === 0) ? 1 : 0;
      const free = ([first, 1 - first] as (0 | 1)[]).find((i) => this.isFree(i));
      if (this.guardIn <= 0 && free !== undefined) {
        if (!this.hasRoared) this.events.push({ type: "roar" });
        this.hasRoared = true;
        this.cover(free);
      }
    } else if (this.arms[side].isResting) {
      // It feels whoever works at the open half, and after a while the other hand wipes them off.
      // With only one good hand it wipes with that one, which bares the wound meanwhile.
      const other = side ? 0 : 1;
      const isAlone = this.isSore(other);
      const isThere = this.near.some(
        (f) => this.halfOf(f) === other || (isAlone && f.on?.box === this.hand[side]),
      );
      this.felt = Math.max(0, this.felt + (isThere ? dt : -dt / 2));
      const next = isAlone ? side : other;
      if (this.felt > G.patience && !this.rebuff && !this.isStriking) {
        if (isAlone || this.isFree(next)) {
          this.cover(next, isAlone);
          this.events.push({ type: "bared", way: "over" });
        }
      }
    }
    for (const i of [0, 1] as const) {
      const arm = this.arms[i];
      const wasDone = arm.isDone;
      const was = arm.isMoving;
      // The hand that lies there leaves when the other one is beside the chest.
      const next = this.guarding === null ? null : this.arms[this.guarding];
      if (arm.stroke?.stays && this.guarding !== i && next?.left === null) arm.drop();
      arm.step(dt);
      if (was && !arm.isMoving && !wasDone) {
        this.events.push({ type: "wiped", at: this.hand[i].pos.clone() });
        if (this.doing("wipe")?.side === i) this.rebuff = null;
      }
    }
    // As soon as its fingers reach over the plate.
    const on = this.arms.findIndex((a) => a.stroke?.stays && !a.isLeaving && a.along > -6);
    this.chest.covered = on < 0 || this.chest.broken ? 0 : on ? 1 : -1;
  }
  /** Is a hand striking at somebody on the ground? */
  private get isStriking() {
    return this.mood === "slam" || this.mood === "sweep";
  }
  /** Can this hand leave the ground to do something on its own body? */
  private isFree(side: 0 | 1) {
    if (this.isSore(side) || this.arms[side].stroke || this.doing("slap")?.side === side)
      return false;
    return !this.isStriking || this.attackSide !== side;
  }

  private doing(kind: Rebuff) {
    return this.rebuff?.kind === kind ? this.rebuff : null;
  }
  /** A blow of its own on its own body: with a hand, or with its head when both hands are bare. */
  private get beating() {
    return this.doing("slap") ?? this.doing("bell");
  }
  /** The place the hand comes down on. */
  get slapAt() {
    return this.spot.box.toWorld(this.spot.local, new Vector3());
  }
  /** The way out from that place. */
  get slapOut() {
    return this.spot.out.clone().applyQuaternion(this.spot.box.quat);
  }
  /** Seconds until the hand comes down, or null when none is on its way. */
  get slapIn() {
    const r = this.beating;
    if (!r || r.landed) return null;
    return Math.max(0, this.lagOf(r) * T.slap.aim + T.slap.down - r.clock);
  }
  private lagOf(r: { kind: Rebuff; side: 0 | 1 }) {
    return r.kind === "bell" ? 1 : this.slowOf(r.side);
  }
  /** The hand no longer follows: leaving now makes it miss. */
  get isSet() {
    const r = this.beating;
    return !!r && !r.landed && r.clock >= T.slap.follow * this.lagOf(r);
  }
  /** Seconds until the raised foot comes down hard, or null. */
  get stompIn() {
    if (this.doing("stomp") && !this.landed) return Math.max(0, STOMP - this.clock);
    if (this.mood !== "stomp" || this.landed) return null;
    return Math.max(0, STOMP - this.clock);
  }
  /** The leg that is raised for a stomp. */
  private get stomping() {
    return this.doing("stomp")?.side ?? (this.mood === "stomp" ? this.attackSide : null);
  }
  override strikes(part: Box) {
    if (part === this.head) return !!this.doing("bell");
    const r = this.doing("slap");
    return (
      !!r &&
      (part === this.hand[r.side] || part === this.fore[r.side] || part === this.upper[r.side])
    );
  }
  /** Its head comes from straight ahead, so the way out is to the nearer side. */
  override aside(from: Vector3, out: Vector3) {
    out.set(0, 0, 0);
    if (!this.doing("bell")) return out;
    const x = this.torso.toLocal(from, out).x;
    return out.set(x < 0 ? -1 : 1, 0, 0).applyQuaternion(this.torso.quat);
  }
  override threatens(f: Fighter) {
    if (f.on && this.drawn?.meets(f.on.box, f.on.face)) {
      // On the chest the hand only comes over one half, unless it is the last good one.
      const { stroke } = this.drawn;
      if (stroke!.box !== this.torso || stroke!.beyond) return true;
      if (this.halfOf(f) === (stroke!.end.x > 0 ? 1 : 0)) return true;
    }
    if (this.slapIn !== null)
      return this.rebuff?.rider === f || this.slapAt.distanceTo(f.pos) < T.hit.slap.radius;
    if (this.stompIn === null) return false;
    return f.on ? this.legOf(f.on.box) === this.stomping : this.doing("stomp")?.rider === f;
  }
  /** An arm without its shoulder plate moves slowly. */
  private slowOf(side: 0 | 1) {
    return this.plates[4 + side].broken ? 1.45 : 1;
  }
  /** It feels you cut. The hand comes for you, or the leg you hold on to comes down hard. */
  override answerRiders(people: Fighter[], patience: number) {
    const most = this.isFirst ? T.first.patience : T.slap.patience;
    if ((patience < most && !this.lendsHand) || this.mood !== "walk" || this.rebuff) return false;
    const rider = people.find((p) => p.state === "climb" && p.on);
    if (!rider?.on) return false;
    const part = rider.on.box;
    const leg = this.legOf(part);
    const begin = (kind: Rebuff, side: 0 | 1) => {
      this.rebuffs++;
      this.rebuff = { kind, side, clock: 0, landed: false, rider, isAside: false };
      if (kind !== "wipe")
        this.events.push({ type: "warn", kind, at: rider.pos.clone(), who: rider.id });
      return true;
    };
    // Every fourth answer its hand wipes over the place instead.
    const wipes = this.rebuffs % 4 === 3;
    if (leg !== undefined && !this.lendsHand) {
      const stroke = wipes && this.isFree(leg) ? this.overLeg(leg, rider.on) : null;
      if (stroke) {
        this.wipe(leg, stroke, rider);
        return begin("wipe", leg);
      }
      // As soon as both feet are down. In its turn the stomp is the next step, otherwise on the spot.
      if (!this.landed) return false;
      this.stepsLeft = Math.max(this.stepsLeft, 2);
      const isAside = this.stepFoot === leg;
      if (isAside) {
        this.stepFrom.copy(this.feet[leg]);
        this.stepTo.copy(this.feet[leg]);
        this.clock = 0;
        this.landed = false;
        this.reachLanded = true;
      } else this.beginStep();
      begin("stomp", leg);
      this.rebuff!.isAside = isAside;
      return true;
    }
    const isAtChest = part === this.torso && rider.on.face.axis === 2 && rider.on.face.sign > 0;
    if (this.isSore(0) && this.isSore(1)) {
      // No hand is left that could reach anybody. At its chest it still has its head.
      if (!isAtChest) return false;
      this.spot.box = this.torso;
      this.spot.local.set(0, -3, this.torso.half.z);
      this.spot.out.set(0, 0, 1);
      return begin("bell", 0);
    }
    // Once the chest plate is cracked, wiping is its answer there. `guard` decides when.
    if (isAtChest && this.isWounded) return false;
    const arm = [0, 1].find((i) => [this.upper[i], this.fore[i], this.hand[i]].includes(part));
    const near = rider.pos.x > this.body.x ? 1 : 0;
    const first = (arm === undefined ? near : 1 - arm) as 0 | 1;
    const side = [first, (1 - first) as 0 | 1].find((i) => i !== arm && this.isFree(i));
    if (side === undefined) return false;
    this.lendsHand = false;
    if (isAtChest && wipes) {
      this.wipe(side, this.overChest(side, true, false), rider);
      return begin("wipe", side);
    }
    this.mark(rider);
    return begin("slap", side);
  }
  /** With someone at its chest it throws its head up, which leaves room to fight there. */
  override feel(fighters: Fighter[]) {
    this.near = fighters.filter((f) => f.driver === "person" && f.alive && this.halfOf(f) !== null);
    this.bares = fighters.some(
      (f) =>
        f.driver === "person" &&
        f.alive &&
        f.pos.y > 8 &&
        f.pos.distanceTo(this.chest.box.pos) < T.slap.bares,
    );
  }
  private mark(f: Fighter) {
    if (!f.on) return;
    this.spot.box = f.on.box;
    this.spot.local.copy(f.on.local);
    this.spot.out.set(0, 0, 0).setComponent(f.on.face.axis, f.on.face.sign);
  }

  setMood(mood: Mood) {
    this.mood = mood;
    this.clock = 0;
    this.landed = false;
    this.rebuff = null;
    for (const arm of this.arms) if (!arm.stroke?.stays) arm.drop();
    if (mood === "kneel" || mood === "rest" || mood === "open") this.events.push({ type: "fall" });
    if (mood === "shake") this.events.push({ type: "roar" });
    if (mood === "walk") {
      this.stepsLeft = T.giant.stepsBetweenAttacks;
      this.beginStep();
    }
  }

  attack(mood: "stomp" | "slam" | "sweep", at: Vector3) {
    this.lendsHand = false;
    this.attackSide = at.x > this.body.x ? 1 : 0;
    this.aim.copy(at);
    this.stepFrom.copy(this.feet[this.attackSide]);
    if (mood !== "stomp") {
      if (this.attackSide === this.guarding) this.unguard(0);
      this.arms[this.attackSide].drop();
    }
    this.setMood(mood);
    this.events.push({ type: "warn", kind: mood, at: this.aim.clone(), who: null });
  }

  private beginStep() {
    this.stepFoot = this.stepFoot ? 0 : 1;
    this.stepFrom.copy(this.feet[this.stepFoot]);
    const other = this.feet[this.stepFoot ? 0 : 1];
    const stride = T.giant.stride * this.pace * (1 - 0.22 * this.legsBroken);
    this.stepTo.set(this.stepFoot ? T.giant.stance : -T.giant.stance, 0, other.z + stride);
    this.clock = 0;
    this.landed = this.reachLanded = false;
    // The hand on the other side reaches out, far enough to hold while the body takes two steps.
    const hand = this.stepFoot ? 0 : 1;
    this.reachFrom.copy(this.hands[hand]);
    this.planted[hand].set(
      this.body.x + (hand ? 37 : -37),
      PALM,
      this.stepTo.z - stride / 2 + T.giant.handAhead,
    );
  }

  step(dt: number) {
    this.remember();
    this.events = [];
    this.guard(dt);
    // With a hand on its chest it limps along on the other one.
    const isWalking = this.mood === "walk" && !this.rebuff;
    let pace = isWalking && this.guarding !== null ? T.guard.pace : 1;
    if (isWalking && this.isLate) pace *= T.first.late;
    if (isWalking && this.landed && this.stands > 0) {
      // Just wounded, it stays where it is as soon as both feet are down.
      this.stands -= dt;
      pace = 0;
    }
    this.clock += dt * pace;
    if (this.isLate && !this.hasWarned) {
      this.hasWarned = true;
      this.events.push({ type: "roar" }, { type: "near" });
    }
    const t = this.clock;
    const G = T.giant;
    let drop = 2;
    let pitch = LEAN;
    let roll = 0;
    let twist = 0;
    let quick = 3.2;
    let handSpeed = 3.4;
    const slow = this.slowOf(this.attackSide);
    const s = this.attackSide ? 1 : -1;

    for (const i of [0, 1] as const) this.handGoal[i].copy(this.planted[i]);
    switch (this.mood) {
      case "walk": {
        const isHard = !!this.doing("stomp");
        const k = smooth(t / (isHard ? STOMP : G.swing));
        const f = this.feet[this.stepFoot];
        f.lerpVectors(this.stepFrom, this.stepTo, k);
        const hand = this.stepFoot ? 0 : 1;
        const isAside = !!this.doing("stomp")?.isAside;
        const over = isAside ? 1 : Math.min(1, t / G.handSwing);
        const g = this.handGoal[hand].lerpVectors(this.reachFrom, this.planted[hand], smooth(over));
        g.y += Math.sin(Math.PI * over) * G.handLift;
        handSpeed = 22;
        if (over >= 1 && !this.reachLanded) {
          this.reachLanded = true;
          if (this.doing("slap")?.side !== hand && !this.arms[hand].stroke)
            this.events.push({
              type: "impact",
              kind: "knuckle",
              at: this.hand[hand].pos.clone().setY(0),
            });
        }
        const lean = this.stepFoot ? 1 : -1;
        if (isHard) {
          const up = smooth(t / 1.25) * (1 - smooth((t - 1.5) / 0.24));
          f.y = 25 * up;
          roll = -lean * 0.13 * up;
        } else {
          f.y = Math.sin(Math.PI * Math.min(1, t / G.swing)) * G.lift;
          roll = lean * 0.05 * Math.sin(Math.PI * Math.min(1, t / G.swing));
        }
        if (t >= (isHard ? STOMP : G.swing) && !this.landed) {
          f.y = 0;
          this.impact(isHard ? "stomp" : "step", f);
          if (!isAside) this.stepsLeft--;
        }
        if (this.rebuff) {
          const r = this.rebuff;
          r.clock += dt;
          const S = T.slap;
          if (r.kind === "stomp") {
            if (this.landed && t > STOMP + 0.3) this.rebuff = null;
          } else if (r.kind === "bell") {
            const late = r.clock - T.slap.aim;
            if (late > S.down && !r.landed) {
              r.landed = true;
              const at = this.slapAt;
              this.events.push({
                type: "slap",
                at,
                hand: this.head,
                out: this.slapOut,
                on: this.torso,
              });
            }
            if (late > S.down + S.back) this.rebuff = null;
          } else if (r.kind === "slap") {
            const lag = this.slowOf(r.side);
            // It follows you with the hand first. Then it has made up its mind.
            if (r.clock < S.follow * lag) this.mark(r.rider);
            else if (r.clock - dt < S.follow * lag)
              this.events.push({ type: "warn", kind: "set", at: this.slapAt, who: r.rider.id });
            const late = r.clock - S.aim * lag;
            const up = smooth(r.clock / (0.8 * lag));
            const back = smooth((late - S.down - 0.05) / S.back);
            const at = this.slapAt;
            const out = this.slapOut;
            const { half } = this.hand[r.side];
            // How far the middle of the hand is from the spot when its edge touches it.
            const edge =
              Math.abs(out.x) * half.x + Math.abs(out.y) * half.y + Math.abs(out.z) * half.z;
            const aside = r.side ? 1 : -1;
            // The middle of the hand lies in front of the wrist.
            at.z -= FINGERS;
            const k = up * (1 - back);
            const goal = this.handGoal[r.side];
            this.elbows[r.side] = k;
            if (late < 0 || back > 0) {
              // Raised beside the spot and clear of it, on a path that swings wide around the body.
              at.addScaledVector(out, edge + 4);
              at.x += aside * 20;
              at.y += 4;
              goal.lerp(at, k);
              const wide = Math.sin(Math.PI * k);
              goal.x += aside * 18 * wide;
              goal.addScaledVector(out, 18 * wide);
            } else goal.copy(at.addScaledVector(out, edge));
            twist = (r.side ? -0.1 : 0.1) * up * (1 - back);
            if (late > S.down && !r.landed) {
              r.landed = true;
              this.events.push({
                type: "slap",
                at: this.slapAt,
                hand: this.hand[r.side],
                out,
                on: this.spot.box,
              });
            }
            if (back >= 1) this.rebuff = null;
          }
        }
        if (t >= G.swing + G.settle && (this.stepsLeft > 0 || this.rebuff)) this.beginStep();
        // Nothing to attack: the world would normally choose here, so keep walking.
        if (t >= G.swing + G.settle + 0.6) {
          this.stepsLeft = 1;
          this.beginStep();
        }
        if (this.body.z >= T.field.town) this.setMood("arrived");
        break;
      }
      case "stomp": {
        const f = this.feet[this.attackSide];
        const up = smooth(t / 1.25);
        const down = smooth((t - 1.5) / 0.24);
        f.y = 25 * up * (1 - down);
        roll = -s * 0.13 * up * (1 - down);
        if (down >= 1 && !this.landed) this.impact("stomp", f);
        if (t > 3) this.setMood("walk");
        break;
      }
      case "slam": {
        const up = smooth(t / (1.35 * slow));
        const t2 = t - 1.55 * slow;
        const down = smooth(t2 / 0.3);
        const back = smooth((t2 - 3.4) / 1.3);
        const held = down * (1 - back);
        drop = 2 + 19 * held;
        pitch = LEAN - 0.16 * up * (1 - down) + (0.46 - LEAN) * held;
        twist = -s * 0.2 * held;
        quick = t2 > 0 ? 9 : 3.2;
        handSpeed = t2 > 0 && back <= 0 ? 15 : 4;
        const g = this.handGoal[this.attackSide];
        if (t2 < 0) g.lerp(this.toField(v.set(s * 40, 106, 34)), up);
        else if (back < 1) g.lerp(v.set(this.aim.x, PALM, this.aim.z - FINGERS), 1 - back);
        if (t2 > 0.34 && !this.landed) this.impact("slam", this.hand[this.attackSide].pos);
        // An arm without its shoulder plate cannot carry it back up.
        if (t2 > 1 && this.plates[4 + this.attackSide].broken) this.setMood("rest");
        else if (back >= 1) this.setMood("walk");
        break;
      }
      case "sweep": {
        const ready = smooth(t / (1.3 * slow));
        const swing = smooth((t - 1.5 * slow) / 1.25);
        const back = smooth((t - 1.5 * slow - 1.5) / 1.1);
        drop = 2 + 19 * ready * (1 - back);
        pitch = LEAN + (0.43 - LEAN) * ready * (1 - back);
        twist = s * (0.5 - swing) * ready * (1 - back);
        const a = s * (1.25 - 2.5 * swing);
        const g = this.handGoal[this.attackSide];
        g.lerp(
          this.toField(v.set(Math.sin(a) * 52, PALM + 0.5, 12 + Math.cos(a) * 50)),
          ready * (1 - back),
        );
        handSpeed = 10;
        quick = 5;
        if (back >= 1) this.setMood("walk");
        break;
      }
      case "shake": {
        const warn = t < G.shakeWarn;
        const power = warn ? 0 : Math.sin((Math.PI * (t - G.shakeWarn)) / G.shake);
        pitch = warn ? -0.12 : LEAN + Math.sin(t * 5.2) * 0.16 * power;
        roll = Math.sin(t * 3.7) * 0.16 * power;
        twist = Math.sin(t * 4.3) * 0.3 * power;
        quick = 9;
        if (t > G.shakeWarn + G.shake) this.setMood("walk");
        break;
      }
      case "kneel":
      case "rest":
      case "open": {
        const time = this.mood === "kneel" ? G.kneel : this.mood === "rest" ? G.rest : 1e9;
        const down = smooth(t / 1.1) * (1 - smooth((t - time + 1.6) / 1.6));
        // It claws at the ground while it is down. That motion also tears at a cable.
        const heave = this.mood === "open" ? 0 : Math.sin(t * 1.9) * down;
        drop = 2 + 30 * down + heave * 2.5;
        pitch = LEAN + (0.3 - LEAN) * down + heave * 0.09;
        roll = heave * 0.05;
        for (const i of [0, 1] as const)
          this.handGoal[i].lerp(this.toField(v.set(i ? 33 : -33, PALM, 48)), down);
        quick = 5;
        handSpeed = 7;
        if (t > 0.9 && !this.landed) this.impact("slam", this.hands[0]);
        if (t > time) this.setMood("walk");
        break;
      }
      case "blind": {
        pitch = -0.1 + Math.sin(t * 2.2) * 0.07;
        twist = Math.sin(t * 1.7) * 0.2;
        for (const i of [0, 1] as const)
          this.handGoal[i].copy(this.toField(v.set(i ? 16 : -16, 86, 40)));
        if (t > G.blind) this.setMood("walk");
        break;
      }
      case "arrived":
        break;
      case "asleep":
      case "dead": {
        // Flat on its chest in the shallows, legs trailing behind and arms reaching for the town.
        // A breath only sinks from there, so no gap ever opens under the chest.
        drop = this.mood === "asleep" ? 57 - Math.cos(t * 0.8) : 56;
        pitch = 0.03;
        handSpeed = 6;
        for (const i of [0, 1] as const) {
          this.handGoal[i].copy(this.toField(v.set(i ? 46 : -46, PALM, 62)));
          this.feet[i].lerp(this.toField(v.set(i ? 34 : -34, -3, -52)), 1 - Math.exp(-3 * dt));
        }
        break;
      }
    }

    if (this.reels < T.guard.reel && this.mood === "walk") {
      // Struck by its own hand it lurches back and sways until it has found its feet.
      const left = 1 - this.reels / T.guard.reel;
      pitch -= 0.3 * left;
      roll += Math.sin(this.reels * 3.1) * 0.13 * left;
      twist += Math.sin(this.reels * 2.3) * 0.12 * left;
    }
    const k = 1 - Math.exp(-quick * dt);
    this.drop += (drop - this.drop) * k;
    this.pitch += (pitch - this.pitch) * k;
    this.roll += (roll - this.roll) * k;
    this.twist += (twist - this.twist) * k;
    const lift =
      this.low || this.bareFor > 0
        ? 1.3
        : (this.bares || this.guarding !== null) && !this.lying
          ? 1
          : 0.1;
    const bell = this.doing("bell");
    if (bell) {
      // Far out, and then in against its own chest.
      const out = smooth(bell.clock / 1.1);
      const late = bell.clock - T.slap.aim;
      const hit = smooth(late / T.slap.down) * (1 - smooth((late - 0.35) / T.slap.back));
      this.lift += (1 + (BELL[0] - 1) * out - this.lift) * (1 - Math.exp(-9 * dt));
      if (hit > 0) this.lift = BELL[0] + (BELL[1] - BELL[0]) * hit;
    } else this.lift += (lift - this.lift) * k;
    const { at, loud } = this.heard;
    const side =
      loud > 0.02 && !this.lying ? Math.atan2(at.x - this.body.x, at.z - this.body.z) : 0;
    this.turn += (Math.min(TURN, Math.max(-TURN, side)) - this.turn) * (1 - Math.exp(-4 * dt));
    // A hand on the chest is in the way of the jaw: on its own side, or on both while it crosses.
    const [a, b] = this.arms;
    const room = (hold: number) => TURN + (CLEAR.turn - TURN) * hold;
    this.turn = Math.max(-room(Math.max(a.hold, b.crosses)), this.turn);
    this.turn = Math.min(room(Math.max(b.hold, a.crosses)), this.turn);
    const bodyK = this.lying ? 0 : 1 - Math.exp(-2.2 * dt);
    this.body.x += ((this.feet[0].x + this.feet[1].x) / 2 - this.body.x) * bodyK;
    this.body.z += ((this.feet[0].z + this.feet[1].z) / 2 - this.body.z) * bodyK;
    this.body.y = T.giant.hip - this.drop;
    const handK = 1 - Math.exp(-handSpeed * dt);
    if (!this.doing("slap")) for (const i of [0, 1]) this.elbows[i] *= 1 - Math.exp(-6 * dt);
    for (const i of [0, 1] as const) this.hands[i].lerp(this.handGoal[i], handK);
    this.solve();
  }

  /**
   * Where the front of a leg's bone looks. Its side always faces sideways, so that a shin laid
   * flat while kneeling turns on smoothly and never flips over.
   */
  private legFront(top: Vector3, bottom: Vector3) {
    if (this.lying) return FRONT;
    return legFront.subVectors(top, bottom).normalize().crossVectors(X, legFront);
  }

  /** Place every box from the body, the feet and the hands. */
  private solve() {
    q.setFromEuler(e.set(this.pitch, this.twist, this.roll, "YXZ"));
    const place = (box: Box, x: number, y: number, z: number, tilt = 0) => {
      box.pos.set(x, y, z).applyQuaternion(q).add(this.body);
      box.quat.copy(q);
      if (tilt) box.quat.multiply(tiltQ.setFromAxisAngle(X, tilt));
    };
    place(this.torso, 0, 14, 6);
    place(this.ridge, 0, 31, -1, 0.06);
    place(this.back, 0, 7, -50, -0.61);
    // The head hangs from the end of the neck and swings up there.
    const clear = Math.max(this.arms[0].hold, this.arms[1].hold);
    const lift = this.lift + Math.max(0, CLEAR.lift - this.lift) * clear;
    place(this.head, 0, 28 + CLEAR.up * clear, 34 + CLEAR.ahead * clear);
    this.head.quat
      .multiply(tiltQ.setFromAxisAngle(UP, this.turn))
      .multiply(tiltQ.setFromAxisAngle(X, -lift));
    this.head.pos.add(v.set(0, -12, 5).applyQuaternion(this.head.quat));
    for (const i of [0, 1] as const) {
      const sx = i ? 1 : -1;
      // Each ledge shares the torso's motion, with a fixed local gradient.
      const slope = (box: Box, x: number, y: number, z: number, roll: number) => {
        place(box, sx * x, y, z);
        box.quat.multiply(tiltQ.setFromAxisAngle(Z, sx * roll));
      };
      // The inner end meets the ridge and the outer end stays submerged through a stride.
      slope(this.flanks[i], 85.7, -31.3, -17, -this.flankAngle);
      place(this.haunches[i], sx * 34, -1, -44);
      this.haunches[i].quat.multiply(tiltQ.setFromEuler(e.set(-0.63, -sx * 0.42, 0, "YXZ")));
      slope(this.shoulders[i], 17, 26, 10, -0.26);
      slope(this.arches[2 * i], 32, -2, -8, -0.26);
      slope(this.arches[2 * i + 1], 67, -37, -13, -0.98);
      hip
        .set(sx * 13, 2, 0)
        .applyQuaternion(q)
        .add(this.body);
      const ankle = v.copy(this.feet[i]);
      ankle.y += 6;
      joint(hip, ankle, 30, 28, FRONT, knee);
      this.thigh[i].setBone(hip, knee, this.legFront(hip, knee));
      this.shin[i].setBone(knee, ankle, this.legFront(knee, ankle));
      this.foot[i].pos.copy(this.feet[i]);
      this.foot[i].pos.y += 4;
      this.foot[i].pos.z += 3;
      this.foot[i].quat.identity();

      const shoulder = hip
        .set(sx * 28, 25, 6)
        .applyQuaternion(q)
        .add(this.body);
      const wrist = ankle.copy(this.hands[i]);
      const turned = this.hand[i].quat.identity();
      const arm = this.arms[i];
      const up = smooth(arm.up);
      if (up > 0 && arm.stroke) {
        // From the ground up to its place on the body. There it moves with the part it lies on.
        arm.place(lay, held);
        lay.addScaledVector(reach.set(0, 0, 1).applyQuaternion(held), -FINGERS);
        turned.slerp(held, up);
        const wide = Math.sin(Math.PI * up);
        wrist.lerp(lay, up);
        wrist.x += sx * 14 * wide;
        wrist.z += 12 * wide;
      }
      const far = wrist.distanceTo(shoulder);
      if (far > 83)
        wrist
          .sub(shoulder)
          .multiplyScalar(83 / far)
          .add(shoulder);
      bend.copy(ELBOW_BEND);
      const wing = Math.max(this.elbows[i], up);
      if (wing > 0) bend.lerp(outward.set(sx, 0.3, 0.8), wing).normalize();
      joint(shoulder, wrist, 42, 42, bend, knee);
      this.upper[i].setBone(shoulder, knee, FRONT);
      this.fore[i].setBone(knee, wrist, FRONT);
      this.hand[i].pos
        .copy(wrist)
        .addScaledVector(reach.set(0, 0, 1).applyQuaternion(turned), FINGERS);
    }
    this.chest.pressed = Math.max(this.arms[0].press, this.arms[1].press);
    for (const p of this.plates) p.follow();
  }
}
const flat = (p: Vector3, q: Vector3) => Math.hypot(p.x - q.x, p.z - q.z);
const X = new Vector3(1, 0, 0);
const UP = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const tiltQ = new Quaternion();
