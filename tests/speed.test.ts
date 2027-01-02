import { expect, test } from "bun:test";
import { playerOf } from "../src/numbers/origin";
import {
  allMarks,
  commonest,
  type Facts,
  Pictures,
  playable,
  report,
  screenRate,
  spread,
  summarise,
} from "../src/speed";

function record(times: number[], part = 0, all = new Pictures(times.length + 10)) {
  let at = all.count ? all.began[all.count - 1] + all.took[all.count - 1] : 1000;
  for (const took of times) {
    const i = all.count++;
    all.part[i] = part;
    all.began[i] = at;
    all.since[i] = i ? all.took[i - 1] : 10;
    all.took[i] = took;
    all.work[i] = 4;
    all.steps[i] = 1;
    at += took;
  }
  return all;
}

const facts: Facts = {
  version: "2027-01-02 abcdef0",
  browser: "Some browser",
  cores: 8,
  card: "Some card",
  screen: [1920, 1080],
  ratio: 2,
  drawn: [1280, 720],
  drawnFirst: [1280, 720],
  quality: 1,
  lowered: 1,
  hidden: false,
  stopped: "",
  firstByte: 40,
  marks: { html: 50, title: 120, script: 200, world: 210, view: 400, first: 900, second: 1010 },
  tasks: [{ startTime: 400, duration: 480 }],
  first: { work: 480, shaders: 90, shapes: 300, textures: 20 },
  files: [{ name: "index.js", start: 60, end: 180, bytes: 250_000 }],
  length: 60,
  jump: { rules: 150, ms: 2000 },
  entered: -1,
};
const data = (text: string) => JSON.parse(text.slice(text.lastIndexOf("\n") + 1));

test("a visit that measures counts as a computer", () => {
  expect(playerOf(false, new URLSearchParams("?speed"))).toBe("computer");
});

test("the slowest 1% is the average of the slowest hundredth", () => {
  const times = [...Array(196).fill(10), 20, 20, 60, 100];
  expect(spread(times)).toEqual({ typical: 10, slowest: 80, longest: 100, over16: 4, over50: 2 });
  expect(spread([5, 30]).slowest).toBe(30);
  expect(spread([16.7, 50])).toMatchObject({ over16: 1, over50: 0 });
});

test("each part has its own summary", () => {
  const all = record([...Array(98).fill(10), 10, 10]);
  record([100, 100, 100, 100], 1, all);
  all.card[100] = 8;
  all.card[101] = 12;
  const fight = summarise(all, 0)!;
  expect(fight.pictures).toBe(100);
  expect(fight.perSecond).toBe(100);
  expect(fight.work.typical).toBe(4);
  expect(fight.card).toBeNull();
  const entry = summarise(all, 1)!;
  expect(entry.perSecond).toBe(10);
  expect(entry.time).toEqual({ typical: 100, slowest: 100, longest: 100, missed: 4, over50: 4 });
  expect(entry.card?.typical).toBe(10);
  expect(summarise(all, 2)).toBeNull();
});

test("only a picture over one and a half turns of the screen missed one", () => {
  const all = record([16.6, 16.8, 16.7, 24, 33.3]);
  all.work[0] = 20;
  const sum = summarise(all, 0, 60)!;
  expect(sum.time.missed).toBe(1);
  expect(sum.work.over16).toBe(1);
  expect(summarise(record([8.3, 8.4, 16.7]), 0, 120)!.time.missed).toBe(1);
});

test("the game is playable before ten pictures in a row on time", () => {
  const all = record([80, 10, 10, 90, ...Array(10).fill(10)]);
  // Pictures began at 1000, 1080, 1090 and 1100.
  expect(playable(all, 25)).toBe(1100);
  expect(playable(record([80, ...Array(9).fill(10)]), 25)).toBeNull();
});

test("the usual pace and the speed of the screen come from the pictures", () => {
  const gaps = [...Array(70).fill(33.3), ...Array(30).fill(16.7)];
  expect(commonest(gaps)).toBe(33.3);
  expect(screenRate(gaps)).toBe(60);
  expect(screenRate(Array(50).fill(8.3))).toBe(120);
});

test("the text holds the table and one line of data", () => {
  const all = record(Array(100).fill(16));
  record([16, 400], 1, all);
  record(Array(50).fill(16), 2, all);
  all.shaders[101] = 30;
  all.hear(101, "won");
  all.hear(101, "give");
  const { text } = report({ ...facts, entered: 101 }, all);
  for (const words of [
    "First byte of the page: 40.0 ms",
    "Opening to first picture: 0.90 s",
    "Opening to the title: 0.12 s",
    "Opening until the game can be played: 1.00 s",
    "Longest picture in the first minute: 16.0 ms",
    "Slowest 1% in the first minute: 16.0 ms",
    "Picture in which the giant is entered: 400.0 ms (script 4.0 ms, 30 new shaders)",
    "so a short second part was added",
    "Pictures a second | 62.5 | 4.8 | 62.5",
    "Longest time the page could not react before that: 480.0 ms",
    "Work over 16.7 ms | 0 | 0 | 0",
    "Missed a turn of the screen | 0 | 1 | 0",
    "Over 50 ms | 0 | 1 | 0",
    "Browser: Some browser",
    "Graphics card: Some card",
    "Screen: about 60 pictures a second",
    "index.js | 250.0 kB | 120.0 ms",
  ])
    expect(text).toContain(words);
  expect(text.split("\n")[1]).toStartWith("Run this twice.");
  expect(text).not.toContain("Graphics card: Typical");
  const d = data(text);
  expect(d.slowest).toHaveLength(40);
  const worst = Object.fromEntries(d.columns.map((c: string, i: number) => [c, d.slowest[0][i]]));
  expect(worst).toMatchObject({ part: 1, took: 400, shaders: 30, events: "won give" });
  expect(d.entered).toEqual(d.slowest[0]);
  expect(d.counts).toBe(true);
  expect(d.lowered).toBe(1);
});

test("a playable mark of the loading screen wins over the computed moment", () => {
  const all = record(Array(50).fill(16));
  const tasks = [
    { startTime: 300, duration: 200 },
    { startTime: 950, duration: 60 },
    { startTime: 1200, duration: 900 },
  ];
  const own = { script: 200, first: 900 };
  const left = [{ name: "playable", startTime: 800, duration: 0 }];
  const told = report({ ...facts, tasks, marks: allMarks(left, own, 50) }, all).text;
  expect(told).toContain("Opening until the game can be played: 0.80 s");
  expect(told).toContain("could not react before that: 200.0 ms");
  expect(data(told).marks.playable).toBe(800);

  const computed = report({ ...facts, tasks, marks: allMarks([], own, 50) }, all).text;
  expect(computed).toContain("Opening until the game can be played: 1.00 s");
  expect(data(computed).marks.playable).toBe(1000);
});

test("without long tasks the wait is short, and unknown where the browser is silent", () => {
  const all = record(Array(50).fill(16));
  expect(report({ ...facts, tasks: [] }, all).text).toContain("before that: under 50 ms");
  expect(report({ ...facts, tasks: null }, all).text).toContain("before that: not known");
});

test("a hidden page and an endless hunt are told", () => {
  const stopped = "The hunt did not end within ten minutes, so measuring stopped there.";
  const { text, notes, second } = report({ ...facts, hidden: true, stopped }, record([16, 16]));
  expect(second).toBe("");
  expect(notes).toHaveLength(2);
  expect(text).toContain("does not count");
  expect(text).toContain(stopped);
  expect(data(text).counts).toBe(false);
});

test("the text stays under 12,000 characters", () => {
  const all = record(Array(500).fill(123.4));
  for (let i = 0; i < all.count; i++) {
    all.card[i] = 99.9;
    for (const kind of all.kinds.slice(0, 12)) all.hear(i, kind);
  }
  expect(report(facts, all).text.length).toBeLessThan(12_000);
});
