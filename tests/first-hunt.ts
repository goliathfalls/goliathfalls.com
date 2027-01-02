/**
 * Is Breakpalm fair to someone who plays for the first time? Four kinds of players hunt it, and this
 * prints how it went. Not a test: run it with `bun tests/first-hunt.ts`, before and after a change.
 * A number of hunts each, one name, `first` for the rules of a village's first hunt and the first seed
 * can follow: `bun tests/first-hunt.ts 30 newcomer first 101`. An empty name plays them all.
 */
import { type Fighter, idle } from "../src/sim/fighter";
import type { Giant } from "../src/sim/giant";
import { T } from "../src/sim/tuning";
import { eye, World } from "../src/sim/world";
import { good, newcomer, oneButton, type Player, slow } from "./players";

const [count = "30", only = "", kind = "", begin = "1"] = process.argv.slice(2);
const isFirst = kind === "first";
const PLAYERS: [string, (seed: number) => Player][] = [
  ["good", good],
  ["slow", slow],
  ["newcomer", newcomer],
  ["one button", () => oneButton("tap", null, true)],
  ["taps on", () => oneButton("tap")],
  ["holds on", () => oneButton("hold")],
  ["stands", () => () => idle()],
];

/** Can they hook or strike a plate from where they are? */
function hasTarget(world: World, me: Fighter) {
  const g = world.giant as Giant;
  if (g.chest.broken) return true;
  const from = eye(me, me.pos.clone());
  return g.plates.some((p) => {
    if (p.broken) return false;
    if (world.gap(p, me) < me.cutter.reach) return true;
    const look = p.middle(from.clone()).sub(from).normalize();
    return world.aimAt(from, look, me.rig.range)?.plate === p;
  });
}

function play(seed: number, player: Player) {
  const world = new World(seed, 0, T.company.size, isFirst);
  const me = world.join()!;
  const g = world.giant as Giant;
  const r = {
    won: false,
    why: "",
    length: 0,
    first: -1,
    idle: 0,
    dry: 0,
    hits: 0,
    falls: 0,
    down: 0,
    plates: 0,
    chest: 0,
  };
  let empty = 0;
  let last = 0;
  let isNear = false;
  for (let i = 0; world.outcome === "fighting" && world.time < 600; i++) {
    world.send(me.id, player(world, me));
    world.step();
    for (const e of world.events) {
      if (e.type === "hurt" && e.who === me.id) r.hits++;
      if (e.type === "takeover") r.falls++;
      if (e.type === "lost") r.why = e.why;
      if (e.type === "blow" && e.who === me.id && e.on === "armour") {
        if (r.first < 0) r.first = world.time;
        r.dry = Math.max(r.dry, world.time - last);
        last = world.time;
      }
    }
    if (me.state === "down") r.down += T.step;
    if (i % 6) continue;
    isNear ||= hasTarget(world, me);
    empty = !isNear || hasTarget(world, me) ? 0 : empty + 0.1;
    r.idle = Math.max(r.idle, empty);
  }
  r.won = world.outcome === "won";
  r.length = world.time;
  r.plates = g.plates.filter((p) => p.broken).length;
  r.chest = g.chest.tear / g.chest.toughness;
  return r;
}

const middle = (values: number[]) => values.toSorted((a, b) => a - b)[values.length >> 1] ?? 0;
const show = (name: string, values: number[], digits = 0) =>
  values.length
    ? `${name} ${middle(values).toFixed(digits)} (${Math.min(...values).toFixed(digits)} to ${Math.max(...values).toFixed(digits)})`
    : `${name} -`;

for (const [name, make] of PLAYERS) {
  if (only && !name.startsWith(only)) continue;
  const all = Array.from({ length: Number(count) }, (_, i) =>
    play(i + Number(begin), make(i + Number(begin))),
  );
  const won = all.filter((r) => r.won);
  const lost = all.filter((r) => !r.won);
  const of = (key: "first" | "idle" | "dry" | "hits" | "falls" | "down") => all.map((r) => r[key]);
  console.log(
    `${name}: won ${won.length} of ${all.length}, ` +
      `lost to the town ${lost.filter((r) => r.why === "town").length}, ` +
      `company gone ${lost.filter((r) => r.why === "company").length}`,
  );
  console.log(
    `  ${show(
      "seconds of a win",
      won.map((r) => r.length),
    )}, ${show(
      "of a loss",
      lost.map((r) => r.length),
    )}`,
  );
  console.log(
    `  ${show("first cut", of("first"), 1)}, ${show("longest without a target", of("idle"), 1)}, ${show("longest without a cut", of("dry"), 1)}`,
  );
  console.log(
    `  ${show("hits", of("hits"))}, ${show("falls", of("falls"))}, ${show("seconds down", of("down"), 1)}`,
  );
  console.log(
    `  at a loss: ${show(
      "plates off",
      lost.map((r) => r.plates),
    )}, chest cut to ${lost.map((r) => r.chest.toFixed(2)).join(" ")}`,
  );
}
