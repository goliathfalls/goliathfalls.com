// `?speed` lets the computer play a fixed hunt and shows how fast this computer draws it.
// Nothing of it leaves the page.
import type { View } from "./render/scene";
import type { Inside } from "./sim/inside";
import { T } from "./sim/tuning";
import type { World } from "./sim/world";

export interface Game {
  world: World;
  view: View;
  hall(): Inside | null;
}
/** What the game offers on `window.hunt`. */
interface Hunt {
  skip(seconds: number): void;
  hold(still: boolean): void;
}
export interface Watcher {
  begin(at: number): void;
  step(rules: { readonly events: readonly { readonly type: string }[] }): void;
  end(): void;
}

const FIGHT = 60;
const BEFORE = 3;
const INSIDE = 10;
/** Seconds of rules after which a hunt counts as one that does not end. */
const LONGEST_HUNT = 600;
const SLOWEST = 40;
const LIMIT = 12_000;
const IN_A_ROW = 10;
const PARTS = ["fight", "entry", "inside"] as const;
const NAMES = ["Fight", "Into the giant", "Inside"];
const RATES = [24, 30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 180, 200, 240, 360];
const EVENTS = (
  "impact throw hook miss rip mend breath snap hurt fell haul strike windup wound begin blow " +
  "whiff seam evaded stage warn bared wiped slap thrown flow roar knees call friend heard " +
  "takeover enter onward won lost area gone bloom rise groan turn land kneel cut loose flood " +
  "out end give"
).split(" ");

const round = (n: number, digits = 1) => {
  const k = 10 ** digits;
  return Math.round(n * k) / k;
};

/** Everything about each picture, in room made before the first one. */
export class Pictures {
  count = 0;
  readonly part: Uint8Array;
  readonly began: Float64Array;
  /** Since the picture before began. */
  readonly since: Float32Array;
  /** Until the next picture began. A slow picture shows its cost here, beside its causes. */
  readonly took: Float32Array;
  readonly work: Float32Array;
  /** Below zero when unknown. */
  readonly card: Float32Array;
  readonly shaders: Int32Array;
  readonly shapes: Int32Array;
  readonly textures: Int32Array;
  readonly steps: Uint16Array;
  readonly hidden: Uint8Array;
  /** One bit for each kind of event, in two halves. */
  readonly events: Uint32Array;
  readonly kinds = [...EVENTS];
  private readonly bits = new Map(EVENTS.map((kind, i) => [kind, i]));

  constructor(readonly room: number) {
    this.part = new Uint8Array(room);
    this.began = new Float64Array(room);
    this.since = new Float32Array(room);
    this.took = new Float32Array(room);
    this.work = new Float32Array(room);
    this.card = new Float32Array(room).fill(-1);
    this.shaders = new Int32Array(room);
    this.shapes = new Int32Array(room);
    this.textures = new Int32Array(room);
    this.steps = new Uint16Array(room);
    this.hidden = new Uint8Array(room);
    this.events = new Uint32Array(room * 2);
  }
  get isFull() {
    return this.count >= this.room;
  }
  hear(i: number, kind: string) {
    let bit = this.bits.get(kind);
    if (bit === undefined) {
      bit = Math.min(63, this.kinds.length);
      this.kinds[bit] = bit < 63 ? kind : "other";
      this.bits.set(kind, bit);
    }
    this.events[i * 2 + (bit >> 5)] |= 1 << (bit & 31);
  }
  heard(i: number) {
    return this.kinds.filter((_, bit) => this.events[i * 2 + (bit >> 5)] & (1 << (bit & 31)));
  }
}

export interface Spread {
  typical: number;
  /** The average of the slowest hundredth, at least one picture. */
  slowest: number;
  longest: number;
  over16: number;
  over50: number;
}

export function spread(values: ArrayLike<number>): Spread {
  const sorted = Float64Array.from(values).sort();
  const n = sorted.length;
  if (!n) return { typical: 0, slowest: 0, longest: 0, over16: 0, over50: 0 };
  const few = Math.max(1, Math.round(n / 100));
  let sum = 0;
  for (let i = n - few; i < n; i++) sum += sorted[i];
  let over16 = 0;
  let over50 = 0;
  for (const v of sorted) {
    if (v > 16.7) over16++;
    if (v > 50) over50++;
  }
  return {
    typical: round((sorted[(n - 1) >> 1] + sorted[n >> 1]) / 2),
    slowest: round(sum / few),
    longest: round(sorted[n - 1]),
    over16,
    over50,
  };
}

/** Times from one picture to the next. */
export interface Pace extends Omit<Spread, "over16"> {
  /** Longer than one and a half turns of the screen. */
  missed: number;
}

export interface Summary {
  pictures: number;
  perSecond: number;
  time: Pace;
  work: Spread;
  card: Spread | null;
}

/** `rate` is how many pictures a second the screen shows. */
export function summarise(all: Pictures, part: number, rate = 60): Summary | null {
  const time: number[] = [];
  const work: number[] = [];
  const card: number[] = [];
  let total = 0;
  for (let i = 0; i < all.count; i++) {
    if (all.part[i] !== part) continue;
    time.push(all.took[i]);
    work.push(all.work[i]);
    if (all.card[i] >= 0) card.push(all.card[i]);
    total += all.took[i];
  }
  if (!time.length) return null;
  // A perfect picture on a screen with 60 a second takes 16.6 to 16.8 ms.
  const turn = 1500 / (rate || 60);
  const { over16: _, ...pace } = spread(time);
  return {
    pictures: time.length,
    perSecond: total > 0 ? round((time.length * 1000) / total) : 0,
    time: { ...pace, missed: time.filter((t) => t > turn).length },
    work: spread(work),
    card: card.length ? spread(card) : null,
  };
}

/** The most common time between two pictures, to a tenth of a millisecond. */
export function commonest(gaps: number[]) {
  const bins = new Map<number, number>();
  let best = 0;
  let most = 0;
  for (const gap of gaps) {
    if (gap <= 0) continue;
    const bin = Math.round(gap * 10);
    const n = (bins.get(bin) ?? 0) + 1;
    bins.set(bin, n);
    if (n > most || (n === most && bin < best)) [best, most] = [bin, n];
  }
  return best / 10;
}

/**
 * Browsers do not tell how fast the screen is. The quick pictures come closest to it, also when
 * most pictures miss a turn.
 */
export function screenRate(gaps: number[]) {
  const sorted = gaps.filter((g) => g > 1).sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const rate = 1000 / sorted[Math.floor(sorted.length * 0.1)];
  const near = RATES.reduce((a, b) => (Math.abs(b - rate) < Math.abs(a - rate) ? b : a));
  return Math.abs(near - rate) / near < 0.1 ? near : Math.round(rate);
}

/**
 * A picture is on time within one and a half turns of a screen with 60 pictures a second. On a
 * slower computer its usual pace counts instead, up to 50 ms.
 */
export const onTime = (usual: number) => Math.min(50, Math.max(25, usual * 1.5));

/** When the first picture began after which ten pictures in a row came on time. */
export function playable(all: Pictures, limit: number) {
  for (let i = 0; i + IN_A_ROW < all.count; i++) {
    if (all.part[i + IN_A_ROW] !== 0) break;
    let k = 1;
    while (k <= IN_A_ROW && all.took[i + k] <= limit) k++;
    if (k > IN_A_ROW) return all.began[i];
  }
  return null;
}

type Times = Record<string, number | null>;
interface Timed {
  readonly name: string;
  readonly startTime: number;
  readonly duration: number;
}

/** Joins the marks that other scripts of the start left with `performance.mark` to our own. */
export function allMarks(left: readonly Timed[], own: Times, html: number | null): Times {
  const times: Times = { html };
  for (const [i, e] of left.entries()) {
    const name = e.name.slice(0, 30);
    if (i < 20 || name === "playable" || name === "title") times[name] ??= e.startTime;
  }
  return Object.assign(times, own);
}

/** The longest task that began before `until`. */
export function longestTask(
  tasks: readonly Pick<Timed, "startTime" | "duration">[],
  until: number,
) {
  let most = 0;
  for (const t of tasks) if (t.startTime < until && t.duration > most) most = t.duration;
  return most;
}

export interface Loaded {
  name: string;
  start: number;
  end: number;
  /** Sent over the network. 0 came from the cache, null is not known. */
  bytes: number | null;
}

export interface Facts {
  version: string;
  browser: string;
  cores: number | null;
  card: string;
  screen: [number, number];
  ratio: number;
  drawn: [number, number];
  drawnFirst: [number, number];
  quality: number;
  lowered: number;
  hidden: boolean;
  /** Why the way into the giant is missing. */
  stopped: string;
  firstByte: number | null;
  marks: Times;
  /** Long tasks of the page. Null where the browser does not tell them. */
  tasks: Pick<Timed, "startTime" | "duration">[] | null;
  first: { work: number; shaders: number; shapes: number; textures: number } | null;
  files: Loaded[];
  /** Seconds of fight that were asked for. */
  length: number;
  jump: { rules: number; ms: number } | null;
  /** The picture in which the hunter went into the giant, or -1. */
  entered: number;
}

export interface Report {
  notes: string[];
  second: string;
  start: [string, string][];
  head: string[];
  rows: string[][];
  about: string;
  facts: [string, string][];
  files: string[][];
  text: string;
}

const seconds = (ms: number | null | undefined) =>
  ms === null || ms === undefined ? "not reached" : `${(ms / 1000).toFixed(2)} s`;
const ms = (n: number) => `${n.toFixed(1)} ms`;
const size = (bytes: number | null) =>
  bytes === null
    ? "not known"
    : bytes === 0
      ? "0 (from the cache)"
      : bytes < 1000
        ? `${bytes} bytes`
        : `${(bytes / 1000).toFixed(1)} kB`;

const TWICE =
  "Run this twice. After an update, the first run shows what a new player gets. The second shows a returning player, whose browser has kept the game's shaders.";

const COLUMNS = [
  "part",
  "began",
  "since",
  "took",
  "work",
  "card",
  "shaders",
  "shapes",
  "textures",
  "steps",
  "hidden",
  "events",
];

export function report(facts: Facts, all: Pictures): Report {
  const gaps: number[] = [];
  for (let i = 0; i < all.count; i++) gaps.push(all.took[i]);
  const usual = commonest(gaps);
  const rate = screenRate(gaps);
  const limit = onTime(usual);
  const told = facts.marks.playable ?? null;
  const ready = told ?? playable(all, limit);
  const marks: Times = {};
  for (const [name, at] of Object.entries(facts.marks))
    marks[name] = at === null ? null : round(at);
  marks.playable = ready === null ? null : round(ready);

  let until = ready ?? 0;
  if (ready === null)
    for (let i = 0; i < all.count && all.part[i] === 0; i++) until = all.began[i] + all.took[i];
  const blocked = facts.tasks ? round(longestTask(facts.tasks, until || Infinity)) : null;

  const sums = PARTS.map((_, i) => summarise(all, i, rate));
  const shown = [0, 1, 2].filter((i) => sums[i]);
  const row = (name: string, cell: (s: Summary) => string) => [
    name,
    ...shown.map((i) => cell(sums[i]!)),
  ];
  const cardRow = (name: string, show: (s: Spread) => string) =>
    row(`Graphics card: ${name}`, (s) => (s.card ? show(s.card) : "not known"));
  const hasCard = sums.some((s) => s?.card);
  const rows = shown.length
    ? [
        row("Pictures a second", (s) => s.perSecond.toFixed(1)),
        row("Typical work", (s) => ms(s.work.typical)),
        row("Work over 16.7 ms", (s) => String(s.work.over16)),
        row("Slowest 1%", (s) => ms(s.time.slowest)),
        row("Longest", (s) => ms(s.time.longest)),
        row("Missed a turn of the screen", (s) => String(s.time.missed)),
        row("Over 50 ms", (s) => String(s.time.over50)),
        ...(hasCard
          ? [
              cardRow("Typical", (v) => ms(v.typical)),
              cardRow("Slowest 1%", (v) => ms(v.slowest)),
              cardRow("Longest", (v) => ms(v.longest)),
              cardRow("Over 16.7 ms", (v) => String(v.over16)),
              cardRow("Over 50 ms", (v) => String(v.over50)),
            ]
          : []),
      ]
    : [];
  const head = ["", ...shown.map((i) => NAMES[i])];

  const notes: string[] = [];
  if (facts.hidden)
    notes.push("This result does not count, because the page was hidden while measuring.");
  if (facts.stopped) notes.push(facts.stopped);

  const span = facts.length === FIGHT ? "first minute" : `first ${facts.length} seconds`;
  const fought = sums[0]?.time;
  const e = facts.entered;
  const entry =
    e < 0
      ? "not reached"
      : `${ms(all.took[e])} (script ${ms(all.work[e])}, ${all.shaders[e]} new shaders)`;
  const start: [string, string][] = [
    ["First byte of the page", facts.firstByte === null ? "not known" : ms(facts.firstByte)],
    ["Opening to the title", seconds(marks.title)],
    ["Opening to first picture", seconds(marks.first)],
    ["Opening until the game can be played", seconds(ready)],
    [
      "Longest time the page could not react before that",
      // Browsers only tell tasks of 50 ms and more.
      blocked === null ? "not known" : blocked ? ms(blocked) : "under 50 ms",
    ],
    [`Longest picture in the ${span}`, fought ? ms(fought.longest) : "not known"],
    [`Slowest 1% in the ${span}`, fought ? ms(fought.slowest) : "not known"],
    ["Picture in which the giant is entered", entry],
  ];
  const second =
    facts.jump && e >= 0
      ? `The ${span} did not reach the inside of the giant, so a short second part was added. ` +
        `It jumps ahead to ${BEFORE} seconds before the hunter goes in.`
      : "";
  const about =
    `Work is the time the script needs for a picture. The other times run from one ` +
    `picture to the next. Slowest 1% is the average of the slowest hundredth. A picture missed ` +
    `a turn of the screen when it took over ${round(1500 / (rate || 60))} ms. The very first ` +
    `picture counts toward the start only. ` +
    (told === null
      ? `The game can be played once ten pictures in a row each come within ${Math.round(limit)} ms.`
      : "The game itself said when it could be played.");
  const known: [string, string][] = [
    ["Browser", facts.browser],
    ["Screen", rate ? `about ${rate} pictures a second` : "not known"],
    ["Graphics card", facts.card || "not known"],
  ];
  const files = facts.files.map((f) => [
    f.name,
    size(f.bytes),
    `${ms(f.end - f.start)} (${Math.round(f.start)} to ${Math.round(f.end)} ms)`,
  ]);

  const lines = [
    `Goliath Falls speed report, ${facts.version}`,
    TWICE,
    ...notes,
    "",
    ...start.map(([k, v]) => `${k}: ${v}`),
    "",
    ...(second ? [second, ""] : []),
    ...(rows.length ? [["Part", ...head.slice(1)], ...rows].map((r) => r.join(" | ")) : []),
    about,
    "",
    ...known.map(([k, v]) => `${k}: ${v}`),
    "",
    ...(files.length
      ? files.map((f) => f.join(" | "))
      : ["The browser gave no times for script and style files."]),
    "",
    "",
  ].join("\n");

  const order = Array.from({ length: all.count }, (_, i) => i)
    .sort((a, b) => all.took[b] - all.took[a] || all.work[b] - all.work[a])
    .slice(0, SLOWEST);
  const rowOf = (i: number) => [
    all.part[i],
    Math.round(all.began[i]),
    round(all.since[i]),
    round(all.took[i]),
    round(all.work[i]),
    all.card[i] < 0 ? null : round(all.card[i]),
    all.shaders[i],
    all.shapes[i],
    all.textures[i],
    all.steps[i],
    all.hidden[i],
    all.heard(i).join(" "),
  ];
  const slowest = order.map(rowOf);
  const data = {
    version: facts.version,
    counts: !facts.hidden,
    stopped: facts.stopped || undefined,
    browser: facts.browser,
    cores: facts.cores,
    card: facts.card,
    screen: facts.screen,
    ratio: facts.ratio,
    drawn: facts.drawn,
    drawnFirst: facts.drawnFirst,
    rate,
    usual,
    onTime: round(limit),
    quality: facts.quality,
    lowered: facts.lowered,
    firstByte: facts.firstByte === null ? null : round(facts.firstByte),
    marks,
    blocked,
    first: facts.first,
    files: facts.files.map((f) => [f.name, round(f.start), round(f.end), f.bytes]),
    jump: facts.jump,
    entered: e < 0 ? null : rowOf(e),
    parts: Object.fromEntries(PARTS.map((name, i) => [name, sums[i]])),
    columns: COLUMNS,
    slowest,
  };
  let json = JSON.stringify(data);
  // Only a page with very many files or events gets here.
  while (lines.length + json.length >= LIMIT && slowest.length) {
    slowest.pop();
    json = JSON.stringify(data);
  }
  return { notes, second, start, head, rows, about, facts: known, files, text: lines + json };
}

/** Only the name of the file: the folders of a page opened from disk can tell who owns it. */
const nameOf = (address: string) =>
  (address.split(/[?#]/)[0].split("/").filter(Boolean).pop() ?? "").slice(0, 60);

function loaded(): Loaded[] {
  const entries = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
  return entries
    .filter(
      (e) =>
        !/^(data|blob):/.test(e.name) &&
        (e.initiatorType === "script" || /\.(m?js|css|ts)$/.test(nameOf(e.name))),
    )
    .slice(0, 20)
    .map((e) => ({
      name: nameOf(e.name),
      start: e.startTime,
      end: e.responseEnd,
      // Older browsers, pages opened from a folder and files from another address do not tell.
      bytes:
        typeof e.transferSize !== "number" ||
        (e.transferSize === 0 && !e.decodedBodySize && !e.encodedBodySize)
          ? null
          : e.transferSize,
    }));
}

interface Timer {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}
const QUERIES = 8;
/** Pictures that pass before the time of the graphics card is asked for. */
const LATER = 3;

/** Asks the graphics card how long each picture took, and never waits for the answer. */
class CardClock {
  private readonly queries: WebGLQuery[] = [];
  private readonly owners = new Int32Array(QUERIES);
  private readonly ages = new Int32Array(QUERIES);
  private oldest = 0;
  private waiting = 0;
  private isOpen = false;
  private tick = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly timer: Timer,
    private readonly into: Float32Array,
  ) {
    for (let i = 0; i < QUERIES; i++) {
      const q = gl.createQuery();
      if (q) this.queries.push(q);
    }
  }
  get isBusy() {
    return this.waiting > 0;
  }
  begin() {
    this.tick++;
    this.read();
    if (this.waiting >= this.queries.length) return;
    this.gl.beginQuery(
      this.timer.TIME_ELAPSED_EXT,
      this.queries[(this.oldest + this.waiting) % this.queries.length],
    );
    this.isOpen = true;
  }
  end(owner: number) {
    if (!this.isOpen) return;
    this.gl.endQuery(this.timer.TIME_ELAPSED_EXT);
    this.isOpen = false;
    const i = (this.oldest + this.waiting) % this.queries.length;
    this.owners[i] = owner;
    this.ages[i] = this.tick;
    this.waiting++;
  }
  read(later = LATER) {
    const { gl } = this;
    let checked = false;
    let broken = false;
    while (this.waiting > 0) {
      const i = this.oldest;
      if (this.tick - this.ages[i] < later) return;
      const q = this.queries[i];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) return;
      if (!checked) {
        broken = !!gl.getParameter(this.timer.GPU_DISJOINT_EXT);
        checked = true;
      }
      if (!broken && this.owners[i] >= 0)
        this.into[this.owners[i]] = Number(gl.getQueryParameter(q, gl.QUERY_RESULT)) / 1e6;
      this.oldest = (i + 1) % this.queries.length;
      this.waiting--;
    }
  }
  close() {
    for (const q of this.queries) this.gl.deleteQuery(q);
  }
}

function cardName(gl: WebGL2RenderingContext) {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name: unknown = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  return typeof name === "string" ? name.slice(0, 160) : "";
}

/** 0 is the full picture, 3 the lightest. */
const levelOf = (q: View["quality"]) => (!q.hdr ? 3 : !q.shadows ? 2 : !q.contact ? 1 : 0);

export function watch(
  game: Game,
  marks: Record<string, number>,
  early: number[],
  asked: number,
  wasHidden: boolean,
): Watcher {
  const { world, view } = game;
  const { renderer } = view;
  const { info, domElement } = renderer;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  // `?speed=3` is a short run for checks.
  const fight = asked > 0 ? Math.min(asked, 300) : FIGHT;
  const inside = Math.min(INSIDE, fight);
  const all = new Pictures(Math.ceil((fight + BEFORE * 2 + inside + 2) * 400));
  const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2") as Timer | null;
  const clock = timer ? new CardClock(gl, timer, all.card) : null;
  const card = cardName(gl);
  const drawn = (): [number, number] => [domElement.width, domElement.height];
  // Looked up late, because the game may still be getting ready.
  const hunt = () => (window as unknown as { hunt: Hunt }).hunt;

  let hidden = wasHidden || document.hidden;
  let hidNow = hidden;
  const hide = () => {
    if (document.hidden) hidden = hidNow = true;
  };
  document.addEventListener("visibilitychange", hide);
  for (const e of performance.getEntriesByType("visibility-state"))
    if (e.name === "hidden") hidden = true;

  const longTasks = watchTasks();
  const line = element("p");
  line.id = "speed-line";
  document.head.append(element("style", STYLE));
  let left = -1;
  const countdown = (s: number) => {
    const n = Math.max(0, Math.ceil(s));
    if (n === left) return;
    left = n;
    line.textContent = `Measuring. Keep this window in front. ${n} seconds left.`;
  };

  let phase: "fight" | "jump" | "entry" | "inside" | "done" = "fight";
  let seen = 0;
  let at = 0;
  let before = -1;
  let began = 0;
  let from = -1;
  let open = -1;
  let steps = 0;
  let fallen = 0;
  let entered = -1;
  let shaders = info.programs?.length ?? 0;
  let shapes = info.memory.geometries;
  let textures = info.memory.textures;
  let first: Facts["first"] = null;
  let drawnFirst = drawn();
  let jump: Facts["jump"] = null;

  // The game tells its counter nothing while the giant falls.
  const step = world.step;
  world.step = () => {
    const wasWon = world.outcome === "won";
    step.call(world);
    if (!wasWon) return;
    fallen++;
    if (phase !== "jump") steps++;
  };

  /** Notes the end of a picture. Returns its place in the record, or -1. */
  const keep = (done: number) => {
    const nowShaders = info.programs?.length ?? 0;
    const nowShapes = info.memory.geometries;
    const nowTextures = info.memory.textures;
    let i = -1;
    seen++;
    if (seen === 1) {
      // The first picture may build every shader. It belongs to the start.
      marks.first = done;
      first = {
        work: round(done - began),
        shaders: nowShaders,
        shapes: nowShapes,
        textures: nowTextures,
      };
      drawnFirst = drawn();
      all.events[0] = all.events[1] = 0;
    } else {
      if (seen === 2) marks.second = done;
      if (!all.isFull) {
        i = all.count++;
        all.part[i] = phase === "fight" ? 0 : phase === "entry" ? 1 : 2;
        all.began[i] = began;
        all.since[i] = before < 0 ? 0 : Math.max(0, at - before);
        all.took[i] = done - began;
        all.work[i] = done - began;
        all.shaders[i] = nowShaders - shaders;
        all.shapes[i] = nowShapes - shapes;
        all.textures[i] = nowTextures - textures;
        all.steps[i] = steps;
        all.hidden[i] = hidNow || document.hidden ? 1 : 0;
        hidNow = false;
      }
    }
    shaders = nowShaders;
    shapes = nowShapes;
    textures = nowTextures;
    steps = 0;
    before = at;
    open = i;
    return i;
  };
  const start = (now: number, clockNow: number) => {
    if (open >= 0) all.took[open] = Math.max(0, now - before);
    open = -1;
    at = now;
    began = clockNow;
    if (from < 0 && seen > 0) from = now;
  };

  for (let k = 0; k + 2 < early.length; k += 3) {
    start(early[k], early[k + 1]);
    keep(early[k + 2]);
  }

  const finish = (stopped = "") => {
    phase = "done";
    hunt().hold(true);
    world.step = step;
    document.removeEventListener("visibilitychange", hide);
    const size = drawn();
    let tries = 0;
    const settle = () => {
      clock?.read(0);
      if (clock?.isBusy && tries++ < 10) {
        requestAnimationFrame(settle);
        return;
      }
      clock?.close();
      const page = performance.getEntriesByType("navigation")[0] as
        | PerformanceNavigationTiming
        | undefined;
      const built: unknown = import.meta.env?.VITE_GAME_VERSION;
      const times = allMarks(
        performance.getEntriesByType("mark"),
        marks,
        page && page.responseEnd > 0 ? page.responseEnd : null,
      );
      times.title ??= titleAt(marks.first);
      line.remove();
      show(
        report(
          {
            version: typeof built === "string" ? built : "unknown",
            browser: navigator.userAgent.slice(0, 300),
            cores: navigator.hardwareConcurrency || null,
            card,
            screen: [screen.width, screen.height],
            ratio: devicePixelRatio,
            drawn: size,
            drawnFirst,
            quality: levelOf(view.quality),
            lowered: view.quality.lowered,
            hidden,
            stopped,
            firstByte: page && page.responseStart > 0 ? page.responseStart : null,
            marks: times,
            tasks: longTasks(),
            first,
            files: loaded(),
            length: fight,
            jump,
            entered,
          },
          all,
        ),
      );
    };
    settle();
  };

  const fallSteps = Math.round(T.fall.time / T.step);
  const skipFall = fallSteps - Math.round(BEFORE / T.step);
  const leap = () => {
    phase = "jump";
    const { hold, skip } = hunt();
    hold(true);
    countdown(BEFORE + inside);
    let spent = 0;
    const isGoing = () => world.outcome === "fighting" && world.time < LONGEST_HUNT;
    const run = () => {
      const t = performance.now();
      // In pieces, so that the browser does not take the page for dead.
      while (isGoing() && performance.now() - t < 100) skip(T.step);
      spent += performance.now() - t;
      if (isGoing()) {
        setTimeout(run, 0);
        return;
      }
      jump = { rules: round(world.time), ms: Math.round(spent) };
      if (world.outcome === "fighting")
        return finish("The hunt did not end within ten minutes, so measuring stopped there.");
      if (world.outcome !== "won") return finish("The hunt was lost, so measuring stopped there.");
      if (!game.hall() && fallen < skipFall) skip((skipFall - fallen) * T.step);
      phase = game.hall() ? "inside" : "entry";
      from = before = open = -1;
      hold(false);
    };
    setTimeout(run, 50);
  };

  /** Ends a part once the next picture is due, so that its last picture has a real length. */
  const later = (then: () => void) => {
    phase = "jump";
    hunt().hold(true);
    requestAnimationFrame((now) => {
      start(now, performance.now());
      then();
    });
  };

  return {
    begin(now) {
      if (phase === "jump" || phase === "done") return;
      start(now, performance.now());
      clock?.begin();
      began = performance.now();
    },
    step({ events }) {
      if (phase === "jump" || phase === "done" || all.isFull) return;
      steps++;
      for (let i = 0; i < events.length; i++) all.hear(all.count, events[i].type);
    },
    end() {
      if (phase === "jump" || phase === "done") return;
      const done = performance.now();
      const i = keep(done);
      clock?.end(i);
      if (!line.isConnected) document.body.append(line);
      const passed = from < 0 ? 0 : (at - from) / 1000;
      // The picture that builds the inside belongs to the step into the giant.
      if (entered < 0 && i >= 0 && game.hall()) {
        entered = i;
        all.part[i] = 1;
        phase = "inside";
        from = -1;
        countdown(inside);
      } else if (phase === "fight") {
        if (passed >= fight || all.isFull || world.outcome === "lost") later(leap);
        else if (world.outcome === "won") phase = "entry";
        else countdown(fight - passed + BEFORE + inside);
      } else if (phase === "inside") {
        if (passed >= inside || all.isFull || game.hall()?.outcome !== "fighting") later(finish);
        else countdown(inside - passed);
      } else if (all.isFull) later(finish);
      else countdown(Math.max(0, (fallSteps - fallen) * T.step) + inside);
    },
  };
}

/** Collects the long tasks since the page opened. Returns how to read them and stop. */
function watchTasks() {
  if (!globalThis.PerformanceObserver?.supportedEntryTypes?.includes("longtask")) return () => null;
  const tasks: { startTime: number; duration: number }[] = [];
  const add = (list: PerformanceEntryList) => {
    for (const { startTime, duration } of list) tasks.push({ startTime, duration });
  };
  try {
    const observer = new PerformanceObserver((list) => add(list.getEntries()));
    observer.observe({ type: "longtask", buffered: true });
    return () => {
      add(observer.takeRecords());
      observer.disconnect();
      return tasks;
    };
  } catch {
    return () => null;
  }
}

/**
 * The title stands in the page itself, so it shows with the first thing the browser paints. When
 * that came only with the game, the title of a normal visit shows with the first picture.
 */
function titleAt(first: number) {
  const paint = performance.getEntriesByName("first-contentful-paint")[0]?.startTime;
  return paint !== undefined && paint < first ? paint : first;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = "") {
  const e = document.createElement(tag);
  e.textContent = text;
  return e;
}

function table(head: string[] | null, rows: string[][]) {
  const t = element("table");
  const add = (cells: string[], isHead: boolean) => {
    const tr = t.insertRow();
    for (const [i, text] of cells.entries()) {
      const c = element(isHead || i === 0 ? "th" : "td", text);
      if (c.tagName === "TH") c.scope = isHead ? "col" : "row";
      tr.append(c);
    }
  };
  if (head) add(head, true);
  for (const r of rows) add(r, false);
  const box = element("div");
  box.className = "wide";
  box.append(t);
  return box;
}

function show(r: Report) {
  const page = element("div");
  page.id = "speed";
  const body = element("div");
  page.append(body);
  body.append(element("h2", "Speed of the game on this computer"), element("p", TWICE));
  for (const note of r.notes) body.append(element("strong", note));

  const button = element("button", "Copy the result");
  button.type = "button";
  const said = element("p");
  said.setAttribute("role", "status");
  const area = element("textarea");
  area.readOnly = true;
  area.hidden = true;
  area.value = r.text;
  area.setAttribute("aria-label", "The result as text");
  const byHand = () => {
    area.hidden = false;
    said.textContent = "The browser did not copy it. The text is selected, so copy it yourself.";
    area.focus();
    area.select();
    area.setSelectionRange(0, area.value.length);
  };
  button.onclick = () => {
    if (!navigator.clipboard?.writeText) return byHand();
    navigator.clipboard.writeText(r.text).then(() => {
      said.textContent = "Copied.";
    }, byHand);
  };
  const bar = element("div");
  bar.className = "copy";
  bar.append(button, said);
  body.append(bar, area, table(null, r.start));
  if (r.second) body.append(element("p", r.second));
  if (r.rows.length) body.append(table(r.head, r.rows));
  body.append(element("p", r.about), table(null, r.facts));
  body.append(
    r.files.length
      ? table(["File", "Over the network", "Time"], r.files)
      : element("p", "The browser gave no times for script and style files."),
  );
  // Right click has to work here, to copy by hand.
  page.addEventListener("contextmenu", (e) => e.stopPropagation());
  document.body.append(page);
}

const STYLE = `
#speed-line{position:fixed;z-index:100;left:50%;bottom:6px;transform:translateX(-50%);margin:0;padding:4px 10px;width:max-content;max-width:96vw;background:#000c;color:#fff;font:13px/1.3 system-ui,sans-serif;text-align:center;pointer-events:none}
#speed{position:fixed;z-index:100;inset:0;overflow:auto;background:#fff;color:#111;color-scheme:light;font:15px/1.4 system-ui,sans-serif;user-select:text;-webkit-user-select:text;touch-action:auto}
#speed>div{max-width:760px;margin:0 auto;padding:16px}
#speed h2{margin:0 0 12px;font-size:20px}
#speed strong{display:block;margin:0 0 12px;padding:8px 10px;border:2px solid #b00020;color:#b00020}
#speed p{margin:8px 0}
#speed .copy{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px}
#speed button{padding:12px 18px;background:#111;color:#fff;font-size:16px}
#speed button:focus-visible{outline:3px solid #06c}
#speed textarea{display:block;width:100%;height:160px;margin:12px 0;font:12px/1.3 monospace;user-select:text;-webkit-user-select:text}
#speed .wide{overflow-x:auto;margin:16px 0}
#speed table{border-collapse:collapse;width:100%}
#speed th,#speed td{padding:5px 8px;border-bottom:1px solid #ccc;text-align:left;vertical-align:top;overflow-wrap:anywhere}
#speed th{font-weight:600}
@media (max-width:520px){#speed{font-size:13px}#speed>div{padding:10px}#speed th,#speed td{padding:4px}}
`;
