import { expect, test } from "bun:test";
import { noGoods } from "../src/sim/goods";
import {
  BUILDING_IDS,
  build,
  buildSeconds,
  capacity,
  cleanName,
  finishHunt,
  income,
  isUntried,
  newTown,
  perks,
  price,
  QUEUE,
  readTown,
  setHunter,
  settle,
} from "../src/sim/town";
import { World } from "../src/sim/world";

test("looking often or rarely gives the same town", () => {
  const often = newTown(0);
  const rarely = newTown(0);
  for (const t of [often, rarely]) expect(build(t, "sawmill", 0)).toBe("");
  for (let ms = 0; ms <= 100_000; ms += 250) settle(often, ms);
  settle(rarely, 100_000);
  expect(often.levels).toEqual(rarely.levels);
  expect(often.goods.timber).toBeCloseTo(rarely.goods.timber, 6);
  // 15 seconds by hand, then 85 with the sawmill.
  expect(rarely.goods.timber).toBeCloseTo(80 + 15 * 0.5 + 85 * 1.1, 6);
});

test("the builders work one job after another and the queue has an end", () => {
  const t = newTown(0);
  t.goods = { ...noGoods(), timber: 5000, stone: 5000, bronze: 5000 };
  for (let i = 0; i < QUEUE; i++) expect(build(t, "sawmill", 0)).toBe("");
  expect(build(t, "quarry", 0)).toBe("The builders are busy");
  expect(t.queue.map((j) => j.ends / 1000)).toEqual([15, 45, 105]);
  expect(t.goods.timber).toBe(
    5000 - [0, 1, 2].reduce((sum, level) => sum + price("sawmill", level).timber, 0),
  );
  settle(t, 45_000);
  expect(t.levels.sawmill).toBe(2);
  expect(t.queue).toHaveLength(1);
});

test("a refused building costs nothing", () => {
  const t = newTown(0);
  const before = { ...t.goods };
  expect(build(t, "forge", 0)).toBe("Needs more stone and bronze");
  expect(t.goods).toEqual(before);
  t.levels.forge = 5;
  expect(build(t, "forge", 0)).toBe("Fully built");
});

test("the store fills up, and a reward may go over it", () => {
  const t = newTown(0);
  settle(t, 86_400_000);
  expect(t.goods.timber).toBe(capacity(t));
  finishHunt(t, 7, "spare", 86_400_000);
  const over = t.goods.timber;
  expect(over).toBe(capacity(t) + 250);
  settle(t, 90_000_000);
  expect(t.goods.timber).toBe(over);
});

test("a clock that jumps back takes nothing away", () => {
  const t = settle(newTown(100_000), 200_000);
  const had = t.goods.timber;
  settle(t, 50_000);
  expect(t.goods.timber).toBe(had);
  expect(t.at).toBe(200_000);
});

test("one won hunt pays for a building that helps in the next", () => {
  const t = newTown(0);
  finishHunt(t, 3, "take", 180_000);
  expect(build(t, "forge", 180_000)).toBe("");
  settle(t, 180_000 + buildSeconds("forge", 0) * 1000);
  expect(perks(t).tear).toBeCloseTo(1.08);
});

test("a whole town can be built within an evening of play", () => {
  const t = newTown(0);
  let now = 0;
  // A hunt every four minutes. In between, the player orders whatever is possible.
  while (BUILDING_IDS.some((id) => t.levels[id] < 5) && now < 6 * 3_600_000) {
    now += 5_000;
    settle(t, now);
    for (const id of BUILDING_IDS) build(t, id, now);
    if (now % 240_000 === 0) finishHunt(t, 4, "take", now);
  }
  const hours = now / 3_600_000;
  console.log(`Everything built after ${hours.toFixed(1)} h and ${t.hunts} hunts`);
  expect(hours).toBeGreaterThan(1);
  expect(hours).toBeLessThan(5);
  expect(income(t).timber).toBeCloseTo(3.5);
});

test("names stay clean and broken saves are refused", () => {
  expect(cleanName("  <b>Zoë</b>  O'Neil-3 ")).toBe("bZoëb O'Neil-");
  const t = newTown(0);
  expect(setHunter(t, "7", "storm")).not.toBe("");
  expect(setHunter(t, "Ren", "toString")).not.toBe("");
  expect(setHunter(t, "Ren", "moss")).toBe("");
  expect(readTown(JSON.stringify(t))).toEqual(t);
  for (const bad of [
    null,
    "",
    "{",
    "{}",
    "[]",
    JSON.stringify({ ...t, goods: {} }),
    JSON.stringify({ ...t, queue: [{ id: "castle", starts: 0, ends: 1 }] }),
  ])
    expect(readTown(bad)).toBeNull();
});

test("a building finished during a hunt helps at once, and only once", () => {
  const w = new World(1);
  const before = w.reserves;
  w.supply({ reserves: 15, tear: 1.08, cooldown: 2 });
  w.supply({ reserves: 15, tear: 1.08, cooldown: 2 });
  expect(w.reserves).toBe(before + 15);
  w.supply({ reserves: 30, tear: 1.16, cooldown: 4 });
  expect(w.reserves).toBe(before + 30);
});

test("a town whose hunter has no name yet hunts, is paid, and is then no longer untried", () => {
  const t = newTown(0);
  expect(isUntried(t)).toBe(true);
  expect(finishHunt(t, 5, "take", 120_000)).toMatchObject({ bronze: 300 });
  const kept = readTown(JSON.stringify(t))!;
  expect(kept).toMatchObject({ hunter: null, hunts: 1 });
  expect(isUntried(kept)).toBe(false);
});
