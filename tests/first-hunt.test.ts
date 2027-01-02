/** A village's very first hunt is milder than the later ones, and only that one. */
import { expect, test } from "bun:test";
import { Vector3 } from "three";
import { Bare, Recorder, readReplay } from "../src/replay";
import { createBot } from "../src/sim/bot";
import { type Input, idle } from "../src/sim/fighter";
import type { Giant, Plate } from "../src/sim/giant";
import { T } from "../src/sim/tuning";
import { World, type WorldEvent } from "../src/sim/world";
import { newcomer, oneButton, type Player } from "./players";

const SEEDS = [201, 202, 203, 204, 205, 206];

function play(seed: number, player: Player, isFirst = true) {
  const world = new World(seed, 0, T.company.size, isFirst);
  const me = world.join()!;
  while (world.outcome === "fighting" && world.time < 600) {
    world.send(me.id, player(world, me));
    world.step();
  }
  return world;
}

/** Breakpalm alone with one hunter who does nothing, until `done` or for this long. */
function alone(isFirst: boolean) {
  const world = new World(1, 0, 1, isFirst);
  const me = world.join()!;
  const g = world.giant as Giant;
  const events: WorldEvent[] = [];
  const own = world as unknown as { tear(p: Plate, pull: number, share: number): void };
  return {
    world,
    me,
    g,
    events,
    cut: (p: Plate, share: number) => own.tear(p, p.toughness * share, 1),
    wait: (seconds: number, input: Partial<Input> = {}) => {
      for (let i = 0; i < seconds * 60; i++) {
        world.send(me.id, { ...idle(), look: new Vector3(0, 0, -1), ...input });
        world.step();
        events.push(...world.events);
      }
    },
  };
}

test("most newcomers win their first hunt, and most lose a later one", () => {
  const won = (isFirst: boolean) =>
    SEEDS.filter((s) => play(s, newcomer(s), isFirst).outcome === "won").length;
  expect(won(true)).toBeGreaterThanOrEqual(4);
  expect(won(false)).toBeLessThan(3);
}, 60_000);

test("the first hunt is still lost by standing still and by one button", () => {
  const players = [() => idle(), oneButton("tap"), oneButton("hold"), oneButton("tap", null, true)];
  for (const player of players) expect(play(201, player).outcome).toBe("lost");
}, 60_000);

test("the first hunt is no quick win for somebody who knows the fight", () => {
  for (const seed of SEEDS) {
    const { outcome, time } = play(seed, createBot());
    expect(outcome).toBe("won");
    expect(time).toBeGreaterThan(70);
  }
}, 60_000);

for (const isFirst of [true, false])
  test(`cuts spread over its legs ${isFirst ? "bring it down" : "do nothing"} in a ${isFirst ? "first" : "later"} hunt`, () => {
    const f = alone(isFirst);
    for (const p of f.g.holds) f.cut(p, 0.45);
    f.wait(6);
    expect(f.events.some((e) => e.type === "knees")).toBe(false);
    for (const p of f.g.holds) f.cut(p, 0.1);
    f.wait(6);
    expect(f.g.holds.some((p) => p.broken)).toBe(false);
    expect(f.events.some((e) => e.type === "knees")).toBe(isFirst);
  });

test("in the first hunt a wound costs it ground", () => {
  const after = (isFirst: boolean) => {
    const f = alone(isFirst);
    f.cut(f.g.holds[0], 1);
    f.wait(20);
    return f.g.body.z;
  };
  expect(after(false) - after(true)).toBeGreaterThan(1);
});

test("it says once that the town is near, and the last stretch is the slowest", () => {
  const arrive = (isFirst: boolean) => {
    const f = alone(isFirst);
    let late = 0;
    let warned = 0;
    while (f.world.outcome === "fighting" && f.world.time < 600) {
      f.wait(1 / 60);
      const left = T.field.town - f.g.body.z;
      if (left < T.first.near) late += T.step;
      if (!warned && f.events.some((e) => e.type === "near")) warned = left;
    }
    return { late, warned, times: f.events.filter((e) => e.type === "near").length };
  };
  const first = arrive(true);
  const later = arrive(false);
  expect(first.times).toBe(1);
  expect(first.warned).toBeGreaterThan(T.first.near - 8);
  expect(first.late).toBeGreaterThan(30);
  expect(later.times).toBe(0);
  expect(first.late).toBeGreaterThan(later.late * 1.1);
}, 60_000);

test("a saved hunt remembers whether it was the first, and an older file was not", () => {
  const world = new World(5, 0, 20, true);
  world.join();
  const tape = new Recorder(world, 5, "test");
  for (let i = 0; i < 30; i++) {
    world.send(world.fighters.find((f) => f.driver === "person")!.id, idle());
    world.step();
  }
  const text = tape.save();
  const saved = readReplay(text);
  expect(saved.isFirst).toBe(true);
  expect(new Bare(saved).world.isFirst).toBe(true);
  const { isFirst, ...older } = JSON.parse(text);
  expect(isFirst).toBe(true);
  const read = readReplay(JSON.stringify(older));
  expect(read.isFirst).toBe(false);
  expect(new Bare(read).world.isFirst).toBe(false);
});
