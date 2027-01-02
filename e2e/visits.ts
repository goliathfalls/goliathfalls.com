// How long a first visit and a second one take until the hunt can be played, and its first 10 s:
// bun run perf:first [folder ...] [--repeats n] [--line 50/30]
// A browser keeps finished shaders, so a game that was opened here before looks fast. A first
// visitor has none. Here every browser gets shaders nobody has seen. Then it is closed and opened
// again for the second visit, as a player does on another day. `--line` is the line to the server:
// megabits a second / milliseconds there and back. Without it nothing is downloaded from afar.
import { mkdtempSync, rmSync } from "node:fs";
import { availableParallelism, loadavg, tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import { graphics, isSoftware, launch, serve } from "./perf/browser";
import { spread } from "./perf/stats";

interface Seen {
  stops: [from: number, ms: number][];
  pictures: number[];
  playable: number;
}
type Watched = typeof globalThis & { seen: Seen };

/** Runs in the page before the game. */
function watch(salt: number) {
  const seen: Seen = { stops: [], pictures: [], playable: 0 };
  (globalThis as Watched).seen = seen;
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) seen.stops.push([e.startTime, e.duration]);
  }).observe({ type: "longtask", buffered: true });

  // One more line in each shader that never does anything, with a number of this browser alone.
  const gl = WebGL2RenderingContext.prototype;
  const { createShader, shaderSource } = gl;
  const paints = new WeakSet<WebGLShader>();
  gl.createShader = function (type) {
    const shader = createShader.call(this, type);
    if (shader && type === this.FRAGMENT_SHADER) paints.add(shader);
    return shader;
  };
  let count = 0;
  gl.shaderSource = function (shader, text) {
    const end = text.lastIndexOf("}");
    const own = (salt + ++count / 1000).toFixed(4);
    const line = paints.has(shader)
      ? `\nif (gl_FragCoord.x < -${own}) discard;\n`
      : `\nif (gl_Position.w > ${own}e20) gl_Position.w = ${own};\n`;
    shaderSource.call(this, shader, text.slice(0, end) + line + text.slice(end));
  };

  const next = (time: number) => {
    seen.pictures.push(time);
    requestAnimationFrame(next);
  };
  requestAnimationFrame(next);
  // It can be played once no number stands there any more and ten pictures in a row came on time.
  const look = setInterval(() => {
    const last = seen.pictures.slice(-11);
    const isLoading = !("hunt" in globalThis) || document.getElementById("loading");
    if (isLoading || last.length < 11) return;
    if (last.some((t, i) => i > 0 && t - last[i - 1] > 25)) return;
    seen.playable = last[0];
    clearInterval(look);
  }, 50);
}

/** Runs in the page after the first seconds of play. */
function read(from: number) {
  const { stops, pictures, playable } = (globalThis as Watched).seen;
  const before = stops.filter(([at]) => at < playable).map(([, ms]) => ms);
  const after = pictures
    .map((t, i) => ({ t, ms: t - (pictures[i - 1] ?? t) }))
    .filter((p) => p.t > from);
  const click = after.filter((p) => p.t < from + 1000).map((p) => p.ms);
  const gaps = after
    .filter((p) => p.t >= from + 1000)
    .map((p) => p.ms)
    .sort((a, b) => b - a);
  const slow = gaps.slice(0, Math.max(1, Math.floor(gaps.length / 100)));
  return {
    title: performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0,
    playable,
    "all stops": before.reduce((a, b) => a + b, 0),
    "longest stop": Math.max(0, ...before),
    "longest at the click": Math.max(0, ...click),
    "slowest 1% in play": slow.reduce((a, b) => a + b, 0) / slow.length,
    "longest in play": gaps[0] ?? 0,
  };
}
type Visit = ReturnType<typeof read>;

const PLAY = 10_000;

interface Line {
  megabits: number;
  delay: number;
}

async function visits(url: string, line: Line | null) {
  const home = mkdtempSync(join(tmpdir(), "first-visit-"));
  const salt = 1 + Math.random() * 8;
  const result: Visit[] = [];
  try {
    for (let i = 0; i < 2; i++) {
      const context = await chromium.launchPersistentContext(home, {
        args,
        viewport: { width: 1728, height: 1000 },
        deviceScaleFactor: 2,
      });
      await context.addInitScript(watch, salt);
      const page = await context.newPage();
      if (line) {
        const cdp = await context.newCDPSession(page);
        const bytes = (line.megabits * 1e6) / 8;
        await cdp.send("Network.emulateNetworkConditions", {
          offline: false,
          latency: line.delay,
          downloadThroughput: bytes,
          uploadThroughput: bytes,
        });
      }
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(`${url}/?seed=1&map=0`);
      await page.waitForFunction(() => (globalThis as Watched).seen.playable > 0, undefined, {
        timeout: 60_000,
      });
      const from = await page.evaluate(() => performance.now());
      await page.click("#play");
      await page.waitForTimeout(PLAY);
      if (errors.length) throw new Error(`error on the page: ${errors[0]}`);
      result.push(await page.evaluate(read, from));
      await context.close();
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
  return result;
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { repeats: { type: "string", default: "3" }, line: { type: "string" } },
});
const wanted = /^(\d+)\/(\d+)$/.exec(values.line ?? "");
if (values.line && !wanted) throw new Error("--line takes megabits/milliseconds, such as 50/30.");
const line = wanted && { megabits: Number(wanted[1]), delay: Number(wanted[2]) };
const sites = (positionals.length ? positionals : ["dist"]).map(serve);
const args = [
  ...(process.platform === "darwin" ? ["--use-angle=metal"] : []),
  "--ignore-gpu-blocklist",
];
const seen = sites.map((): Visit[][] => [[], []]);
const load = () => `${loadavg()[0].toFixed(0)} on ${availableParallelism()} cores`;
console.log(`Load before: ${load()}${line ? `, line ${values.line}` : ""}`);
const browser = await launch(args);
const card = await graphics(browser);
await browser.close();
if (!card || isSoftware(card)) throw new Error("Times need a graphics card.");
// In turns, so that all versions share what else the computer does.
for (let r = 0; r < Number(values.repeats); r++)
  for (const [i, site] of sites.entries())
    for (const [v, visit] of (await visits(site.url, line)).entries()) seen[i][v].push(visit);
for (const [i, site] of sites.entries())
  for (const [v, runs] of seen[i].entries()) {
    console.log(
      `\n${site.name}, ${v ? "second visit, browser opened again" : "first visit, no shader kept"}`,
    );
    for (const name of Object.keys(runs[0]) as (keyof Visit)[]) {
      const all = runs.map((r) => r[name]);
      const [low, high] = [Math.min(...all), Math.max(...all)];
      console.log(
        `  ${name.padEnd(20)}${spread(all).median.toFixed(0).padStart(7)} ms   (${low.toFixed(0)} to ${high.toFixed(0)})`,
      );
    }
  }
console.log(`\nLoad after: ${load()}`);
for (const site of sites) site.stop();
