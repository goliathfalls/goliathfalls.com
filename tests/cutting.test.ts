import { expect, test } from "bun:test";
import { Vector3 } from "three";
import { fightGuide, type Lessons } from "../src/guide";
import type { Box, Face } from "../src/sim/boxes";
import { type Input, idle } from "../src/sim/fighter";
import type { Giant, Plate } from "../src/sim/giant";
import { stageOf } from "../src/sim/stages";
import { T } from "../src/sim/tuning";
import { CUTTERS, MOVES, type Move } from "../src/sim/weapons";
import { eye, World, type WorldEvent } from "../src/sim/world";
import { forThumbs } from "../src/words";
import { alone, good, hunt, oneButton, SEEDS } from "./players";

const W = CUTTERS.knives;
const [CRACKS, LOOSENS] = T.stages;

/** One hunter and Breakpalm. `calm` keeps it from answering by itself. */
function fight(calm = true) {
  const world = new World(1, 0, 1);
  const me = world.join()!;
  const g = world.giant as Giant;
  if (calm) Object.assign(world, { decide: () => {} });
  const events: WorldEvent[] = [];
  const look = new Vector3(0, 0, -1);
  const play = (seconds: number, input: Partial<Input> = {}) => {
    for (let i = 0; i < Math.max(1, Math.round(seconds * 60)); i++) {
      world.send(me.id, { ...idle(), look: look.clone(), ...input });
      world.step();
      events.push(...world.events);
    }
  };
  const until = (done: () => boolean, input: Partial<Input> = {}, most = 12) => {
    for (let i = 0; i < most * 60 && !done(); i++) play(T.step, input);
    expect(done()).toBe(true);
  };
  const tap = () => {
    play(0.05, { strike: true });
    play(T.step);
  };
  const leap = (input: Partial<Input> = {}) => play(T.step, { dodge: true, ...input });
  const face = (p: Vector3) => look.copy(p).sub(eye(me, new Vector3())).normalize();
  const cling = (box: Box, local: Vector3, on: Face = { axis: 2, sign: 1 }) => {
    local.setComponent(on.axis, on.sign * box.half.getComponent(on.axis));
    me.on = { box, face: on, local };
    me.state = "climb";
    box.toWorld(local, me.pos);
    play(0.1);
  };
  const on = (i: number, share = 0) => {
    const plate = g.plates[i];
    plate.tear = plate.toughness * share;
    const side = plate.side ? 1 : -1;
    if (plate.kind === "hand") cling(plate.part, new Vector3(0, 0, 4), { axis: 1, sign: 1 });
    else if (plate.kind === "shoulder")
      cling(plate.part, new Vector3(0, 12, 3), { axis: 0, sign: side });
    else cling(plate.part, new Vector3(plate.kind === "chest" ? 4 : side * 3, -5, 0));
    face(plate.box.pos);
    return plate;
  };
  const fly = (at: Vector3, vel: Vector3) => {
    me.on = null;
    me.state = "air";
    me.airTime = 1;
    me.pos.copy(at);
    me.vel.copy(vel);
  };
  /** The giant does this at the moment in the step when it decides. Otherwise it answers you. */
  const provoke = (what: () => unknown = () => g.answerRiders([me], T.slap.patience)) => {
    let did: unknown;
    const own = world as unknown as { decide(dt: number): void };
    const was = own.decide;
    own.decide = () => {
      did = what();
    };
    play(T.step);
    own.decide = was;
    return did;
  };
  const moves = () => events.flatMap((e) => (e.type === "blow" ? [e.move] : []));
  const count = (type: WorldEvent["type"]) => events.filter((e) => e.type === type).length;
  return {
    world,
    me,
    g,
    events,
    look,
    play,
    until,
    tap,
    leap,
    face,
    cling,
    on,
    fly,
    provoke,
    moves,
    count,
  };
}
const wear = (p: Plate, share: number) => {
  p.tear = p.toughness * share;
};

test("a tap cuts the plate you cling to, without waiting for the giant", () => {
  const { on, tap, play, events } = fight();
  const plate = on(0);
  tap();
  play(0.3);
  expect(plate.tear).toBeCloseTo(W.chain[0].cut);
  expect(events.find((e) => e.type === "blow")).toMatchObject({ move: "quick", feel: "deep" });
});

test("the same tap glances off cracked armour, and a heavy blow breaks into it", () => {
  const { on, tap, play, events } = fight();
  const plate = on(0, CRACKS + 0.05);
  const was = plate.tear;
  tap();
  play(T.moves.mix + 0.5);
  expect(plate.tear - was).toBeCloseTo(W.chain[0].cut * W.bite.quick[1]);
  const then = plate.tear;
  play(1, { strike: true });
  expect(plate.tear).toBe(then);
  play(0.5);
  expect(plate.tear - then).toBeCloseTo(W.heavy.cut * W.bite.heavy[1]);
  expect(events.some((e) => e.type === "wound")).toBe(true);
  expect(events.flatMap((e) => (e.type === "blow" ? [e.feel] : []))).toEqual(["dull", "deep"]);
});

test("armour cracks and comes loose on its way off", () => {
  const { on, tap, play, events } = fight();
  const plate = on(0, CRACKS - 0.005);
  tap();
  play(0.4);
  wear(plate, LOOSENS - 0.001);
  tap();
  play(0.4);
  expect(events.flatMap((e) => (e.type === "stage" ? [`${e.from}>${e.to}`] : []))).toEqual([
    "whole>cracked",
    "cracked>loose",
  ]);
});

test("flown to a plate at a slant with the hands off, you stick to it", () => {
  const f = fight();
  const plate = f.g.chest;
  f.play(0.8);
  f.fly(new Vector3(-14, 0, -605), new Vector3());
  f.me.hook = {
    flight: 0,
    box: plate.box,
    plate,
    local: new Vector3(12, -4.4, 1.3),
    length: 40,
    hanging: false,
  };
  Object.assign(f.me, { state: "zip" });
  f.until(() => f.me.state === "climb");
  f.play(1);
  expect(f.me.state).toBe("climb");
  expect(f.me.on?.box).toBe(plate.part);
});

test("leaping and hooking end a blow at once", () => {
  for (const button of ["dodge", "hook"] as const) {
    const { me, on, tap, play } = fight();
    on(0);
    tap();
    expect(me.moves.act).not.toBeNull();
    play(T.step, { [button]: true });
    expect(me.moves.act).toBeNull();
  }
});

/** On the cable, drawn straight in to a plate from `far` metres in front of it. */
function pullIn(f: ReturnType<typeof fight>, plate: Plate, far: number) {
  const at = plate.box.pos;
  f.fly(new Vector3(at.x, at.y, at.z + plate.box.half.z + far), new Vector3());
  f.face(at);
  f.me.hook = {
    flight: 0,
    box: plate.box,
    plate,
    local: new Vector3(0, 0, plate.box.half.z),
    length: far,
    hanging: false,
  };
  f.me.state = "zip";
}

test("a strike on the cable of a far plate flies you there, cuts on arrival, and you stick", () => {
  const { me, g, play, face, until, moves } = fight();
  const plate = g.plates[1];
  me.pos.set(plate.box.pos.x, 0, plate.box.pos.z + 36);
  face(plate.box.pos);
  until(() => me.state === "tether", { hook: true });
  play(T.step, { hook: true, strike: true });
  expect(me.state).toBe("zip");
  until(() => me.state === "climb");
  expect(me.on?.box).toBe(plate.part);
  expect(moves()).toEqual(["arrive"]);
  expect(plate.tear).toBeGreaterThan(0);
});

test("the cut on arrival grows with the run-up, and a short hop is an ordinary blow", () => {
  const arrive = (far: number) => {
    const f = fight();
    const plate = f.g.plates[0];
    pullIn(f, plate, far);
    f.tap();
    f.until(() => f.me.state === "climb");
    f.play(0.4);
    return { moves: f.moves(), cut: plate.tear };
  };
  const [near, far] = [arrive(15), arrive(45)];
  expect(near.moves).toEqual(["arrive"]);
  expect(far.moves).toEqual(["arrive"]);
  expect(far.cut).toBeGreaterThan(near.cut * 2);
  // A long flight in opens a good part of whole armour by itself.
  expect(far.cut).toBeGreaterThan(T.plate.leg * CRACKS * 0.25);
  expect(arrive(3).moves).toEqual(["quick"]);
});

test("the last blow of a chain opens a seam, and the next other move cuts deeper through it", () => {
  const f = fight();
  const plate = f.on(0);
  for (const blow of W.chain.slice(0, -1)) {
    f.tap();
    f.play(blow.time);
  }
  expect(plate.seam).toBe(false);
  f.tap();
  f.play(0.5);
  expect(plate.seam).toBe(true);
  expect(f.count("seam")).toBe(1);
  // More taps leave it open and gain nothing.
  let was = plate.tear;
  f.tap();
  f.play(T.moves.mix + 0.5);
  expect(plate.tear - was).toBeCloseTo(W.chain[0].cut);
  expect(plate.seam).toBe(true);
  const heavy = () => {
    was = plate.tear;
    f.play(1, { strike: true });
    f.play(0.5);
    return plate.tear - was;
  };
  expect(heavy()).toBeCloseTo(W.heavy.cut * W.bite.heavy[0] * T.moves.seam);
  expect(plate.seam).toBe(false);
  expect(f.events.findLast((e) => e.type === "blow")).toMatchObject({ seam: true });
  expect(heavy()).toBeCloseTo(W.heavy.cut * W.bite.heavy[0]);
});

test("a tap in the air sweeps past the plate you left, cuts it once and flies on", () => {
  for (const i of [0, 1, 4, 6]) {
    const f = fight();
    const plate = f.on(i);
    f.tap();
    f.play(0.4);
    const was = plate.tear;
    const from = f.me.pos.clone();
    // Sideways off the plate: across instead of up.
    f.leap({ x: -1 });
    f.play(0.08, { x: -1 });
    f.play(0.05, { strike: true, x: -1 });
    f.play(T.step, { x: -1 });
    expect(f.me.moves.act?.move).toBe("pass");
    f.until(() => f.moves().includes("pass"), {}, 2);
    expect(f.me.cut?.plate).toBe(plate);
    const gives = plate === f.g.chest ? T.cut.standing : 1;
    expect(plate.tear - was).toBeGreaterThan(W.pass.speed * W.pass.perSpeed * gives);
    expect(f.me.vel.length()).toBeGreaterThan(W.pass.speed - 1);
    f.until(() => !f.me.moves.act?.isCarried, {}, 2);
    expect(f.me.state).toBe("air");
    expect(f.me.pos.distanceTo(from)).toBeGreaterThan(5);
    f.play(0.3);
    expect(f.moves()).toEqual(["quick", "pass"]);
  }
});

test("a sweep is worth more than tapping on the spot for the same time", () => {
  const f = fight();
  const plate = f.on(0);
  f.tap();
  f.play(T.moves.mix + 0.5);
  const was = plate.tear;
  const began = f.world.time;
  f.leap({ x: -1 });
  f.play(0.08, { x: -1 });
  f.play(0.05, { strike: true, x: -1 });
  f.until(() => !f.me.moves.act?.isCarried && f.moves().includes("pass"), { x: -1 }, 3);
  const took = f.world.time - began;
  const sum = (key: "cut" | "time") => W.chain.reduce((n, b) => n + b[key], 0);
  expect(plate.tear - was).toBeGreaterThan((sum("cut") / sum("time")) * took);
});

/** Swinging fast on a cable from the body. */
function swing(f: ReturnType<typeof fight>, at: Vector3, vel: Vector3) {
  f.fly(at, vel);
  f.me.hook = {
    flight: 0,
    box: f.g.torso,
    plate: null,
    local: new Vector3(),
    length: 80,
    hanging: false,
  };
  f.me.state = "swing";
  f.me.held.hook = true;
}

test("a cut in flight counts once per fly-past, again on the next one, and keeps your speed", () => {
  const f = fight();
  const plate = f.g.plates[0];
  const cuts = () => f.moves().filter((m) => m === "pass").length;
  const { x, y, z } = plate.box.pos;
  swing(f, new Vector3(x - 13, y, z + 22), new Vector3(0, 4, -40));
  f.look.set(0, 0, -1);
  f.play(0.05, { strike: true, hook: true });
  f.until(() => cuts() > 0, { hook: true });
  expect(f.me.vel.length()).toBeGreaterThan(38);
  // Out of reach and straight back, with the edge still out from the same strike.
  const at = (off: number) => {
    const now = plate.box.pos;
    f.me.pos.set(now.x - off, now.y, now.z);
    f.me.vel.set(0, 0, -30);
    f.play(T.step, { hook: true });
  };
  at(12);
  expect(cuts()).toBe(1);
  at(30);
  at(12);
  expect(cuts()).toBe(2);
});

test("staying beside a plate cuts it once, until you strike again", () => {
  const f = fight();
  const plate = f.g.plates[0];
  swing(f, plate.box.pos.clone(), new Vector3());
  // Held beside the plate while moving fast: only leaving or a new strike makes a new cut.
  const beside = (strike = false) => {
    const { x, y, z } = plate.box.pos;
    f.me.pos.set(x - 12, y, z);
    f.me.vel.set(0, 0, -30);
    f.play(T.step, { strike, hook: true });
  };
  beside(true);
  for (let i = 0; i < 30; i++) beside();
  expect(f.moves().filter((m) => m === "pass").length).toBe(1);
  beside(true);
  for (let i = 0; i < 10; i++) beside();
  expect(f.moves().filter((m) => m === "pass").length).toBe(2);
});

test("a dive carries you down onto the plate you look at and hits harder from higher up", () => {
  const dive = (height: number) => {
    const f = fight();
    const plate = f.g.plates[1];
    wear(plate, CRACKS + 0.01);
    const was = plate.tear;
    const { x, y, z } = plate.box.pos;
    f.fly(new Vector3(x - 6, y + height, z + 22), new Vector3(0, -2, 0));
    f.face(plate.box.pos);
    f.until(() => f.me.moves.act?.move === "dive", { strike: true });
    f.until(() => f.me.state === "climb");
    expect(f.me.on?.box).toBe(plate.part);
    expect(f.moves()).toEqual(["dive"]);
    return plate.tear - was;
  };
  expect(dive(30)).toBeGreaterThan(dive(12) + 8 * W.dive.perMetre);
});

test("a rising cut takes you up the body and leaves you clinging there", () => {
  const f = fight();
  const shin = f.g.shin[0];
  for (const p of f.g.plates) p.broken = p !== f.g.chest;
  f.cling(shin, new Vector3(0, -10, 0), { axis: 0, sign: -1 });
  f.look.set(1, 0, 0);
  // Measured along the leg, which moves by itself.
  const along = () => shin.toLocal(f.me.pos, new Vector3()).y;
  const was = along();
  f.leap();
  f.play(0.05);
  f.tap();
  f.play(0.6);
  expect(f.moves()).toEqual(["rise"]);
  expect(f.me.state).toBe("climb");
  expect(along() - was).toBeGreaterThan(8);
});

test("leap, hold on, and the rising cut ends in a dive", () => {
  const f = fight();
  const plate = f.on(0, CRACKS + 0.05);
  f.leap();
  f.play(0.05);
  for (let i = 0; i < 150 && !f.moves().includes("dive"); i++) {
    f.face(plate.box.pos);
    f.play(T.step, { strike: true });
  }
  expect(f.moves()).toEqual(["rise", "dive"]);
});

test("out of a blow you can hook higher up the same leg and be there at once", () => {
  const f = fight();
  f.on(1);
  f.tap();
  f.play(0.1);
  const y = f.me.pos.y;
  const thigh = f.g.plates[0];
  f.face(thigh.box.pos);
  f.play(T.step, { hook: true });
  expect(f.me.hook?.plate).toBe(thigh);
  f.until(() => f.me.on?.box === thigh.part, {}, 1);
  expect(f.me.pos.y - y).toBeGreaterThan(12);
});

test("a hook thrown from the body never catches a plate behind other stone", () => {
  const f = fight();
  // Behind a shin, looking through the leg and the body at the chest.
  f.cling(f.g.shin[0], new Vector3(0, -5, 0), { axis: 2, sign: -1 });
  const from = eye(f.me, new Vector3());
  const dir = f.g.chest.box.pos.clone().sub(from).normalize();
  expect(f.world.aimAt(from, dir, 200)?.plate).toBe(f.g.plates[1]);
  expect(f.world.aimPast(f.me.on!.box, from, dir, 200)?.plate).not.toBe(f.g.chest);
});

test("reeling in lifts you fast, stays under the speed limit, and hands off you hang still", () => {
  const f = fight();
  const { torso } = f.g;
  f.fly(torso.pos.clone().add(new Vector3(0, -50, 40)), new Vector3());
  f.face(torso.pos);
  f.play(1.5, { hook: true });
  expect(f.me.hook).not.toBeNull();
  const y = f.me.pos.y;
  let fastest = 0;
  for (let i = 0; i < 60; i++) {
    f.play(T.step, { hook: true, dodge: true });
    fastest = Math.max(fastest, f.me.vel.length());
  }
  expect(f.me.pos.y - y).toBeGreaterThan(12);
  expect(fastest).toBeLessThanOrEqual(T.swing.most);
  f.play(2, { hook: true });
  const at = f.me.hook!.box.toLocal(f.me.pos, new Vector3());
  f.play(0.5, { hook: true });
  expect(f.me.hook!.box.toLocal(f.me.pos, new Vector3()).distanceTo(at)).toBeLessThan(1);
});

test("cable in a loose plate and a leap: it comes away, and you kick off", () => {
  for (const i of [0, 1, 4, 6, 7]) {
    const f = fight();
    const plate = f.on(i, LOOSENS + 0.05);
    f.play(T.step, { hook: true });
    f.play(0.3);
    expect(f.me.hook?.plate).toBe(plate);
    f.leap();
    expect(f.me.state).toBe("air");
    f.play(0.3);
    expect(stageOf(plate)).toBe("gone");
    expect(f.moves()).toEqual(["wrench"]);
    expect(f.me.hook).toBeNull();
  }
});

test("from far off a leap draws you in to a loose plate, and the kick there takes it away", () => {
  for (const i of [0, 1, 6]) {
    const f = fight();
    const plate = f.g.plates[i];
    wear(plate, LOOSENS + 0.05);
    pullIn(f, plate, 35);
    Object.assign(f.me, { state: "tether" });
    f.me.hook!.hanging = true;
    f.me.held.hook = true;
    f.play(T.step, { hook: true, dodge: true });
    expect(f.me.state).toBe("zip");
    f.play(0.2, { hook: true });
    expect(plate.broken).toBe(false);
    f.until(() => f.me.moves.act?.move === "wrench", { hook: true }, 3);
    expect(f.world.gap(plate, f.me)).toBeLessThan(W.reach);
    f.play(0.3);
    expect(stageOf(plate)).toBe("gone");
    expect(f.moves()).toEqual(["wrench"]);
    expect(f.me.state).toBe("air");
    expect(f.me.hook).toBeNull();
  }
});

test("loose armour hangs out from its seat and takes whoever clings to it along", () => {
  for (const i of [0, 4, 6, 7]) {
    const f = fight();
    const plate = f.on(i, CRACKS + 0.05);
    const out = () => plate.box.toLocal(f.me.pos, new Vector3()).length();
    const was = out();
    wear(plate, LOOSENS + 0.05);
    f.play(0.1);
    expect(out()).toBeGreaterThan(was + 0.5);
    expect(f.world.gap(plate, f.me)).toBeLessThan(W.reach - 1);
  }
});

test("a plate that is not loose cannot be wrenched off", () => {
  const f = fight();
  const plate = f.on(0, CRACKS + 0.05);
  f.play(T.step, { hook: true });
  f.leap();
  f.play(0.4);
  expect(plate.broken).toBe(false);
  expect(f.moves()).not.toContain("wrench");
});

test("better barbs help blows on the plate the hook bit into", () => {
  const cut = (haul: number, bitten: boolean) => {
    const f = fight();
    f.me.rig = { ...f.me.rig, haul };
    const plate = f.on(0);
    if (bitten) f.me.bitten = plate;
    f.tap();
    f.play(0.3);
    return plate.tear;
  };
  expect(cut(1.4, true)).toBeCloseTo(cut(1, true) * (1 + 0.4 * T.cut.barbs));
  expect(cut(1.4, false)).toBeCloseTo(cut(1, false));
});

test("the chest plate gives half as much while it stands, and fully when it kneels", () => {
  const cut = (kneels: boolean) => {
    const f = fight();
    if (kneels) {
      f.g.setMood("kneel");
      f.play(2);
    }
    const plate = f.on(6);
    f.tap();
    f.play(0.3);
    return plate.tear;
  };
  expect(cut(true)).toBeCloseTo(W.chain[0].cut);
  expect(cut(false)).toBeCloseTo(W.chain[0].cut * T.cut.standing);
});

test("you cling outside the armour of every plate, within reach of it", () => {
  for (let i = 0; i < 9; i++) {
    const f = fight();
    const plate = f.on(i);
    const at = plate.box.toLocal(f.me.pos, new Vector3());
    const { half } = plate.box;
    const isInside = Math.abs(at.x) < half.x && Math.abs(at.y) < half.y && Math.abs(at.z) < half.z;
    expect(isInside).toBe(false);
    expect(f.world.gap(plate, f.me)).toBeLessThan(W.reach - 1);
  }
});

// ---------------------------------------------------------------- its answers

test("its hand comes for whoever clings to its chest, while it walks on", () => {
  const f = fight(false);
  const plate = f.on(6);
  f.until(() => f.g.slapIn !== null);
  expect(f.g.mood).toBe("walk");
  expect(f.g.slapIn!).toBeGreaterThan(1.2);
  expect(f.g.isSet).toBe(false);
  const z = f.g.body.z;
  f.until(() => f.count("slap") > 0);
  expect(f.me.health).toBe(100 - T.hit.slap.damage);
  // Knocked off the chest, not through it.
  expect(f.me.vel.z).toBeGreaterThan(0);
  expect(plate.tear).toBe(0);
  f.play(3);
  expect(f.g.body.z).toBeGreaterThan(z);
});

test("on its way the arm keeps clear of whoever it comes for", () => {
  for (const [x, y] of [
    [0, 8],
    [6, -5],
    [-6, -10],
  ]) {
    const f = fight();
    f.cling(f.g.torso, new Vector3(x, y, 0));
    f.g.answerRiders([f.me], T.slap.patience);
    let touched = 0;
    while (f.g.slapIn! > T.slap.down + 0.05) {
      f.play(T.step);
      const hit = f.world.touching(f.me.pos.clone().setY(f.me.pos.y + 1.3), 0);
      if (hit && f.g.strikes(hit)) touched++;
    }
    expect(touched).toBe(0);
  }
});

test("gone before the hand lands, it tears its own armour and you strike back harder", () => {
  const f = fight();
  const plate = f.on(6);
  f.tap();
  f.play(0.4);
  expect(f.g.answerRiders([f.me], T.slap.patience)).toBe(true);
  f.until(() => f.g.isSet);
  f.play(0.4);
  const was = plate.tear;
  f.leap();
  f.until(() => f.count("slap") > 0);
  expect(f.me.health).toBe(100);
  expect(plate.tear - was).toBeGreaterThan(0);
  expect(f.count("evaded")).toBe(1);
  f.tap();
  expect(f.me.moves.act?.isClose).toBe(true);
  f.until(() => f.moves().includes("counter"));
  expect(f.me.state).toBe("climb");
});

test("it stomps with the leg you cling to and throws you off, unless you hold on or leave", () => {
  for (const how of ["stay", "hold", "leave", "other"]) {
    const f = fight(false);
    f.on(how === "hold" ? 2 : 0);
    // Whichever leg is next, it answers soon.
    f.until(() => f.g.stompIn !== null, {}, T.slap.patience + T.giant.swing + 0.5);
    expect(f.g.stompIn!).toBeGreaterThan(1.2);
    expect(f.g.mood).toBe("walk");
    if (how === "other") {
      f.on(2);
      // Even with both feet close together.
      expect(f.g.jolts(f.g.thigh[1], f.g.thigh[1].pos)).toBe(false);
    }
    if (how === "leave") {
      f.until(() => f.g.stompIn! < 0.5);
      f.leap();
    }
    f.until(() => f.g.stompIn === null, { brace: how === "hold" });
    expect(f.count("thrown")).toBe(how === "stay" ? 1 : 0);
    expect(f.me.health).toBe(how === "stay" ? 100 - T.hit.thrown : 100);
    if (how === "leave") expect(f.count("evaded")).toBe(1);
  }
});

test("one bare leg brings it to its knees, and a bare hand neither sweeps nor slaps", () => {
  const f = fight(false);
  f.on(0);
  wear(f.g.plates[1], 1);
  f.g.plates[1].broken = true;
  wear(f.g.plates[0], 0.999);
  f.tap();
  f.play(0.3);
  expect(f.g.mood).toBe("kneel");

  const s = fight();
  s.g.plates[8].broken = true;
  s.g.answer(new Vector3(s.g.body.x + 40, 0, s.g.body.z + 50), () => 0.9);
  expect(s.g.mood).toBe("walk");
  s.on(6);
  s.g.answerRiders([s.me], T.slap.patience);
  expect(s.g.strikes(s.g.hand[1])).toBe(false);
  expect(s.g.strikes(s.g.hand[0])).toBe(true);
});

test("the other giants keep their old fight", () => {
  for (const map of [1, 2]) {
    const world = new World(1, map, 1);
    const me = world.join()!;
    expect(world.giant.isDirect).toBe(false);
    expect(me.pos.z).toBeGreaterThanOrEqual(T.field.playerStart);
    world.send(me.id, { ...idle(), strike: true });
    world.step();
    expect(me.strike).toBeGreaterThan(0);
    expect(me.moves.act).toBeNull();
  }
});

// ---------------------------------------------------------------- how it plays

test("a good player wins with at least five different moves in every hunt", () => {
  const hunts = SEEDS.map((seed) => hunt(seed, good()));
  expect(hunts.filter((h) => h.row.won).length).toBeGreaterThanOrEqual(11);
  for (const { row } of hunts) {
    expect(row.moves).toBeGreaterThanOrEqual(5);
    expect(row.taps).toBeLessThanOrEqual(8);
    expect(row.first).toBeLessThanOrEqual(10);
  }
  const used = (moves: readonly Move[]) =>
    hunts.reduce((sum, h) => sum + moves.reduce((n, m) => n + (h.used.get(m) ?? 0), 0), 0);
  expect(used(["quick"]) / used(MOVES)).toBeLessThanOrEqual(0.45);
  expect(used(["pass", "dive", "counter"]) / used(MOVES)).toBeGreaterThanOrEqual(0.25);
}, 90000);

test("the company sets out nearer to Breakpalm, and Breakpalm no nearer to the town", () => {
  const world = new World(1);
  const me = world.join()!;
  expect(world.giant.body.z).toBe(T.field.giantStart);
  expect(T.field.giantStart).toBe(-640);
  expect(me.pos.z - world.giant.body.z).toBeLessThan(T.cut.start + 40);
  expect(me.pos.z).toBeLessThan(T.field.playerStart);
});

test("whole armour cracks in about four seconds of good play", () => {
  expect(alone(good(), 20, CRACKS)).toBeLessThan(5);
});

test("tapping only, even leaping clear of every blow, is clearly slower than good play", () => {
  const best = hunt(1, good()).row;
  const slow = hunt(1, oneButton("tap", null, true), best.length * 1.8);
  expect(slow.row.won).toBe(0);
  expect(slow.used.get("quick")).toBeGreaterThan(50);
}, 60000);

for (const how of ["hold", "tap"] as const)
  test(`only ${how === "hold" ? "holding" : "tapping"} Strike seldom wins, and needs over twice as long on a still plate`, () => {
    const best = alone(good());
    const won = SEEDS.filter((seed) => hunt(seed, oneButton(how), 900).row.won).length;
    expect(won).toBeLessThanOrEqual(2);
    expect(alone(oneButton(how, 0), best * 2.2)).toBeGreaterThanOrEqual(best * 2);
  }, 90000);

test("each hint comes when its move fits, and goes once the move is known", () => {
  const f = fight();
  const plate = f.on(0);
  const hint = (done: Lessons = {}) => fightGuide(f.g, f.me, plate, done);
  expect(hint()).toContain("Three quick taps of left mouse");
  expect(hint({ quick: 99 })).toBe("");
  expect(forThumbs(hint())).not.toMatch(/mouse|Space|Shift/);
  plate.seam = true;
  expect(hint()).toContain("Seam open");
  expect(hint({ seam: 99 })).toBe("");
  plate.seam = false;
  wear(plate, CRACKS + 0.05);
  expect(hint()).toContain("Hold left mouse");
  // The moves through the air wait until the plain cut is known.
  expect(hint({ heavy: 99 })).toBe("");
  expect(hint({ quick: 99, heavy: 99 })).toContain("dive");
  expect(hint({ quick: 99, heavy: 99, dive: 99 })).toBe("");
  wear(plate, LOOSENS + 0.05);
  expect(hint()).toContain("wrench");
  expect(hint({ wrench: 99 })).toBe("");
  expect(hint({ quick: 99, wrench: 99 })).toContain("left mouse at once");
  for (const done of [{}, { quick: 99, wrench: 99 }])
    expect(forThumbs(hint(done))).not.toMatch(/mouse|Space|Shift/);
  pullIn(f, plate, 30);
  f.me.state = "tether";
  expect(fightGuide(f.g, f.me, null, {})).toContain("fly in and wrench");
  wear(plate, 0);
  expect(fightGuide(f.g, f.me, null, {})).toContain("fly in and cut");
  f.me.state = "zip";
  expect(fightGuide(f.g, f.me, null, {})).toContain("cut as you arrive");
  f.me.release();
  f.fly(f.me.pos.clone(), new Vector3());
  expect(fightGuide(f.g, f.me, null, {})).toBe("");
  expect(fightGuide(f.g, f.me, null, { quick: 99 })).toContain("sweep past");
  f.on(0);
  f.me.moves.missed();
  expect(hint()).toContain("strike back");
});

test("the rules report each thing worth hearing as an event of its own", () => {
  const f = fight();
  const heard = () =>
    f.events.splice(0).flatMap((e) => {
      if (e.type === "stage") return [`stage ${e.to}`];
      if (e.type === "warn") return [`warn ${e.kind}`];
      return "move" in e ? [`${e.type} ${e.move}`] : [];
    });
  f.tap();
  f.play(0.4);
  expect(heard()).toEqual(["begin quick", "whiff quick"]);
  const plate = f.on(0, CRACKS - 0.005);
  heard();
  f.tap();
  f.play(0.4);
  expect(heard()).toEqual(["begin quick", "blow quick", "stage cracked"]);
  f.play(1, { strike: true });
  f.play(0.5);
  expect(heard()).toEqual(["windup heavy", "wound heavy", "begin heavy", "blow heavy"]);
  wear(plate, LOOSENS + 0.05);
  f.play(T.step, { hook: true });
  f.leap();
  f.play(0.3);
  expect(heard()).toEqual(["begin wrench", "blow wrench", "stage gone"]);

  const other = f.g.plates[2];
  pullIn(f, other, 30);
  f.tap();
  f.until(() => f.me.state === "climb");
  expect(heard()).toEqual(["begin arrive", "blow arrive"]);
  f.face(other.box.pos);
  f.leap({ x: 1 });
  f.play(0.08, { x: 1 });
  f.play(0.05, { strike: true, x: 1 });
  f.until(() => f.moves().includes("pass"), {}, 2);
  expect(heard()).toEqual(["begin pass", "blow pass"]);

  f.fly(new Vector3(150, 60, f.g.body.z + 150), new Vector3(0, 10, -40));
  f.tap();
  f.play(1);
  expect(heard()).toEqual(["begin pass", "whiff pass"]);

  f.on(6);
  f.provoke();
  f.until(() => f.count("slap") > 0);
  expect(heard()).toEqual(["warn slap", "warn set"]);
  f.provoke(() => f.g.attack("sweep", f.g.body.clone().setY(0)));
  expect(heard()).toEqual(["warn sweep"]);
});
