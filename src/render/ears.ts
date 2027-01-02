import { Vector3 } from "three";
import type { Fighter } from "../sim/fighter";
import { Giant } from "../sim/giant";
import { Hollow } from "../sim/hollow";
import type { Inside, InsideEvent } from "../sim/inside";
import { Keelpicker } from "../sim/keelpicker";
import { stageOf, WORN, type Worn } from "../sim/stages";
import type { World, WorldEvent } from "../sim/world";
import { load } from "../town/save";
import { Sound } from "./audio";
import { type Ground, type Mood, Recorded } from "./recorded";
import { hasMusic, hasRecordings, loadSounds, shelf } from "./recordings";

/** From this far away nothing is heard, in metres. */
const FAR = 230;
/** The fight music begins this near to the giant. It goes on when Keelpicker rolls away, up to 160 m. */
const NEAR = { in: 75, out: 190 };
/** The waterfalls on its flanks are heard from the second distance on, and in full from the first. */
const FALLS = [30, 90];
/** The light of the heart rises at this point of each beat, which the picture counts like this. */
const BEAT = { pace: 2.4, rise: 1.3 };
/** What you walk on inside each giant. */
const GROUNDS: Ground[] = ["salt", "stone", "stone"];

const at01 = (k: number) => Math.max(0, Math.min(1, k));

/** What an event needs to know to choose its sound. */
interface Place {
  world: World;
  me: Fighter;
  /** All events of this step. */
  all: readonly WorldEvent[];
  /** Its next blow on its own body comes from its head, which is a bell. */
  isHead: boolean;
  /** 1 at the ear, 0 where nothing is heard. */
  near(at: Vector3): number;
}
type Tell<E extends { type: string }, P> = {
  [K in E["type"]]: ((play: Recorded, e: Extract<E, { type: K }>, place: P) => void) | null;
};

/**
 * Every event of a hunt and its recording. `null` is an event without a sound of its own, now and
 * before. An event that is new in the rules has to be added here, or the types do not fit.
 */
const OUTSIDE: Tell<WorldEvent, Place> = {
  impact: (play, e, p) => play.impact(p.near(e.at), e.kind),
  slap: (play, e, p) => play.impact(p.near(e.at), p.isHead ? "bell" : "slap"),
  wiped: (play, e, p) => play.impact(p.near(e.at), "wipe"),
  warn: (play, e, p) => play.foretell(e.kind, p.near(e.at), e.who === p.me.id),
  roar: (play, _, p) => {
    play.roar(p.all.some((w) => w.type === "warn" && (w.kind === "roll" || w.kind === "dig")));
    if (p.world.giant.mood === "shake") play.shakes();
  },
  // It roars in the same step.
  near: null,
  knees: (play) => play.knees(),
  breath: (play, e) => play.breath(e.part),
  heard: (play, e, { world }) => {
    // The bell of the camp is the first one that rings.
    if (!world.opening?.isPrelude && e.fresh && e.loud >= 1) play.heard();
  },
  mend: (play) => play.mend(),
  stage: (play, e, p) => {
    // Coming off has its own event, `rip`. Armour that grows back has `mend`.
    const stage = WORN.indexOf(e.to as Worn);
    if (stage > 0 && !p.all.some((m) => m.type === "mend")) play.crack(stage);
  },
  rip: (play) => play.rip(),
  // The roar that comes with it, or the hand that is announced, is its sound.
  bared: null,

  // A throw that meets nothing was heard when it left the belt.
  throw: (play, e, p) => {
    if (e.who === p.me.id) play.throwing();
  },
  miss: null,
  hook: (play, e, { me }) => {
    // The event does not say whose hook it is, but where it bit.
    const own = me.hook?.box.toWorld(me.hook.local, spot);
    if (own && own.distanceTo(e.at) < 1) play.hook(e.plate);
  },
  haul: (play, e, p) => {
    if (e.who === p.me.id) play.haul(e.caught);
  },
  snap: (play, e, p) => {
    if (e.who === p.me.id) play.snap();
  },

  strike: (play, e, p) =>
    play.strike(e.hit, false, "hide", e.who === p.me.id ? 1 : p.near(e.at) ** 2 / 2),
  windup: (play, e, p) => {
    if (e.who === p.me.id) play.windup();
  },
  wound: (play, e, p) => {
    if (e.who === p.me.id) play.wound();
  },
  // The blow itself is heard where it meets something, or passes by.
  begin: null,
  blow: (play, e, p) => {
    if (e.who === p.me.id) play.blow(e.move, true, e.weight, e.feel, e.on);
  },
  whiff: (play, e, p) => {
    // In flight the wind is there already.
    if (e.who === p.me.id && e.move !== "pass") play.blow(e.move, false, 0, "fair", "stone");
  },
  seam: (play, e, p) => {
    if (e.who === p.me.id) play.seam();
  },
  evaded: (play, e, p) => {
    if (e.who === p.me.id) play.evaded();
  },
  hurt: (play, e, p) => {
    if (e.who === p.me.id) play.hurt();
  },
  // Each comes with a blow that is heard.
  fell: null,
  thrown: null,
  takeover: null,
  flow: (play, e, p) => {
    // Running has its steps. Coming down is heard with every landing, not only a fast one.
    if (e.who === p.me.id && e.part !== "run" && e.part !== "land") play.leap();
  },
  call: (play) => play.horn(),
  friend: (play, e, p) => {
    if (e.part === "rests") return;
    play.roar();
    if (e.part === "helps") play.impact(p.near(e.at), "stomp");
  },

  // The opening, and the camp that it leaves behind.
  surf: (play, e, p) => play.surf(p.near(e.at)),
  swat: (play, e, p) =>
    play.swat(e.move !== "quick", e.fell, e.who === p.me.id ? 1 : p.near(e.at) ** 2 / 2),
  wood: (play) => play.wood(),
  camp: (play) => play.camp(),
  bell: (play) => play.ring(),
  crush: (play) => play.crush(),

  // Going in is told by `inside`.
  enter: null,
  onward: (play, e, p) => {
    if (e.who === p.me.id) play.bloom();
  },
  won: (play) => play.falls(),
  // The music ends with it.
  lost: null,
};

const INSIDE: Tell<InsideEvent, readonly InsideEvent[]> = {
  strike: (play, e, all) => {
    const isHeart = all.some((c) => c.type === "cut");
    play.strike(e.hit, e.heavy && !isHeart, isHeart ? "hide" : "shell");
  },
  cut: (play) => play.cut(),
  haul: (play, e) => play.haul(e.caught),
  throw: (play) => play.throwing(),
  hook: (play, e) => play.hook(e.plate),
  miss: null,
  snap: (play) => play.snap(),
  rip: (play) => play.rip(),
  hurt: (play) => play.hurt(),
  fell: null,
  takeover: null,
  warn: (play, e) => play.warn(e.spirit.kind),
  gone: (play) => play.gone(),
  kneel: (play) => play.bloom(),
  bloom: (play) => play.bloom(),
  loose: (play) => play.loose(),
  rise: null,
  area: null,
  groan: (play) => play.groan(),
  turn: (play) => play.turn(),
  breath: (play, e) => play.lung(e.isIn),
  give: (play) => play.give(),
  land: (play) => play.land(),
  flood: (play) => play.flood(),
  out: null,
  end: (play, e) => (e.choice === "take" ? play.rip() : play.bloom()),
  lost: null,
};

const spot = new Vector3();

/** Tells the recordings what happens, step by step and picture by picture. */
export class Ears {
  private isClose = false;
  private pressed = 0;
  private isHead = false;
  private wasOpen: boolean | null = null;
  private phase = 0;
  private last: { me: Fighter; isOff: boolean; down: number } | null = null;

  constructor(private play: Recorded) {}

  /** After each step of the hunt. */
  outside(world: World, me: Fighter, eye: Vector3) {
    const near = (at: Vector3) => Math.max(0, 1 - at.distanceTo(eye) / FAR);
    for (const e of world.events)
      if (e.type === "warn" && (e.kind === "bell" || e.kind === "slap"))
        this.isHead = e.kind === "bell";
    const place: Place = { world, me, all: world.events, isHead: this.isHead, near };
    for (const e of world.events) tell(OUTSIDE, this.play, e, place);
    const { chest } = world.giant;
    if (this.pressed < 0.5 && chest.pressed >= 0.5 && stageOf(chest) === "loose")
      this.play.press(near(chest.box.pos));
    this.pressed = chest.pressed;
    this.landing(me, me.pos.y < 0.15 ? "water" : "stone");
  }
  /** After each step inside a giant. */
  inside(hall: Inside, me: Fighter, map: number) {
    for (const e of hall.events)
      if (!("who" in e) || e.who === me.id) tell(INSIDE, this.play, e, hall.events);
    this.landing(me, GROUNDS[map]);
  }
  /** The moment your feet touch the ground, in the step in which they do. */
  private landing(me: Fighter, ground: Ground) {
    const isOff = me.state !== "ground" && me.state !== "down";
    const { last } = this;
    if (last?.me === me && last.isOff && me.state === "ground") this.play.touch(last.down, ground);
    this.last = { me, isOff, down: Math.max(0, -me.vel.y) };
  }

  /** With every picture: what sounds all the time, your steps, and the music. */
  picture(
    world: World,
    hall: Inside | null,
    me: Fighter,
    eye: Vector3,
    foot: number,
    time: number,
  ) {
    const { giant } = world;
    const isRolling = !hall && giant instanceof Keelpicker && giant.rolling;
    this.play.rolls(isRolling ? Math.max(0, 1 - giant.hub.distanceTo(eye) / FAR) : 0);
    const isWet = !hall && giant instanceof Giant;
    const far = giant.torso.pos.distanceTo(eye);
    this.play.falling(isWet ? at01((FALLS[1] - far) / (FALLS[1] - FALLS[0])) : 0);
    if (foot) this.play.step(foot, hall ? GROUNDS[world.map] : me.pos.y < 0.15 ? "water" : "stone");
    const phase = (time * BEAT.pace) % (2 * Math.PI);
    if (hall?.outcome === "fighting" && this.phase < BEAT.rise && phase >= BEAT.rise)
      this.play.beat();
    this.phase = phase;
    // It opens before your eyes only when it was closed.
    if (world.portalOpen && this.wasOpen === false) this.play.bloom();
    this.wasOpen = world.portalOpen;
    this.play.mood(this.mood(world, hall, me));
  }
  private mood(world: World, hall: Inside | null, me: Fighter): Mood {
    if (hall) {
      if (hall.outcome === "lost") return "lost";
      if (hall.outcome !== "fighting") return "calm";
      if (hall instanceof Hollow) return "body";
      if (hall.area !== 2) return "inside";
      const { guardian } = hall;
      return guardian.alive && !["wait", "kneel"].includes(guardian.mood) ? "guardian" : "heart";
    }
    if (world.outcome === "won") return "fall";
    if (world.outcome === "lost") return "lost";
    if (world.portalOpen) return "portal";
    if (world.outcome !== "fighting") return "calm";
    const { x, z } = world.giant.torso.pos;
    this.isClose = Math.hypot(me.pos.x - x, me.pos.z - z) < (this.isClose ? NEAR.out : NEAR.in);
    return this.isClose ? "hunt" : "approach";
  }
}

function tell<E extends { type: string }, P>(table: Tell<E, P>, play: Recorded, e: E, place: P) {
  const say = table[e.type as E["type"]] as ((play: Recorded, e: E, place: P) => void) | null;
  say?.(play, e, place);
}

/**
 * The sounds of the page. `Sound` makes them in code. In a build with recordings it only plays until
 * they are ready, or when they cannot be had, and is silent otherwise: then `Ears` has the word.
 */
export class PageSound extends Sound {
  private play: Recorded | null = null;
  private ears: Ears | null = null;
  private isReady = false;
  private isAsked = false;
  private isStarted = false;
  /** The giant you are in. */
  private within: "alive" | "dead" | null = null;

  constructor(private map: number) {
    super();
    if (!hasRecordings(map)) return;
    this.isShared = true;
    this.play = new Recorded(map, shelf, () => this.context());
    this.ears = new Ears(this.play);
    // Recorded music is on or off.
    this.style = load("music") === "off" ? "off" : "voices";
    this.play.music(this.style !== "off");
  }

  override prepare() {
    if (this.isReady) return true;
    const isOpen = super.prepare();
    if (isOpen) this.play?.prepare();
    return isOpen;
  }
  override start() {
    this.isStarted = true;
    this.play?.start();
    if (!this.isReady) super.start();
  }
  private async fetch() {
    this.isAsked = true;
    if (await loadSounds(this.map)) {
      this.isReady = true;
      super.stop();
      this.play?.places();
      if (await hasMusic()) return;
    }
    this.giveUp();
  }
  /** A pack did not come, so everything sounds as in a build without recordings. */
  private giveUp() {
    this.play?.stop();
    this.play = this.ears = null;
    if (!this.isReady) return;
    this.isReady = false;
    if (!this.isStarted) return;
    super.start();
    if (this.within) super.inside(this.within === "alive");
  }
  override inside(isAlive = true) {
    this.within = isAlive ? "alive" : "dead";
    super.inside(isAlive);
    this.play?.inside(isAlive);
  }
  override outside() {
    this.within = null;
    super.outside();
    this.play?.outside();
  }
  override rush(speed: number) {
    super.rush(speed);
    this.play?.rush(speed);
  }
  override strain(amount: number) {
    super.strain(amount);
    this.play?.strain(amount);
  }
  /** After each step: what happened in it, outside or inside. */
  step(world: World, hall: Inside | null, me: Fighter, eye: Vector3) {
    if (hall) this.ears?.inside(hall, me, world.map);
    else this.ears?.outside(world, me, eye);
  }
  /** With every picture. The first one is the title, and only then the recordings are fetched. */
  picture(
    world: World,
    hall: Inside | null,
    me: Fighter,
    eye: Vector3,
    foot: number,
    time: number,
  ) {
    if (this.ears && !this.isAsked) void this.fetch();
    this.ears?.picture(world, hall, me, eye, foot, time);
  }
  override swap() {
    if (!this.play) {
      super.swap();
      return;
    }
    do super.swap();
    while (this.style !== "off" && this.style !== "voices");
    this.play.music(this.style !== "off");
  }
}
