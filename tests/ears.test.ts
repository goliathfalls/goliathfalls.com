import { beforeEach, expect, test } from "bun:test";
import { Vector3 } from "three";
import { Ears } from "../src/render/ears";
import { SOUNDS } from "../src/render/names";
import { Recorded } from "../src/render/recorded";
import { hasRecordings, loadSounds } from "../src/render/recordings";
import { type Samples, Shelf } from "../src/render/samples";
import { createBot } from "../src/sim/bot";
import type { Fighter } from "../src/sim/fighter";
import type { Plate } from "../src/sim/giant";
import { Giant } from "../src/sim/giant";
import { Inside, type InsideEvent } from "../src/sim/inside";
import { World, type WorldEvent } from "../src/sim/world";

/** The recordings of Breakpalm's hunt by name. The files themselves are not needed to test this. */
const KINDS = [...SOUNDS.core, ...SOUNDS.breakpalm, ...SOUNDS.town, ...SOUNDS.music];

const NOW = 100;
/** What was started in this test: the recording, and how long after it was asked for. */
let started: { name: string; late: number; pitch: number; gain: number; ways: number }[] = [];
const names = () => started.map((s) => s.name);

const param = () => ({
  value: 0,
  setTargetAtTime() {},
  setValueAtTime() {},
  cancelScheduledValues() {},
  linearRampToValueAtTime() {},
});
/** Stands in for the browser's sound. It only writes down what is started. */
const node = () => ({
  gain: param(),
  frequency: param(),
  pan: param(),
  playbackRate: param(),
  threshold: param(),
  knee: param(),
  ratio: param(),
  attack: param(),
  release: param(),
  /** What it is connected to. */
  to: [] as unknown[],
  buffer: null as unknown as { name: string },
  connect(to: unknown) {
    this.to.push(to);
    return to;
  },
  start(at: number) {
    const [first] = this.to as { gain: { value: number }; to: unknown[] }[];
    started.push({
      name: this.buffer.name,
      late: at - NOW,
      pitch: this.playbackRate.value,
      gain: first.gain.value,
      ways: first.to.length,
    });
  },
  stop() {},
});
const context = () =>
  ({
    currentTime: NOW,
    destination: node(),
    createGain: node,
    createBufferSource: node,
    createBiquadFilter: node,
    createStereoPanner: node,
    createDynamicsCompressor: node,
    createConvolver: node,
    sampleRate: 100,
    createBuffer: (_: number, length: number) => ({
      getChannelData: () => new Float32Array(length),
    }),
  }) as unknown as BaseAudioContext;
// Names a class that the sound code asks for. Nothing here is one.
Object.assign(globalThis, { AudioContext: class {} });

function listen(kinds: readonly string[] = KINDS) {
  const shelf = new Shelf();
  for (const name of kinds) shelf.add(name, { name, duration: 3 } as unknown as AudioBuffer);
  const play = new Recorded(0, shelf);
  play.open(context());
  started = [];
  return new Ears(play);
}

const playOf = (ears: Ears) => (ears as unknown as { play: Recorded }).play;

let world: World;
let me: Fighter;
beforeEach(() => {
  world = new World(1, 0);
  me = world.join()!;
  world.events.length = 0;
});
const here = () => me.pos.clone();
/** What is heard of these events when they happen in one step. */
function hear(...events: WorldEvent[]) {
  const ears = listen();
  world.events = events;
  ears.outside(world, me, here());
  return names();
}
function hearInside(...events: InsideEvent[]) {
  const ears = listen();
  const hall = new Inside(1, 1, 3, "salt");
  const own = hall.fighters[0];
  hall.events = events;
  playOf(ears).inside(true);
  started = [];
  ears.inside(hall, own, 0);
  return names();
}

const blow = (over: object = {}): WorldEvent => ({
  type: "blow",
  who: me.id,
  move: "quick",
  at: here(),
  on: "armour",
  weight: 0.3,
  feel: "deep",
  speed: 0,
  seam: false,
  ...over,
});

test("music and sea step back when it shakes itself", () => {
  const ears = listen();
  const held: number[][] = [];
  const { samples } = playOf(ears) as unknown as { samples: Samples };
  samples.hold = (...how) => void held.push(how);
  world.giant.mood = "shake";
  world.events = [{ type: "roar" }];
  ears.outside(world, me, here());
  expect(names()).toEqual(["roar-breakpalm", "shudder"]);
  expect(held).toEqual([[0.4, 1.2]]);
});

test("the opening has its recordings", () => {
  const at = here();
  const swat = { type: "swat", who: me.id, move: "quick", at, weight: 0.3, fell: false } as const;
  expect(hear({ type: "surf", at })).toEqual(["fall-water"]);
  // It comes down far out at sea, and opens the hunt all the same.
  const far = at.clone().setZ(at.z - 400);
  const knuckle = { type: "impact", kind: "knuckle", at: far, size: 1 } as const;
  expect(hear(knuckle, { type: "surf", at: far })).toEqual(["hand-land", "fall-water"]);
  expect(hear(swat)).toEqual(["quick-shell"]);
  expect(hear({ ...swat, move: "heavy", fell: true })).toEqual(["heavy-shell", "gone"]);
  expect(hear({ type: "wood", at })).toEqual(["build"]);
  expect(hear({ type: "camp" })).toEqual(["build", "build", "build"]);
  expect(started.map((s) => s.late > 2)).toEqual([false, false, false]);
  expect(hear({ type: "crush", what: "mast" })).toEqual(["gone"]);
  expect(hear({ type: "bell" })).toEqual(["bell-heard"]);
});

test("nothing else rings before the bell of the camp", () => {
  const heard = { type: "heard", at: here(), loud: 1, fresh: true } as const;
  expect(hear(heard)).toEqual(["bell-heard"]);
  world.playOpening();
  expect(hear(heard)).toEqual([]);
});

test("the new moves of Breakpalm have their recordings", () => {
  const at = here();
  expect(hear({ type: "warn", kind: "wipe", at, who: me.id })).toEqual(["hand-warn"]);
  expect(hear({ type: "wiped", at })).toEqual(["hand-land", "plate-loose"]);
  expect(hear({ type: "slap", at })).toEqual(["hand-land"]);
  expect(hear({ type: "warn", kind: "bell", at, who: me.id })).toEqual(["hand-warn"]);
  expect(hear({ type: "warn", kind: "bell", at, who: me.id }, { type: "slap", at })).toEqual([
    "hand-warn",
    "hand-land",
    "bell-heard",
  ]);
});

test("a plate that the hand presses shut is heard once, when it closes", () => {
  const ears = listen();
  const { chest } = world.giant;
  chest.tear = chest.toughness * 0.9;
  const steps = [0, 0.3, 0.6, 1, 1, 0.2, 0];
  const heard = steps.map((pressed) => {
    chest.pressed = pressed;
    ears.outside(world, me, chest.box.pos.clone());
    return names().filter((n) => n === "plate-loose").length;
  });
  expect(heard).toEqual([0, 0, 1, 1, 1, 1, 1]);
});

test("a blow sounds like what it meets", () => {
  expect(hear(blow())).toEqual(["quick-bronze"]);
  expect(hear(blow({ move: "heavy" }))).toEqual(["heavy-bronze"]);
  expect(hear(blow({ on: "stone" }))).toEqual(["quick-hide"]);
  expect(hear(blow({ feel: "dull" }))).toEqual(["dull-clink"]);
  expect(hear(blow({ move: "dive" }))).toEqual(["dive-land"]);
  expect(hear({ type: "whiff", who: me.id, move: "quick", at: here() })).toEqual(["whiff"]);
});

test("being hit, a torn plate and the hook are heard as such", () => {
  const plate = world.giant.plates[0];
  expect(hear({ type: "hurt", who: me.id, damage: 5 })).toEqual(["hurt"]);
  expect(hear({ type: "rip", plate, at: here() })).toEqual(["tear-off", "music-torn"]);
  expect(hear({ type: "throw", who: me.id }, { type: "miss" })).toEqual(["hook-throw"]);
});

test("what others do with their hook and weapon is not heard as your own", () => {
  const who = me.id + 1;
  const at = here();
  expect(
    hear(
      blow({ who }),
      { type: "throw", who },
      { type: "hook", at, plate: true },
      { type: "haul", who, at, caught: true },
      { type: "hurt", who, damage: 5 },
    ),
  ).toEqual([]);
});

test("the heart sounds like flesh, and the guards before it like shell", () => {
  const at = here();
  const strike: InsideEvent = { type: "strike", who: 0, at, hit: true, heavy: false };
  const who = new Inside(1, 1, 3, "salt").fighters[0].id;
  expect(hearInside({ type: "cut", left: 2 }, { ...strike, who })).toEqual([
    "heavy-hide",
    "winch-haul",
    "roar-breakpalm",
    "quick-hide",
  ]);
  expect(hearInside({ type: "end", choice: "take" })).toEqual(["tear-off"]);
  expect(hearInside({ ...strike, who })).toEqual(["quick-shell"]);
  expect(hearInside({ ...strike, who, heavy: true })).toEqual(["heavy-shell"]);
});

test("the heart is heard at the moment its light rises, once in each beat", () => {
  const ears = listen();
  const hall = new Inside(1, 1, 3, "salt");
  const beat = (2 * Math.PI) / 2.4;
  const beats: number[] = [];
  const shelfOf = () => names().filter((n) => n === "heart-loop").length;
  // Going in is what makes the heart audible.
  const play = playOf(ears);
  play.inside(true);
  for (let i = 0; i < 60 * 3 * beat; i++) {
    const was = shelfOf();
    ears.picture(world, hall, hall.fighters[0], new Vector3(), 0, i / 60);
    if (shelfOf() > was) beats.push(i / 60);
  }
  expect(beats.length).toBe(3);
  for (const [n, t] of beats.entries())
    expect(Math.abs(t - n * beat - 1.3 / 2.4)).toBeLessThan(0.05);
});

test("coming down is heard in the step in which the feet touch the ground", () => {
  const ears = listen();
  me.state = "air";
  me.vel.set(0, -25, 0);
  ears.outside(world, me, here());
  expect(names()).toEqual([]);
  me.state = "ground";
  me.pos.y = 0;
  ears.outside(world, me, here());
  expect(names()).toEqual(["foot-water", "fall-water"]);
  ears.outside(world, me, here());
  expect(names().length).toBe(2);
});

/** Everything that can hit you or that you hit. Only steps far away and what follows a blow come late. */
const PROMPT: ReadonlySet<WorldEvent["type"]> = new Set([
  "blow",
  "hurt",
  "hook",
  "rip",
  "wiped",
  "slap",
]);

test("in a whole hunt each contact is heard at once, and listening changes nothing", () => {
  const ears = listen();
  const quiet = new World(1, 0);
  const other = quiet.join()!;
  const [bot, twin] = [createBot(), createBot()];
  const counts: Record<string, number> = {};
  for (let i = 0; i < 60 * 240 && world.outcome === "fighting"; i++) {
    world.send(me.id, bot(world, me));
    quiet.send(other.id, twin(quiet, other));
    world.step();
    quiet.step();
    started = [];
    const own = world.events.filter((e) => PROMPT.has(e.type) && !("who" in e && e.who !== me.id));
    ears.outside(world, me, me.pos.clone());
    const prompt = started.filter((s) => s.late <= 0.05).length;
    const isMine = (e: WorldEvent) => e.type !== "hook" || !!me.hook;
    const heard = own.filter(isMine);
    expect(prompt).toBeGreaterThanOrEqual(heard.length);
    for (const e of heard) counts[e.type] = (counts[e.type] ?? 0) + 1;
  }
  // This player is never hit. Being hit has its own test.
  for (const type of PROMPT)
    if (type !== "hurt") expect([type, counts[type] ?? 0]).not.toEqual([type, 0]);
  expect(me.pos.toArray()).toEqual(other.pos.toArray());
  expect(world.giant.plates.map((p: Plate) => p.tear)).toEqual(
    quiet.giant.plates.map((p: Plate) => p.tear),
  );
});

test("steps in water stay far below steps on stone", () => {
  const play = playOf(listen());
  for (let i = 0; i < 50; i++) play.step(1, "water");
  const wet = started.splice(0).map((s) => s.gain);
  for (let i = 0; i < 50; i++) play.step(1, "stone");
  expect(Math.max(...wet)).toBeLessThan(0.23);
  expect(Math.max(...wet)).toBeLessThan(Math.max(...started.map((s) => s.gain)) * 0.65);
  expect(new Set(wet).size).toBeGreaterThan(20);
});

test("each gulp of one breath is higher than the last, and a new breath begins low again", () => {
  const play = playOf(listen([...KINDS, "hushbill-whistle", "hushbill-gulp"]));
  for (const part of ["whistle", "gulp", "gulp", "gulp", "whistle", "gulp"] as const)
    play.breath(part);
  const [, a, b, c, , again] = started.map((s) => s.pitch);
  expect(a).toBeLessThan(b);
  expect(b).toBeLessThan(c);
  expect(again).toBe(a);
});

test("the walls inside give back a cut, but not a torn plate", () => {
  const play = playOf(listen());
  play.strike(true, false, "shell");
  play.rip();
  const ways = Object.fromEntries(started.map((s) => [s.name, s.ways]));
  expect(ways).toMatchObject({ "quick-shell": 2, "tear-off": 1 });
});

test("guards that raise their arms together are heard once, and the guardian always", () => {
  const play = playOf(listen());
  for (const kind of ["dancer", "singer", "guardian", "dancer", "guardian"] as const)
    play.warn(kind);
  expect(names()).toEqual(["guard-warn", "guardian-warn", "guardian-warn"]);
});

test("without a recording nothing breaks", () => {
  const ears = listen([]);
  world.events = [blow(), { type: "wiped", at: here() }, { type: "won" }];
  ears.outside(world, me, here());
  ears.picture(world, null, me, here(), 1, 0);
  expect(names()).toEqual([]);
});

test("the switch is off unless a build turns it on, and a loading screen still gets its end", async () => {
  expect(hasRecordings(0)).toBe(false);
  const shares: number[] = [];
  expect(await loadSounds(0, (share) => shares.push(share))).toBe(false);
  expect(shares.at(-1)).toBe(1);
  expect(world.giant).toBeInstanceOf(Giant);
});
