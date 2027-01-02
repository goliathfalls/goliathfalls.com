import { afterEach, beforeEach, expect, test } from "bun:test";
import { serveTowns } from "../server/town";
import { partPrice } from "../src/sim/gear";
import { COST_GOODS, GOODS, type Good, noGoods } from "../src/sim/goods";
import { Hollow } from "../src/sim/hollow";
import { fellSeconds, isSmall, mainGood, SOURCES, sourceOf } from "../src/sim/monsters";
import { bodyGood, bulkOf, GIANTS, goal, isDone, LANDS, newRound } from "../src/sim/round";
import {
  bringHaul,
  build,
  finishHunt,
  giveAll,
  improve,
  newTown,
  price,
  progressOf,
  readTown,
  reward,
  setHunter,
  settle,
  type Town,
  walkOn,
} from "../src/sim/town";
import { T } from "../src/sim/tuning";
import { bulkText, goodsText } from "../src/town/goods";
import { INTROS } from "../src/words";

const small = SOURCES.filter(isSmall);

test("every land has a giant in the list, and every id is there once", () => {
  expect(new Set(SOURCES.map((s) => s.id)).size).toBe(SOURCES.length);
  expect(LANDS).toHaveLength(GIANTS.length);
  for (const [map, id] of GIANTS.entries()) {
    expect(sourceOf(id)).toMatchObject({ isGiant: true, name: LANDS[map] });
    expect(Object.values(bulkOf(map))).toEqual([400]);
  }
  expect(GIANTS.map(mainGood)).toEqual(["stone", "bronze", "oil"]);
  // Together they give everything there is.
  for (const g of GOODS) expect(SOURCES.some((s) => s.gives[g])).toBe(true);
});

test("nothing speaks of a small monster yet", () => {
  const said = JSON.stringify(INTROS).toLowerCase();
  for (const { id } of small) expect(said).not.toContain(id);
});

test("a giant that goes down pays in bulk, on top of plates and heart", () => {
  for (const [map, id] of GIANTS.entries())
    for (const ending of ["take", "spare", "lost"] as const) {
      const t = newTown(0);
      t.round = newRound(map);
      const before = { ...t.goods };
      const won = finishHunt(t, 3, ending, 0);
      const old = reward(3, ending);
      for (const g of GOODS) {
        const bulk = ending === "lost" ? 0 : (bulkOf(map)[g] ?? 0);
        expect(won[g]).toBe(old[g] + bulk);
        expect(t.goods[g]).toBe(before[g] + won[g]);
      }
      expect(t.fallen).toEqual(ending === "lost" ? {} : { [id]: 1 });
    }
  expect(reward(3, "take")).toEqual({ ...noGoods(), bronze: 90 + 150 });
});

test("one bulk is worth a hunt, and does not open a portal by itself", () => {
  // What a first hunt on the first land can bring at best, without the body.
  const t = newTown(0);
  finishHunt(t, 9, "take", 0);
  giveAll(t, 0);
  expect(t.round.given.stone).toBe(goal(t.round).stone);
  expect(t.round.phase).toBe("gather");
  // And on the second, one bulk pays the first three levels of the forge.
  const forge = [0, 1, 2].reduce((sum, l) => sum + price("forge", l).bronze, 0);
  expect(forge).toBeLessThanOrEqual(bulkOf(1).bronze!);
  expect(forge + price("forge", 3).bronze).toBeGreaterThan(bulkOf(1).bronze!);
});

test("small monsters pay for each one that fell, also in a lost hunt", () => {
  for (const kind of small) {
    const won = finishHunt(newTown(0), 0, "lost", 0, { [kind.id]: 7 });
    for (const g of GOODS) expect(won[g]).toBe(7 * (kind.gives[g] ?? 0));
  }
});

test("ever counts all that came in, and spending takes nothing off it", () => {
  const t = newTown(0);
  const all = { ...t.goods };
  const add = (more: Partial<Record<Good, number>>) => {
    for (const g of GOODS) all[g] += more[g] ?? 0;
  };
  add(finishHunt(t, 7, "spare", 0, { [small[1].id]: 4 }));
  add(bringHaul(t, { timber: 5, stone: 40, bronze: 6, hide: 0, oil: 8 }, 0));
  expect(t.ever).toEqual(all);
  expect(build(t, "forge", 0)).toBe("");
  settle(t, 30_000);
  add({ timber: 0, stone: 0 });
  const before = { ...t.ever };
  expect(improve(t, "barbs", 30_000)).toBe("");
  giveAll(t, 30_000);
  walkOn(t, 30_000);
  expect(t.ever).toEqual(before);
  for (const g of GOODS) expect(t.ever[g]).toBeGreaterThanOrEqual(all[g]);
});

test("what comes in by itself counts once, whether you look often or rarely", () => {
  const often = newTown(0);
  const rarely = newTown(0);
  for (let ms = 0; ms <= 2_000_000; ms += 1000) settle(often, ms);
  settle(rarely, 2_000_000);
  // Waiting alone fills the store and never brings the village further.
  for (const t of [often, rarely]) {
    expect(t.ever.timber).toBeCloseTo(400, 6);
    expect(t.goods.timber).toBeCloseTo(400, 6);
    expect(progressOf(t)).toEqual(noGoods());
  }
});

test("the village goes from 0 to 3 in each good and never back", () => {
  const t = newTown(0);
  for (const g of GOODS) {
    const seen = new Set<number>();
    let last = 0;
    for (let n = 0; n <= 5000; n += 10) {
      t.ever[g] = n;
      const now = progressOf(t)[g];
      expect(now).toBeGreaterThanOrEqual(last);
      seen.add(now);
      last = now;
    }
    expect([...seen]).toEqual([0, 1, 2, 3]);
  }
  // The first giant already shows.
  const first = newTown(0);
  finishHunt(first, 5, "take", 0);
  expect(progressOf(first)).toMatchObject({ timber: 0, stone: 0, bronze: 1 });
  bringHaul(first, { ...noGoods(), stone: 10 }, 0);
  expect(progressOf(first).stone).toBe(1);
});

const total = (h: Hollow) => h.deposits.reduce((sum, d) => sum + d.amount, 0);
test("a body holds mostly the good of its giant, and a little lamp oil", () => {
  for (const map of GIANTS.keys())
    for (const living of [false, true])
      for (let seed = 1; seed <= 50; seed++) {
        const own = bodyGood(map);
        const hall = new Hollow(seed, 1, 1, living, own);
        const held = noGoods();
        for (const d of hall.deposits) held[d.good] += d.amount;
        const sum = total(hall);
        // Before there were five goods, a body held 170, and 147 when its giant lived.
        expect(Math.abs(sum - (living ? 147 : 170))).toBeLessThanOrEqual(3);
        expect(held[own] / sum).toBeGreaterThan(0.5);
        if (own !== "oil") expect(held.oil / sum).toBeWithin(0.15, 0.25);
        expect(held.oil).toBeGreaterThan(0);
        expect(held.hide).toBe(0);
        // Every level has some of both, so a short trip does too.
        for (const area of hall.shafts.keys()) {
          const here = hall.deposits.filter((d) => d.area === area).map((d) => d.good);
          expect(here).toContain(own);
          expect(here).toContain("oil");
        }
      }
});

test("goods read as a list", () => {
  expect(goodsText(noGoods())).toBe("");
  expect(goodsText({ oil: 400 })).toBe("400 lamp oil");
  expect(goodsText({ bronze: 90, oil: 4.7 })).toBe("90 bronze and 4 lamp oil");
  expect(goodsText({ timber: 1, stone: 2, bronze: 3, hide: 4, oil: 5 })).toBe(
    "1 timber, 2 stone, 3 bronze, 4 hide and 5 lamp oil",
  );
  expect([...GIANTS.keys()].map(bulkText)).toEqual(["400 stone", "400 bronze", "400 lamp oil"]);
});

/** One town of every shape that a released or played version ever saved. They are made up. */
const begun = {
  version: 1,
  hunter: { name: "Ren", dye: "moss" },
  goods: { timber: 310.5, stone: 42, bronze: 75 },
  levels: { sawmill: 2, quarry: 1, store: 0, longhouse: 0, forge: 1, bell: 0 },
  queue: [{ id: "quarry", starts: 1000, ends: 31_000 }],
  at: 1000,
  hunts: 4,
  taken: 2,
  spared: 1,
};
const way = { version: 1, people: 1, given: { timber: 9, stone: 0, bronze: 0 }, spared: false };
const lance = { id: "hook-lance", hook: { barbs: 2, cable: 0, reel: 1 } };
const SHAPES = {
  "before maps": begun,
  "before friends": { ...begun, round: { ...way, map: 2, phase: "gather" } },
  "with a lance, before friends": {
    ...begun,
    round: { ...way, map: 1, phase: "portal" },
    gear: { weapons: [lance, null] },
  },
  "with a lance": {
    ...begun,
    round: { ...way, map: 2, phase: "hunt", friends: [0] },
    gear: { weapons: [lance, { id: "hook-lance", hook: { barbs: 0, cable: 0, reel: 0 } }] },
  },
  "with a hook": {
    ...begun,
    round: { ...way, map: 3, phase: "hunt", friends: [1] },
    gear: { hook: lance.hook, weapons: [{ id: "knives" }, null] },
  },
} as const;
const FALLEN: Record<keyof typeof SHAPES, Record<string, number>> = {
  // Three hunts are also one way through all lands, so each giant gets one.
  "before maps": { breakpalm: 1, keelpicker: 1, hushbill: 1 },
  "before friends": { breakpalm: 1, keelpicker: 1, hushbill: 1 },
  "with a lance, before friends": { breakpalm: 2, keelpicker: 1 },
  "with a lance": { breakpalm: 2, keelpicker: 1 },
  "with a hook": { breakpalm: 1, keelpicker: 1, hushbill: 1 },
};

for (const [name, old] of Object.entries(SHAPES))
  test(`a town ${name} keeps everything and gets the new fields`, () => {
    const text = JSON.stringify(old);
    const t = readTown(text)!;
    for (const key of ["version", "hunter", "levels", "queue", "at", "hunts", "taken", "spared"])
      expect(t[key as keyof Town] as unknown).toEqual(old[key as keyof typeof old]);
    expect(t.goods).toEqual({ ...old.goods, hide: 0, oil: 0 });
    if ("round" in old) expect(t.round).toMatchObject(old.round as object);
    if ("gear" in old) expect(t.gear.hook).toEqual(lance.hook);
    expect(t.fallen).toEqual(FALLEN[name as keyof typeof SHAPES]);
    // All that stands in the town, worked out by hand from its levels, the queue and the hook.
    const cost = (g: (typeof COST_GOODS)[number]) =>
      price("sawmill", 0)[g] +
      price("sawmill", 1)[g] +
      price("quarry", 0)[g] +
      price("quarry", 1)[g] +
      price("forge", 0)[g] +
      ("gear" in old ? 2 * partPrice(0)[g] + partPrice(1)[g] : 0);
    for (const g of COST_GOODS)
      expect(t.ever[g]).toBeGreaterThanOrEqual(
        old.goods[g] + cost(g) + (g === "bronze" ? 390 : 250),
      );
    expect(t.ever.stone).toBeGreaterThanOrEqual(400);
    expect(t.ever.oil).toBe(t.fallen.hushbill ? 400 : 0);
    // Reading it again changes nothing more.
    expect(readTown(JSON.stringify(t))).toEqual(t);
  });

test("the biggest town still fits in the name of a tab", () => {
  const t = newTown(1_800_000_000_000);
  for (const g of GOODS) t.ever[g] = t.goods[g] = 123_456.7890123456;
  for (const id of Object.keys(t.levels) as (keyof Town["levels"])[]) t.levels[id] = 5;
  t.queue = [0, 1, 2].map(() => ({ id: "longhouse", starts: t.at, ends: t.at + 480_000 }));
  for (let i = 0; i < 20; i++) t.fallen[`giant-of-later-${i}`] = 1000;
  setHunter(t, "Abcdefgh Ijklmno", "storm");
  // Browsers take a tab name of several megabytes.
  expect(JSON.stringify(t).length).toBeLessThan(2000);
});

test("a town is only refused for what is broken, and keeps what it does not know", () => {
  const t = newTown(0);
  const later = {
    ...t,
    goods: { ...t.goods, glass: 5 },
    fallen: { "giant-of-later": 2 },
    ever: { ...t.ever, glass: 9 },
    taken: 2,
    banner: "red",
  };
  expect(readTown(JSON.stringify(later)) as unknown).toEqual(later);
  for (const bad of [
    { goods: { ...t.goods, oil: -1 } },
    { fallen: [] },
    { fallen: { breakpalm: "x" } },
    { ever: null },
    { ever: { ...t.ever, stone: -5 } },
  ])
    expect(readTown(JSON.stringify({ ...t, ...bad }))).toBeNull();
});

test("a hunt won on an older version is made up for", () => {
  const t = newTown(0);
  finishHunt(t, 3, "take", 0);
  bringHaul(t, noGoods(), 0);
  walkOn(t, 0);
  // The older version lets Keelpicker fall and pays, but writes neither new field.
  const older = JSON.parse(JSON.stringify(t)) as Town;
  older.taken++;
  older.hunts++;
  older.goods.bronze += 1000;
  older.round.phase = "gather";
  const back = readTown(JSON.stringify(older))!;
  expect(back.fallen).toEqual({ breakpalm: 1, keelpicker: 1 });
  expect(back.ever.bronze).toBe(older.goods.bronze);
  expect(back.ever.stone).toBe(t.ever.stone);
});

test("a town far beyond the last land and the way round again count every giant", () => {
  const t = newTown(0);
  for (let i = 0; i < GIANTS.length; i++) {
    finishHunt(t, 1, "take", 0);
    bringHaul(t, noGoods(), 0);
    expect(walkOn(t, 0)).toBe("");
  }
  expect(isDone(t.round)).toBe(true);
  const every = Object.fromEntries(GIANTS.map((id) => [id, 1]));
  expect(t.fallen).toEqual(every);
  const { fallen, ever, ...old } = t;
  expect(readTown(JSON.stringify(old))?.fallen).toEqual(fallen);
  expect(readTown(JSON.stringify({ ...old, round: newRound() }))?.fallen).toEqual(every);
});

let clock = 0;
let server: ReturnType<typeof serveTowns>;
beforeEach(() => {
  clock = 1_000_000;
  server = serveTowns({ data: ":memory:", now: () => clock });
});
afterEach(() => server.stop());
async function post(action: string, key = "", body: unknown = {}) {
  const r = await fetch(`${server.url}/api/${action}`, {
    method: "POST",
    headers: key ? { authorization: `Bearer ${key}` } : {},
    body: JSON.stringify(body),
  });
  return { status: r.status, ...(await r.json()) };
}

test("the server works out what fallen monsters give", async () => {
  const { key } = await post("new");
  const felled = { [small[0].id]: small[0].most, [small[1].id]: 3 };
  await post("hunt", key);
  clock += 120_000;
  const { won, town } = await post("finish", key, { plates: 2, ending: "take", felled });
  expect(won).toEqual({ timber: 5 * small[0].most, stone: 400, bronze: 210, hide: 15, oil: 0 });
  expect(town.fallen).toEqual({ breakpalm: 1 });
  expect(town.ever.hide).toBe(15);
});

test("the server refuses monsters that cannot have fallen, and the hunt goes on", async () => {
  const { key } = await post("new");
  await post("hunt", key);
  clock += 120_000;
  const [{ id, most }] = small;
  for (const felled of [
    { [id]: most + 1 },
    { [id]: -1 },
    { [id]: 0.5 },
    { [id]: "3" },
    { breakpalm: 1 },
    { nobody: 1 },
    { constructor: 1 },
    [3],
    null,
    "many",
  ]) {
    const r = await post("finish", key, { plates: 0, ending: "lost", felled });
    expect([r.status, r.error]).toEqual([400, "Unknown monsters"]);
  }
  expect((await post("finish", key, { plates: 0, ending: "lost" })).status).toBe(200);
});

test("small monsters take time to bring down, on top of the plates", async () => {
  const felled = { [small[0].id]: 30 };
  const least = 2 * 4000 + fellSeconds(felled) * 1000;
  expect(fellSeconds(felled)).toBeGreaterThan(3);
  const { key } = await post("new");
  const lost = { plates: 2, ending: "lost", felled };
  await post("hunt", key);
  clock += Math.ceil(least) - 10;
  expect((await post("finish", key, lost)).error).toBe("That hunt was too short");
  clock += 20;
  expect((await post("finish", key, lost)).won).toMatchObject({ timber: 150, bronze: 60 });
  // Nobody who wins is ever refused for the small ones: they all fit in the shortest win.
  const all = Object.fromEntries(small.map((s) => [s.id, s.most]));
  expect(fellSeconds(all) + 9 * 4).toBeLessThan(60);
});

test("a page from before there were five goods still brings them home", async () => {
  const { key } = await post("new");
  await post("hunt", key);
  clock += 120_000;
  await post("finish", key, { plates: 0, ending: "take" });
  clock += 60_000;
  const old = await post("haul", key, { goods: { timber: 4, stone: 9, bronze: 0 } });
  expect(old.won).toEqual({ ...noGoods(), timber: 4, stone: 9 });
  clock += 60_000;
  const now = await post("haul", key, { goods: { ...noGoods(), stone: 5, oil: 7 } });
  expect(now.won).toEqual({ ...noGoods(), stone: 5, oil: 7 });
  // Lamp oil counts toward what one can carry in the time.
  clock += 1000;
  expect((await post("haul", key, { goods: { ...noGoods(), oil: 90 } })).status).toBe(409);
  expect((await post("haul", key, { goods: { ...noGoods(), oil: -1 } })).status).toBe(400);
});

test("the sea takes half of every good", () => {
  const hall = new Hollow(1, 1, 1);
  hall.carried.oil = 9;
  while (hall.outcome === "fighting") {
    for (const s of hall.spirits) s.patience = 99;
    hall.step();
  }
  expect(hall.carried.oil).toBe(Math.floor(9 * T.hollow.saved));
});
