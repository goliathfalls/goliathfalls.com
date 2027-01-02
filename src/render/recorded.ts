import { CAMP } from "../sim/camp";
import type { GiantEvent, Warning } from "../sim/giant";
import type { Kind } from "../sim/inside";
import type { Feel } from "../sim/stages";
import { T } from "../sim/tuning";
import type { Move } from "../sim/weapons";
import type { SoundName } from "./names";
import { type Piece, Samples, type Shelf } from "./samples";

/** What the music follows. */
export type Mood =
  | "approach"
  | "hunt"
  | "fall"
  | "inside"
  | "guardian"
  | "heart"
  | "body"
  | "calm"
  | "portal"
  | "lost";
/** What came down on the ground, or on the giant's own body. */
export type Landing = Extract<GiantEvent, { type: "impact" }>["kind"] | "slap" | "bell" | "wipe";
export type Ground = "water" | "stone" | "salt";

const MUSIC = 0.55;
/** As far as a step is heard, in metres, and how fast its sound travels. */
const FAR = 230;
const SPEED = 343;
/** The game tells all the time that a giant hears you. The bell rings when it begins to, after this. */
const QUIET = 6;
/** Your own steps are always there, so they stay far below the blows. */
const STEP = 0.32;
/** The same in water, which splashes. */
const WADE = 0.18;
/** Water that falls somewhere in the halls inside a giant. */
const BED = 0.35;
/** How slowly the air around you changes when you go in or out. */
const AIR = 1;
/** How much of each sound the walls in there give back. */
const ROOM = 0.22;
/** Cuts follow each other fast, so each is a little higher or lower than the last. */
const CUT = 0.12;
/** Who falls into the water faster than this, in metres a second, makes more than a step. */
const SPLASH = 18;
/** A browser's compressor makes everything this much louder by itself. Measured: 3 dB. */
const BOOST = 1.413;

const PIECES: Record<Mood, Piece | null> = {
  approach: "approach",
  hunt: "fight",
  fall: null,
  inside: "inside",
  guardian: "fight",
  heart: "heart",
  body: "inside",
  calm: "town",
  portal: "town",
  lost: null,
};
const MOVES: Record<Exclude<Move, "quick" | "heavy">, SoundName> = {
  arrive: "arrive",
  pass: "pass-cut",
  dive: "dive-land",
  rise: "rise-cut",
  counter: "counter",
  wrench: "wrench",
};
/** So far do music and surf step back while a warning sounds. It has to be heard with closed eyes. */
const DUCK = 0.4;
/** The sound of each announced blow, and how long the rest steps back for it. */
const WARNINGS: Record<Warning, [sound: SoundName, seconds: number] | null> = {
  stomp: ["stomp-warn", 1.5],
  slam: ["hand-warn", 1.4],
  sweep: ["hand-warn", 1.4],
  slap: ["hand-warn", 1.4],
  wipe: ["hand-warn", 1.4],
  bell: ["hand-warn", 1.4],
  roll: ["roll-warn", 2.2],
  dig: ["dig-warn", 1.3],
  set: null,
};
/** Guards often raise their arms together. Within this many seconds one of them speaks for all. */
const GUARDS = 1.2;
const NAMES = ["breakpalm", "keelpicker", "hushbill"] as const;

/** The recorded sounds. The levels between them are in the recordings; here is only distance. */
export class Recorded {
  private samples: Samples | null = null;
  private ctx: BaseAudioContext | null = null;
  private was: Mood | null = null;
  private isIndoors = false;
  private isAlive = false;
  private lastHeard = -QUIET - 1;
  private volume = MUSIC;
  private gulps = 0;
  private lastGuard = -GUARDS;

  /** Built ahead and kept apart until `start`, so that nothing is asked of it before. */
  private waiting: { ctx: AudioContext; samples: Samples } | null = null;
  private last: AudioNode | null = null;

  constructor(
    private map: number,
    private shelf: Shelf,
    /** Gives the context that others play through too. `stop` leaves that one open. */
    private shared?: () => AudioContext,
  ) {}

  /** Builds everything before the first click. Nothing is heard. */
  prepare() {
    if (this.ctx || this.waiting || !this.shared) return;
    const ctx = this.shared();
    try {
      this.waiting = { ctx, samples: this.build(ctx) };
    } catch {
      // `start` tries again.
      this.last?.disconnect();
      this.last = null;
    }
  }

  /** Call it from a click: a browser allows sound only then. */
  start() {
    const ahead = this.waiting;
    this.waiting = null;
    if (ahead && ahead.ctx.state !== "closed") {
      this.ctx = ahead.ctx;
      this.samples = ahead.samples;
      this.samples.loud(this.volume);
      this.places();
    } else if (!this.ctx) this.open(this.shared ? this.shared() : new AudioContext());
    if (this.ctx instanceof AudioContext) void this.ctx.resume();
  }
  open(ctx: BaseAudioContext) {
    this.ctx = ctx;
    this.samples = this.build(ctx);
    this.samples.loud(this.volume);
    this.places();
  }
  private build(ctx: BaseAudioContext) {
    const out = ctx.createGain();
    out.gain.value = 0.8;
    // Catches the moments when much happens at once. A single sound passes as it is.
    const top = ctx.createDynamicsCompressor();
    top.threshold.value = -8;
    top.knee.value = 6;
    top.ratio.value = 8;
    top.attack.value = 0.002;
    top.release.value = 0.18;
    const back = ctx.createGain();
    back.gain.value = 1 / BOOST;
    out.connect(top).connect(back).connect(ctx.destination);
    this.last = back;
    return new Samples(ctx, out, this.shelf);
  }
  /** For good. Whoever calls it has other sounds. */
  stop() {
    if (this.shared) {
      this.samples?.end();
      this.last?.disconnect();
    } else if (this.ctx instanceof AudioContext) void this.ctx.close();
    this.ctx = this.samples = this.waiting = this.last = null;
  }
  /** The music on or off. */
  music(isOn: boolean) {
    this.volume = isOn ? MUSIC : 0;
    this.samples?.loud(this.volume);
  }

  mood(now: Mood) {
    const s = this.samples;
    if (!s) return;
    // A piece whose pack is still on its way is asked for again with the next picture.
    const piece = PIECES[now];
    if (piece) s.music(piece);
    if (now === this.was) return;
    this.was = now;
    if (piece) return;
    s.silence();
    if (now === "fall" || now === "lost") s.accent(now);
  }

  impact(near: number, what: Landing) {
    const s = this.samples;
    if (!s || near <= 0) return;
    const metres = (1 - near) * FAR;
    const loud = near ** 1.3;
    if (what === "step") {
      // Only a step may come late. A blow that can hit you must be heard when it lands.
      const late = metres / SPEED;
      const close = Math.max(0, Math.min(1, (90 - metres) / 60));
      s.play("step-near", { gain: loud * Math.sqrt(close), late, dull: metres / FAR / 2 });
      s.play("step-far", { gain: Math.sqrt(near * (1 - close)), late });
      return;
    }
    if (what === "wipe") {
      // Its hand went over bronze, and did not fall on it.
      s.play("hand-land", { gain: 0.6 * loud });
      s.play("plate-loose", { gain: 0.5 * loud });
      return;
    }
    const kind = what === "stab" ? "hushbill-stab" : what === "stomp" ? null : "hand-land";
    // Each pack has the blows of one giant.
    if (!kind || !s.has(kind) || !s.play(kind, { gain: loud }))
      s.play("step-near", { gain: 1.15 * loud });
    if (what === "bell") s.play("bell-heard", { gain: loud, bend: 0 });
  }
  roar(isWarning = false) {
    // Together they would blur, and the warning matters more.
    if (isWarning) return;
    this.samples?.play(`roar-${NAMES[this.map]}`, { bend: 0.03 });
  }
  rolls(near: number) {
    this.samples?.loop("roll-loop", near ** 1.3, 0.12);
  }
  /** It shakes itself, and all its armour with it. Whoever clings to it has this long to let go. */
  shakes() {
    this.samples?.warn("shudder", 1.2, DUCK);
  }
  /** Its hand closes a plate that hung loose. */
  press(near: number) {
    this.samples?.play("plate-loose", { gain: 0.9 * near ** 1.3 });
  }
  /** Call it with every picture: how near its waterfalls are. */
  falling(near: number) {
    this.samples?.loop("falls-loop", this.isIndoors ? BED : near, 0.3);
  }
  knees() {
    this.samples?.play(`knees-${NAMES[this.map]}`, { bend: 0.02 });
  }
  breath(part: "whistle" | "gulp" | "hush") {
    const s = this.samples;
    if (!s) return;
    const { whistle, gulp, hush } = T.hushbill;
    if (part === "whistle") {
      this.gulps = 0;
      s.warn("hushbill-whistle", whistle, DUCK);
      // It fills up: each gulp is higher than the one before.
    } else if (part === "gulp") s.warn("hushbill-gulp", gulp, 0.7, 1, 0.88 + 0.12 * this.gulps++);
    else s.warn("hushbill-hush", hush, 0.06);
  }
  heard() {
    const now = this.ctx?.currentTime ?? 0;
    const isNews = now - this.lastHeard > QUIET;
    this.lastHeard = now;
    if (isNews) this.samples?.warn("bell-heard", 0.8, 0.7);
  }
  foretell(kind: Warning, near: number, isMine: boolean) {
    const warning = WARNINGS[kind];
    // What is meant for you is always heard in full.
    const gain = isMine ? 1 : near ** 1.3;
    if (warning && gain >= 0.05) this.samples?.warn(warning[0], warning[1], DUCK, gain);
  }
  mend() {
    this.samples?.play("mend");
  }
  falls() {
    this.samples?.play("tear-off");
    this.samples?.play("collapse", { late: 0.5 });
  }

  /**
   * Its first hand comes down in the sea, which opens the hunt. It is heard however far off the lens
   * is, and the hand only as much as its own impact does not say it already.
   */
  surf(near: number) {
    this.samples?.play("hand-land", { gain: Math.max(0, 0.8 - near ** 1.3) });
    this.samples?.play("fall-water", { gain: 0.8, pitch: 0.8 });
  }
  /** One of the small ones is hit. Their shells are those of the guards inside. */
  swat(heavy: boolean, fell: boolean, gain: number) {
    this.strike(true, heavy, "shell", gain);
    if (fell) this.samples?.play("gone", { gain });
  }
  /** A log comes along. */
  wood() {
    this.samples?.play("build", { gain: 0.6, pitch: 1.4, bend: CUT });
  }
  /** The camp puts itself together, log by log. */
  camp() {
    for (const [n, pitch] of [1, 0.9, 1.1].entries())
      this.samples?.play("build", { late: n * CAMP.time * 0.32, pitch });
  }
  /** A foot or a hand comes down on a part of it. */
  crush() {
    this.samples?.play("gone", { gain: 1.2, pitch: 0.65 });
  }
  /** The small bell of the camp, higher than the one that a giant has for a head. */
  ring() {
    this.samples?.warn("bell-heard", 1.5, 0.7, 1.2, 1.4);
  }

  throwing() {
    this.samples?.play("hook-throw");
  }
  hook(plate: boolean) {
    this.samples?.play(plate ? "bite-bronze" : "bite-stone");
  }
  haul(caught: boolean) {
    this.samples?.play("winch-haul", { gain: caught ? 1.2 : 0.7 });
  }
  strain(amount: number) {
    this.samples?.loop("rope-load-loop", amount, 0.05);
  }
  snap() {
    this.samples?.play("rope-snap");
  }

  /** `on`: the guards inside are shell and coral, everything else that is no armour is hide. */
  strike(hit: boolean, heavy: boolean, on: "shell" | "hide", gain = 1) {
    const kind = hit ? (`${heavy ? "heavy" : "quick"}-${on}` as const) : "whiff";
    this.samples?.play(kind, { gain, bend: CUT });
  }
  windup() {
    this.samples?.play("windup");
  }
  wound() {
    // Not the ring of a seam, which means something else.
    this.samples?.play("bite-bronze", { gain: 0.3, bend: 0, pitch: 0.7 });
  }
  blow(move: Move, hit: boolean, weight: number, feel: Feel, on: "armour" | "stone") {
    const s = this.samples;
    if (!s) return;
    if (!hit) {
      s.play("whiff", { gain: 0.8 + 0.5 * weight });
      return;
    }
    if (feel === "dull") {
      s.play("dull-clink");
      return;
    }
    const gain = feel === "deep" ? 1.1 : 0.85;
    const ground = on === "armour" ? "bronze" : "hide";
    if (move === "quick" || move === "heavy") s.play(`${move}-${ground}`, { gain, bend: CUT });
    else s.play(MOVES[move], { gain });
  }
  seam() {
    this.samples?.play("seam");
  }
  evaded() {
    this.samples?.play("evaded");
  }
  crack(stage: number) {
    this.samples?.play(stage > 1 ? "plate-loose" : "plate-crack");
  }
  rip() {
    this.samples?.play("tear-off", { isDry: true });
    if (!this.isIndoors) this.samples?.accent("torn");
  }
  hurt() {
    this.samples?.play("hurt");
  }
  horn() {
    this.samples?.play("horn", { bend: 0 });
  }
  leap() {
    this.samples?.play("leap");
  }
  rush(speed: number) {
    const air = Math.max(0, Math.min(1, (speed - 15) / 45));
    this.samples?.loop("flight-wind-loop", 1.4 * air * air, 0.09);
  }
  step(hard: number, ground: Ground) {
    const gain = (ground === "water" ? WADE : STEP) * hard * (0.75 + Math.random() * 0.5);
    this.samples?.play(`foot-${ground}`, { gain, bend: 0.12, isSoft: true });
  }
  /** You come down, this fast in metres a second. */
  touch(speed: number, ground: Ground) {
    this.step(Math.max(0.6, Math.min(1.6, speed / 12)), ground);
    if (ground === "water" && speed > SPLASH)
      this.samples?.play("fall-water", { gain: Math.min(0.7, speed / 50) });
  }

  inside(isAlive: boolean) {
    this.isIndoors = true;
    this.isAlive = isAlive;
    this.samples?.play("bloom");
    this.places();
  }
  outside() {
    this.isIndoors = false;
    this.places();
  }
  /** The air around you: the sea, or the body and what fills it. */
  places() {
    const s = this.samples;
    if (!s) return;
    const indoors = this.isIndoors ? 1 : 0;
    s.room(ROOM * indoors);
    s.loop("sea-storm-loop", 1 - 0.92 * indoors, AIR);
    s.loop("inside-giant-loop", indoors, AIR);
    s.loop("salt-hall-loop", indoors, AIR);
    s.loop("street-water-loop", indoors, AIR);
  }
  /** One beat of its heart. The picture says when. */
  beat() {
    if (this.isIndoors && this.isAlive) this.samples?.play("heart-loop", { gain: 0.8, bend: 0 });
  }
  warn(kind: Kind) {
    if (kind === "guardian") {
      this.samples?.warn("guardian-warn", 1, 0.5);
      return;
    }
    const now = this.ctx?.currentTime ?? 0;
    if (now - this.lastGuard < GUARDS) return;
    this.lastGuard = now;
    this.samples?.warn("guard-warn", 0.6, 0.7, 0.9, 0.9 + Math.random() * 0.25);
  }
  gone() {
    this.samples?.play("gone", { pitch: 0.85 });
  }
  /** Ore breaks off and comes along. */
  loose() {
    this.samples?.play("gone", { gain: 0.7 });
    this.samples?.play("give", { gain: 0.9 });
  }
  /** Something opens. Lower than it was recorded, where it rang like thin glass. */
  bloom() {
    this.samples?.play("bloom", { pitch: 0.7 });
  }
  flood() {
    this.samples?.play("flood");
  }
  groan() {
    const s = this.samples;
    if (this.map === 1) s?.warn("street-groan", 2, 0.6);
    else if (this.map === 2) s?.warn("lung-fold", 1.6, 0.6, 1.3);
    else s?.play("roar-breakpalm", { gain: 0.6 });
  }
  turn() {
    this.samples?.play("street-turn", { isDry: true });
  }
  lung(isIn: boolean) {
    this.samples?.play(isIn ? "lung-in" : "lung-out");
  }
  give() {
    this.samples?.warn("tile-give", 0.5, 0.75);
  }
  land() {
    this.samples?.play("step-near", { gain: 0.7 });
  }
  /** A cut into its heart. */
  cut() {
    this.samples?.play("heavy-hide", { isDry: true });
    this.samples?.play("winch-haul", { isDry: true });
    this.samples?.play(`roar-${NAMES[this.map]}`, { bend: 0.03, isDry: true });
  }
}
