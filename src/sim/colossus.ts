import { Vector3 } from "three";
import type { Box } from "./boxes";
import type { Fighter } from "./fighter";
import type { GiantEvent, Mood, Plate } from "./giant";
import type { Stage } from "./stages";
import { T } from "./tuning";

/** Everything the rules of a hunt ask of a giant. Each map has its own, built differently. */
export abstract class Colossus {
  abstract readonly parts: Box[];
  abstract readonly plates: Plate[];
  abstract readonly torso: Box;
  abstract readonly head: Box;
  /** The plate over the wound. When it goes, the giant is open. */
  abstract readonly chest: Plate;
  /** The plates the company pulls at. A person has to finish them. */
  abstract readonly holds: Plate[];
  /** What stops people who walk on the ground. */
  abstract readonly solids: Box[];
  /** The part with the way into the body on its top. */
  abstract readonly ridge: Box;
  /** The middle of the split on its back, which is the way into the body. */
  split(out: Vector3) {
    return this.ridge.toWorld(out.set(0, this.ridge.half.y, T.body.mouth), out);
  }
  /** How far in front of its body you stand when it lies on the shore. */
  abstract readonly front: number;

  readonly body = new Vector3(0, 0, T.field.giantStart);
  mood: Mood = "walk";
  clock = 0;
  /** How often it has fallen because you broke what it stands on. */
  kneels = 0;
  lightHits = 0;
  events: GiantEvent[] = [];
  protected landed = false;
  /** The loudest noise it remembers, if it hunts by sound. It fades. */
  readonly heard = { at: new Vector3(), loud: 0, who: -1, call: false };

  abstract setMood(mood: Mood): void;
  /** A person or the company brought a plate to this state. */
  wounded(_to: Stage) {}
  abstract step(dt: number): void;
  /** True between two of its movements, when it may attack. */
  abstract get canAct(): boolean;
  /** How many of the things it stands on are broken. */
  abstract get crippled(): number;
  /** The wound plate only gives way while this is true. */
  abstract get gives(): boolean;
  /** After this many attacks it may have to rest. */
  abstract tired(attacks: number): boolean;
  /** Is this spot close enough to bother it? */
  abstract reaches(p: Vector3): boolean;
  /** Attack whoever stands at `target`, if it can. */
  abstract answer(target: Vector3, rand: () => number): void;
  /** Would a step at `at` shake someone off this part? */
  abstract jolts(part: Box, at: Vector3): boolean;
  /** A limb that sweeps over the ground right now. */
  abstract get sweeper(): Box | null;
  /** How wide that limb hits, and how hard. */
  get sweep(): { radius: number; damage: number } {
    return T.hit.sweep;
  }
  /** True while it throws off everyone, however well they hold on. */
  get spills() {
    return false;
  }
  /** Can a person run up this part? */
  abstract ramp(part: Box): boolean;
  /** What reaches down to the ground aslant: a wall for whoever stands there. Nobody runs up it. */
  readonly walls: readonly Box[] = [];
  /** Where a fighter of the company waits for a chance. */
  abstract post(f: Fighter, angle: number, calm: boolean, out: Vector3): void;

  /** Where the portal opens once it lies on the shore. `side` is 1 or -1. */
  abstract gate(side: number, out: Vector3): Vector3;

  /** Blind giants strike at what they hear instead of at who is there. */
  get listens() {
    return false;
  }

  /** The wind it makes at this spot. False when the air is still. */
  wind(_at: Vector3, _out: Vector3) {
    return false;
  }
  /** Where the wind ends, and what happens to whoever ends up there. */
  readonly gullet: { at: Vector3; radius: number; damage: number } | null = null;

  /** It feels who pulls at it. `called` while the company answers a call. */
  feel(_fighters: Fighter[], _called: boolean) {}

  /** True once its fight is built around cutting. The others follow one by one. */
  get isDirect() {
    return false;
  }

  /** Where the company sets out. */
  get start(): number {
    return T.field.playerStart;
  }

  /** Some giants strike back at whoever stands on them. True when this one does so now. */
  answerRiders(_people: Fighter[], _patience: number) {
    return false;
  }
  /** True while a blow is on its way to where this fighter is. */
  threatens(_f: Fighter) {
    return false;
  }
  /** Seconds since it began to shake off whoever is on it, or null. */
  get shaken(): number | null {
    return this.mood === "shake" ? this.clock : null;
  }
  /** True while the shaking really throws people off. */
  get heaves() {
    return (this.shaken ?? 0) > T.giant.shakeWarn;
  }
  /** True for the limb that is striking at its own body right now. Nobody clings to it or hooks it. */
  strikes(_part: Box) {
    return false;
  }

  /** The way to the side that leads clear of its head when that comes at you, or nothing. */
  aside(_from: Vector3, out: Vector3) {
    return out.set(0, 0, 0);
  }

  /** The hand and arm that wipe along its own body right now. */
  get wipers(): readonly Box[] {
    return [];
  }
  /** Where the answer to a missed blow goes, for somebody who was cutting this plate. */
  answerAt(plate: Plate) {
    return plate;
  }
  /** Its own blow came down on this part of it, and hit nobody. */
  missed(_part: Box) {}

  get low() {
    return this.mood === "kneel" || this.mood === "rest" || this.mood === "open";
  }
  /** Progress from its start to the town, 0 to 1. */
  get progress() {
    return (this.body.z - T.field.giantStart) / (T.field.town - T.field.giantStart);
  }
  get lying() {
    return this.mood === "dead" || this.mood === "asleep";
  }

  /** It lies down where it stood. Without its heart it never moves again; spared, it breathes. */
  lieDown(mood: "dead" | "asleep") {
    this.setMood(mood);
    for (let i = 0; i < 8 / T.step; i++) this.step(T.step);
    this.events = [];
  }

  protected impact(kind: "step" | "stomp" | "slam" | "stab", at: Vector3) {
    this.landed = true;
    this.events.push({ type: "impact", kind, at: at.clone().setY(0) });
  }
  protected toField(p: Vector3) {
    p.x += this.body.x;
    p.z += this.body.z;
    return p;
  }
  protected remember() {
    for (const p of this.parts) p.remember();
    for (const p of this.plates) {
      p.box.remember();
      p.wasPressed = p.pressed;
    }
  }
}
