import { expect, type Page, test } from "@playwright/test";
import type {
  BufferAttribute,
  BufferGeometry,
  InstancedMesh,
  Material,
  Object3D,
  Scene,
  ShaderMaterial,
  Texture,
  WebGLRenderer,
} from "three";
import { TOWNS } from "../playwright.config";
import type { View } from "../src/render/scene";
import type { Fighter } from "../src/sim/fighter";
import type { Inside } from "../src/sim/inside";
import type { World } from "../src/sim/world";

interface Hunt {
  world: World;
  view: View;
  me: Fighter;
  hall: Inside | null;
  ahead: { isReady: boolean };
  skip(seconds: number): void;
  draw(ms: number): void;
  hold(still: boolean): void;
}
interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface Loaded {
  /** Every number that was shown, in order. */
  numbers: number[];
  /** When the button could be seen beside the number, or nothing. */
  early: string;
  /** How often that was looked at. */
  looks: number;
  /** What a look before the style sheet was here would have said of the button. */
  unstyled: string;
  before: Box | null;
  made: { shaders: number; textures: number; buffers: number };
  /** Shaders that were used before the driver had built them. */
  hasty: number;
  /** Shaders made while loading after all were asked for. */
  unasked: string[];
  wasAsked: boolean;
  isParallel: boolean;
  playable: number;
  ms: number;
  times: string[];
}
interface Played {
  late: string[];
  seconds: number;
  heavy: boolean;
  inside: boolean;
  updates: number;
  places: number;
}
interface Opened {
  late: string[];
  phases: string[];
  seen: string[];
  places: number;
}
type Watched = typeof globalThis & {
  hunt: Hunt;
  loading: { loaded(): Loaded; play(): Played; open(): Opened };
};

/** Runs in the page before the game. It notes everything that is made on the graphics card. */
function watch(drawsPixels: boolean) {
  const page = globalThis as Watched;
  const numbers: number[] = [];
  let early = "";
  let looks = 0;
  let unstyled = "";
  let before: Box | null = null;
  let isLoaded = false;
  let ms = 0;
  const made = { shaders: 0, textures: 0, buffers: 0 };
  let updates = 0;
  let hasty = 0;
  let wasAsked = false;
  const unasked: string[] = [];
  let isParallel = false;
  let moment = "the menu";
  let scene: Scene | null = null;
  let depth = 0;
  const late: string[] = [];
  let fresh: { what: string; data?: unknown; texture?: unknown; at?: string }[] = [];

  // The number, and the moment the button takes its place.
  const glance = () => {
    const gauge = document.getElementById("loading");
    const play = document.getElementById("play");
    if (!gauge) {
      if (numbers.length) observer.disconnect();
      return;
    }
    const n = Number(gauge.getAttribute("aria-valuenow"));
    const isNew = numbers.at(-1) !== n;
    if (isNew) numbers.push(n);
    else if (looks) return;
    // The browser reads on while the style sheet is on its way, and shows nothing before it is here.
    const sheets = document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]');
    if ([...sheets].some((sheet) => !sheet.sheet)) {
      if (play && !unstyled) {
        unstyled = getComputedStyle(play).visibility;
        (window as unknown as { sawUnstyled?: () => void }).sawUnstyled?.();
      }
      return;
    }
    looks++;
    const seen = play ? getComputedStyle(play).visibility : "gone";
    if (seen !== "hidden" && !early) early = `at ${n}% the button is "${seen}"`;
    const { x, y, width, height } = gauge.getBoundingClientRect();
    before = { x, y, width, height };
  };
  const observer = new MutationObserver(glance);
  // The `load` of a style sheet does not bubble.
  document.addEventListener("load", glance, true);
  // From this moment on everything counts, also in the first picture of each place.
  const mark = performance.mark.bind(performance);
  performance.mark = (name: string, options?: PerformanceMarkOptions) => {
    if (name === "loading: asked") wasAsked = true;
    if (name === "playable") {
      isLoaded = true;
      ms = performance.now();
    }
    return mark(name, options);
  };
  observer.observe(document, {
    subtree: true,
    childList: true,
    attributeFilter: ["aria-valuenow"],
  });

  type Call = (...args: unknown[]) => unknown;
  const gl = WebGL2RenderingContext.prototype as unknown as Record<string, Call>;
  const wrap = (name: string, note: (args: unknown[]) => void) => {
    const call = gl[name];
    gl[name] = function (this: unknown, ...args: unknown[]) {
      note(args);
      return call.apply(this, args);
    };
  };
  const note = (kind: keyof typeof made, what: string, more: object = {}) => {
    if (isLoaded) fresh.push({ what, ...more });
    else made[kind]++;
  };

  const filled = new WeakSet<object>();
  const buffers = new Map<number, object | null>();
  const textures = new Map<string, object | null>();
  let unit = 0;
  const TEXTURE_2D = 0x0de1;
  const bound = (target: unknown) =>
    textures.get(`${unit} ${target === TEXTURE_2D ? TEXTURE_2D : 0x8513}`) ?? null;
  /** The first fill of an object makes it. Every later one only updates it. */
  const fill = (
    thing: object | null | undefined,
    kind: "textures" | "buffers",
    what: string,
    more: object,
  ) => {
    if (!thing) return;
    if (filled.has(thing)) {
      if (isLoaded) updates++;
      return;
    }
    filled.add(thing);
    note(kind, what, more);
  };
  wrap("bindBuffer", ([target, buffer]) => buffers.set(target as number, buffer as object));
  wrap("activeTexture", ([u]) => {
    unit = u as number;
  });
  wrap("bindTexture", ([target, texture]) => textures.set(`${unit} ${target}`, texture as object));
  wrap("bufferData", ([target, data]) => {
    const bytes = typeof data === "number" ? data : ((data as ArrayBufferView)?.byteLength ?? 0);
    fill(buffers.get(target as number), "buffers", `a buffer of ${bytes} bytes`, { data });
  });
  wrap("bufferSubData", () => {
    if (isLoaded) updates++;
  });
  wrap("texStorage2D", ([target, , , w, h]) => {
    const texture = bound(target);
    fill(texture, "textures", `a texture of ${w} by ${h}`, { texture });
  });
  wrap("texImage2D", (a) => {
    const texture = bound(a[0]);
    const image = a[5] as { width?: number; height?: number } | undefined;
    const size = a.length >= 9 ? `${a[3]} by ${a[4]}` : `${image?.width} by ${image?.height}`;
    fill(texture, "textures", `a texture of ${size}`, { texture });
  });
  wrap("texSubImage2D", ([target]) => {
    const texture = bound(target);
    fill(texture, "textures", "a texture", { texture });
  });
  wrap("linkProgram", () => {
    if (wasAsked && !isLoaded) unasked.push("a shader outside of any draw");
    note("shaders", "a shader");
  });

  let renderer: WebGLRenderer | null = null;
  const devtools = new EventTarget();
  devtools.addEventListener("observe", (e) => {
    const r = (e as CustomEvent<WebGLRenderer & { isWebGLRenderer?: boolean }>).detail;
    if (!r.isWebGLRenderer) return;
    renderer = r;
    const context = r.getContext() as WebGL2RenderingContext;
    isParallel = r.extensions.has("KHR_parallel_shader_compile");
    if (!drawsPixels) {
      // Three.js builds and uploads the same whether or not pixels follow. Without a graphics
      // card, drawing every picture would take too long.
      const nothing = () => {};
      Object.assign(context, {
        drawArrays: nothing,
        drawElements: nothing,
        drawArraysInstanced: nothing,
        drawElementsInstanced: nothing,
        drawRangeElements: nothing,
        blitFramebuffer: nothing,
        clear: nothing,
      });
      const many = context.getExtension("WEBGL_multi_draw");
      if (many)
        Object.assign(many, {
          multiDrawArraysWEBGL: nothing,
          multiDrawElementsWEBGL: nothing,
          multiDrawArraysInstancedWEBGL: nothing,
          multiDrawElementsInstancedWEBGL: nothing,
        });
    }
    if (isParallel) {
      const ask = context.getProgramParameter.bind(context);
      const done = new WeakSet<object>();
      const COMPLETION = 0x91b1;
      context.getProgramParameter = (p: WebGLProgram, name: number) => {
        if (name === COMPLETION) {
          const isDone = ask(p, name);
          if (isDone) done.add(p);
          return isDone;
        }
        if (!isLoaded && !done.has(p) && name !== context.DELETE_STATUS) {
          if (ask(p, COMPLETION)) done.add(p);
          else hasty++;
        }
        return ask(p, name);
      };
    }
    const render = r.render.bind(r);
    r.render = (root, camera) => {
      if (depth === 0 && (root as Scene).isScene) scene = root as Scene;
      depth++;
      render(root, camera);
      depth--;
    };
    const direct = r.renderBufferDirect.bind(r);
    r.renderBufferDirect = (camera, root, geometry, material, object, group) => {
      const from = fresh.length;
      const before = unasked.length;
      direct(camera, root, geometry, material, object, group);
      for (let i = before; i < unasked.length; i++)
        unasked[i] =
          `${material.type}${root ? (depth > 1 ? " in the reflection" : "") : " in the shadow map"} on ${pathOf(object)} (${geometry.type})`;
      if (fresh.length === from) return;
      const at = `${material.type}${root ? (depth > 1 ? " in the reflection" : "") : " in the shadow map"} on ${pathOf(object)}`;
      for (const f of fresh.slice(from)) f.at = at;
    };
  });
  Object.assign(window, { __THREE_DEVTOOLS__: devtools });

  /** Names of the fields that hold an object, because few objects carry a name of their own. */
  let names: Map<Object3D, string> | null = null;
  function owners() {
    const found = new Map<Object3D, string>();
    const seen = new Set<object>([page.hunt.world, page.hunt.view.scene]);
    const look = (value: unknown, path: string, left: number) => {
      if (!value || typeof value !== "object" || seen.has(value) || left < 0) return;
      seen.add(value);
      if (ArrayBuffer.isView(value) || value instanceof Node) return;
      const thing = value as Object3D & { isWebGLRenderer?: boolean; isVector3?: boolean };
      if (thing.isObject3D) {
        if (path) found.set(thing, path);
        return;
      }
      if (thing.isWebGLRenderer || thing.isVector3) return;
      const entries =
        value instanceof Map || value instanceof Set
          ? [...value.values()].entries()
          : Object.entries(value);
      for (const [key, inner] of entries) {
        if (["renderer", "world", "g", "hall", "friend"].includes(String(key))) continue;
        look(inner, path ? `${path}.${key}` : String(key), left - 1);
      }
    };
    look(page.hunt.view, "", 7);
    return found;
  }
  function pathOf(object: Object3D) {
    names ??= owners();
    const parts: string[] = [];
    for (let o: Object3D | null = object; o; o = o.parent) {
      const own = o.name || names.get(o);
      if (own) {
        parts.unshift(own);
        if (names.has(o)) break;
      } else parts.unshift(o.parent ? `${o.type}[${o.parent.children.indexOf(o)}]` : o.type);
    }
    return parts.join("/");
  }
  function ownerOf(f: (typeof fresh)[number]) {
    let found = f.at ?? "outside of any draw";
    (scene as Scene | null)?.traverse((o) => {
      const thing = o as InstancedMesh<BufferGeometry, Material>;
      const g = thing.geometry;
      if (!g) return;
      if (f.data) {
        const all: [string, BufferAttribute | null | undefined][] = [
          ...Object.entries(g.attributes as Record<string, BufferAttribute>),
          ["index", g.index],
          ["instanceMatrix", thing.instanceMatrix],
          ["instanceColor", thing.instanceColor],
        ];
        for (const [name, a] of all)
          if (a && a.array === f.data) found = `${name} of ${g.type} on ${pathOf(o)}`;
      }
      if (f.texture && renderer) {
        for (const m of [thing.material].flat()) {
          const values = [
            ...Object.entries(m),
            ...Object.entries((m as ShaderMaterial).uniforms ?? {}).map(
              ([k, u]) => [k, u.value] as [string, unknown],
            ),
          ];
          for (const [k, v] of values) {
            if (!(v as Texture | null)?.isTexture) continue;
            const kept = renderer.properties.get(v) as { __webglTexture?: unknown };
            if (kept.__webglTexture === f.texture) found = `${k} of ${m.type} on ${pathOf(o)}`;
          }
        }
      }
    });
    return found;
  }

  const opened = new Set<Scene>();
  function draw(step: number) {
    names = null;
    scene = null;
    page.hunt.draw(step);
    const here = scene as Scene | null;
    if (!here) throw new Error(`nothing was drawn ${moment}`);
    // Look at everything, so that the check does not depend on where the camera points.
    if (here && !opened.has(here)) {
      opened.add(here);
      here.traverse((o) => {
        o.frustumCulled = false;
      });
      page.hunt.draw(0);
    }
    for (const f of fresh) late.push(`${f.what}, ${ownerOf(f)}, ${moment}`);
    fresh = [];
  }

  function play(): Played {
    const { hunt } = page;
    const { world } = hunt;
    hunt.hold(true);
    moment = "in the first picture of the hunt";
    draw(16);
    let step = 0;
    let since = 0;
    let heavy = 0;
    let last = "";
    const known = new Set<string>();
    const MINUTE = 60 * 60;
    while (step < 60 * 900 && !hunt.hall && world.outcome !== "lost") {
      hunt.skip(1 / 60);
      step++;
      since++;
      if (hunt.hall) break;
      let due = false;
      for (const e of world.events) {
        if ("who" in e && e.who !== hunt.me.id) continue;
        const what = e.type === "blow" ? `blow ${e.move} ${e.feel}` : e.type;
        last = `, after "${what}"`;
        if (
          !heavy &&
          e.type === "blow" &&
          e.weight > 0.5 &&
          e.move !== "quick" &&
          e.feel !== "dull"
        ) {
          heavy = step;
          due = true;
        }
        if (known.has(what)) continue;
        known.add(what);
        due = true;
      }
      const now = `hunter ${hunt.me.state}, giant ${world.giant.mood}, ${world.outcome}`;
      if (!known.has(now)) {
        known.add(now);
        due = true;
      }
      const isWatched = step <= MINUTE || (heavy > 0 && step < heavy + 60);
      if (!due && since < (isWatched ? 20 : 300)) continue;
      moment = `at ${(step / 60).toFixed(1)} s of the hunt (${now}${last})`;
      draw(Math.min(100, (since * 1000) / 60));
      since = 0;
    }
    const seconds = step / 60;
    const inside = !!hunt.hall;
    if (inside) {
      moment = "in the first picture inside the giant";
      draw(16);
      for (let i = 0; i < 60 * 20; i++) {
        hunt.skip(1 / 60);
        const events = hunt.hall?.events ?? [];
        let due = i % 20 === 19;
        for (const e of events) {
          if (known.has(`inside ${e.type}`)) continue;
          known.add(`inside ${e.type}`);
          last = `, after "${e.type}"`;
          due = true;
        }
        if (!due) continue;
        moment = `at ${(i / 60).toFixed(1)} s inside the giant${last}`;
        draw(100);
      }
    }
    return { late: [...late], seconds, heavy: heavy > 0, inside, updates, places: opened.size };
  }

  /** The way of a newcomer through the opening, into the hunt. */
  function open(): Opened {
    const { hunt } = page;
    const { world } = hunt;
    hunt.hold(true);
    moment = "in the first picture of the opening";
    draw(16);
    const phases: string[] = [];
    const seen = new Set<string>();
    let after = 0;
    // Before the camp stands, fight the small ones and gather wood, as `createOpeningBot` does.
    // The computer player of the page would run past them.
    const send = world.send.bind(world);
    let hold = 0;
    let rest = 0;
    let blows = 0;
    world.send = (id, input) => {
      const { opening } = world;
      const { me } = hunt;
      if (id !== me.id || !opening?.isPrelude || me.state !== "ground") return send(id, input);
      const look = me.pos.clone().set(0, 0, -1);
      const own = { ...input, x: 0, y: 0, look, hook: false, dodge: false, brace: false };
      own.call = own.strike = false;
      if (world.time <= 4) return send(id, own);
      hold -= 1 / 60;
      rest -= 1 / 60;
      own.strike = hold > 0;
      const far = (at: typeof me.pos) => at.distanceTo(me.pos);
      const [runt] = [...opening.runts.standing].sort((a, b) => far(a.pos) - far(b.pos));
      const [log] = opening.logs.all
        .filter((l) => l.mood === "float" || l.mood === "toss")
        .sort((a, b) => far(a.pos) - far(b.pos));
      const wantsWood = opening.phase === "run" && !opening.hasWood;
      if (!runt || (opening.phase === "run" && opening.hasWood)) {
        const to = wantsWood && log ? log.pos : me.pos.clone().set(0, 0, -470);
        if (far(to) > 3) {
          look.copy(to).sub(me.pos).setY(0).normalize().setY(-0.05).normalize();
          own.y = 1;
        }
      } else {
        look.copy(runt.pos).sub(me.pos).setY(0).normalize().setY(-0.12).normalize();
        own.y = far(runt.pos) > 3.1 ? 1 : 0;
        if (far(runt.pos) < 5.2 && rest <= 0 && !me.held.strike) {
          hold = ++blows % 4 === 0 ? 0.45 : 0.05;
          rest = hold + 0.2;
          own.strike = true;
        }
      }
      send(id, own);
    };
    // Drawing moves the hunt on as well, and each step of the rules forgets the events before it.
    const told: typeof world.events = [];
    const go = world.step.bind(world);
    world.step = () => {
      go();
      told.push(...world.events);
    };
    for (let step = 1; step < 60 * 240 && after < 60 * 20; step++) {
      hunt.skip(1 / 60);
      const phase = world.opening?.phase ?? "none";
      let due = step % 10 === 0;
      if (phases.at(-1) !== phase) {
        phases.push(phase);
        due = true;
      }
      if (phase === "over") after++;
      let last = "";
      for (const e of told.splice(0)) {
        if ("who" in e && e.who !== hunt.me.id) continue;
        const what = e.type === "swat" ? `swat ${e.move} ${e.fell}` : e.type;
        if (seen.has(what)) continue;
        seen.add(what);
        last = `, after "${what}"`;
        due = true;
      }
      if (!due) continue;
      moment = `at ${(step / 60).toFixed(1)} s of the opening (${phase}, ${hunt.me.state}${last})`;
      draw(100);
    }
    return { late: [...late], phases, seen: [...seen], places: opened.size };
  }

  function loaded(): Loaded {
    const times = performance
      .getEntriesByType("measure")
      .filter((m) => m.name.startsWith("loading"))
      .map((m) => `${m.name.slice(8)} ${Math.round(m.duration)} ms`);
    const playable = performance.getEntriesByName("playable", "mark").length;
    return {
      numbers,
      early,
      looks,
      unstyled,
      before,
      made,
      hasty,
      unasked,
      wasAsked,
      isParallel,
      playable,
      ms,
      times,
    };
  }
  page.loading = { loaded, play, open };
}

const slow = { timeout: 120_000 };

async function open(page: Page, query: string, drawsPixels = false) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(watch, drawsPixels);
  await page.goto(query ? `/?${query}` : "/");
  await page.waitForFunction(() => "hunt" in window, undefined, slow);
  return errors;
}
const loaded = (page: Page) => page.evaluate(() => (globalThis as Watched).loading.loaded());
const button = (page: Page) => page.getByRole("button", { name: "Click to hunt" });

test("after 100% nothing is built, compiled or uploaded for the first time", {
  tag: "@quick",
}, async ({ page }) => {
  // The style sheet comes late, when the browser has read the button already.
  let go = () => {};
  const read = new Promise<void>((done) => {
    go = done;
  });
  await page.exposeFunction("sawUnstyled", () => go());
  setTimeout(go, 10_000);
  await page.route("**/*.css", async (route) => {
    await read;
    await route.continue();
  });
  const errors = await open(page, "seed=1&map=0&picture=full");
  await expect(button(page)).toBeVisible(slow);
  const l = await loaded(page);
  console.log(
    `button before the style sheet: "${l.unstyled}"; after it, in ${l.looks} looks: "${l.early || "hidden"}"`,
  );
  console.log(`loading without pixels: ${Math.round(l.ms)} ms (${l.times.join(", ")})`);
  expect(errors).toEqual([]);
  // Each of these is told in the same run, so that one fault does not hide the next.
  expect.soft(l.numbers.length).toBeGreaterThan(5);
  expect.soft(l.numbers).toEqual([...l.numbers].sort((a, b) => a - b));
  // 100 is set in the same moment in which the button takes over.
  expect.soft(l.numbers.at(-1)).toBe(100);
  expect.soft(l.playable).toBe(1);
  expect.soft(l.looks).toBeGreaterThan(5);
  expect.soft(l.early).toBe("");
  expect.soft(l.wasAsked).toBe(true);
  expect
    .soft(l.unasked, `shaders made after all were asked for:\n${l.unasked.join("\n")}`)
    .toEqual([]);
  expect.soft(l.hasty).toBe(0);
  expect.soft(l.made.shaders).toBeGreaterThan(20);
  expect.soft(l.made.buffers).toBeGreaterThan(100);
  expect.soft(l.made.textures).toBeGreaterThan(5);
  // The button stands exactly where the number stood.
  const after = (await button(page).boundingBox())!;
  for (const k of ["x", "y", "width", "height"] as const)
    expect.soft(after[k], `${k} of the button`).toBeCloseTo(l.before?.[k] ?? -1, 0);
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  expect.soft(await page.evaluate(() => (globalThis as Watched).hunt.ahead.isReady)).toBe(true);

  await button(page).click();
  const played = await page.evaluate(() => (globalThis as Watched).loading.play());
  expect.soft(errors).toEqual([]);
  expect.soft(played.seconds).toBeGreaterThan(60);
  expect.soft(played.heavy).toBe(true);
  expect.soft(played.inside).toBe(true);
  expect.soft(played.places).toBe(2);
  expect.soft(played.updates).toBeGreaterThan(0);
  expect(played.late, `made while playing:\n${played.late.join("\n")}`).toEqual([]);
});

test("a newcomer sees the title while loading, and then nothing is made in the opening", {
  tag: "@quick",
}, async ({ page }) => {
  // A newcomer has no `?picture=full` in the address, so the software pretends to be a card.
  await page.addInitScript(() => {
    const ask = WebGL2RenderingContext.prototype.getParameter;
    WebGL2RenderingContext.prototype.getParameter = function (name: number) {
      return name === 0x9246 ? "a graphics card" : ask.call(this, name);
    };
  });
  const errors = await open(page, "");
  await expect(page.locator("#hud")).toBeVisible(slow);
  const fetched: string[] = [];
  page.on("request", (r) => {
    // Recorded sounds come after the title on purpose.
    if (!/^(data|blob):|\.pack$/.test(r.url())) fetched.push(r.url());
  });
  await expect(page.locator("#menu")).toBeHidden();
  const l = await loaded(page);
  expect.soft(l.numbers.length).toBeGreaterThan(5);
  expect.soft(l.looks).toBeGreaterThan(5);
  expect.soft(l.early).toBe("");
  expect
    .soft(l.unasked, `shaders made after all were asked for:\n${l.unasked.join("\n")}`)
    .toEqual([]);
  expect.soft(await page.evaluate(() => (globalThis as Watched).hunt.ahead.isReady)).toBe(true);
  const way = await page.evaluate(() => (globalThis as Watched).loading.open());
  expect.soft(errors).toEqual([]);
  expect.soft(way.phases).toEqual(["run", "camp", "plate", "over"]);
  expect.soft(way.seen).toContain("bell");
  expect.soft(way.places).toBe(1);
  expect.soft(way.seen.some((what) => what.startsWith("swat"))).toBe(true);
  expect.soft(await page.evaluate(() => (globalThis as Watched).hunt.view.quality.hdr)).toBe(true);
  expect.soft(fetched).toEqual([]);
  expect(way.late, `made in the opening:\n${way.late.join("\n")}`).toEqual([]);
});

test("the word Privacy shows on the title while a first visit loads", async ({ page }) => {
  await page.route("**/api/numbers", (route) => route.fulfill({ status: 204 }));
  await page.addInitScript(() => {
    const seen = { shown: 0, missing: 0 };
    Object.assign(window, { privacy: seen });
    // Holds the loading back until the word was looked at a few times.
    const devtools = new EventTarget();
    let held = true;
    const wrapped = new WeakSet<object>();
    devtools.addEventListener("observe", (e) => {
      const r = (e as CustomEvent<WebGLRenderer>).detail;
      if (!("compile" in r)) return;
      const compile = r.compile.bind(r);
      r.compile = (...args) => {
        const result = compile(...args);
        for (const p of (r.info.programs ?? []) as unknown as { isReady(): boolean }[]) {
          if (wrapped.has(p)) continue;
          wrapped.add(p);
          const isReady = p.isReady.bind(p);
          p.isReady = () => !held && isReady();
        }
        return result;
      };
    });
    Object.assign(window, { __THREE_DEVTOOLS__: devtools });
    const look = () => {
      const gauge = document.getElementById("loading");
      if (!gauge) return;
      if (gauge.dataset.begun) {
        const word = document.querySelector("#numbers summary");
        const box = word?.getBoundingClientRect();
        const isSeen =
          !!word &&
          !!box &&
          word.textContent === "Privacy" &&
          word.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
          box.width > 0 &&
          box.bottom <= innerHeight + 1 &&
          box.right <= innerWidth + 1;
        if (isSeen) seen.shown++;
        else seen.missing++;
        if (seen.shown + seen.missing >= 5) held = false;
      }
      setTimeout(look, 50);
    };
    addEventListener("DOMContentLoaded", look);
  });
  await page.goto(`http://localhost:${TOWNS}/`);
  await expect(page.locator("#hud")).toBeVisible(slow);
  const seen = await page.evaluate(
    () => (window as unknown as { privacy: { shown: number; missing: number } }).privacy,
  );
  expect(seen.missing).toBe(0);
  expect(seen.shown).toBeGreaterThan(0);
});

test("nothing pauses while loading, and a hunt that got ready unseen waits", async ({ page }) => {
  await page.addInitScript(() => {
    const tab = { hidden: false, held: true, locks: 0 };
    Object.assign(window, { tab });
    Object.defineProperty(document, "hidden", { get: () => tab.hidden });
    HTMLCanvasElement.prototype.requestPointerLock = () => {
      tab.locks++;
      return Promise.resolve();
    };
    // Holds the loading back until the test lets it go.
    const devtools = new EventTarget();
    const wrapped = new WeakSet<object>();
    devtools.addEventListener("observe", (e) => {
      const r = (e as CustomEvent<WebGLRenderer>).detail;
      if (!("compile" in r)) return;
      const compile = r.compile.bind(r);
      r.compile = (...args) => {
        const result = compile(...args);
        for (const p of (r.info.programs ?? []) as unknown as { isReady(): boolean }[]) {
          if (wrapped.has(p)) continue;
          wrapped.add(p);
          const isReady = p.isReady.bind(p);
          p.isReady = () => !tab.held && isReady();
        }
        return result;
      };
    });
    Object.assign(window, { __THREE_DEVTOOLS__: devtools });
  });
  type Tab = { tab: { hidden: boolean; held: boolean; locks: number }; hunt: Hunt };
  const hide = (hidden: boolean) =>
    page.evaluate((hidden) => {
      (window as unknown as Tab).tab.hidden = hidden;
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  await page.goto("/?opening&seed=1&picture=light");
  await page.waitForFunction(() => "hunt" in window, undefined, slow);

  await page.keyboard.press("Escape");
  await page.mouse.click(20, 20);
  await page.evaluate(() => document.getElementById("pause")!.click());
  await hide(true);
  await hide(false);
  await expect(page.locator("#title")).toHaveText("Goliath Falls");
  await expect(page.getByRole("progressbar")).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as Tab).tab.locks)).toBe(0);

  await hide(true);
  await page.evaluate(() => {
    (window as unknown as Tab).tab.held = false;
  });
  await page.waitForFunction(() => !document.getElementById("loading"), undefined, {
    ...slow,
    polling: 200,
  });
  await hide(false);
  await expect(page.locator("#title")).toHaveText("Paused");
  const time = () => page.evaluate(() => (window as unknown as Tab).hunt.world.time);
  await page.waitForTimeout(1000);
  expect(await time()).toBe(0);
  await page.getByRole("button", { name: "Click to go on" }).click();
  await expect.poll(time, slow).toBeGreaterThan(0);
});

interface Heard {
  made: AudioContext[];
  late: number;
  /** Made before the browser's sound service had answered. */
  early: number;
  asked: number;
  sources: number;
}
type Service = "answers" | "missing" | "silent";
/** Notes every sound that the page opens, and every source started in one. */
async function listen(page: Page, service: Service = "answers") {
  await page.addInitScript(watch, false);
  await page.addInitScript((service: Service) => {
    const heard: Heard = { made: [], late: 0, early: 0, asked: 0, sources: 0 };
    Object.assign(window, { heard });
    let hasAnswered = false;
    let answer = () => {};
    const enumerateDevices = () => {
      heard.asked++;
      return new Promise<MediaDeviceInfo[]>((done) => {
        if (service === "silent") return;
        answer = () => {
          hasAnswered = true;
          done([]);
        };
      });
    };
    // The answer comes while the loading waits for its shaders.
    if (service === "answers")
      (
        window as unknown as { __THREE_DEVTOOLS__: EventTarget }
      ).__THREE_DEVTOOLS__.addEventListener("observe", (e) => {
        const r = (e as CustomEvent<WebGLRenderer>).detail;
        if (!("compile" in r)) return;
        const compile = r.compile.bind(r);
        const wrapped = new WeakSet<object>();
        r.compile = (...args) => {
          const result = compile(...args);
          for (const p of (r.info.programs ?? []) as unknown as { isReady(): boolean }[]) {
            if (wrapped.has(p)) continue;
            wrapped.add(p);
            const isReady = p.isReady.bind(p);
            p.isReady = () => {
              if (hasAnswered) return isReady();
              answer();
              return false;
            };
          }
          return result;
        };
      });
    Object.defineProperty(navigator, "mediaDevices", {
      value: service === "missing" ? undefined : { enumerateDevices },
    });
    window.AudioContext = class extends AudioContext {
      constructor(options?: AudioContextOptions) {
        super(options);
        heard.made.push(this);
        if (!hasAnswered) heard.early++;
        if (performance.getEntriesByName("playable", "mark").length) heard.late++;
      }
    };
    const count = <S extends { start(...args: never[]): void }>(kind: S) => {
      const start = kind.start;
      kind.start = function (this: S, ...args: never[]) {
        heard.sources++;
        start.apply(this, args);
      };
    };
    count(AudioScheduledSourceNode.prototype);
    if (Object.hasOwn(AudioBufferSourceNode.prototype, "start"))
      count(AudioBufferSourceNode.prototype);
  }, service);
  await page.goto("/?seed=1&picture=light");
  await expect(button(page)).toBeVisible(slow);
  return () =>
    page.evaluate(() => {
      const { made, ...rest } = (window as unknown as { heard: Heard }).heard;
      return { ...rest, made: made.length, state: made[0]?.state ?? "none" };
    });
}

test("the sound is opened while loading, and no other one after 100%", {
  tag: "@quick",
}, async ({ page }) => {
  const heard = await listen(page);
  await button(page).click();
  await expect(page.locator("#hud")).toBeVisible();
  const { asked, made, early, late } = await heard();
  expect({ asked, made, early, late }).toEqual({ asked: 1, made: 1, early: 0, late: 0 });
});

for (const service of ["missing", "silent"] as const)
  test(`with the sound service ${service}, loading ends and the click opens the sound`, {
    tag: "@quick",
  }, async ({ page }) => {
    const heard = await listen(page, service);
    expect((await heard()).made).toBe(0);
    await button(page).click();
    await expect(page.locator("#hud")).toBeVisible();
    const { made, late } = await heard();
    expect({ made, late }).toEqual({ made: 1, late: 1 });
  });

test("the sound is silent before the click and runs after it", { tag: "@quick" }, async ({
  page,
}) => {
  const heard = await listen(page);
  // What the computer plays before anybody clicked must not pile up.
  await page.evaluate(() => (globalThis as Watched).hunt.skip(20));
  expect((await heard()).sources).toBe(0);
  await button(page).click();
  await expect.poll(async () => (await heard()).state, slow).toBe("running");
  await expect.poll(async () => (await heard()).sources, slow).toBeGreaterThan(0);
});

test("the number is there before the scripts, and the links work meanwhile", async ({ page }) => {
  // The scripts never arrive.
  await page.route("**/*.js", () => {});
  await page.goto("/?seed=1", { waitUntil: "commit" });
  const gauge = page.getByRole("progressbar", { name: "Getting ready" });
  await expect(gauge).toBeVisible();
  await expect(gauge).toHaveAttribute("aria-valuenow", "0");
  await expect(page.locator("#title")).toHaveText("Goliath Falls");
  await expect(button(page)).toBeHidden();
  await expect(page.getByRole("link", { name: "Hunter", exact: true })).toBeVisible();
  await page.unroute("**/*.js");
  await page.getByRole("link", { name: "Town", exact: true }).click();
  await expect(page).toHaveURL(/town\.html/, slow);
});

test("a step that fails is reported, and the game starts all the same", async ({ page }) => {
  await page.addInitScript(() => {
    const devtools = new EventTarget();
    devtools.addEventListener("observe", (e) => {
      const r = (e as CustomEvent<WebGLRenderer>).detail;
      if (!("compile" in r)) return;
      r.compile = () => {
        throw new Error("no shaders today");
      };
    });
    Object.assign(window, { __THREE_DEVTOOLS__: devtools });
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/?seed=1&picture=light");
  await button(page).click(slow);
  expect(errors).toContain("no shaders today");
  await expect(page.locator("#goal")).toHaveText("Cut both plates off one leg", slow);
});

test("losing the 3D while loading does not hold the page", async ({ page }) => {
  await page.addInitScript(() => {
    const devtools = new EventTarget();
    devtools.addEventListener("observe", (e) => {
      const r = (e as CustomEvent<WebGLRenderer>).detail;
      if (!("compile" in r)) return;
      const compile = r.compile.bind(r);
      let isLost = false;
      r.compile = (...args) => {
        const result = compile(...args);
        if (!isLost) {
          isLost = true;
          r.forceContextLoss();
        }
        return result;
      };
    });
    Object.assign(window, { __THREE_DEVTOOLS__: devtools });
  });
  await page.goto("/?seed=1&picture=light");
  await expect(button(page)).toBeVisible(slow);
  await expect(page.getByRole("progressbar")).toHaveCount(0);
});

test("how long loading takes with every pixel drawn", async ({ page }) => {
  const errors = await open(page, "seed=1&map=0", true);
  await expect(button(page)).toBeVisible(slow);
  const l = await loaded(page);
  console.log(
    `loading with pixels: ${Math.round(l.ms)} ms, ${l.made.shaders} shaders (${l.times.join(", ")})`,
  );
  expect(errors).toEqual([]);
});
