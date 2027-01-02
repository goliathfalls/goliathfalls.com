import { expect, test } from "bun:test";
import { getHeapStatistics } from "node:v8";
import { type Around, Counter, type Game, HANGS } from "../src/numbers/counter";
import { errorOf } from "../src/numbers/errors";
import {
  EDGES,
  KILLERS,
  MOST_ERRORS,
  MOST_HUNTS,
  MOVES,
  PACE,
  REPORT_LIMIT,
  type Report,
  STEPS,
  type StepName,
  VISIT_PAUSE,
  VISITS,
} from "../src/numbers/format";
import { bit, type Heard, Hunt, hearInside, hearOutside } from "../src/numbers/hunt";
import { openNumbers } from "../src/numbers/open";
import {
  hasTools,
  playerOf,
  refuses,
  siteOf,
  TOOLS,
  tagOf,
  withoutMarks,
} from "../src/numbers/origin";
import { binOf, cardOf, Pace, Place, pixelsOf, Screen } from "../src/numbers/pictures";
import { LONGEST, newVisit, type Origin, Visit } from "../src/numbers/visit";
import { createBot } from "../src/sim/bot";
import { type Fighter, type Input, idle } from "../src/sim/fighter";
import { Hollow } from "../src/sim/hollow";
import { createHollowBot } from "../src/sim/hollow-bot";
import { Inside, WAYS } from "../src/sim/inside";
import { createInsideBot } from "../src/sim/inside-bot";
import { createKeelpickerBot } from "../src/sim/keelpicker-bot";
import { World } from "../src/sim/world";

const ORIGIN: Origin = { player: "person", device: "desktop", site: "x.com", tag: "trailer" };
const stepsOf = (bits: number) => STEPS.filter((s) => bits & bit(s));
const settle = () => new Promise((done) => setTimeout(done, 0));

/** One tab, whose clock only moves when told. */
function tab() {
  const t = {
    now: 1_800_000_000_000,
    clock: 0,
    hidden: false,
    kept: null as string | null,
    status: 204,
    /** While set, answers wait here. */
    waiting: null as (() => void)[] | null,
    posts: [] as { report: Report; text: string; stop: AbortSignal }[],
    hunts: 0,
    timers: [] as { at: number; run: () => void }[],
    around: null as unknown as Around,
  };
  t.around = {
    version: "2027-01-02 a42c944",
    now: () => t.now,
    clock: () => t.clock,
    isHidden: () => t.hidden,
    read: () => t.kept,
    keep: (text) => {
      t.kept = text;
    },
    post: (text, stop) => {
      t.posts.push({ report: JSON.parse(text), text, stop });
      if (t.status === 0) return Promise.reject(new TypeError("offline"));
      const { waiting, status } = t;
      return waiting
        ? new Promise((done) => waiting.push(() => done(status)))
        : Promise.resolve(status);
    },
    soon: (run) => run(),
    after: (ms, run) => {
      const timer = { at: t.now + ms, run };
      t.timers.push(timer);
      return () => {
        t.timers = t.timers.filter((x) => x !== timer);
      };
    },
  };
  return t;
}
type Tab = ReturnType<typeof tab>;

async function open(t: Tab, { isTown = false, isOn = true, origin = ORIGIN, isShown = true } = {}) {
  const counter = new Counter(t.around, origin, isOn);
  if (isShown) counter.shown();
  counter.join({ ready: Promise.resolve(), read: () => ({ hunts: t.hunts }) }, isTown);
  await settle();
  return counter;
}
function wait(t: Tab, counter: Counter, seconds: number, isActive = true) {
  for (let i = 0; i < seconds; i++) {
    t.now += 1000;
    for (const timer of t.timers.filter((x) => x.at <= t.now)) timer.run();
    if (isActive) counter.touch();
    counter.tick();
  }
}
const last = (t: Tab) => t.posts.at(-1)!.report;

function game(counter: Counter, world: World, more: Partial<Game> = {}) {
  const g = {
    world,
    hall: null as Inside | null,
    me: world.join()!,
    view: { yaw: 0, pitch: 0, active: false },
    quality: { lowered: 0 },
    step(input: Input) {
      const rules = g.hall ?? world;
      rules.send(g.me.id, counter.hold(input));
      rules.step();
      counter.step(rules, g.me);
      return rules.events as readonly Heard[];
    },
    enter(hall: Inside) {
      g.hall = hall;
      g.me = hall.fighters[0];
    },
    leave() {
      g.hall = null;
      g.me = world.fighters.find((f) => f.driver === "person")!;
      if (world.outcome !== "calm") world.rest();
    },
  };
  counter.watch({
    world,
    hall: () => g.hall,
    view: g.view,
    quality: g.quality,
    card: () => "apple",
    pixels: () => 4,
    ...more,
  });
  return g;
}

/** Counts on its own what the events say, to hold against the report. */
function tally() {
  const moves = MOVES.map(() => 0);
  const seen = { moves, plates: 0, deaths: 0, hasMoves: false, hooked: false, cut: false };
  return {
    seen,
    hear(events: readonly Heard[], me: Fighter) {
      if (events.some((e) => e.type === "begin")) seen.hasMoves = true;
      for (const e of events) {
        const mine = e.who === me.id;
        if (e.type === "rip") seen.plates++;
        if (e.type === "fell" && mine) seen.deaths++;
        if (e.type === "hook" && me.hook) seen.hooked = true;
        if (!mine) continue;
        if (e.type === "begin") moves[(MOVES as readonly unknown[]).indexOf(e.move)]++;
        if (e.type === "blow") seen.cut = true;
        if ((e.type === "strike" || e.type === "haul") && !seen.hasMoves)
          moves[MOVES.indexOf(e.type)]++;
        if (e.hit === true || e.caught === true) seen.cut = true;
      }
    },
  };
}

for (const map of [0, 1])
  test(`a whole hunt on map ${map + 1} is counted as its events say`, async () => {
    const t = tab();
    const counter = await open(t);
    const world = new World(1, map);
    const g = game(counter, world);
    const bot = map === 1 ? createKeelpickerBot() : createBot();
    const { seen, hear } = tally();
    const reached: StepName[] = [];
    const note = () => {
      for (const s of stepsOf(counter.visit!.steps)) if (!reached.includes(s)) reached.push(s);
    };
    note();
    for (let i = 0; i < 900 * 60 && world.outcome === "fighting"; i++) {
      hear(g.step(bot(world, g.me)), g.me);
      note();
      if (i === 600) g.quality.lowered++;
    }
    expect(world.outcome).toBe("won");
    const outside = world.time;
    const choice = map === 1 ? "spare" : "take";
    const hall = new Inside(1, 1, 60, WAYS[map]);
    g.enter(hall);
    const inside = createInsideBot(choice);
    let fell = 0;
    for (let i = 0; i < 900 * 60 && hall.outcome === "fighting"; i++) {
      for (const e of g.step(inside(hall, g.me))) if (e.type === "fell" && e.who === 0) fell++;
      note();
    }
    expect(hall.outcome).toBe(choice);
    // Nothing goes out inside a step. The next second sends the end of the hunt.
    expect(t.posts).toHaveLength(0);
    wait(t, counter, 1);
    expect(t.posts).toHaveLength(1);
    const [hunt] = last(t).hunts;
    expect(hunt).toMatchObject({
      n: 0,
      map,
      ending: choice,
      outside: Math.round(outside),
      within: Math.round(hall.time),
      plates: seen.plates,
      moves: seen.moves,
      lowered: 1,
      firstDrop: 10,
    });
    expect(hunt.deaths).toHaveLength(KILLERS.length);
    expect(hunt.deaths[KILLERS.indexOf("unknown")]).toBe(seen.deaths);
    expect(hunt.deaths[KILLERS.indexOf("inside")]).toBe(fell);
    expect(seen.plates).toBeGreaterThan(0);
    expect(seen.moves.reduce((a, b) => a + b)).toBeGreaterThan(0);
    expect(hunt.weapon).toBe(seen.hasMoves ? "knives" : "hook");

    g.leave();
    g.step(idle());
    note();
    const expected: StepName[] = ["opened", "hunt"];
    if (seen.hooked) expected.push("hook");
    if (seen.cut) expected.push("cut");
    expected.push("plate", "open", "inside", "heart", "fell", "out");
    expect(stepsOf(counter.visit!.steps)).toEqual(expected);
    expect(reached.slice(-5)).toEqual(["open", "inside", "heart", "fell", "out"]);

    // The small dungeon afterwards changes nothing about the hunt.
    const before = JSON.stringify(counter.visit!.hunts[0].what.report);
    const hollow = new Hollow(3, 1, 1);
    g.enter(hollow);
    const dig = createHollowBot(1);
    for (let i = 0; i < 200 * 60 && hollow.outcome === "fighting"; i++) g.step(dig(hollow, g.me));
    expect(JSON.stringify(counter.visit!.hunts[0].what.report)).toBe(before);
  });

test("whoever comes back to a fallen giant reaches no step of a hunt", async () => {
  const t = tab();
  t.hunts = 3;
  const counter = await open(t);
  const world = new World(1);
  const g = game(counter, world);
  world.giant.chest.broken = true;
  g.leave();
  for (let i = 0; i < 600; i++) g.step({ ...idle(), y: 1, hook: i % 40 === 0, strike: i % 2 > 0 });
  const hollow = new Hollow(3, 1, 1);
  g.enter(hollow);
  const dig = createHollowBot(1);
  for (let i = 0; i < 200 * 60 && hollow.outcome === "fighting"; i++) g.step(dig(hollow, g.me));
  g.leave();
  g.step(idle());
  expect(stepsOf(counter.visit!.steps)).toEqual(["opened"]);
  expect(counter.visit!.hunts).toHaveLength(0);
});

test("moves count when they begin, once, and only those of the own hunter", () => {
  const hunt = new Hunt(0, 0, "knives");
  const me = { id: 2, hook: null };
  hearOutside(
    hunt,
    [
      { type: "strike", who: 2, hit: false },
      { type: "begin", who: 2, move: "quick" },
      { type: "begin", who: 5, move: "heavy" },
      { type: "whiff", who: 2, move: "quick" },
      { type: "warn", who: null },
      { type: "blow", who: 5, move: "heavy" },
    ],
    me,
  );
  expect(stepsOf(hunt.steps)).toEqual([]);
  hearOutside(
    hunt,
    [
      { type: "begin", who: 2, move: "wrench" },
      { type: "begin", who: 2, move: "somersault" },
      { type: "blow", who: 2, move: "wrench" },
      { type: "haul", who: 2, caught: true },
      { type: "stage" },
      { type: "rip" },
      { type: "rip", who: 5 },
      { type: "hook" },
    ],
    me,
  );
  const expected = MOVES.map((m) => (m === "quick" || m === "wrench" ? 1 : 0));
  expect(hunt.report.moves).toEqual(expected);
  expect(hunt.report.plates).toBe(2);
  expect(hunt.report.weapon).toBe("knives");
  expect(stepsOf(hunt.steps)).toEqual(["cut", "plate"]);
  hearOutside(hunt, [{ type: "hook" }, { type: "won" }], { id: 2, hook: {} });
  expect(stepsOf(hunt.steps)).toEqual(["hook", "cut", "plate", "open"]);
});

test("without moves, strikes and hauls count", () => {
  const hunt = new Hunt(0, 1, "sword");
  const me = { id: 0, hook: null };
  hearOutside(
    hunt,
    [
      { type: "strike", who: 0, hit: false },
      { type: "strike", who: 1, hit: true },
      { type: "haul", who: 0, caught: false },
      { type: "haul", who: 0, caught: false },
    ],
    me,
  );
  expect(hunt.report.weapon).toBe("hook");
  expect(hunt.report.moves).toEqual(MOVES.map((m) => (m === "strike" ? 1 : m === "haul" ? 2 : 0)));
  expect(hunt.steps).toBe(0);
  hearOutside(hunt, [{ type: "haul", who: 0, caught: true }], me);
  expect(stepsOf(hunt.steps)).toEqual(["cut"]);
  hearOutside(hunt, [{ type: "lost", why: "company" }, { type: "rip" }], me);
  expect(hunt.report.ending).toBe("company");
  expect(hunt.report.plates).toBe(0);
});

test("a death counts for what hurt last", () => {
  const hunt = new Hunt(0, 1);
  const me = { id: 0, hook: null };
  const deaths = () => Object.fromEntries(KILLERS.map((k, i) => [k, hunt.report.deaths[i]]));
  hearOutside(
    hunt,
    [
      { type: "hurt", who: 0, by: "ring" },
      { type: "hurt", who: 0, by: "roll" },
      { type: "hurt", who: 1, by: "gulp" },
      { type: "fell", who: 0 },
      { type: "fell", who: 1 },
      { type: "fell", who: 0 },
      { type: "hurt", who: 0, by: "meteor" },
      { type: "fell", who: 0 },
    ],
    me,
  );
  hearInside(
    hunt,
    [
      { type: "hurt", who: 0 },
      { type: "fell", who: 0 },
      { type: "fell", who: 1 },
      { type: "strike", who: 0, hit: true },
      { type: "rip" },
      { type: "lost" },
    ],
    me,
  );
  expect(hunt.report.deaths).toHaveLength(KILLERS.length);
  expect(deaths()).toMatchObject({ roll: 1, ring: 0, gulp: 0, unknown: 2, inside: 1 });
  expect(hunt.report.plates).toBe(0);
  expect(hunt.report.ending).toBe("inside");
});

test("time without input and without turning counts as idle after one second", async () => {
  const counter = await open(tab());
  const g = game(counter, new World(1));
  g.view.active = true;
  const run = (seconds: number, input = idle(), turn = 0) => {
    for (let i = 0; i < seconds * 60; i++) {
      g.view.yaw += turn;
      // The aimed look shifts by itself.
      input.look.x = i / 1000;
      g.step(input);
    }
  };
  const report = () => counter.visit!.hunts[0].what.report;
  run(3, { ...idle(), y: 1 });
  run(3, { ...idle(), brace: true });
  run(3, idle(), 0.01);
  expect(report().idle).toBe(0);
  run(5);
  expect(report().idle).toBeCloseTo(4, 1);
  run(0.5, { ...idle(), strike: true });
  run(0.9);
  expect(report().idle).toBeCloseTo(4, 1);
  g.enter(new Inside(1, 1, 5));
  run(3);
  expect(report().within).toBeCloseTo(3, 1);
  expect(report().idle).toBeGreaterThan(6.5);
});

test("each time falls into the count below its upper edge", () => {
  expect(binOf(0)).toBe(0);
  for (const [i, edge] of EDGES.entries()) {
    expect(binOf(edge)).toBe(i);
    expect(binOf(edge + 0.01)).toBe(i + 1);
  }
  expect(binOf(16.67)).toBe(EDGES.indexOf(16.8));
  const place = new Place("shore", 1);
  place.add(16.7, 4);
  place.add(250, 0.5);
  const r = place.report();
  expect(r.gaps).toHaveLength(EDGES.length + 1);
  expect(r.gaps[8]).toBe(1);
  expect(r.gaps[EDGES.length]).toBe(1);
  expect(r.works[3]).toBe(1);
  expect(r.works[0]).toBe(1);
  expect(r).toMatchObject({ pictures: 2, work: 4.5, longestGap: 250, longestWork: 4 });
});

test("pictures count only while the game runs, and not right after loading or a pause", () => {
  const pace = new Pace();
  const draw = (at: number, isLive = true) => {
    pace.begin(1000);
    return pace.end(at, 1003, isLive);
  };
  expect(draw(0)).toBe(false);
  expect(draw(1990)).toBe(false);
  expect(draw(2010)).toBe(true);
  expect([pace.gap, pace.work]).toEqual([20, 3]);
  expect(draw(2030, false)).toBe(false);
  expect(draw(9000)).toBe(false);
  expect(draw(9016)).toBe(true);
  pace.rest();
  expect(draw(20_000)).toBe(false);
  expect(draw(20_016)).toBe(true);
});

test("the start counts once in a visit, on a page that stays and was in sight", async () => {
  const t = tab();
  const picture = (c: Counter, at: number) => {
    t.clock = at;
    c.begin(at);
    c.end(false);
  };
  const first = await open(t);
  picture(first, 900);
  picture(first, 1000.4);
  // This page leads on to another one, so its start is none.
  first.leave();
  expect(last(t)).toMatchObject({ ready: 0, entering: 0 });

  const second = await open(t);
  picture(second, 700);
  picture(second, 800.4);
  second.stay();
  second.press();
  picture(second, 820);
  picture(second, 1010.4);
  second.press();
  picture(second, 5000);
  picture(second, 6000);
  t.now += PACE;
  second.leave();
  expect(last(t)).toMatchObject({ ready: 800, entering: 210 });

  // The next page comes out of the browser's memory and is faster.
  const third = await open(t);
  third.stay();
  picture(third, 50);
  picture(third, 60);
  t.now += PACE;
  third.touch();
  third.leave();
  expect(last(t).ready).toBe(800);
});

test("a start out of sight is not timed", async () => {
  const t = tab();
  t.hidden = true;
  const counter = await open(t);
  counter.stay();
  t.hidden = false;
  counter.press();
  t.clock = 5000;
  counter.begin(5000);
  counter.leave();
  t.clock = 90_000;
  counter.begin(90_000);
  t.now += PACE;
  counter.leave();
  expect(t.posts.every(({ report }) => report.ready === 0 && report.entering === 0)).toBe(true);
});

test("the speed of the screen is the most common one, once enough was seen", () => {
  const rate = (gap: number, count = 400) => {
    const screen = new Screen();
    for (let i = 0; i < count; i++) screen.add(i % 5 === 0 ? gap * 2 : gap);
    return screen.rate;
  };
  expect(rate(16.7, 299)).toBe(0);
  expect(rate(16.7)).toBe(60);
  expect(rate(6.94)).toBe(144);
  expect(rate(8.33)).toBe(120);
  expect(rate(33.3)).toBe(30);
  expect(rate(2.08)).toBe(480);
});

test("only the maker of a graphics card is kept", () => {
  const cards = {
    "ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)": "apple",
    "ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)": "intel",
    "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)": "nvidia",
    "ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11 vs_5_0 ps_5_0, D3D11)": "amd",
    "ANGLE (ATI Technologies Inc., AMD Radeon Pro 5500M OpenGL Engine, OpenGL 4.1)": "amd",
    "Adreno (TM) 650": "adreno",
    "Mali-G78": "mali",
    "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)": "software",
    "llvmpipe (LLVM 15.0.7, 256 bits)": "software",
    "PowerVR Rogue GE8320": "other",
    "WebKit WebGL": "unknown",
    "": "unknown",
  } as const;
  for (const [name, card] of Object.entries(cards)) expect(cardOf(name)).toBe(card);
  expect(pixelsOf(1920, 1080)).toBe(4);
});

test("pictures go to the place they were drawn in", async () => {
  const t = tab();
  const counter = await open(t);
  const world = new World(1, 2);
  const g = game(counter, world);
  let at = 0;
  const draw = (count: number, isLive = true) => {
    for (let i = 0; i < count; i++) {
      at += 10;
      counter.begin(at);
      t.clock += 5;
      counter.end(isLive);
    }
  };
  draw(600);
  draw(50, false);
  world.outcome = "won";
  draw(11);
  g.enter(new Inside(1, 1, 1));
  draw(20);
  g.enter(new Hollow(1, 1, 1));
  draw(30);
  g.leave();
  draw(40);
  t.hidden = true;
  draw(50);
  t.hidden = false;
  counter.leave();
  const r = last(t);
  expect(r).toMatchObject({ card: "apple", screen: 100, pixels: 4 });
  expect(r.places.map((p) => [p.place, p.map, p.pictures])).toEqual([
    ["shore", 2, 400],
    ["fall", 2, 10],
    ["inside", 2, 20],
    ["hollow", 2, 30],
    ["calm", 2, 40],
  ]);
  expect(r.places[1].work).toBe(50);
});

test("a visit lasts over page loads, until a long pause or twenty hours", async () => {
  const t = tab();
  const first = (await open(t)).visit!.visit;
  expect(Number.isSafeInteger(first) && first >= 0 && first < VISITS).toBe(true);
  expect(new Set(Array.from({ length: 50 }, newVisit)).size).toBe(50);
  t.now += VISIT_PAUSE - 1000;
  expect((await open(t)).visit!.visit).toBe(first);
  t.now += VISIT_PAUSE + 1000;
  const second = (await open(t)).visit!.visit;
  expect(second).not.toBe(first);

  const began = t.now;
  while (t.now - began < LONGEST) {
    t.now += VISIT_PAUSE / 2;
    expect((await open(t)).visit!.visit).toBe(second);
  }
  t.now += 1000;
  expect((await open(t)).visit!.visit).not.toBe(second);

  // The same on a page that stayed open.
  const counter = await open(t);
  const third = counter.visit!.visit;
  t.now += VISIT_PAUSE + 1000;
  counter.tick();
  counter.leave();
  expect(t.posts).toHaveLength(0);
  counter.touch();
  expect(counter.visit!.visit).not.toBe(third);
  expect(counter.visit!.origin).toMatchObject({ site: "", tag: "" });

  for (const broken of ["{", "null", "{}", '{"visit":1}']) {
    t.kept = broken;
    expect((await open(t)).visit!.steps).toBe(bit("opened"));
  }
});

test("a visit goes on over pages: origin, steps, hunts and places", async () => {
  const t = tab();
  const a = await open(t);
  const g = game(a, new World(1, 1), { weapon: "knives" });
  for (let i = 0; i < 180; i++) g.step(idle());
  for (let i = 0; i <= 300; i++) {
    a.begin(i * 10);
    a.end(true);
  }
  wait(t, a, 5);
  a.leave();
  await settle();
  const one = last(t);
  expect(one.hunts[0]).toMatchObject({ n: 0, ending: "going", weapon: "knives", outside: 3 });

  const later: Origin = { ...ORIGIN, site: "", tag: "other" };
  const b = await open(t, { isTown: true, origin: later });
  // The hunt was left, not finished.
  expect(stepsOf(b.visit!.steps)).toEqual(["opened", "hunt"]);
  const h = game(b, new World(1, 1));
  for (let i = 0; i < 60; i++) h.step(idle());
  for (let i = 0; i <= 250; i++) {
    b.begin(i * 10);
    b.end(true);
  }
  h.world.events = [{ type: "lost", why: "town" }];
  b.step(h.world, h.me);
  wait(t, b, 1);
  const two = last(t);
  expect(two).toMatchObject({ visit: one.visit, site: "x.com", tag: "trailer", seconds: 6 });
  expect(stepsOf(two.steps)).toEqual(["opened", "hunt", "again"]);
  // Only what changed since the last report arrived.
  expect(two.hunts.map((x) => [x.n, x.ending])).toEqual([[1, "town"]]);
  expect(two.places[0].pictures).toBe(one.places[0].pictures + 51);
  await settle();

  const c = await open(t, { isTown: true, origin: { ...later, player: "computer" } });
  expect(stepsOf(c.visit!.steps)).toContain("town");
  c.leave();
  expect(last(t)).toMatchObject({ player: "computer", hunts: [], places: [], card: "apple" });
});

test("an earlier hunt of the town makes the town and the next hunt count", async () => {
  const t = tab();
  const fresh = await open(t, { isTown: true });
  expect(stepsOf(fresh.visit!.steps)).toEqual(["opened"]);
  t.hunts = 2;
  const known = await open(t, { isTown: true });
  expect(stepsOf(known.visit!.steps)).toEqual(["opened", "town"]);
  game(known, new World(1)).step(idle());
  expect(stepsOf(known.visit!.steps)).toEqual(["opened", "hunt", "town", "again"]);
});

test("site and tag say where a visitor came from", () => {
  const own = "play.goliathfalls.com";
  expect(siteOf("https://WWW.YouTube.com/watch?v=1", own)).toBe("youtube.com");
  expect(siteOf("https://t.co/abc", own)).toBe("t.co");
  expect(siteOf("https://play.goliathfalls.com/town.html", own)).toBe("");
  expect(siteOf("https://www.example.com/", "example.com")).toBe("");
  for (const odd of ["", "nonsense", "http://localhost:3000/", "http://[::1]/", "about:blank"])
    expect(siteOf(odd, own)).toBe("");

  const q = (s: string) => new URLSearchParams(s);
  expect(tagOf(q("from=trailer"))).toBe("trailer");
  expect(tagOf(q("utm_source=news_1"))).toBe("news_1");
  expect(tagOf(q("from=a&utm_source=b"))).toBe("a");
  expect(tagOf(q("from=No Good&utm_source=b"))).toBe("b");
  expect(tagOf(q("from=<b>"))).toBe("");
  expect(tagOf(q(`from=${"a".repeat(33)}`))).toBe("");

  expect(withoutMarks("?from=a&utm_source=b&utm_medium=c&fbclid=1&gclid=2&igshid=3")).toBe("");
  expect(withoutMarks("?si=1&t=2&s=3&ref=4")).toBe("");
  expect(withoutMarks("?bot&from=a&seed=1")).toBe("?bot&seed=1");
  expect(withoutMarks("?seed=1&other")).toBe("?seed=1&other");
  expect(withoutMarks("")).toBe("");

  expect(hasTools(q("?from=a&other=1"))).toBe(false);
  for (const tool of TOOLS) {
    expect(hasTools(q(`?${tool}`))).toBe(true);
    expect(playerOf(false, q(`?${tool}=1`))).toBe("computer");
  }
  expect(playerOf(true, q(""))).toBe("computer");
  expect(playerOf(false, q("?from=a"))).toBe("person");
});

test("every parameter the game reads is one of our tools", async () => {
  for (const file of ["src/main.ts", "src/replay.ts", "src/render/quality.ts"]) {
    const text = await Bun.file(file).text();
    for (const [, name] of text.matchAll(/(?:query|location\.search\))\.(?:has|get)\("(\w+)"\)/g))
      expect(TOOLS).toContain(name);
  }
});

test("errors keep their kind and place, never their message", () => {
  const home = "https://play.example.com/assets/";
  const at = { filename: `${home}index-Bx1.js`, lineno: 12, colno: 80 };
  expect(errorOf(new TypeError("Ren's secret"), home, at)).toBe("TypeError index-Bx1.js:12:80");
  expect(errorOf(null, home, { filename: "", lineno: 0, colno: 0 })).toBe("");
  expect(errorOf("text", home, at)).toBe("Error index-Bx1.js:12:80");
  expect(errorOf(new Error("x"), home, { ...at, filename: "https://other.com/assets/a.js" })).toBe(
    "",
  );
  expect(errorOf(new Error("x"), home, { ...at, filename: "chrome-extension://abc/a.js" })).toBe(
    "",
  );

  const thrown = (stack: string, message = "no") => ({ name: "RangeError", message, stack });
  const chrome = `RangeError: no\n    at f (${home}a.js:1:200)\n    at ${home}b.js:3:4`;
  expect(errorOf(thrown(chrome), home)).toBe("RangeError a.js:1:200");
  expect(errorOf(thrown(`f@${home}a.js?v=3:5:6\n@${home}b.js:1:1`), home)).toBe(
    "RangeError a.js:5:6",
  );
  expect(errorOf(thrown(`f@${home}a.js:5:6`, "a"), home)).toBe("RangeError a.js:5:6");
  const sly = `x\n    at f (${home}secret.js:1:1)`;
  expect(errorOf(thrown(`RangeError: ${sly}\n    at g (${home}a.js:7:8)`, sly), home)).toBe(
    "RangeError a.js:7:8",
  );
  expect(errorOf(thrown(`RangeError: no\n    at f (https://cdn.other.com/x.js:1:2)`), home)).toBe(
    "",
  );
  expect(errorOf("just text", home)).toBe("");

  const v = new Visit(0, ORIGIN);
  for (let i = 0; i < 9; i++) v.fail(`Error a.js:${i % 7}:1`);
  expect(v.errors).toHaveLength(MOST_ERRORS);
});

test("seconds count while the page is seen and somebody touched it in the last minute", async () => {
  const t = tab();
  const counter = await open(t);
  wait(t, counter, 100, false);
  expect(counter.visit!.seconds).toBe(59);
  t.hidden = true;
  wait(t, counter, 10);
  expect(counter.visit!.seconds).toBe(59);
});

test("reports go out at their pace, one at a time, and only with news", async () => {
  const t = tab();
  let arrive = () => {};
  const counter = new Counter(t.around, ORIGIN, true);
  counter.shown();
  counter.join({ ready: new Promise<void>((done) => (arrive = done)), read: () => t }, false);
  wait(t, counter, PACE / 1000 + 5);
  counter.leave();
  expect(t.posts).toHaveLength(0);
  arrive();
  await settle();

  t.waiting = [];
  const g = game(counter, new World(1));
  g.step(idle());
  wait(t, counter, 1);
  expect(t.posts).toHaveLength(1);
  // Even the end of a hunt waits for the report on its way.
  g.world.events = [{ type: "lost", why: "town" }];
  counter.step(g.world, g.me);
  wait(t, counter, 10);
  expect(t.posts).toHaveLength(1);
  // Only leaving may overtake a report on its way, and does so once.
  counter.leave();
  counter.leave();
  expect(t.posts).toHaveLength(2);
  for (const answer of t.waiting) answer();
  t.waiting = null;
  await settle();
  expect(counter.visit!.hasChanged).toBe(false);

  t.now += PACE;
  t.hidden = true;
  wait(t, counter, 40, false);
  counter.leave();
  expect(t.posts).toHaveLength(2);
});

test("what did not arrive goes out again, and a refusal is given ten times the time", async () => {
  const t = tab();
  const counter = await open(t);
  game(counter, new World(1)).step(idle());
  t.status = 0;
  wait(t, counter, 30);
  await settle();
  expect(t.posts).toHaveLength(1);
  t.status = 503;
  wait(t, counter, 30);
  await settle();
  expect(t.posts).toHaveLength(2);
  expect(last(t).hunts).toHaveLength(1);
  t.status = 200;
  wait(t, counter, 299);
  counter.leave();
  expect(t.posts).toHaveLength(2);
  // The wait holds on the next page too.
  const next = await open(t);
  next.leave();
  expect(t.posts).toHaveLength(2);
  wait(t, next, 1);
  await settle();
  expect(t.posts).toHaveLength(3);
  expect(last(t).hunts).toHaveLength(1);
  wait(t, next, 30);
  expect(last(t).hunts).toHaveLength(0);
});

test("nothing is sent before a page with the switch was shown in this visit", async () => {
  const t = tab();
  const passing = await open(t, { isShown: false });
  wait(t, passing, 40);
  passing.leave();
  expect(t.posts).toHaveLength(0);
  const shown = await open(t);
  shown.leave();
  expect(t.posts).toHaveLength(1);
  expect(last(t)).toMatchObject({ visit: passing.visit!.visit, site: "x.com" });
  await settle();
  // Once in a visit is enough.
  const later = await open(t, { isShown: false });
  wait(t, later, 2);
  later.leave();
  expect(t.posts).toHaveLength(2);
  await settle();
  t.now += VISIT_PAUSE + 1000;
  const next = await open(t, { isShown: false });
  next.leave();
  expect(t.posts).toHaveLength(2);
});

test("a visit the server closed makes way for a new one at once", async () => {
  const t = tab();
  const earlier = await open(t);
  game(earlier, new World(1)).step(idle());
  earlier.save();
  const counter = await open(t);
  const g = game(counter, new World(1, 1), { weapon: "knives" });
  for (let i = 0; i < 300; i++) g.step(idle());
  const old = counter.visit!.visit;
  expect(counter.visit!.hunts).toHaveLength(2);
  t.status = 410;
  wait(t, counter, 30);
  await settle();
  expect(t.posts).toHaveLength(1);
  const v = counter.visit!;
  expect(v.visit).not.toBe(old);
  expect(v.origin).toMatchObject({ site: "", tag: "" });
  expect(v.hunts.map((h) => h.what.report)).toMatchObject([
    { n: 0, map: 1, weapon: "knives", ending: "going", outside: 0 },
  ]);
  expect(JSON.parse(t.kept!).visit).toBe(v.visit);
  for (let i = 0; i < 120; i++) g.step(idle());

  // A server that closes every visit gets one report in each span, as ever.
  wait(t, counter, 29);
  expect(t.posts).toHaveLength(1);
  t.status = 204;
  wait(t, counter, 1);
  await settle();
  expect(t.posts).toHaveLength(2);
  expect(last(t)).toMatchObject({ visit: v.visit, site: "", tag: "" });
  expect(last(t).hunts).toMatchObject([{ n: 0, outside: 2 }]);
});

for (const status of [400, 403, 404, 429, 500])
  test(`an answer of ${status} keeps the visit and waits`, async () => {
    const t = tab();
    const counter = await open(t);
    const { visit } = counter.visit!;
    t.status = status;
    wait(t, counter, 30);
    await settle();
    wait(t, counter, 299);
    expect(t.posts).toHaveLength(1);
    expect(counter.visit!.visit).toBe(visit);
    wait(t, counter, 1);
    expect(t.posts).toHaveLength(2);
  });

test("a request that hangs is ended after twenty seconds", async () => {
  const t = tab();
  const counter = await open(t);
  t.waiting = [];
  wait(t, counter, 30);
  expect(HANGS).toBe(20_000);
  wait(t, counter, 19);
  expect(t.posts[0].stop.aborted).toBe(false);
  wait(t, counter, 1);
  expect(t.posts[0].stop.aborted).toBe(true);
  await settle();
  t.waiting = null;
  wait(t, counter, 10);
  await settle();
  expect(t.posts).toHaveLength(2);
  expect(t.timers).toHaveLength(0);
});

test("seconds never grow faster than the time that passed", async () => {
  const t = tab();
  const counter = await open(t);
  for (let i = 0; i < 100; i++) {
    t.now += 250;
    counter.touch();
    counter.tick();
    counter.tick();
  }
  expect(counter.visit!.seconds).toBe(25);
  t.now -= 5000;
  counter.tick();
  expect(counter.visit!.seconds).toBe(25);
});

test("a long visit is sent in reports the server can read, with whole numbers only", () => {
  const v = new Visit(0, ORIGIN);
  for (let i = 0; i < MOST_HUNTS + 5; i++)
    v.hunt(i % 3, "hook")?.pass(12.3456, false, false, 0, 0, 1);
  expect(v.hunts).toHaveLength(MOST_HUNTS);
  v.place("shore", 0).add(16.666, 3.333);
  const seen = new Set<number>();
  for (let i = 0; i < 20 && v.hasChanged; i++) {
    const { text, arrived } = v.report("unknown");
    expect(text.length).toBeLessThanOrEqual(REPORT_LIMIT);
    expect(text).not.toMatch(/\d\.\d/);
    const r: Report = JSON.parse(text);
    for (const h of r.hunts) seen.add(h.n);
    arrived();
  }
  expect(seen.size).toBe(MOST_HUNTS);
  expect(v.hasChanged).toBe(false);
});

test("who leaves in the first part of the opening has not begun a hunt", async () => {
  const t = tab();
  const counter = await open(t);
  const world = new World(1);
  const g = game(counter, world);
  world.playOpening();
  while (world.time < 5) g.step(idle());
  counter.leave();
  expect(last(t).hunts).toEqual([]);
  while (world.opening?.isPrelude) g.step(idle());
  for (let i = 0; i < 120; i++) g.step(idle());
  counter.leave();
  // Only the seconds since then are the hunt's.
  expect(last(t).hunts).toMatchObject([{ n: 0, outside: 2 }]);
});

test("switching off forgets the visit at once, and switching on begins a new one", async () => {
  const t = tab();
  const counter = await open(t);
  const g = game(counter, new World(1));
  for (let i = 0; i < 300; i++) g.step(idle());
  const before = counter.visit!.visit;
  t.waiting = [];
  wait(t, counter, 30);
  t.waiting = null;
  counter.stop();
  expect(t.posts[0].stop.aborted).toBe(true);
  expect(t.kept).toBeNull();
  for (let i = 0; i < 300; i++) g.step(idle());
  counter.fail("Error a.js:1:1");
  wait(t, counter, 60);
  counter.leave();
  expect(t.posts).toHaveLength(1);
  expect(t.kept).toBeNull();

  counter.start();
  expect(counter.visit!.visit).not.toBe(before);
  for (let i = 0; i < 120; i++) g.step(idle());
  counter.leave();
  expect(last(t)).toMatchObject({ seconds: 0, errors: [], site: "" });
  expect(last(t).hunts).toMatchObject([{ n: 0, outside: 2 }]);
});

/** Just enough of a browser to see what opening the numbers touches. */
async function inBrowser(
  server: string | null,
  signals: { doNotTrack?: string; globalPrivacyControl?: boolean },
  check: (seen: {
    calls: string[];
    made: Fake[];
    actions: Fake;
    saved: Map<string, string>;
    kept: Map<string, string>;
  }) => Promise<void>,
  saved = new Map<string, string>(),
  isBlocked = false,
  /** What this page has of the places that the word can stand at. */
  place: "#menu .actions" | "form#menu" | null = "#menu .actions",
) {
  const calls: string[] = [];
  const made: Fake[] = [];
  const kept = new Map<string, string>();
  const listeners: [string, (e: object) => void][] = [];
  const timers: (() => void)[] = [];
  const { performance } = globalThis;
  let passed = 0;
  const paints: (() => void)[] = [];
  const storage = (map: Map<string, string>) => ({
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  });
  const listen = (type: string, run: (e: object) => void) => {
    calls.push(`listen ${type}`);
    listeners.push([type, run]);
  };
  const timer = (run: () => void) => {
    calls.push("timer");
    timers.push(run);
    return 1;
  };
  const actions = new Fake("div");
  const fakes: Record<string, unknown> = {
    document: {
      hidden: false,
      referrer: "https://www.reddit.com/r/x",
      addEventListener: listen,
      querySelector: (s: string) =>
        s.includes("town-server")
          ? server
            ? { content: server }
            : null
          : place && s.includes(place)
            ? actions
            : null,
      createElement: (tag: string) => {
        calls.push(`make ${tag}`);
        const e = new Fake(tag);
        made.push(e);
        return e;
      },
    },
    window: {
      name: "",
      addEventListener: listen,
      get sessionStorage() {
        if (isBlocked) throw new Error("Blocked");
        return storage(kept);
      },
    },
    localStorage: storage(saved),
    navigator: { webdriver: false, ...signals },
    location: { search: "?from=trailer", pathname: "/", hash: "", hostname: "play.example.com" },
    history: { state: null, replaceState: () => calls.push("address") },
    matchMedia: () => ({ matches: true }),
    performance: { now: () => performance.now() + passed },
    setInterval: timer,
    clearInterval: () => {},
    setTimeout: timer,
    clearTimeout: () => {},
    requestAnimationFrame: (run: () => void) => {
      calls.push("paint");
      paints.push(run);
      return 1;
    },
    fetch: (url: string, init: RequestInit) => {
      calls.push(`fetch ${url} ${JSON.stringify(init.headers)} ${init.keepalive}`);
      return Promise.resolve(new Response(null, { status: 204 }));
    },
  };
  const old = Object.getOwnPropertyDescriptors(globalThis);
  for (const [k, value] of Object.entries(fakes))
    Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  fire = (type) => {
    for (const [name, run] of listeners) if (name === type) run({ type });
    if (type === "tick") for (const run of timers) run();
    // In front of the same page for half a second, or for a whole one.
    if (type === "glance" || type === "read")
      for (let i = 0; i <= (type === "read" ? 4 : 2); i++) {
        fire("tick");
        passed += 250;
      }
    if (type === "paint") while (paints.length) paints.shift()!();
  };
  try {
    await check({ calls, made, saved, kept, actions });
  } finally {
    for (const k of Object.keys(fakes)) {
      if (old[k]) Object.defineProperty(globalThis, k, old[k]);
      else Reflect.deleteProperty(globalThis, k);
    }
  }
}
let fire: (type: string) => void = () => {};
class Fake {
  className = "";
  textContent = "";
  id = "";
  type = "";
  checked = false;
  disabled = false;
  children: (Fake | string)[] = [];
  onchange = () => {};
  constructor(readonly tag: string) {}
  append(...more: (Fake | string)[]) {
    this.children.push(...more);
  }
  after() {}
  setAttribute() {}
  /** Empty while the menu around it is hidden. */
  rects: unknown[] = [{}];
  getClientRects() {
    return this.rects;
  }
}
const home = { ready: Promise.resolve(), read: () => ({ hunts: 0 }) };
const use = async (isTown = false) => {
  const numbers = openNumbers(home, isTown);
  const world = new World(1);
  const me = world.join()!;
  const canvas = { width: 1000, height: 1000 };
  const gl = { RENDERER: 1, getExtension: () => null, getParameter: () => "Mali-G78" };
  numbers.watch(
    world,
    {
      renderer: { getContext: () => gl as unknown as WebGLRenderingContext, domElement: canvas },
      quality: { lowered: 0 },
    },
    { yaw: 0, pitch: 0, active: false },
    () => null,
  );
  await Promise.resolve();
  await Promise.resolve();
  world.send(me.id, numbers.hold(idle()));
  world.step();
  numbers.step(world, me);
  numbers.begin(0);
  numbers.end(true);
  fire("read");
  fire("paint");
  fire("keydown");
  fire("tick");
  fire("pagehide");
  return numbers;
};

test("without a town server nothing is listened to, timed, shown or sent", async () => {
  await inBrowser(null, {}, async ({ calls, kept }) => {
    await use();
    await use(true);
    expect(calls).toEqual([]);
    expect(kept.size).toBe(0);
  });
});

test("with a town server the same calls do send, with the key of the town", async () => {
  await inBrowser(
    ".",
    {},
    async ({ calls, made }) => {
      await use();
      expect(calls).toContain("address");
      expect(calls).toContain('fetch ./api/numbers {"authorization":"Bearer k1"} true');
      expect(made.find((m) => m.tag === "label")!.children).toContain("Count my visits");
    },
    new Map([["town-key", "k1"]]),
  );
});

test("a hunt page that leads on at once sends nothing when it is left", async () => {
  await inBrowser(".", {}, async ({ calls }) => {
    const sent = () => calls.filter((c) => c.startsWith("fetch")).length;
    const numbers = openNumbers(home);
    await Promise.resolve();
    await Promise.resolve();
    fire("paint");
    fire("pagehide");
    expect(sent()).toBe(0);
    numbers.stay();
    fire("read");
    fire("pagehide");
    expect(sent()).toBe(0);
    fire("paint");
    fire("pagehide");
    expect(sent()).toBe(1);
  });
});

test("a first visit that plays before it sees the menu sends nothing until the menu shows", async () => {
  await inBrowser(".", {}, async ({ calls, actions }) => {
    const sent = () => calls.filter((c) => c.startsWith("fetch")).length;
    actions.rects = [];
    const numbers = await use();
    expect(sent()).toBe(0);
    // A loading screen that flashes by has shown nothing to anyone.
    actions.rects = [{}];
    fire("glance");
    actions.rects = [];
    fire("read");
    numbers.stay();
    fire("paint");
    fire("pagehide");
    expect(sent()).toBe(0);
    // On a pause the word is there again, and both times add up.
    actions.rects = [{}];
    fire("glance");
    // The menu may be gone again by now. It was there to be read.
    actions.rects = [];
    fire("paint");
    fire("pagehide");
    expect(sent()).toBe(1);
  });
});

test("where the tab may keep nothing, the page alone is the visit", async () => {
  await inBrowser(
    ".",
    {},
    async ({ calls }) => {
      await use();
      expect(calls).toContain("fetch ./api/numbers {} true");
    },
    new Map(),
    true,
  );
});

test("the word stands on any page until the first screen was seen, and nothing is sent without it", async () => {
  const saved = new Map<string, string>();
  const visit = async (place: "#menu .actions" | "form#menu" | null) => {
    let found = { word: false, sent: false };
    await inBrowser(
      ".",
      {},
      async ({ calls, made }) => {
        (await use()).stay();
        fire("paint");
        fire("pagehide");
        found = {
          word: made.some((m) => m.textContent === "Privacy"),
          sent: calls.some((c) => c.startsWith("fetch")),
        };
      },
      saved,
      false,
      place,
    );
    return found;
  };
  expect(await visit(null)).toEqual({ word: false, sent: false });
  expect(await visit("form#menu")).toEqual({ word: true, sent: true });
  expect(await visit("form#menu")).toEqual({ word: true, sent: true });
  expect(await visit("#menu .actions")).toEqual({ word: true, sent: true });
  expect(await visit("form#menu")).toEqual({ word: false, sent: true });
  expect(await visit("#menu .actions")).toEqual({ word: true, sent: true });
});

test("a browser that asks not to be tracked is not counted", async () => {
  expect(refuses({ doNotTrack: "1" })).toBe(true);
  expect(refuses({ globalPrivacyControl: true })).toBe(true);
  expect(refuses({ doNotTrack: null, globalPrivacyControl: false })).toBe(false);
  expect(refuses({ doNotTrack: "unspecified" })).toBe(false);
  for (const signals of [{ doNotTrack: "1" }, { globalPrivacyControl: true }])
    await inBrowser(".", signals, async ({ calls, made, kept }) => {
      await use();
      expect(calls.filter((c) => /fetch|timer|listen|paint/.test(c))).toEqual([]);
      expect(kept.size).toBe(0);
      const input = made.find((m) => m.tag === "input")!;
      expect([input.checked, input.disabled]).toEqual([false, true]);
      expect(made.map((m) => m.textContent)).toContain(
        "Your browser asks not to be counted, so you are not.",
      );
    });
});

test("the switch keeps its choice and works at once", async () => {
  const saved = new Map<string, string>();
  await inBrowser(
    ".",
    {},
    async ({ calls, made, kept }) => {
      openNumbers(home).stay();
      fire("read");
      fire("paint");
      await Promise.resolve();
      const input = made.find((m) => m.tag === "input")!;
      expect(input.checked).toBe(true);
      expect(kept.size).toBe(1);
      input.checked = false;
      input.onchange();
      expect(saved.get("numbers")).toBe("off");
      expect(kept.size).toBe(0);
      fire("pagehide");
      expect(calls.some((c) => c.startsWith("fetch"))).toBe(false);
      input.checked = true;
      input.onchange();
      fire("pagehide");
      expect(calls.some((c) => c.startsWith("fetch"))).toBe(true);
      input.checked = false;
      input.onchange();
    },
    saved,
  );
  await inBrowser(
    ".",
    {},
    async ({ calls, made, kept }) => {
      await use();
      expect(made.find((m) => m.tag === "input")!.checked).toBe(false);
      expect(calls.some((c) => c.startsWith("fetch"))).toBe(false);
      expect(kept.size).toBe(0);
    },
    saved,
  );
});

test("a fault in the counting does not reach the game", async () => {
  await inBrowser(".", {}, async () => {
    const numbers = await use();
    const broken = {
      time: 5,
      outcome: "fighting",
      get events(): Heard[] {
        throw new Error("broken");
      },
    };
    expect(() => numbers.step(broken, { id: 0, hook: null })).not.toThrow();
    expect(() => numbers.end(true)).not.toThrow();
  });
});

test("a million pictures and steps stay within their budget", async () => {
  const t = tab();
  t.around.clock = () => performance.now();
  const counter = await open(t);
  const world = {
    events: [{ type: "strike", who: 0, hit: true }, { type: "impact" }] as Heard[],
    time: 0,
    outcome: "fighting",
    map: 0,
    giant: { chest: { broken: false } },
  };
  const quiet = { ...world, events: [] as Heard[] };
  counter.watch({
    world: quiet,
    hall: () => null,
    view: { yaw: 0, pitch: 0, active: true },
    quality: { lowered: 0 },
    card: () => "intel",
    pixels: () => 4,
  });
  const me = { id: 0, hook: null };
  const input = idle();
  const hunt = new Hunt(0, 0);
  let at = 0;
  const run = (count: number) => {
    for (let i = 0; i < count; i++) {
      at += 16.7;
      counter.begin(at);
      quiet.time += 1 / 60;
      counter.hold(input);
      counter.step(quiet, me);
      hearOutside(hunt, world.events, me);
      counter.end(true);
    }
  };
  run(200_000);
  Bun.gc(true);
  const before = getHeapStatistics();
  // Processor time, because a busy machine may put this process aside for a while.
  const from = process.cpuUsage();
  run(1_000_000);
  const { user, system } = process.cpuUsage(from);
  const each = (user + system) / 1000 / 1_000_000;
  const after = getHeapStatistics();
  // Everything made meanwhile, also what was cleared away again.
  const made = after.total_allocated_bytes - before.total_allocated_bytes;
  const grown = after.used_heap_size - before.used_heap_size;
  console.log(
    `numbers: ${(each * 1000).toFixed(3)} µs per picture and step; in 1,000,000 of them ${made} bytes made, heap grew ${grown} bytes`,
  );
  expect(each).toBeLessThan(0.02);
  // One small object each time would be 16 MB or more.
  expect(made).toBeLessThan(4_000_000);
});
