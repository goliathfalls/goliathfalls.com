import { Bare, Player, Recorder, readReplay, type Turn } from "../../src/replay";
import { T } from "../../src/sim/tuning";
import { Detector, type Fault, KINDS, type Kind, type Setup, seeded, type Tally } from "./detect";
import { type Listed, NAMES } from "./drawn";
import { player } from "./players";
import { FRAME } from "./replay";

export interface Hunt extends Tally {
  map: number;
  seed: number;
  player: string;
  fps: number;
  outcome: string;
}
export interface Played {
  hunt: Hunt;
  /** The text of a saved hunt, as the game writes it. */
  replay: string;
  meshes: Listed[];
}

export function play(
  map: number,
  seed: number,
  who: string,
  minutes: number,
  more: Partial<Setup> & { commit?: string } = {},
): Played {
  return seeded(seed, () => {
    const commit = more.commit || "dev";
    const { world, me } = new Bare({
      commit,
      map,
      seed,
      size: T.company.size,
      friends: [],
      isFirst: false,
    });
    const fps = more.fps ?? 60;
    const rec = new Recorder(world, seed, commit);
    rec.frame = { ...FRAME };
    const d = new Detector(world, me, { ...more, player: who, seed, fps });
    rec.turn = d.turn;
    const brain = player(who, map, seed);
    const most = Math.round((minutes * 60) / T.step);
    for (let i = 0; i < most && world.outcome === "fighting"; i++) {
      d.advance(brain(world, me));
      rec.turnFrom(i, d.turn);
    }
    return {
      hunt: { map, seed, player: who, fps, outcome: world.outcome, ...d.finish() },
      replay: rec.save(),
      meshes: d.drawn.listed,
    };
  });
}

/** `replay-<map>-<player>-<seed>-<fps>.json` tells who played and how fast it was drawn. */
export const replayName = (h: Hunt) => `replay-${h.map}-${h.player}-${h.seed}-${h.fps}.json`;
export function told(path: string): Partial<Setup> {
  const m = /replay-\d+-([\w]+)-\d+-(\d+)\.json$/.exec(path);
  return m ? { player: m[1], fps: Number(m[2]) } : {};
}
/** Hunts saved by a person in the game carry no such name. */
export const byPerson = (path: string) => !told(path).player;

/** Checks a saved hunt, with the camera along the direction it kept. */
export function again(text: string, more: Partial<Setup> = {}) {
  const replay = readReplay(text);
  return seeded(replay.seed, () => {
    const bare = new Bare(replay);
    const back = new Player(replay, bare);
    const name = more.player ?? "person";
    const fps = more.fps ?? 60;
    const { width, height } = replay;
    const d = new Detector(bare.world, bare.outside, {
      aspect: width && height ? width / height : undefined,
      ...more,
      player: name,
      seed: replay.seed,
      fps,
      turn: (out: Turn) => back.turn(0, out),
    });
    while (!back.isOver) {
      // The time spent inside the body is not watched.
      if (bare.hall) {
        back.step();
        continue;
      }
      d.step = back.at;
      d.run(() => back.step());
    }
    const hunt: Hunt = {
      map: replay.map,
      seed: replay.seed,
      player: name,
      fps,
      outcome: bare.world.outcome,
      ...d.finish(),
    };
    return { hunt, meshes: d.drawn.listed };
  });
}

/** Deep and long is worse than either alone. */
export const badness = (f: Fault) => f.depth * Math.sqrt(f.seconds + 0.1);

export interface Row {
  name: string;
  count: number;
  /** Faults whose deepest spot lies outside every box of the rules, and inside one. */
  outside: number;
  inBox: number;
  /** Of those outside every box: within 0.3 m of an armour box. */
  inPlate: number;
  perMinute: number;
  deepest: number;
  longest: number;
}
export interface Summary {
  map: number;
  giant: string;
  hunts: number;
  minutes: number;
  kinds: (Row & { share: number; doing: Row[]; depths: Row[]; parts: Row[] })[];
  players: { player: string; fps: number; minutes: number; perMinute: Record<Kind, number> }[];
  /** The ten worst, as [index of the hunt, index of the fault in it]. */
  worst: [number, number][];
}

export const DEPTHS = [
  ["under 0.5 m", 0, 0.5],
  ["0.5-2 m", 0.5, 2],
  ["over 2 m", 2, Infinity],
] as const;

const r2 = (v: number) => Math.round(v * 100) / 100;
function row(name: string, faults: Fault[], minutes: number): Row {
  return {
    name,
    count: faults.length,
    outside: faults.filter((f) => f.box >= 0).length,
    inBox: faults.filter((f) => f.box < 0).length,
    inPlate: faults.filter((f) => f.box >= 0 && f.plate < 0.3).length,
    perMinute: r2(faults.length / (minutes || 1)),
    deepest: r2(faults.reduce((m, f) => Math.max(m, f.depth), 0)),
    longest: r2(faults.reduce((m, f) => Math.max(m, f.seconds), 0)),
  };
}

export function summarize(map: number, hunts: Hunt[], giant = NAMES[map] ?? `map ${map}`): Summary {
  const steps = hunts.reduce((s, h) => s + h.steps, 0);
  const minutes = (steps * T.step) / 60;
  const all = hunts.flatMap((h) => h.faults);
  const by = (faults: Fault[], key: (f: Fault) => string) =>
    [...new Set(faults.map(key))]
      .map((n) =>
        row(
          n,
          faults.filter((f) => key(f) === n),
          minutes,
        ),
      )
      .sort((a, b) => b.count - a.count);
  const groups = new Map<string, Hunt[]>();
  for (const h of hunts) {
    const k = `${h.player}@${h.fps}`;
    groups.set(k, [...(groups.get(k) ?? []), h]);
  }
  return {
    map,
    giant,
    hunts: hunts.length,
    minutes: r2(minutes),
    kinds: KINDS.map((kind) => {
      const mine = all.filter((f) => f.kind === kind);
      return {
        ...row(kind, mine, minutes),
        share:
          Math.round((hunts.reduce((s, h) => s + h.inside[kind], 0) / (steps || 1)) * 1e4) / 1e4,
        doing: by(mine, (f) => f.doing),
        depths: DEPTHS.map(([name, lo, hi]) =>
          row(
            name,
            mine.filter((f) => f.depth >= lo && f.depth < hi),
            minutes,
          ),
        ),
        parts: by(mine, (f) => f.part),
      };
    }),
    players: [...groups.values()].map((g) => {
      const m = (g.reduce((s, h) => s + h.steps, 0) * T.step) / 60;
      const per = (k: Kind) =>
        r2(g.reduce((s, h) => s + h.faults.filter((f) => f.kind === k).length, 0) / (m || 1));
      return {
        player: g[0].player,
        fps: g[0].fps,
        minutes: r2(m),
        perMinute: {
          hunter: per("hunter"),
          camera: per("camera"),
          rope: per("rope"),
          hover: per("hover"),
        },
      };
    }),
    worst: hunts
      .flatMap((h, i) => h.faults.map((f, j) => ({ f, at: [i, j] as [number, number] })))
      .filter(({ f }) => f.kind === "hunter" || f.kind === "camera")
      .sort((a, b) => badness(b.f) - badness(a.f))
      .slice(0, 10)
      .map(({ at }) => at),
  };
}

export const worstOf = (s: Summary, hunts: Hunt[]) => s.worst.map(([i, j]) => hunts[i].faults[j]);

export function table(head: string[], rows: (string | number)[][]) {
  const cells = [head, ...rows.map((r) => r.map(String))];
  const wide = head.map((_, i) => Math.max(...cells.map((r) => r[i].length)));
  return cells
    .map((r) => r.map((c, i) => (i ? c.padStart(wide[i]) : c.padEnd(wide[i]))).join("  "))
    .join("\n");
}

const TITLES: Record<string, string> = {
  hunter: "hunter inside",
  camera: "camera inside",
  rope: "rope through",
  hover: "hovering",
};

export const faultTable = (faults: Fault[]) =>
  table(
    [
      "kind",
      "player",
      "seed",
      "step",
      "m",
      "s",
      "box m",
      "part",
      "doing",
      "m/s",
      "limb m/s",
      "since jump",
    ],
    faults.map((f) => [
      f.kind,
      f.player,
      f.seed,
      f.step,
      f.depth.toFixed(2),
      f.seconds.toFixed(2),
      f.box.toFixed(2),
      f.part,
      f.doing,
      f.speed,
      f.limbSpeed,
      f.sinceJump < 0 ? "-" : f.sinceJump.toFixed(2),
    ]),
  );

const pct = (n: number, of: number) => (of ? `${Math.round((100 * n) / of)}%` : "-");

export function show(s: Summary, hunts: Hunt[]) {
  const rows: (string | number)[][] = [];
  const line = (name: string, r: Row, share = "") => [
    name,
    r.count,
    r.perMinute.toFixed(2),
    share,
    `${r.outside} (${pct(r.outside, r.count)})`,
    r.inPlate,
    r.inBox,
    r.deepest.toFixed(2),
    r.longest.toFixed(2),
  ];
  for (const k of s.kinds) {
    rows.push(line(TITLES[k.name], k, `${(k.share * 100).toFixed(2)}%`));
    if (k.name !== "hover") for (const d of k.depths) rows.push(line(`  [${d.name}]`, d));
    for (const d of k.doing) rows.push(line(`  ${d.name}`, d));
  }
  const worst = worstOf(s, hunts);
  const top = (i: number) =>
    s.kinds[i].parts
      .slice(0, 8)
      .map((p) => `${p.name} ${p.count}`)
      .join(", ") || "none";
  return [
    `== ${s.giant}: ${s.hunts} hunts, ${s.minutes.toFixed(1)} minutes ==`,
    table(
      [
        "",
        "faults",
        "per min",
        "time",
        "outside every box",
        "of them at armour",
        "inside a box",
        "deepest m",
        "longest s",
      ],
      rows,
    ),
    "",
    `Parts, hunter: ${top(0)}`,
    `Parts, camera: ${top(1)}`,
    "",
    table(
      ["player", "fps", "min", ...KINDS],
      s.players.map((p) => [
        p.player,
        p.fps,
        p.minutes.toFixed(1),
        ...KINDS.map((k) => p.perMinute[k].toFixed(2)),
      ]),
    ),
    "",
    "Ten worst (hunter and camera). box m: distance to the nearest box of the rules, negative inside.",
    worst.length ? faultTable(worst) : "none",
  ].join("\n");
}

export function showMeshes(meshes: Listed[]) {
  const used = meshes.filter((m) => m.used);
  const out = new Map<string, number>();
  for (const m of meshes) if (!m.used) out.set(m.why, (out.get(m.why) ?? 0) + 1);
  return [
    `Meshes used: ${used.length}`,
    table(
      ["part", "triangles", "copies", "shells", "solid", "weed left out", "bends"],
      used.map((m) => [
        m.part,
        m.triangles,
        m.copies,
        m.shells,
        m.solid,
        m.weed,
        m.bends ? "yes" : "",
      ]),
    ),
    `Left out: ${[...out].map(([why, n]) => `${n} ${why}`).join("; ") || "none"}`,
  ].join("\n");
}
