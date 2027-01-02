import { expect, test } from "bun:test";
import "../e2e/faults/canvas";
import {
  type BufferAttribute,
  type BufferGeometry,
  FogExp2,
  Frustum,
  InstancedMesh,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  Sprite,
  Vector3,
  Vector4,
} from "three";
import { openingGuide } from "../src/guide";
import { CampLook } from "../src/render/camp";
import { Spray } from "../src/render/effects";
import { OpeningLook } from "../src/render/opening";
import { RuntsLook } from "../src/render/runts";
import { Bare, Recorder, readReplay, replayBare } from "../src/replay";
import { BUILDINGS, type Building, CAMP, woodFor } from "../src/sim/camp";
import { idle } from "../src/sim/fighter";
import { fellSeconds, isFelled } from "../src/sim/monsters";
import { OPENING } from "../src/sim/opening";
import { createOpeningBot } from "../src/sim/opening-bot";
import { RUNTS } from "../src/sim/runts";
import { finishHunt, newTown } from "../src/sim/town";
import { T } from "../src/sim/tuning";
import type { World, WorldEvent } from "../src/sim/world";

/** A first visit without a picture, with everything that is recorded. */
function visit(seed = 1, isOpened = true) {
  const hunt = new Bare({
    commit: "dev",
    map: 0,
    seed,
    size: T.company.size,
    friends: [],
    isFirst: true,
  });
  const { world, me } = hunt;
  const tape = new Recorder(world, seed);
  if (isOpened) world.playOpening();
  const heard: { time: number; event: WorldEvent }[] = [];
  /** Plays on until this second, with what `play` does to an input without any key. */
  const until = (time: number, play: (i: ReturnType<typeof idle>) => void = () => {}) => {
    while (world.time < time - 1e-6 && world.outcome === "fighting") {
      const input = idle();
      input.look.set(0, 0, -1);
      play(input);
      world.send(me.id, input);
      hunt.advance();
      for (const event of world.events) heard.push({ time: world.time, event });
    }
  };
  const first = (type: WorldEvent["type"]) => heard.find((h) => h.event.type === type);
  return { hunt, world, me, tape, until, first, heard };
}

/** The lens of the opening, over one that follows the hunter from a fixed place. */
function picture(world: World) {
  const scene = new Scene();
  scene.fog = new FogExp2("#607a96", 0.00135);
  const sea = new ShaderMaterial({ uniforms: { ebb: { value: new Vector4(0, 0, 1, 0) } } });
  const look = new OpeningLook(scene, sea, new Spray(64));
  const lens = new PerspectiveCamera(62, 16 / 9);
  const home = new Vector3();
  return {
    look,
    lens,
    home,
    fog: scene.fog,
    draw() {
      const opening = world.opening!;
      look.release(lens);
      home.copy(world.fighters[0].pos).add(new Vector3(1, 2.5, 7));
      lens.position.copy(home);
      lens.quaternion.identity();
      look.frame(opening, world.giant, lens, T.step);
      look.draw(world, opening, lens, T.step, world.time);
    },
  };
}

test("the giant rises, and one knuckle comes down", () => {
  const { world, until, first, heard } = visit();
  // Also in the picture that is drawn before the first step.
  expect(Math.max(...world.giant.plates.map((p) => p.box.pos.y))).toBeLessThan(20);
  until(0.1);
  expect(world.giant.body.y).toBeLessThan(0);
  until(7);
  expect(world.giant.body.y).toBeGreaterThan(50);
  expect(first("surf")!.time).toBeGreaterThan(2.5);
  expect(first("surf")!.time).toBeLessThan(3.5);
  expect(heard.filter((h) => h.event.type === "surf")).toHaveLength(1);
});

test("the hunter already runs, and answers long before second 4", () => {
  for (const at of [0.1, 1, 2.5, 3.9]) {
    const { me, until } = visit();
    until(at);
    expect(me.vel.z).toBeLessThan(-3);
    const { x, z } = me.pos;
    // To the side instead of ahead, and it happens at once.
    until(at + 0.5, (i) => (i.x = 1));
    expect(me.pos.x - x).toBeGreaterThan(2);
    until(at + 1, (i) => (i.y = -1));
    expect(me.pos.z).toBeGreaterThan(z - 4);
  }
});

test("the lens is behind the hunter within 7 seconds, and at any moment within one when skipped", () => {
  const seconds = (skip: number) => {
    const { world, until } = visit();
    const p = picture(world);
    while (true) {
      until(world.time + T.step);
      if (world.time > skip) p.look.skip();
      p.draw();
      if (!p.look.isAway) break;
      if (world.time > 20) break;
    }
    // Nothing of the opening's own view is left.
    expect(p.lens.position.distanceTo(p.home)).toBe(0);
    expect(p.lens.fov).toBe(62);
    return world.time;
  };
  expect(seconds(99)).toBeGreaterThan(5);
  expect(seconds(99)).toBeLessThan(7);
  for (const at of [0, 0.5, 2, 3.5, 5]) expect(seconds(at) - at).toBeLessThan(1);
});

test("the hand turns the view at once and in full while the lens flies, and nothing turns it back", () => {
  const deg = Math.PI / 180;
  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  // At the quay, as the lens leaves it, late on its way, and after a key.
  for (const [from, side, up, key] of [
    [0.5, 120, 0, 99],
    [2.7, 120, 30, 99],
    [4, -200, -40, 99],
    [1.2, -150, 20, 1],
  ]) {
    const { world, until } = visit();
    const p = picture(world);
    const hand = { yaw: Math.PI, pitch: -0.08, idle: 9 };
    const ahead = new Vector3();
    const was = { yaw: 0, pitch: 0 };
    let off = 0;
    let home = 0;
    while (world.time < 7) {
      const isTurning = world.time >= from && world.time < from + 0.6;
      const by = { yaw: 0, pitch: 0 };
      hand.idle += T.step;
      if (isTurning) {
        by.yaw = side * deg * T.step;
        by.pitch = up * deg * T.step;
        hand.yaw += by.yaw;
        hand.pitch += by.pitch;
        hand.idle = 0;
      }
      until(world.time + T.step);
      if (world.time > key) p.look.skip();
      p.look.release(p.lens);
      p.lens.position.copy(world.fighters[0].pos).add(new Vector3(1, 2.5, 7));
      p.lens.rotation.set(hand.pitch, hand.yaw + Math.PI, 0, "YXZ");
      p.look.frame(world.opening!, world.giant, p.lens, T.step, hand.idle);
      const left = p.look.takeTurn();
      if (left) {
        hand.yaw += left.x;
        hand.pitch += left.y;
      }
      if (!p.look.isAway) home ||= world.time;
      // The horizon is level.
      const right = new Vector3(1, 0, 0).applyQuaternion(p.lens.quaternion);
      expect(Math.abs(right.y)).toBeLessThan(1e-6);
      p.lens.getWorldDirection(ahead);
      const now = { yaw: Math.atan2(ahead.x, ahead.z), pitch: Math.asin(ahead.y) };
      if (isTurning || (world.time > from + 0.7 && from > 2.6))
        off = Math.max(
          off,
          Math.abs(wrap(now.yaw - was.yaw - by.yaw)),
          Math.abs(now.pitch - was.pitch - by.pitch),
        );
      Object.assign(was, now);
    }
    // In degrees a second, beside the slow sway of the lens at the quay.
    expect(off / deg / T.step).toBeLessThan(3);
    // With a hand on the view the flight ends early.
    if (from > 2.6) expect(home - from).toBeLessThan(0.8);
  }
});

test("the lens never jumps on its way down", () => {
  const { world, until } = visit();
  const p = picture(world);
  const last = new Vector3();
  let most = 0;
  while (world.time < 8) {
    until(world.time + T.step);
    p.draw();
    if (world.time > 0.1) most = Math.max(most, p.lens.position.distanceTo(last));
    last.copy(p.lens.position);
  }
  expect(most).toBeLessThan(1.6);
  expect(p.fog.density).toBeCloseTo(0.00135, 6);
});

test("a saved hunt plays again step by step, with the opening and without", () => {
  for (const isOpened of [true, false]) {
    const { world, me, tape, until } = visit(5, isOpened);
    const was: number[] = [];
    const play = (i: ReturnType<typeof idle>) => {
      was.push(me.pos.x, me.pos.z, world.giant.body.y, world.giant.body.z, me.health);
      i.y = world.time > 3 ? 1 : 0;
      i.strike = world.time % 0.5 < 0.1;
    };
    until(40, play);
    const replay = readReplay(tape.save());
    expect(replay.notes.filter((n) => n.kind === "opening")).toHaveLength(isOpened ? 1 : 0);
    const player = replayBare(replay);
    const now: number[] = [];
    while (!player.isOver) {
      const { world, me } = player.stage;
      now.push(me.pos.x, me.pos.z, world.giant.body.y, world.giant.body.z, me.health);
      player.step();
    }
    expect(now).toEqual(was);
  }
});

test("something can be struck by second 10, wherever the hunter runs", () => {
  const ways: [string, (i: ReturnType<typeof idle>) => void][] = [
    ["nothing", () => {}],
    ["ahead", (i) => (i.y = 1)],
    ["back", (i) => (i.y = -1)],
    ["aside", (i) => (i.x = 1)],
  ];
  for (const [name, play] of ways) {
    const { world, me, until } = visit();
    let at = 99;
    while (world.time < 15) {
      until(world.time + T.step, play);
      const isNear = world.opening!.runts.standing.some((r) => r.pos.distanceTo(me.pos) < 5);
      if (isNear) at = Math.min(at, world.time);
    }
    expect({ name, isSoon: at < 10 }).toEqual({ name, isSoon: true });
    // They do not hurt yet.
    expect(me.health).toBe(100);
  }
});

test("the small ones fall after two or three light blows, and after one heavy one", () => {
  const { world, me, until } = visit();
  until(9);
  const { runts } = world.opening!;
  const hits = (move: "quick" | "heavy") => {
    const r = runts.standing[0];
    let n = 0;
    while (r.health > 0) {
      me.pos.copy(r.pos).setY(0);
      me.pos.z += 1;
      const met = runts.struck(me, move, new Vector3(0, 0, -1));
      if (met.includes(r)) n++;
      if (n > 9) break;
    }
    return n;
  };
  for (let i = 0; i < 3; i++) {
    const n = hits("quick");
    expect(n).toBeGreaterThanOrEqual(2);
    expect(n).toBeLessThanOrEqual(3);
  }
  expect(hits("heavy")).toBe(1);
});

test("the computer player clears the small ones, and then the hunt goes on", () => {
  for (const seed of [1, 2, 3]) {
    const { world, me, until, first, heard } = visit(seed);
    const bot = createOpeningBot();
    until(60, (i) => world.time > 4 && Object.assign(i, bot(world, me)));
    expect(first("swat")!.time).toBeLessThan(10);
    const fell = heard.filter((h) => h.event.type === "swat" && h.event.fell).length;
    expect(fell).toBeGreaterThan(RUNTS.count / 2);
    expect(world.opening!.isOver).toBe(true);
    expect(first("hook")!.time).toBeLessThan(25);
  }
});

test("doing nothing and running away both end in the normal hunt", () => {
  for (const y of [0, -1]) {
    const { world, until } = visit();
    until(80, (i) => (i.y = y));
    const { opening } = world;
    expect(opening!.isOver).toBe(true);
    expect(opening!.runts.standing).toHaveLength(0);
  }
});

test("the giant strikes back only once the player has left its body", () => {
  for (const seed of [1, 2, 3, 4]) {
    const { world, me, until, heard } = visit(seed);
    const bot = createOpeningBot();
    let left = 0;
    let wasOn = 0;
    until(90, (i) => {
      if (world.time > 4) Object.assign(i, bot(world, me));
      if (me.state === "climb") wasOn += T.step;
      else if (wasOn > 0.5 && !me.onGiant) left ||= world.time;
    });
    expect(left).toBeGreaterThan(10);
    const blows = heard.filter(
      (h) => h.event.type === "warn" || h.event.type === "slap" || h.event.type === "roar",
    );
    expect(blows[0].time).toBeGreaterThanOrEqual(left);
    // A hand, never a foot.
    expect(blows[0].event).toMatchObject({
      type: "warn",
      kind: expect.stringMatching(/slap|sweep|slam/),
    });
    expect(blows[0].time).toBeLessThan(left + 30);
  }
});

test("the light stays on one plate for whoever runs to and fro between the legs", () => {
  const { world, me, until } = visit();
  until(OPENING.past + 1, (i) => (i.y = world.time < 14 ? 1 : 0));
  const { opening, giant } = world;
  // The lower plate of each leg.
  const low = [...giant.holds].sort((p, q) => p.box.pos.y - q.box.pos.y);
  const [one, two] = low.map((p) => p.box.pos.x);
  const middle = (one + two) / 2;
  const lit = new Set<unknown>();
  for (let n = 0; n < 8; n++) {
    me.pos.x = middle + (n % 2 ? 3 : -3);
    until(world.time + 0.2);
    lit.add(opening!.plate);
  }
  expect(opening!.plate).not.toBeNull();
  expect(lit.size).toBe(1);
});

test("who clings and stays is not struck either, until patience ends", () => {
  const { world, me, until, heard } = visit();
  const bot = createOpeningBot();
  until(OPENING.patience + 12, (i) => {
    if (world.time > 4 && me.state !== "climb") Object.assign(i, bot(world, me));
  });
  const warn = heard.find((h) => h.event.type === "warn");
  expect(warn!.time).toBeGreaterThan(OPENING.patience);
});

test("a hunt without the opening has nothing of it", () => {
  const { world, me, until, first } = visit(1, false);
  expect(me.pos.z).toBeLessThan(CAMP.at.z);
  until(20, (i) => (i.y = 1));
  expect(world.opening).toBeNull();
  for (const type of ["surf", "camp", "bell", "swat", "wood"] as const)
    expect(first(type)).toBeUndefined();
});

test("each small one that falls leaves a log, and running past it picks it up", () => {
  const { world, me, until, heard } = visit();
  const bot = createOpeningBot();
  until(9, (i) => world.time > 4 && Object.assign(i, bot(world, me)));
  const { logs } = world.opening!;
  const count = (type: "swat" | "wood") =>
    heard.filter((h) => h.event.type === type && (h.event.type !== "swat" || h.event.fell)).length;
  expect(count("swat")).toBeGreaterThan(2);
  expect(logs.all).toHaveLength(count("swat"));
  // Out of reach it floats where it fell.
  logs.all.length = 0;
  me.pos.set(0, 0, CAMP.at.z + 90);
  logs.drop(new Vector3(20, 0, me.pos.z));
  const { held } = logs;
  const heardSoFar = count("wood");
  until(world.time + 1);
  expect(logs.held).toBe(held);
  me.pos.x = 17;
  until(world.time + 1);
  expect(logs.held).toBe(held + 1);
  expect(count("wood")).toBe(heardSoFar + 1);
});

test("five logs build the camp at once, and with fewer the company brings the rest a little later", () => {
  for (const held of [4, 5]) {
    const { world, me, until, first } = visit();
    until(7);
    const { opening } = world;
    opening!.logs.held = held;
    opening!.logs.all.length = 0;
    opening!.runts.leave(0);
    me.pos.set(0, 0, CAMP.at.z + CAMP.near + 6);
    until(7.5);
    expect(first("camp")).toBeUndefined();
    me.pos.z = CAMP.at.z + CAMP.near - 1;
    until(8);
    expect(!!first("camp")).toBe(held === 5);
    me.pos.z = CAMP.at.z + CAMP.short - 1;
    until(8.5);
    const at = first("camp")!.time;
    until(at + CAMP.time - 0.1);
    expect(opening!.built).toBeLessThan(1);
    until(at + CAMP.time + 0.1);
    expect(opening!.built).toBe(1);
  }
});

test("who only runs is caught up by the attackers and passes the company at its posts", () => {
  for (const x of [-60, -3.5, 90]) {
    const { world, me, until, first } = visit();
    until(4);
    me.pos.x = x;
    let [last, most] = [world.time, 0];
    let isThere = false;
    until(24, (i) => {
      i.y = 1;
      const { runts, plate } = world.opening!;
      // Near enough to hook, the plate that shines is something to strike too.
      const isReached = !!plate && plate.box.pos.distanceTo(me.pos) < me.rig.range;
      const isNear = runts.standing.some((r) => r.pos.distanceTo(me.pos) < 6);
      if (world.time < 6 || isNear || isReached) last = world.time;
      most = Math.max(most, world.time - last);
      if (me.pos.z > CAMP.at.z)
        isThere = world.fighters.every((f) => f === me || Math.abs(f.pos.x) < 50);
    });
    expect(most).toBeLessThan(3);
    expect(isThere).toBe(true);
    expect(first("bell")).toBeDefined();
  }
});

/** The logs of the camp, and the mesh with its ground, its blades and its bell. */
function campOf(scene: Scene) {
  const logs: InstancedMesh[] = [];
  const rest: Mesh[] = [];
  scene.traverse((o) => {
    if (o instanceof InstancedMesh) logs.push(o);
    else if (o instanceof Mesh && o.geometry.getAttribute("uv")) rest.push(o);
  });
  expect([logs.length, rest.length]).toEqual([1, 1]);
  return { logs: logs[0], rest: rest[0].geometry.getAttribute("position") as BufferAttribute };
}

test("the bell hangs still until it rings", () => {
  const scene = new Scene();
  const look = new CampLook(scene);
  const { camp } = visit().world;
  const lens = CAMP.at.clone().add(new Vector3(0, 3, 20));
  const swing = (from: number) => {
    let most = 0;
    for (let t = from; t < from + 2; t += T.step) {
      look.draw(Math.min(1, t), camp!, t, T.step, lens, CAMP.at);
      // The last corner is the lowest of the bell, which hangs at the mast.
      const { rest } = campOf(scene);
      const out = rest.getZ(rest.count - 1) + 11.5;
      const down = 8.1 - rest.getY(rest.count - 1);
      // While it grows out of nothing it has no angle yet.
      if (down > 0.2) most = Math.max(most, Math.abs(Math.atan2(out, down)));
    }
    return most;
  };
  expect(swing(0.1)).toBeLessThan(0.05);
  look.ring();
  expect(swing(3)).toBeGreaterThan(0.3);
});

test("who only runs sees the camp go up ahead, wherever on the shore they pass it", () => {
  for (const x of [-60, -3.5, 90]) {
    const { world, me, until, first } = visit();
    until(4);
    me.pos.x = x;
    let half = 0;
    until(15, (i) => {
      i.y = 1;
      if (!half && world.opening!.built >= 0.5) half = me.pos.z - CAMP.at.z;
    });
    expect(first("wood")).toBeUndefined();
    expect(half).toBeGreaterThan(8);
  }
});

test("three small ones attack the camp while it goes up, and the bell waits until they have fallen", () => {
  const { world, me, until, first } = visit();
  const bot = createOpeningBot();
  const { opening, camp, giant } = world;
  const raid = opening!.runts.all.filter((r) => r.wave === 1);
  expect(raid).toHaveLength(3);
  const play = (i: ReturnType<typeof idle>) => {
    if (world.time > 4) Object.assign(i, bot(world, me));
  };
  while (raid[0].mood === "under" && world.time < 30) until(world.time + T.step, play);
  expect(opening!.built).toBeLessThan(1);
  const before = CAMP.at.z - raid[0].pos.z;
  expect(before).toBeGreaterThan(12);
  expect(before).toBeLessThan(15);
  const { z } = giant.body;
  while (!first("bell") && world.time < 40) {
    expect(opening!.isPrelude).toBe(true);
    expect(giant.body.z).toBeCloseTo(z, 1);
    expect(camp!.broken.size).toBe(0);
    until(world.time + T.step, play);
  }
  expect(raid.every((r) => r.health <= 0)).toBe(true);
  expect(opening!.built).toBe(1);
  // Long enough to have been there.
  expect(first("bell")!.time - first("camp")!.time).toBeGreaterThan(4);
  // The company stands on both sides by now, between the camp and the giant.
  for (const f of world.fighters) {
    if (f === me) continue;
    expect(Math.abs(f.pos.x)).toBeGreaterThan(12);
    expect(Math.abs(f.pos.x)).toBeLessThan(50);
    expect(f.pos.z).toBeLessThan(CAMP.at.z);
  }
  until(world.time + 10, play);
  expect(giant.body.z).toBeGreaterThan(z + 5);
});

test("the small ones go for the fire when nobody is there, and the bell rings after nine seconds", () => {
  const { world, me, until, first } = visit();
  const raid = world.opening!.runts.all.filter((r) => r.wave === 1);
  until(OPENING.past + 6);
  expect(me.pos.distanceTo(CAMP.at)).toBeGreaterThan(20);
  for (const r of raid) expect(r.pos.distanceTo(CAMP.at)).toBeLessThan(8);
  expect(first("bell")).toBeUndefined();
  until(OPENING.past + 12);
  const since = first("bell")!.time - first("camp")!.time;
  expect(since).toBeGreaterThan(9);
  expect(since).toBeLessThan(11);
});

test("there is always something to strike within three seconds, and the first hook comes by second 25", () => {
  for (const seed of [1, 2, 3]) {
    const { world, me, until, first } = visit(seed);
    const bot = createOpeningBot();
    let last = 0;
    let most = 0;
    while (!first("hook") && world.time < 40) {
      until(world.time + T.step, (i) => world.time > 4 && Object.assign(i, bot(world, me)));
      const { standing } = world.opening!.runts;
      if (standing.some((r) => r.pos.distanceTo(me.pos) < 18)) last = world.time;
      if (last) most = Math.max(most, world.time - last);
    }
    expect(most).toBeLessThan(3);
    expect(first("hook")!.time).toBeLessThan(25);
  }
});

test("nobody is sent to the light while small ones attack", () => {
  const { world, me, until, first } = visit();
  until(1);
  expect(openingGuide(world.opening!, me, null, null)).toBe("W to move");
  const bot = createOpeningBot();
  const sent = { attacked: 0, free: 0 };
  until(24, (i) => {
    if (world.time > 4) Object.assign(i, bot(world, me));
    const opening = world.opening!;
    const line = opening.isOver ? "" : openingGuide(opening, me, null, null);
    if (line !== "Run to the light") return;
    const isNear = opening.runts.standing.some((r) => r.pos.distanceTo(me.pos) < 15);
    sent[isNear ? "attacked" : "free"]++;
    const bell = first("bell");
    // Only the bell sends anybody out.
    expect(bell).toBeDefined();
    // With the bell and after the last small one, and not between one and the next.
    if (bell && world.time > bell.time + OPENING.rest + 0.1)
      expect(opening.runts.all.every((r) => r.health <= 0 || r.mood === "gone")).toBe(true);
  });
  expect(sent.attacked).toBe(0);
  expect(first("bell")).toBeDefined();
  expect(sent.free).toBeGreaterThan(30);
});

test("what the giant steps on breaks, and the fire between its feet does not", () => {
  const { world, until, heard } = visit(2, false);
  const { giant, camp } = world;
  const p = new Vector3();
  const isIn = (part: (typeof giant.parts)[number], at: Vector3) => {
    part.toLocal(at, p);
    return (["x", "y", "z"] as const).every((k) => Math.abs(p[k]) < part.half[k]);
  };
  const middle = new Vector3();
  const fire = CAMP.at.clone().setY(1);
  while (camp!.broken.size < 4 && world.time < 200 && world.outcome === "fighting") {
    until(world.time + T.step);
    for (const part of giant.parts) expect(isIn(part, fire)).toBe(false);
    for (const [name, [low, high]] of Object.entries(BUILDINGS)) {
      middle.copy(low).add(high).multiplyScalar(0.5).add(CAMP.at);
      // Nothing stands whole inside a foot or a hand.
      if (giant.parts.some((part) => isIn(part, middle)))
        expect(camp!.broken.has(name as Building)).toBe(true);
    }
  }
  expect([...camp!.broken.keys()].sort()).toEqual(["left", "mast", "rack", "right"]);
  // Each of them once.
  expect(heard.filter((h) => h.event.type === "crush")).toHaveLength(4);
});

test("the glow of the fire never spreads over the picture, however near the lens is", () => {
  const scene = new Scene();
  const look = new CampLook(scene);
  const { camp } = visit().world;
  for (const far of [2, 5, 10, 20, 60]) {
    const lens = CAMP.at.clone().add(new Vector3(0, 3, far));
    look.draw(1, camp!, 1, T.step, lens, CAMP.at);
    expect((look.hearth!.size * 2) / far).toBeLessThan(0.36);
  }
  expect(look.hearth!.size).toBe(4.5);
});

test("after skipping too there is always something to strike within three seconds", () => {
  for (const at of [0.5, 2, 5, 9]) {
    const { world, me, until, first } = visit();
    const bot = createOpeningBot();
    until(at);
    world.skipOpening();
    let [last, most] = [world.time, 0];
    while (!first("hook") && world.time < 40) {
      until(world.time + T.step, (i) => Object.assign(i, bot(world, me)));
      const { standing } = world.opening!.runts;
      if (standing.some((r) => r.pos.distanceTo(me.pos) < 18)) last = world.time;
      most = Math.max(most, world.time - last);
    }
    expect(first("hook")).toBeDefined();
    expect(most).toBeLessThan(3);
  }
});

test("what stands between the lens and the hunter makes way, and comes back", () => {
  const scene = new Scene();
  const look = new CampLook(scene);
  const { camp } = visit().world;
  const size = new Vector3();
  const at = new Vector3();
  const matrix = new Matrix4();
  /** How much of the wood of this building is there, after half a second with this picture. */
  const wood = (name: Building, lens: Vector3, me: Vector3) => {
    for (let i = 0; i < 30; i++) look.draw(1, camp!, 1 + i * T.step, T.step, lens, me);
    const [low, high] = BUILDINGS[name];
    let most = 0;
    const { logs } = campOf(scene);
    for (let i = 0; i < logs.count; i++) {
      logs.getMatrixAt(i, matrix);
      at.setFromMatrixPosition(matrix);
      const isIn = (["x", "y", "z"] as const).every(
        (k) => at[k] > low[k] - 0.3 && at[k] < high[k] + 0.3,
      );
      if (isIn) most = Math.max(most, size.setFromMatrixScale(matrix).length());
    }
    return most;
  };
  const far = CAMP.at.clone().add(new Vector3(0, 30, 60));
  for (const name of ["left", "right", "rack"] as const) {
    const [low, high] = BUILDINGS[name];
    const middle = low.clone().add(high).multiplyScalar(0.5).add(CAMP.at);
    const lens = middle.clone().add(new Vector3(0, 1, 3));
    const me = middle
      .clone()
      .add(new Vector3(0, -1, -3))
      .setY(0);
    expect(wood(name, far, CAMP.at)).toBeGreaterThan(0.1);
    expect(wood(name, lens, me)).toBeLessThan(0.01);
    expect(wood(name, far, CAMP.at)).toBeGreaterThan(0.1);
  }
});

/** What one picture draws of a scene: in the picture itself, and for the shadows. */
function drawn(scene: Scene, lens: PerspectiveCamera) {
  scene.updateMatrixWorld();
  lens.updateMatrixWorld();
  const seen = new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(lens.projectionMatrix, lens.matrixWorldInverse),
  );
  const count = { picture: 0, shadows: 0 };
  scene.traverseVisible((o) => {
    if (!(o instanceof Mesh || o instanceof Sprite)) return;
    if (!o.frustumCulled || (o instanceof Mesh && seen.intersectsObject(o))) count.picture++;
    if (o.castShadow) count.shadows++;
  });
  return count;
}

test("the camp costs a hunt nothing out of sight, and next to nothing far off", () => {
  const scene = new Scene();
  const look = new CampLook(scene);
  const { camp } = visit(1, false).world;
  const lens = new PerspectiveCamera(62, 16 / 9, 0.1, 2600);
  const at = (far: number, isToward: boolean) => {
    lens.position.copy(CAMP.at).add(new Vector3(0, 3, far));
    lens.lookAt(CAMP.at.x, 3, CAMP.at.z + (isToward ? 0 : far * 9));
    look.draw(1, camp!, 1, T.step, lens.position, CAMP.at);
    return drawn(scene, lens);
  };
  expect(at(120, false)).toEqual({ picture: 0, shadows: 0 });
  expect(at(120, true)).toEqual({ picture: 2, shadows: 0 });
  expect(at(20, true)).toEqual({ picture: 3, shadows: 1 });
});

test("a camp that stands and burns is not worked out corner by corner", () => {
  const scene = new Scene();
  const look = new CampLook(scene);
  const { world, until } = visit(2, false);
  const camp = world.camp!;
  const { logs, rest } = campOf(scene);
  const wood = logs.geometry.getAttribute("position") as BufferAttribute;
  const lens = CAMP.at.clone().add(new Vector3(0, 3, 20));
  const draw = () => look.draw(1, camp, world.time, T.step, lens, CAMP.at);
  draw();
  const was = [wood.version, rest.version];
  for (let i = 0; i < 30; i++) {
    until(world.time + T.step);
    draw();
  }
  expect([wood.version, rest.version]).toEqual(was);
  // Also not the wood that is trodden down.
  while (!camp.broken.size && world.time < 90) until(world.time + T.step);
  for (let i = 0; i < 30; i++) {
    until(world.time + T.step);
    draw();
  }
  expect(camp.broken.size).toBeGreaterThan(0);
  expect(wood.version).toBe(was[0]);
  // What changes in each picture is only the fire, and it is small.
  scene.traverse((o) => {
    if (o instanceof Mesh && !o.geometry.getAttribute("uv"))
      expect(o.geometry.getAttribute("position").count).toBeLessThan(40);
  });
});

test("the opening is made ready unseen, and leaves nothing behind", () => {
  const { world, me, until } = visit();
  const scene = new Scene();
  scene.fog = new FogExp2("#607a96", 0.00135);
  const sea = new ShaderMaterial({ uniforms: { ebb: { value: new Vector4(0, 0, 1, 0) } } });
  const look = new OpeningLook(scene, sea, new Spray(64));
  const lens = new PerspectiveCamera(62, 16 / 9);
  // Everything is in the scene before it begins, so that it is prepared, and none of it is drawn.
  let all = 0;
  const shapes = new Set<BufferGeometry>();
  scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    all++;
    shapes.add(o.geometry);
    o.geometry.addEventListener("dispose", () => shapes.delete(o.geometry));
  });
  expect(all).toBeGreaterThan(10);
  expect(drawn(scene, lens)).toEqual({ picture: 0, shadows: 0 });
  const bot = createOpeningBot();
  const opening = world.opening!;
  while (world.time < 90 && !look.isDone(opening)) {
    until(world.time + T.step, (i) => world.time > 4 && Object.assign(i, bot(world, me)));
    lens.position.copy(me.pos).add(new Vector3(0, 3, 7));
    lens.lookAt(me.pos);
    look.frame(opening, world.giant, lens, T.step);
    look.draw(world, opening, lens, T.step, world.time);
    if (world.time < 6) expect(drawn(scene, lens).picture).toBeGreaterThan(0);
  }
  expect(look.isDone(opening)).toBe(true);
  look.dispose();
  expect(scene.children).toHaveLength(0);
  expect(shapes.size).toBe(0);
  expect((scene.fog as FogExp2).density).toBeCloseTo(0.00135, 6);
  expect(sea.uniforms.ebb.value.w).toBe(0);
});

test("no small one stands between the lens and the hunter", () => {
  const scene = new Scene();
  const look = new RuntsLook(scene, () => {});
  const { world, until } = visit();
  until(9);
  const { all, standing } = world.opening!.runts;
  const me = new Vector3(0, 0, 0);
  const lens = new Vector3(1, 2.5, 7);
  const matrix = new Matrix4();
  const shells = scene.children[0] as InstancedMesh;
  /** How high this one is drawn when it stands there. */
  const high = (x: number, z: number) => {
    const r = standing[0];
    for (const other of all) other.pos.set(0, 0, -200);
    r.pos.set(x, 0, z);
    for (let i = 0; i < 20; i++) look.draw(all, lens, me, T.step);
    shells.getMatrixAt(all.indexOf(r), matrix);
    return new Vector3().setFromMatrixPosition(matrix).y;
  };
  // Behind the hunter, beside the lens, and a little behind it.
  for (const [x, z] of [
    [0.5, 3],
    [3, 5],
    [-1, 6],
    [1, 8],
  ])
    expect(high(x, z)).toBeLessThan(-3);
  // Those the hunter fights stay, and so does one that comes from the side.
  for (const [x, z] of [
    [0, -2.5],
    [2.4, -1],
    [-2.4, 0],
    [9, 4],
  ])
    expect(high(x, z)).toBe(0);
});

test("the heavy blow is explained for a few seconds only, and nothing waits for it", () => {
  const { world, me, until, first } = visit();
  const opening = world.opening!;
  let shown = 0;
  while (world.time < 40) {
    until(world.time + T.step, (i) => {
      if (world.time < 4.5) return;
      i.y = 1;
      // Only ever a short click.
      i.strike = world.time % 0.35 < 0.06;
    });
    if (openingGuide(opening, me, null, null) === "Hold left mouse") shown += T.step;
  }
  expect(opening.done.heavy).toBe(0);
  expect(shown).toBeGreaterThan(2);
  expect(shown).toBeLessThan(5.1);
  expect(first("bell")!.time).toBeLessThan(20);
});

test("skipping gives the finished camp and the wood at any moment", () => {
  for (const at of [0, 0.5, 2, 8, 11, 14]) {
    const { world, me, until, first } = visit();
    const bot = createOpeningBot();
    until(at, (i) => world.time > 4 && Object.assign(i, bot(world, me)));
    world.skipOpening();
    until(world.time + 0.1);
    const { opening } = world;
    expect(first("bell")).toBeDefined();
    expect(opening!.isPrelude).toBe(false);
    expect(opening!.built).toBe(1);
    expect(opening!.logs.held).toBeGreaterThanOrEqual(RUNTS.waves[0]);
    expect(me.pos.distanceTo(CAMP.at)).toBeLessThan(15);
    expect(world.giant.body.y).toBeGreaterThan(50);
  }
});

test("a saved hunt plays the camp, the skip and the start at the camp again", () => {
  const kinds = ["built", "skip", "camp"] as const;
  for (const kind of kinds) {
    const { world, me, tape, until } = visit(5, kind !== "camp");
    if (kind === "camp") world.startAtCamp();
    const bot = createOpeningBot();
    const was: unknown[] = [];
    const state = (w: World, h: typeof me) => [
      h.pos.toArray(),
      w.giant.body.toArray(),
      w.opening?.built,
      w.opening?.logs.held,
      w.fighters.map((f) => f.pos.z),
      [...(w.camp?.broken.keys() ?? [])],
    ];
    const play = (i: ReturnType<typeof idle>) => {
      was.push(state(world, me));
      if (world.time > 4) Object.assign(i, kind === "camp" ? { y: 1 } : bot(world, me));
    };
    until(kind === "skip" ? 3 : 30, play);
    if (kind === "skip") {
      world.skipOpening();
      until(20, play);
    } else if (kind === "built") expect(world.opening!.built).toBe(1);
    const replay = readReplay(tape.save());
    const player = replayBare(replay);
    const now: unknown[] = [];
    while (!player.isOver) {
      now.push(state(player.stage.world, player.stage.me as typeof me));
      player.step();
    }
    // A note is played before the step it belongs to, so the one step at the skip is left out.
    const cut = (all: unknown[]) => JSON.stringify(all.filter((_, n) => Math.abs(n - 180) > 1));
    expect(now.length).toBe(was.length);
    expect(cut(now)).toBe(cut(was));
  }
});

test("who knows the hunt starts at the camp, and nothing else about it changes", () => {
  const one = visit(3, false);
  const two = visit(3, false);
  one.world.startAtCamp();
  expect(one.world.opening).toBeNull();
  expect(one.me.pos.distanceTo(CAMP.at)).toBeLessThan(15);
  expect(one.world.giant.body.z).toBe(two.world.giant.body.z);
  // Only before the first step, so nobody is carried back to it in the fight.
  two.until(1);
  const { x, z } = two.me.pos;
  two.world.startAtCamp();
  two.world.playOpening();
  expect(two.world.opening).toBeNull();
  expect([two.me.pos.x, two.me.pos.z]).toEqual([x, z]);
});

test("the wood counts once for the town, as goods the server takes", () => {
  const felled = woodFor(0, RUNTS.count);
  expect(isFelled(felled)).toBe(true);
  expect(fellSeconds(felled)).toBeLessThan(5);
  const town = newTown(0);
  const won = finishHunt(town, 0, "lost", 1, felled);
  expect(won.timber).toBe(RUNTS.count * 5);
  expect(woodFor(town.hunts, RUNTS.count)).toEqual({});
  expect(woodFor(0, 0)).toEqual({});
});
