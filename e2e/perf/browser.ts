import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import {
  type Browser,
  type BrowserContext,
  type CDPSession,
  chromium,
  type Page,
} from "@playwright/test";
import type { Found, Moment, Plan, Played, Probed, Search } from "./page";
import { type Scene, SEARCH_LIMIT, SEEDS } from "./scenes";

export interface Site {
  name: string;
  url: string;
  stop(): void;
}

export function serve(folder: string): Site {
  const root = resolve(folder);
  if (!existsSync(join(root, "index.html")))
    throw new Error(`No built game in "${folder}". Run \`bun run build\` first.`);
  // Isolation gives the page a clock fine enough for parts of a frame.
  const headers = {
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Embedder-Policy": "require-corp",
  };
  const packed = new Map<string, Uint8Array<ArrayBuffer>>();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = decodeURIComponent(new URL(request.url).pathname);
      const file = join(root, path.endsWith("/") ? `${path}index.html` : path);
      if (!file.startsWith(root + sep) || !statSync(file, { throwIfNoEntry: false })?.isFile())
        return new Response("Not found", { status: 404 });
      // Packed like on the real server, so that a slow line loads as much as there.
      if (!/\.(html|js|css|json|svg)$/.test(file)) return new Response(Bun.file(file), { headers });
      const body = packed.get(file) ?? Bun.gzipSync(readFileSync(file));
      packed.set(file, body);
      const type = Bun.file(file).type;
      return new Response(body, {
        headers: { ...headers, "Content-Type": type, "Content-Encoding": "gzip" },
      });
    },
  });
  return { name: folder, url: `http://127.0.0.1:${server.port}`, stop: () => server.stop(true) };
}

export const launch = (args: string[]) => chromium.launch({ args });

export async function graphics(browser: Browser) {
  const page = await browser.newPage();
  const name = await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return "";
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  });
  await page.close();
  return name;
}
export const isSoftware = (name: string) =>
  /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);

export interface Size {
  name: string;
  width: number;
  height: number;
  ratio: number;
  phone: boolean;
}

let script: string | undefined;
async function probeScript() {
  if (script) return script;
  const built = await Bun.build({
    entrypoints: [join(import.meta.dir, "page.ts")],
    format: "iife",
    target: "browser",
  });
  if (!built.success) throw new Error(built.logs.join("\n"));
  script = await built.outputs[0].text();
  return script;
}

export interface Stage {
  context: BrowserContext;
  page: Page;
  cdp: CDPSession;
  errors: string[];
}

export async function openStage(browser: Browser, size: Size): Promise<Stage> {
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: size.ratio,
    hasTouch: size.phone,
    isMobile: size.phone,
  });
  await context.addInitScript({ content: await probeScript() });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const cdp = await context.newCDPSession(page);
  return { context, page, cdp, errors };
}

export const throttle = (stage: Stage, rate: number) =>
  stage.cdp.send("Emulation.setCPUThrottlingRate", { rate });

export async function load(stage: Stage, site: Site, scene: Scene, seed: number, company?: number) {
  stage.errors.length = 0;
  const more = company ? `&company=${company}` : "";
  const answer = await stage.page.goto(
    `${site.url}${scene.path}${scene.query}&seed=${seed}${more}`,
    {
      timeout: 120_000,
    },
  );
  if (!answer?.ok()) throw new Error(`${scene.path} answered ${answer?.status() ?? "nothing"}`);
  // Playwright's own waiting needs the clocks that the probe holds still.
  for (let i = 0; i < 100; i++) {
    if (await stage.page.evaluate(() => (globalThis as Probed).probe.ready())) return;
    if (stage.errors.length) break;
    await Bun.sleep(50);
  }
  throw new Error(stage.errors[0] ?? `${scene.path} did not start drawing`);
}

function check(stage: Stage) {
  if (stage.errors.length) throw new Error(`error on the page: ${stage.errors[0]}`);
}

export async function prepare(stage: Stage, plan: Plan) {
  await stage.page.evaluate((p) => (globalThis as Probed).probe.prepare(p), plan);
  check(stage);
}
export async function play(stage: Stage, plan: Plan, pattern: number[] = []): Promise<Played> {
  const played = await stage.page.evaluate(([p, t]) => (globalThis as Probed).probe.play(p, t), [
    plan,
    pattern,
  ] as const);
  check(stage);
  if (played.frames.calls.every((c) => c === 0)) throw new Error("nothing was drawn");
  return played;
}
export const companyOf = (stage: Stage) =>
  stage.page.evaluate(() => (globalThis as Probed).probe.company());

export interface Reached extends Found {
  scene: Scene;
  seed: number;
  company: number;
}
export interface Unreached {
  scene: Scene;
  failed: string;
}

export const reason = (e: unknown) => (e instanceof Error ? e.message : String(e)).split("\n")[0];

/** Plays each hunt once in rule steps and remembers when each wanted moment comes. */
export async function findMoments(stage: Stage, site: Site, scenes: Scene[], company?: number) {
  const result = new Map<string, Reached | Unreached>();
  const groups = new Map<string, Scene[]>();
  for (const s of scenes)
    groups.set(s.path + s.query, [...(groups.get(s.path + s.query) ?? []), s]);
  for (const group of groups.values()) {
    let open = group;
    const why = new Map<string, string>();
    for (const seed of SEEDS) {
      if (!open.length) break;
      try {
        await load(stage, site, open[0], seed, company);
        const moments: Moment[] = open.map((s) => s.moment);
        const found: Search =
          open[0].moment === "start"
            ? { start: { step: 0, what: "the first step" } }
            : await stage.page.evaluate(
                ([m, limit]) => (globalThis as Probed).probe.find(m, limit),
                [moments, SEARCH_LIMIT] as const,
              );
        check(stage);
        const size = await companyOf(stage);
        for (const scene of open) {
          const f = found[scene.moment];
          if ("failed" in f) why.set(scene.name, `${f.failed} (seed ${seed})`);
          else result.set(scene.name, { ...f, scene, seed, company: size });
        }
      } catch (e) {
        for (const scene of open) why.set(scene.name, reason(e));
        break;
      }
      open = open.filter((s) => !result.has(s.name));
    }
    for (const scene of open)
      result.set(scene.name, { scene, failed: why.get(scene.name) ?? "not found" });
  }
  return scenes.map((s) => result.get(s.name)!);
}
