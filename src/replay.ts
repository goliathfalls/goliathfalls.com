/**
 * Keeps the inputs of a whole hunt, so that the same hunt can be played again from its seed.
 * K saves them as a file. `?replay` opens such a file. Nothing leaves the computer by itself.
 *
 * The file is JSON, format 2: { format, commit, map, seed, size, friends, width, height, notes,
 * inputs }, and `isFirst` for the first hunt of a village. `width` and `height` are the size of the picture in CSS pixels when the key was pressed.
 * `inputs` is base64 of 20 bytes for every step of the rules, all little-endian:
 *   0  x, int8, divided by 127
 *   1  y, int8, divided by 127
 *   2  buttons, uint16 little-endian. Bit 0 is the first true-or-false field of `Input`:
 *      hook, strike, dodge, brace, call. Bits 5 to 15 are free for later ones.
 *   4  look x, y, z, three float32. The aim the rules get, seen from the hunter's eye.
 *   16 yaw of the camera, int16. Radians = value / 65536 * 2π, so the full turn wraps around.
 *   18 pitch of the camera, int16. Radians = value / 32767 * π/2, up is positive.
 * The camera looks along (sin(yaw) cos(pitch), sin(pitch), cos(yaw) cos(pitch)). The rules never
 * read yaw and pitch. They are what the player held when the step ran, or where the camera looked
 * in the picture that showed the step when the computer played.
 * Every step sends its input to the one hunter a person drives, also while the giant falls.
 *
 * A note happened after `step` steps were taken, before the next one. Notes keep their order.
 *   perks   { reserves, tear, cooldown }  goes to `world.supply`
 *   gear    the `Gear` of the hunter      `rig(gear)` and the weapon `CUTTERS[gear.weapons[0].id]`
 *                                         for the hunter outside and inside
 *   opening null                          `world.playOpening()`, before the first step
 *   skip    null                          `world.skipOpening()`
 *   camp    null                          `world.startAtCamp()`, before the first step
 *   portal  true or false                 `world.portalOpen`
 *   inside  null                          `new Inside(seed, 1, company, WAYS[map])`, where company
 *                                         is who stands outside plus the reserves, at least 1
 *   hollow  { spared }                    `new Hollow(seed + 977 * visit, 1, 1, spared, bodyGood(map))`, visits
 *                                         count from 1
 *   out     { spared, fill }              `world.stepOut` when calm, else `world.rest(spared)`,
 *                                         then `world.fillPortal()` when `fill`
 *   fault   { until, seconds }            the fault lies between `step` and `until`
 * The new hunter inside takes the rig of the one outside. When the world says "won", the giant's
 * mood becomes "dead".
 */
import { Vector3 } from "three";
import { type Fighter, type Input, idle } from "./sim/fighter";
import { type Gear, isGear, newGear, rig } from "./sim/gear";
import { Hollow } from "./sim/hollow";
import { Inside, WAYS } from "./sim/inside";
import { bodyGood, LANDS } from "./sim/round";
import { NO_PERKS, type Perks } from "./sim/town";
import { T } from "./sim/tuning";
import { CUTTERS } from "./sim/weapons";
import { World } from "./sim/world";

/** A plain letter far from W A S D. By its place on the keyboard, whatever is printed on it. */
export const KEY = "KeyK";
const KEY_NAME = KEY.slice(3);
export const BYTES = 20;
/** Steps in one block of memory, about a minute. */
const BLOCK = 4096;
/** The fault lies in this many seconds before the key. */
export const BEFORE = 20;
const SPAN = Math.round(BEFORE / T.step);

type Button = { [K in keyof Input]: Input[K] extends boolean ? K : never }[keyof Input];
const BLANK = idle();
/** In the order of the fields of `Input`. The first is bit 0. */
export const BUTTONS = (Object.keys(BLANK) as (keyof Input)[]).filter(
  (k): k is Button => typeof BLANK[k] === "boolean",
);

/** The commit this game was built from. The version reads like "2027-01-02 a42c944". */
const built: unknown = import.meta.env?.VITE_GAME_VERSION;
export const COMMIT = (typeof built === "string" && /\b[0-9a-f]{7,40}$/.exec(built)?.[0]) || "dev";

export interface Note {
  step: number;
  kind: string;
  data: unknown;
}
export interface Start {
  commit: string;
  map: number;
  seed: number;
  size: number;
  friends: number[];
  /** The first hunt of a village, with its milder rules. Files from before these have none. */
  isFirst: boolean;
}
/** Where the camera looks, in radians. */
export interface Turn {
  yaw: number;
  pitch: number;
}
/** The size of the picture. */
export interface Frame {
  width: number;
  height: number;
}
/** A saved hunt as it stands in the file. */
export interface Saved extends Start, Frame {
  format: 2;
  notes: Note[];
  inputs: string;
}
/** A saved hunt, read. */
export interface Replay extends Start, Frame {
  notes: Note[];
  inputs: DataView;
  steps: number;
}

const axis = (v: number) => Math.round(Math.min(1, Math.max(-1, v)) * 127) || 0;

/** Writes one input, and rounds it to what was written, so that the rules see the same. */
export function pack(input: Input, to: DataView, at: number) {
  const x = axis(input.x);
  const y = axis(input.y);
  to.setInt8(at, x);
  to.setInt8(at + 1, y);
  input.x = x / 127;
  input.y = y / 127;
  let bits = 0;
  for (let i = 0; i < BUTTONS.length; i++) {
    const on = !!input[BUTTONS[i]];
    input[BUTTONS[i]] = on;
    if (on) bits |= 1 << i;
  }
  to.setUint16(at + 2, bits, true);
  const { look } = input;
  look.x = Math.fround(look.x);
  look.y = Math.fround(look.y);
  look.z = Math.fround(look.z);
  to.setFloat32(at + 4, look.x, true);
  to.setFloat32(at + 8, look.y, true);
  to.setFloat32(at + 12, look.z, true);
  return input;
}

export function unpack(from: DataView, at: number, out: Input) {
  out.x = from.getInt8(at) / 127;
  out.y = from.getInt8(at + 1) / 127;
  const bits = from.getUint16(at + 2, true);
  for (let i = 0; i < BUTTONS.length; i++) out[BUTTONS[i]] = (bits & (1 << i)) !== 0;
  out.look.set(
    from.getFloat32(at + 4, true),
    from.getFloat32(at + 8, true),
    from.getFloat32(at + 12, true),
  );
  return out;
}

const TURN = (Math.PI * 2) / 65536;
const TILT = Math.PI / 2 / 32767;

/** Writes where the camera looks. It follows the 16 bytes of the input. */
export function packTurn(yaw: number, pitch: number, to: DataView, at: number) {
  // Shifted into 16 bits and back, any number of turns wraps around.
  to.setInt16(at + 16, (Math.round(yaw / TURN) << 16) >> 16, true);
  const tilt = Math.round(pitch / TILT) || 0;
  to.setInt16(at + 18, Math.min(32767, Math.max(-32767, tilt)), true);
}
export function unpackTurn(from: DataView, at: number, out: Turn) {
  out.yaw = from.getInt16(at + 16, true) * TURN;
  out.pitch = from.getInt16(at + 18, true) * TILT;
  return out;
}

function toText(bytes: Uint8Array) {
  let text = "";
  // A multiple of three, so that the pieces join without padding.
  for (let i = 0; i < bytes.length; i += 3 * 8192)
    text += btoa(String.fromCharCode(...bytes.subarray(i, i + 3 * 8192)));
  return text;
}
function toBytes(text: string) {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** Only the fields that `like` has, so that nothing else in a saved town gets into the file. */
function only(value: unknown, like: unknown): unknown {
  if (typeof like !== "object" || like === null || typeof value !== "object" || value === null)
    return value;
  const from = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(like)) out[k] = only(from[k], v);
  return out;
}
function cleanGear(gear: Gear): Gear {
  const like = newGear();
  const weapons = gear.weapons.map((w) => (w ? only(w, like.weapons[0]) : null));
  return { ...(only(gear, { ...like, weapons: null }) as Gear), weapons } as Gear;
}
const cleanPerks = (perks: Perks) => only(perks, NO_PERKS) as Perks;

type Rules = World | Inside;

/** Keeps every step of a hunt from its first one. */
export class Recorder {
  steps = 0;
  readonly notes: Note[] = [];
  private readonly start: Start;
  private readonly blocks: DataView[] = [];
  private block!: DataView;
  private at = BLOCK * BYTES;
  private readonly still = idle();
  private sent: Input | null = null;
  private perks = "";
  private gear = "";
  private portal = false;
  /** Where the camera looks. It is read in the moment each step runs. */
  turn: Readonly<Turn> = { yaw: Math.PI, pitch: 0 };
  frame: Frame = { width: 0, height: 0 };

  constructor(
    private readonly world: World,
    seed: number,
    commit = COMMIT,
  ) {
    this.start = {
      commit,
      map: world.map,
      seed,
      size: world.fighters.length,
      friends: world.friends.map((f) => f.map),
      isFirst: world.isFirst,
    };
    this.grow();
    const supply = world.supply.bind(world);
    world.supply = (perks) => {
      const kept = cleanPerks(perks);
      const text = JSON.stringify(kept);
      if (text !== this.perks) this.note("perks", kept);
      this.perks = text;
      supply(perks);
    };
    const openUp = world.playOpening.bind(world);
    world.playOpening = () => {
      const had = world.opening;
      openUp();
      if (world.opening !== had) this.note("opening");
    };
    for (const [kind, name] of [
      ["skip", "skipOpening"],
      ["camp", "startAtCamp"],
    ] as const) {
      const run = world[name].bind(world);
      world[name] = () => {
        this.note(kind);
        run();
      };
    }
    this.watch(world);
  }

  private grow() {
    this.block = new DataView(new ArrayBuffer(BLOCK * BYTES));
    this.blocks.push(this.block);
    this.at = 0;
  }

  /** Stands between whoever drives and the rules, so that no step goes by unseen. */
  private watch(rules: Rules) {
    const send = rules.send.bind(rules);
    const step = rules.step.bind(rules);
    rules.send = (id, input) => {
      this.sent = this.keep(input);
      send(id, input);
    };
    rules.step = () => {
      if (this.world.portalOpen !== this.portal) {
        this.portal = this.world.portalOpen;
        this.note("portal", this.portal);
      }
      // While the giant falls nobody steers.
      if (!this.sent) send(rules.fighters[0].id, this.keep(this.still));
      this.sent = null;
      step();
    };
  }

  /** Rounds an input and keeps it for the next step. */
  keep(input: Input) {
    if (this.at === BLOCK * BYTES) this.grow();
    pack(input, this.block, this.at);
    packTurn(this.turn.yaw, this.turn.pitch, this.block, this.at);
    this.at += BYTES;
    this.steps++;
    return input;
  }

  /** Gives the steps from `first` on another turn of the camera. */
  turnFrom(first: number, { yaw, pitch }: Turn) {
    for (let i = first; i < this.steps; i++)
      packTurn(yaw, pitch, this.blocks[Math.floor(i / BLOCK)], (i % BLOCK) * BYTES);
  }

  note(kind: string, data: unknown = null) {
    this.notes.push({ step: this.steps, kind, data });
  }
  equip(gear: Gear) {
    const kept = cleanGear(gear);
    const text = JSON.stringify(kept);
    if (text !== this.gear) this.note("gear", kept);
    this.gear = text;
  }
  into(place: Inside) {
    if (place instanceof Hollow) this.note("hollow", { spared: place.living });
    else this.note("inside");
    this.watch(place);
  }
  out(spared: boolean, fill: boolean) {
    this.note("out", { spared, fill });
  }

  /** The text of the file, with the fault marked in the last seconds. */
  save() {
    const bytes = new Uint8Array(this.steps * BYTES);
    for (const [i, b] of this.blocks.entries()) {
      const from = i * BLOCK * BYTES;
      bytes.set(new Uint8Array(b.buffer, 0, Math.min(b.byteLength, bytes.length - from)), from);
    }
    const step = Math.max(0, this.steps - SPAN);
    const fault: Note = { step, kind: "fault", data: { until: this.steps, seconds: BEFORE } };
    const notes = [...this.notes];
    const after = notes.findIndex((n) => n.step > step);
    notes.splice(after < 0 ? notes.length : after, 0, fault);
    const { commit, map, seed, size, friends, isFirst } = this.start;
    const saved: Saved = {
      format: 2,
      commit,
      map,
      seed,
      size,
      friends,
      isFirst,
      width: this.frame.width,
      height: this.frame.height,
      notes,
      inputs: toText(bytes),
    };
    return JSON.stringify(saved);
  }
}

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const fields = (v: unknown) => (typeof v === "object" && v !== null ? v : {}) as Fields;
interface Fields {
  [key: string]: unknown;
}
const CHECKS: Record<string, (data: unknown) => boolean> = {
  perks: (d) => Object.keys(NO_PERKS).every((k) => isNumber(fields(d)[k])),
  gear: (d) => isGear(d as Gear),
  opening: () => true,
  skip: () => true,
  camp: () => true,
  portal: (d) => typeof d === "boolean",
  inside: () => true,
  hollow: (d) => typeof fields(d).spared === "boolean",
  out: (d) => typeof fields(d).spared === "boolean" && typeof fields(d).fill === "boolean",
  fault: (d) => isCount(fields(d).until),
};

/** Reads a saved hunt. Throws an error in plain words when the text is none. */
export function readReplay(text: string): Replay {
  let file: Fields;
  try {
    file = fields(JSON.parse(text));
  } catch {
    throw new Error("This is not a saved hunt.");
  }
  const { format, commit, map, seed, size, friends, width, height, notes, inputs } = file;
  const { isFirst = false } = file;
  if (format === undefined) throw new Error("This is not a saved hunt.");
  if (format !== 2) throw new Error("This hunt was saved in another format.");
  const broken = new Error("This saved hunt is damaged, or comes from another version.");
  if (
    typeof commit !== "string" ||
    !isCount(map) ||
    map >= LANDS.length ||
    !isNumber(seed) ||
    !isCount(size) ||
    size < 1 ||
    size > 1000 ||
    !Array.isArray(friends) ||
    !friends.every(isCount) ||
    typeof isFirst !== "boolean" ||
    !isCount(width) ||
    !isCount(height) ||
    !Array.isArray(notes) ||
    typeof inputs !== "string"
  )
    throw broken;
  let bytes: Uint8Array;
  try {
    bytes = toBytes(inputs);
  } catch {
    throw broken;
  }
  if (bytes.length % BYTES) throw broken;
  const steps = bytes.length / BYTES;
  let last = 0;
  for (const n of notes) {
    const { step, kind, data } = fields(n);
    if (!isCount(step) || step < last || step > steps || typeof kind !== "string") throw broken;
    if (!Object.hasOwn(CHECKS, kind) || !CHECKS[kind](data)) throw broken;
    last = step;
  }
  return {
    commit,
    map,
    seed,
    size,
    friends: friends as number[],
    isFirst,
    width,
    height,
    notes: notes as Note[],
    inputs: new DataView(bytes.buffer),
    steps,
  };
}

/** Where the last seconds begin. */
export const faultAt = (r: Replay) =>
  r.notes.find((n) => n.kind === "fault")?.step ?? Math.max(0, r.steps - SPAN);

/** Whatever carries out the notes of a replay: the page, or the rules alone. */
export interface Stage {
  readonly world: World;
  readonly outside: Fighter;
  readonly me: Fighter;
  readonly hall: Inside | null;
  enter(): void;
  descend(spared: boolean): void;
  out(spared: boolean, fill: boolean): void;
  /** One step of the rules, with what follows from it. */
  advance(): void;
}

/** The rules alone, moved the way the page moves them. */
export class Bare implements Stage {
  readonly world: World;
  readonly outside: Fighter;
  me: Fighter;
  hall: Inside | null = null;
  private visits = 0;

  constructor(private readonly start: Start) {
    this.world = new World(start.seed, start.map, start.size, start.isFirst);
    this.world.invite(start.friends);
    this.me = this.outside = this.world.join()!;
  }
  private into(place: Inside) {
    this.hall = place;
    this.me = place.fighters[0];
    this.me.rig = this.outside.rig;
  }
  enter() {
    const { world } = this;
    const standing = world.fighters.filter((f) => f.alive).length;
    const company = Math.max(1, standing + world.reserves);
    this.into(new Inside(this.start.seed, 1, company, WAYS[world.map]));
  }
  descend(spared: boolean) {
    this.into(
      new Hollow(this.start.seed + 977 * ++this.visits, 1, 1, spared, bodyGood(this.world.map)),
    );
  }
  out(spared: boolean, fill: boolean) {
    this.hall = null;
    this.me = this.outside;
    if (this.world.outcome === "calm") this.world.stepOut(this.outside);
    else this.world.rest(spared);
    if (fill) this.world.fillPortal();
  }
  advance() {
    if (this.hall) {
      this.hall.step();
      return;
    }
    this.world.step();
    if (this.world.events.some((e) => e.type === "won")) this.world.giant.setMood("dead");
  }
}

/** Plays a saved hunt on a stage. */
export class Player<S extends Stage = Stage> {
  at = 0;
  private next = 0;
  private readonly input = idle();
  /** The hunter went in or out after the last step. */
  private moves = false;
  private readonly ahead: Turn = { yaw: 0, pitch: 0 };
  private readonly heard = new WeakSet<Rules>();

  constructor(
    readonly replay: Replay,
    readonly stage: S,
  ) {
    this.follow();
  }
  get isOver() {
    return this.at >= this.replay.steps;
  }

  /** The recorded input takes the place of whatever the stage sends. */
  private listen() {
    const { me, hall } = this.stage;
    const rules = hall ?? this.stage.world;
    if (this.heard.has(rules)) return;
    this.heard.add(rules);
    const send = rules.send.bind(rules);
    const step = rules.step.bind(rules);
    const { id } = me;
    rules.send = () => {};
    rules.step = () => {
      send(id, this.input);
      step();
    };
  }

  /**
   * Where the camera looked in the last step. `share` goes on from there toward the next step,
   * from 0 to 1, unless the hunter changes place in between.
   */
  turn(share: number, out: Turn) {
    const { inputs, steps } = this.replay;
    if (!steps) return out;
    const now = Math.max(0, this.at - 1);
    unpackTurn(inputs, now * BYTES, out);
    if (now + 1 >= steps || share <= 0 || this.moves) return out;
    const { yaw, pitch } = unpackTurn(inputs, (now + 1) * BYTES, this.ahead);
    const k = Math.min(1, share);
    const by = yaw - out.yaw;
    out.yaw += Math.atan2(Math.sin(by), Math.cos(by)) * k;
    out.pitch += (pitch - out.pitch) * k;
    return out;
  }

  step() {
    if (this.isOver) return;
    this.moves = false;
    this.listen();
    unpack(this.replay.inputs, this.at * BYTES, this.input);
    this.stage.advance();
    this.at++;
    this.follow();
  }

  private follow() {
    const { notes } = this.replay;
    while (this.next < notes.length && notes[this.next].step <= this.at)
      this.apply(notes[this.next++]);
  }

  private apply({ kind, data }: Note) {
    const { stage } = this;
    const d = fields(data);
    if (kind === "inside" || kind === "hollow" || kind === "out") this.moves = true;
    switch (kind) {
      case "perks":
        stage.world.supply(cleanPerks(data as Perks));
        break;
      case "gear": {
        const gear = data as Gear;
        stage.outside.rig = stage.me.rig = rig(gear);
        stage.outside.moves.cutter = stage.me.moves.cutter = CUTTERS[gear.weapons[0].id];
        break;
      }
      case "opening":
        stage.world.playOpening();
        break;
      case "skip":
        stage.world.skipOpening();
        break;
      case "camp":
        stage.world.startAtCamp();
        break;
      case "portal":
        stage.world.portalOpen = data === true;
        break;
      // The page may have gone in by itself, after the same step.
      case "inside":
        if (!stage.hall) stage.enter();
        break;
      case "hollow":
        if (!stage.hall) stage.descend(d.spared === true);
        break;
      case "out":
        stage.out(d.spared === true, d.fill === true);
        break;
    }
  }
}

/** A saved hunt played again without a picture. */
export const replayBare = (replay: Replay) => new Player(replay, new Bare(replay));

// ---------------------------------------------------------------- the page

const KEPT = "goliath-falls-replay";
const CARRIED = `${KEPT}:`;

/** Carries the chosen file over to the next page, which builds its hunt before anything is drawn. */
function carry(text: string) {
  try {
    sessionStorage.setItem(KEPT, text);
    return true;
  } catch {}
  // A very long hunt, or a browser that gives this page no storage. The name of the tab has room,
  // unless it already carries a town.
  if (window.name) return false;
  window.name = CARRIED + text;
  return true;
}
function carried() {
  let text: string | null = null;
  try {
    text = sessionStorage.getItem(KEPT);
    sessionStorage.removeItem(KEPT);
  } catch {}
  if (window.name.startsWith(CARRIED)) {
    text = window.name.slice(CARRIED.length);
    window.name = "";
  }
  return text;
}

/** The controls of the page, as far as the camera goes. */
interface Eyes extends Turn {
  look(out: Vector3): Vector3;
}

const $ = (id: string) => document.getElementById(id)!;

/** The recorder, or the replay, of the hunt on this page. */
export class Tape {
  readonly replay: Replay | null;
  private readonly text: string;
  private recorder: Recorder | null = null;
  private player: Player | null = null;
  private world!: World;
  private hall: Inside | null = null;
  private controls: Eyes = { yaw: Math.PI, pitch: 0, look: (out) => out };
  private readonly seen: Turn = { yaw: Math.PI, pitch: 0 };
  private shown: Vector3 = new Vector3(0, 0, -1);
  /** The first step the computer played since the last picture. */
  private unseen = -1;
  private line: HTMLElement | null = null;
  private hide = 0;

  constructor(readonly isReplay: boolean) {
    const text = isReplay ? carried() : null;
    this.text = text ?? "";
    let replay: Replay | null = null;
    try {
      if (text) replay = readReplay(text);
    } catch {}
    this.replay = replay;
  }

  /** Call it once the friends are invited and the hunter has joined. */
  begin(world: World, seed: number) {
    this.world = world;
    if (this.replay) {
      // Before the picture is built, which looks at them once.
      world.friends.length = 0;
      world.invite(this.replay.friends);
    }
    if (this.isReplay) return;
    const recorder = new Recorder(world, seed);
    this.recorder = recorder;
    window.addEventListener("keydown", (e) => {
      if (e.code !== KEY || e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      if (!recorder.steps) {
        this.say("Nothing to save yet. Start the hunt first.");
        return;
      }
      recorder.frame = { width: Math.round(innerWidth), height: Math.round(innerHeight) };
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([recorder.save()], { type: "application/json" }));
      link.download = `goliath-falls-${LANDS[world.map]?.toLowerCase() ?? "hunt"}-${seed}-${Math.round(recorder.steps * T.step)}s.json`;
      document.body.append(link);
      link.click();
      link.remove();
      // Safari reads the file a moment after the click.
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      this.say("Saved. Send us this file.");
    });
  }
  equip(gear: Gear) {
    this.recorder?.equip(gear);
  }
  into(place: Inside) {
    this.hall = place;
    this.recorder?.into(place);
  }
  out(spared: boolean, fill: boolean) {
    this.hall = null;
    this.recorder?.out(spared, fill);
  }

  /** One step of the page. A replay stands still once it is over. */
  advance(advance: (computer: boolean) => void, computer: boolean) {
    const r = this.recorder;
    if (r) {
      if (computer && this.unseen < 0) {
        this.unseen = r.steps;
        this.see();
      }
      r.turn = computer ? this.seen : this.controls;
      advance(computer);
    } else if (this.player && !this.player.isOver) {
      this.player.step();
      if (this.player.isOver) this.finish();
    }
  }

  private see() {
    const { x, y, z } = this.shown;
    this.seen.yaw = Math.atan2(x, z);
    this.seen.pitch = Math.atan2(y, Math.hypot(x, z));
  }

  /**
   * Once a picture, after its steps. A replay turns the controls to where the camera looked, mixed
   * between two steps, so that the camera and the crosshair follow. `share` is the way to the next step.
   */
  frame(share: number) {
    if (this.player) {
      this.player.turn(share, this.controls);
      this.controls.look(this.shown);
    } else if (this.recorder && this.unseen >= 0) {
      this.see();
      this.recorder.turnFrom(this.unseen, this.seen);
      this.unseen = -1;
    }
  }

  private say(text: string, seconds = 5) {
    if (!this.line) {
      this.line = document.createElement("p");
      this.line.id = "saved";
      this.line.setAttribute("role", "status");
      this.line.style.cssText =
        "position:fixed;left:0;right:0;bottom:18px;width:fit-content;max-width:60%;margin:0 auto;padding:.45em 1em;border-radius:4px;background:#0b141cd9;color:#eef0e8;font-size:17px;text-align:center;pointer-events:none;z-index:10";
      document.body.append(this.line);
    }
    this.line.textContent = text;
    this.line.hidden = false;
    clearTimeout(this.hide);
    if (seconds)
      this.hide = window.setTimeout(() => {
        this.line!.hidden = true;
      }, seconds * 1000);
  }

  /** Takes the controls of the page. A replay runs to its last seconds as fast as it can. */
  start(
    controls: Eyes,
    /** The direction the page gives its camera. */
    shown: Vector3,
    advance: (computer: boolean) => void,
    enter: () => void,
    descend: () => void,
    goOut: () => void,
    /** Sets what the page remembers between two parts of the hunt. */
    prepare: (spared: boolean, fill: boolean) => void,
  ) {
    this.controls = controls;
    this.shown = shown;
    if (!this.isReplay) return;
    const { replay, world } = this;
    if (!replay) {
      this.choose("Watch a saved hunt", `Choose the file that was saved with ${KEY_NAME}.`);
      return;
    }
    const tape = this;
    const outside = world.fighters[0];
    const player = new Player(replay, {
      world,
      outside,
      get me() {
        return tape.hall?.fighters[0] ?? outside;
      },
      get hall() {
        return tape.hall;
      },
      enter,
      descend(spared) {
        prepare(spared, false);
        descend();
      },
      out(spared, fill) {
        prepare(spared, fill);
        goOut();
      },
      advance: () => advance(true),
    });
    this.player = player;
    const until = faultAt(replay);
    while (player.at < until) player.step();
    if (replay.commit !== COMMIT)
      this.say(`Saved with version ${replay.commit}. This is ${COMMIT}, so it may differ.`, 10);
    if (player.isOver) this.finish();
  }

  /** The last picture stays in view, because the fault is likely in it. */
  private finish() {
    const r = this.replay!;
    const other = r.commit === COMMIT ? "" : ` Saved with version ${r.commit}, this is ${COMMIT}.`;
    this.say(`The replay ends here, where ${KEY_NAME} was pressed.${other} `, 0);
    const line = this.line!;
    Object.assign(line.style, {
      pointerEvents: "auto",
      bottom: "auto",
      top: "70px",
      display: "flex",
      flexWrap: "wrap",
      alignItems: "center",
      justifyContent: "center",
      gap: "10px",
    });
    const again = document.createElement("button");
    again.type = "button";
    again.textContent = "Watch again";
    again.onclick = () => this.open(this.text);
    line.append(again, this.chooser());
  }

  private open(text: string) {
    if (carry(text)) location.reload();
    else this.say("This browser has no room to open a file this large.", 0);
  }

  private choose(title: string, lead: string) {
    $("title").textContent = title;
    $("lead").textContent = lead;
    $("lead").hidden = false;
    for (const id of ["hud", "spoils", "play"]) $(id).hidden = true;
    document.querySelector("#menu .actions")!.replaceChildren(this.chooser());
    $("menu").hidden = false;
  }

  private chooser() {
    const chooser = document.createElement("input");
    chooser.type = "file";
    chooser.accept = ".json,application/json";
    chooser.setAttribute("aria-label", "Saved hunt");
    chooser.onchange = async () => {
      const file = chooser.files?.[0];
      if (!file) return;
      const text = await file.text();
      try {
        readReplay(text);
      } catch (error) {
        const why = (error as Error).message;
        if (this.replay) this.say(why, 0);
        else $("lead").textContent = why;
        chooser.value = "";
        return;
      }
      this.open(text);
    };
    return chooser;
  }
}

/** Call it before the hunt is built. */
export const openTape = (query: URLSearchParams) => new Tape(query.has("replay"));
