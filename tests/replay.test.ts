import { expect, test } from "bun:test";
import { Vector3 } from "three";
import {
  Bare,
  BUTTONS,
  BYTES,
  COMMIT,
  faultAt,
  pack,
  packTurn,
  Recorder,
  readReplay,
  replayBare,
  type Saved,
  type Turn,
  unpack,
  unpackTurn,
} from "../src/replay";
import { createBot } from "../src/sim/bot";
import { random } from "../src/sim/boxes";
import { calmBot } from "../src/sim/calm-bot";
import { type Fighter, type Input, idle } from "../src/sim/fighter";
import { type Gear, newGear, rig } from "../src/sim/gear";
import { Hollow } from "../src/sim/hollow";
import { createHollowBot } from "../src/sim/hollow-bot";
import { createHushbillBot } from "../src/sim/hushbill-bot";
import { createInsideBot } from "../src/sim/inside-bot";
import { createKeelpickerBot } from "../src/sim/keelpicker-bot";
import { LANDS } from "../src/sim/round";
import { T } from "../src/sim/tuning";
import { CUTTERS } from "../src/sim/weapons";

const BOTS = [() => createBot(), () => createKeelpickerBot(), createHushbillBot];
const TWO_MINUTES = 120 * 60;

/** Gear with every part of the hook improved, whatever shape gear has in this version. */
function strongGear(): Gear {
  const raise = (v: unknown): unknown =>
    typeof v === "number"
      ? 2
      : Array.isArray(v)
        ? v.map(raise)
        : v && typeof v === "object"
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, raise(x)]))
          : v;
  return raise(newGear()) as Gear;
}

const who = (f: Fighter) => [f.pos.x, f.pos.y, f.pos.z, f.state, f.health];
/** Everything that has to agree after each step. */
function seen({ world, hall }: Bare) {
  const g = world.giant;
  const out: (number | string | boolean)[] = [world.outcome, world.time, world.reserves];
  out.push(g.mood, g.clock, g.body.x, g.body.y, g.body.z);
  for (const p of g.parts) out.push(p.pos.x, p.pos.y, p.pos.z, p.quat.x, p.quat.w);
  for (const p of g.plates) out.push(p.tear, p.broken);
  for (const f of world.friends) out.push(f.state, f.at.x, f.at.z);
  for (const f of world.fighters) out.push(...who(f));
  if (hall) {
    out.push(hall.outcome, hall.time, hall.area, hall.company);
    for (const f of hall.fighters) out.push(...who(f));
    for (const s of hall.spirits) out.push(s.pos.x, s.pos.y, s.pos.z, s.mood, s.health);
  }
  return out;
}

/** Plays a hunt the way the page does, and remembers every step. */
function live(map: number, seed = 1, friends: number[] = []) {
  const hunt = new Bare({
    commit: "dev",
    map,
    seed,
    size: T.company.size,
    friends,
    isFirst: false,
  });
  const { world } = hunt;
  const tape = new Recorder(world, seed);
  const bot = BOTS[map]();
  const inside = createInsideBot("spare");
  const hollow = createHollowBot(1);
  const log: ReturnType<typeof seen>[] = [];
  let falling = 0;
  let spared = false;
  const out = (fill = false) => {
    tape.out(spared, fill);
    hunt.out(spared, fill);
  };
  const equip = (gear: Gear) => {
    hunt.outside.rig = hunt.me.rig = rig(gear);
    hunt.outside.moves.cutter = hunt.me.moves.cutter = CUTTERS[gear.weapons[0].id];
    tape.equip(gear);
  };
  const step = () => {
    const { hall, me } = hunt;
    if (falling > 0) {
      falling -= T.step;
      world.step();
      if (falling <= 0) {
        hunt.enter();
        tape.into(hunt.hall!);
      }
    } else if (hall) {
      hall.send(me.id, hall instanceof Hollow ? hollow(hall, me) : inside(hall, me));
      hall.step();
      if (hall.outcome !== "fighting") {
        if (hall.outcome === "spare") spared = true;
        out(hall instanceof Hollow);
      }
    } else {
      world.send(me.id, world.outcome === "calm" ? calmBot(world, me) : bot(world, me));
      hunt.advance();
      if (world.events.some((e) => e.type === "won")) falling = T.fall.time;
      if (world.events.some((e) => e.type === "enter" && e.who === me.id)) {
        hunt.descend(spared);
        tape.into(hunt.hall!);
      }
    }
    log.push(seen(hunt));
  };
  /** Something done between two steps belongs to the step before. */
  const between = (act: () => void) => {
    act();
    if (log.length) log[log.length - 1] = seen(hunt);
  };
  const run = (steps: number, until = () => false) => {
    for (let i = 0; i < steps && !until(); i++) step();
  };
  const again = () => {
    const replay = readReplay(tape.save());
    const player = replayBare(replay);
    for (let i = 0; i < log.length; i++) {
      player.step();
      const now = seen(player.stage);
      const was = log[i];
      if (now.length !== was.length || now.some((v, k) => !Object.is(v, was[k])))
        expect({ step: i, now }).toEqual({ step: i, now: was });
    }
    expect(player.isOver).toBe(true);
    return replay;
  };
  return { hunt, world, tape, equip, out, between, run, again };
}

for (const [map, name] of LANDS.entries())
  test(`two minutes against ${name} play again exactly, step by step`, () => {
    const { hunt, world, tape, equip, between, run, again } = live(map, 3, map === 2 ? [0, 1] : []);
    const from = hunt.me.pos.clone();
    world.supply({ reserves: 4, tear: 1.2, cooldown: 5 });
    equip(newGear());
    run(TWO_MINUTES / 2);
    // A building is finished and the hook improved during the hunt.
    between(() => {
      world.supply({ reserves: 8, tear: 1.4, cooldown: 10 });
      world.supply({ reserves: 8, tear: 1.4, cooldown: 10 });
      equip(strongGear());
    });
    run(TWO_MINUTES / 2);
    expect(tape.steps).toBe(TWO_MINUTES);
    expect(hunt.outside.pos.distanceTo(from)).toBeGreaterThan(10);
    expect(world.giant.plates.some((p) => p.tear > 0)).toBe(true);
    const replay = again();
    expect(replay.friends).toEqual(map === 2 ? [0, 1] : []);
    expect(
      replay.notes
        .filter((n) => ["perks", "gear", "fault"].includes(n.kind))
        .map((n) => [n.step, n.kind]),
    ).toEqual([
      [0, "perks"],
      [0, "gear"],
      [TWO_MINUTES / 2, "perks"],
      [TWO_MINUTES / 2, "gear"],
      [TWO_MINUTES - 1200, "fault"],
    ]);
    expect(faultAt(replay)).toBe(TWO_MINUTES - 1200);
  });

test("the fall, the way inside, the body and the portal play again exactly", () => {
  const { hunt, world, run, again } = live(0, 1);
  run(900 * 60, () => !!hunt.hall);
  expect(world.outcome).toBe("won");
  run(900 * 60, () => world.outcome === "calm");
  run(300 * 60, () => hunt.hall instanceof Hollow);
  expect(hunt.hall).toBeInstanceOf(Hollow);
  run(300 * 60, () => !hunt.hall);
  run(60);
  world.portalOpen = true;
  run(300);
  const kinds = again().notes.map((n) => n.kind);
  expect(kinds.filter((k) => k !== "fault")).toEqual(["inside", "out", "hollow", "out", "portal"]);
});

test("an input takes the first 16 of 20 bytes, in the agreed order", () => {
  const input = idle();
  Object.assign(input, { x: -1, y: 0.5, hook: true, call: true });
  input.look.set(0.6, 0, -0.8);
  const view = new DataView(new ArrayBuffer(BYTES));
  pack(input, view, 0);
  expect([view.getInt8(0), view.getInt8(1), view.getUint8(2), view.getUint8(3)]).toEqual([
    -127, 64, 0b10001, 0,
  ]);
  expect(view.getFloat32(4, true)).toBe(Math.fround(0.6));
  expect(view.getFloat32(12, true)).toBe(Math.fround(-0.8));
  expect(unpack(view, 0, idle())).toEqual(input);
});

test("the turn of the camera takes the last 4 bytes", () => {
  const view = new DataView(new ArrayBuffer(BYTES));
  const out: Turn = { yaw: 0, pitch: 0 };
  expect(BYTES).toBe(20);
  packTurn(Math.PI / 2, Math.PI / 2, view, 0);
  expect([view.getInt16(16, true), view.getInt16(18, true)]).toEqual([16384, 32767]);
  packTurn(-Math.PI / 2, -3, view, 0);
  expect([view.getInt16(16, true), view.getInt16(18, true)]).toEqual([-16384, -32767]);
  // Many turns later it is the same direction.
  packTurn(40 * Math.PI + 1, 0.3, view, 0);
  unpackTurn(view, 0, out);
  expect(out.yaw).toBeCloseTo(1, 4);
  expect(out.pitch).toBeCloseTo(0.3, 4);
});

test("a replay turns the camera smoothly between two steps, the short way round", () => {
  const { tape, run, out } = live(0);
  tape.turn = { yaw: Math.PI - 0.1, pitch: 0 };
  run(1);
  tape.turn = { yaw: -Math.PI + 0.1, pitch: 0.4 };
  run(1);
  out();
  tape.turn = { yaw: 0, pitch: 0 };
  run(1);
  const player = replayBare(readReplay(tape.save()));
  const turn: Turn = { yaw: 0, pitch: 0 };
  player.step();
  player.turn(0.5, turn);
  expect(Math.abs(Math.cos(turn.yaw) + 1)).toBeLessThan(1e-6);
  expect(turn.pitch).toBeCloseTo(0.2, 4);
  // Going out is a cut.
  player.step();
  expect(player.turn(0.5, turn).pitch).toBeCloseTo(0.4, 4);
  player.step();
  expect(player.turn(0.5, turn)).toEqual({ yaw: 0, pitch: 0 });
});

test("every field of an input has its place, with room for more buttons", () => {
  expect(BUTTONS.slice(0, 5)).toEqual(["hook", "strike", "dodge", "brace", "call"]);
  expect(BUTTONS.length).toBeLessThanOrEqual(16);
  expect(Object.keys(idle()).sort()).toEqual(["x", "y", "look", ...BUTTONS].sort());
  for (const b of BUTTONS) {
    const input: Input = { ...idle(), [b]: true };
    const view = new DataView(new ArrayBuffer(BYTES));
    pack(input, view, 0);
    expect(unpack(view, 0, idle())).toEqual(input);
  }
});

test("rounding the look turns it far less than anyone can feel", () => {
  const rand = random(9);
  const view = new DataView(new ArrayBuffer(BYTES));
  const input = idle();
  const was = new Vector3();
  const cross = new Vector3();
  let most = 0;
  for (let i = 0; i < 200_000; i++) {
    const y = rand() * 2 - 1;
    const turn = rand() * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    was.set(Math.cos(turn) * r, y, Math.sin(turn) * r);
    input.look.copy(was);
    pack(input, view, 0);
    most = Math.max(
      most,
      Math.atan2(cross.crossVectors(was, input.look).length(), was.dot(input.look)),
    );
  }
  if (process.env.LOG) console.log("largest angle error", most, "rad");
  // One pixel of mouse movement turns the view by 0.0022 rad.
  expect(most).toBeLessThan(1e-7);
});

test("the file holds the hunt and nothing else", () => {
  const { world, tape, equip, run } = live(1, 5);
  world.supply({ reserves: 1, tear: 1, cooldown: 0, name: "Ren" } as never);
  equip({ ...newGear(), name: "Ren" } as Gear);
  tape.frame = { width: 1280, height: 720 };
  run(10);
  const text = tape.save();
  const file = JSON.parse(text) as Saved;
  expect(Object.keys(file)).toEqual([
    "format",
    "commit",
    "map",
    "seed",
    "size",
    "friends",
    "isFirst",
    "width",
    "height",
    "notes",
    "inputs",
  ]);
  expect(file).toMatchObject({
    format: 2,
    width: 1280,
    height: 720,
    commit: COMMIT,
    map: 1,
    seed: 5,
    friends: [],
  });
  expect(file.size).toBe(T.company.size);
  expect(atob(file.inputs).length).toBe(10 * BYTES);
  expect(file.notes.at(-1)).toEqual({
    step: 0,
    kind: "fault",
    data: { until: 10, seconds: 20 },
  });
  expect(text).not.toContain('"name"');
  expect(readReplay(text).notes[1].data).toEqual(newGear());
});

test("a file that is no saved hunt is refused", () => {
  const { tape, run } = live(0);
  run(5);
  const file = JSON.parse(tape.save()) as Saved;
  expect(() => readReplay("hello")).toThrow();
  expect(() => readReplay("{}")).toThrow();
  for (const change of [
    { format: 1 },
    { format: 3 },
    { width: -1 },
    { map: 99 },
    { size: 0 },
    { inputs: "abc" },
    { inputs: "!!!!" },
    { notes: [{ step: 9, kind: "inside", data: null }] },
    { notes: [{ step: 0, kind: "other", data: null }] },
    { notes: [{ step: 0, kind: "gear", data: {} }] },
  ])
    expect(() => readReplay(JSON.stringify({ ...file, ...change }))).toThrow();
});
