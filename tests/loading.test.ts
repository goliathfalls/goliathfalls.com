import { expect, test } from "bun:test";
import "../e2e/faults/canvas";
import { FogExp2, Scene, ShaderMaterial, Vector4, type WebGLRenderer } from "three";
import { Downloads } from "../src/downloads";
import { type Clock, COST, Progress, run, Shaders, type Turn } from "../src/loading";
import { Spray } from "../src/render/effects";
import { OpeningLook } from "../src/render/opening";
import { Queue } from "../src/render/send";

function fakeClock() {
  const seen = { now: 0, pauses: 0, waits: 0 };
  const clock: Clock = {
    now: () => seen.now,
    pause: async () => {
      seen.pauses++;
    },
    wait: async () => {
      seen.waits++;
    },
  };
  return { seen, clock };
}

test("the percentage follows finished work, never goes back and stays below 100", () => {
  const progress = new Progress(["shaders", "drawShore"]);
  const all = COST.shaders + COST.drawShore;
  expect(progress.percent).toBe(0);
  progress.tell("shaders", { done: 1, all: 2 });
  const half = Math.floor((100 * COST.shaders) / 2 / all);
  expect(progress.percent).toBe(half);
  // More work of the same kind turns up.
  progress.tell("shaders", { done: 1, all: 4 });
  expect(progress.percent).toBe(half);
  progress.tell("build", { done: 1, all: 1 });
  expect(progress.percent).toBe(half);
  progress.end("shaders");
  progress.end("drawShore");
  expect(progress.percent).toBe(99);
});

test("work pauses after about 8 ms, waits when told to, and rests after a heavy piece", async () => {
  const { seen, clock } = fakeClock();
  function* work(): Generator<Turn, void> {
    for (let i = 0; i < 10; i++) {
      seen.now += 4;
      yield "work";
    }
    yield "wait";
    yield "rest";
  }
  await run(work(), clock, () => {});
  expect(seen.pauses).toBe(6);
  expect(seen.waits).toBe(1);
});

test("stopped work cleans up after itself", async () => {
  const { clock } = fakeClock();
  let isClean = false;
  function* work(): Generator<Turn, void> {
    try {
      yield "rest";
    } finally {
      isClean = true;
    }
  }
  const stop = () => {
    throw new Error("stop");
  };
  await expect(run(work(), clock, stop)).rejects.toThrow("stop");
  expect(isClean).toBe(true);
});

function driver(count: number) {
  const used: number[] = [];
  const programs = Array.from({ length: count }, (_, i) => ({
    program: {} as unknown,
    isBuilt: false,
    isReady() {
      return this.isBuilt;
    },
    getUniforms() {
      used.push(i);
    },
  }));
  const renderer = {
    info: { programs },
    debug: { checkShaderErrors: true },
  } as unknown as WebGLRenderer;
  return { programs, used, renderer };
}

test("a shader counts once the driver has built it, and is not used before", () => {
  const { programs, used, renderer } = driver(3);
  const shaders = new Shaders(renderer, true);
  const work = shaders.use();
  expect(work.next().value).toBe("wait");
  programs[2].isBuilt = true;
  shaders.look();
  expect(shaders.tally).toEqual({ done: 1, all: 3 });
  expect(work.next().value).toBe("work");
  expect(used).toEqual([2]);
  expect(work.next().value).toBe("wait");
  // Thrown away meanwhile.
  programs[0].program = undefined;
  programs[1].isBuilt = true;
  expect([...work]).toEqual(["work"]);
  expect(used).toEqual([2, 1]);
  expect(renderer.debug.checkShaderErrors).toBe(true);
});

test("where the driver does not say, each shader is a step of its own", () => {
  const { programs, used, renderer } = driver(3);
  for (const p of programs) p.isBuilt = true;
  const shaders = new Shaders(renderer, false);
  shaders.look();
  expect(shaders.tally).toEqual({ done: 0, all: 3 });
  const work = shaders.use();
  expect(work.next().value).toBe("rest");
  expect(used).toEqual([0]);
  expect(shaders.tally).toEqual({ done: 1, all: 3 });
  expect([...work]).toEqual(["rest", "rest"]);
});

test("the scripts of the page come before the rest", () => {
  const progress = new Progress(["shaders"], 10);
  expect(progress.percent).toBe(10);
  progress.tell("shaders", { done: 1, all: 2 });
  expect(progress.percent).toBe(55);
});

test("downloads count by bytes when every size is known, and by files otherwise", async () => {
  const files = new Downloads();
  expect(files.isDone).toBe(true);
  const open = () => {
    let tell: (got: number, size?: number) => void = () => {};
    let end = () => {};
    const coming = files.expect((t) => {
      tell = t;
      return new Promise<void>((done) => {
        end = done;
      });
    });
    return {
      tell,
      end: () => {
        end();
        return coming;
      },
    };
  };
  const a = open();
  const b = open();
  a.tell(50, 100);
  expect(files.tally).toEqual({ done: 0, all: 2 });
  b.tell(0, 300);
  expect(files.tally).toEqual({ done: 50, all: 400 });
  await a.end();
  await Promise.resolve();
  expect(files.tally).toEqual({ done: 100, all: 400 });
  expect(files.isDone).toBe(false);
  await b.end();
  await files.expect(() => Promise.reject(new Error("gone"))).catch(() => {});
  await Promise.resolve();
  expect(files.isDone).toBe(true);
  expect(files.tally).toEqual({ done: 3, all: 3 });
});

test("four draws may be under way, and then the oldest is waited for", () => {
  const fences: { isDone: boolean }[] = [];
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 1,
    TIMEOUT_EXPIRED: 2,
    fenceSync: () => {
      const fence = { isDone: false };
      fences.push(fence);
      return fence;
    },
    flush() {},
    clientWaitSync: (fence: { isDone: boolean }) => (fence.isDone ? 0 : 2),
    deleteSync() {},
  } as unknown as WebGL2RenderingContext;
  const queue = new Queue(gl);
  let done = 0;
  const push = () =>
    queue.push(() => {
      done++;
    });
  for (let i = 0; i < 3; i++) expect([...push()]).toEqual([]);
  const fourth = push();
  expect(fourth.next().value).toBe("wait");
  fences[0].isDone = true;
  expect(fourth.next().done).toBe(true);
  expect(done).toBe(1);
  for (const fence of fences) fence.isDone = true;
  expect([...queue.drain()]).toEqual([]);
  expect(done).toBe(4);
});

test("the opening built in steps is the same as the one built at once", () => {
  const shore = () => {
    const scene = new Scene();
    scene.fog = new FogExp2("#607a96", 0.00135);
    const sea = new ShaderMaterial({ uniforms: { ebb: { value: new Vector4(0, 0, 1, 0) } } });
    const count = () => {
      let n = 0;
      scene.traverse(() => n++);
      return n;
    };
    return { scene, sea, count, spray: new Spray(64) };
  };
  const whole = shore();
  new OpeningLook(whole.scene, whole.sea, whole.spray);
  const parts = shore();
  const steps = OpeningLook.build(parts.scene, parts.sea, parts.spray);
  let n = 0;
  while (!steps.next().done) n++;
  expect(n).toBeGreaterThan(5);
  expect(parts.count()).toBe(whole.count());
  expect(parts.scene.children[0].visible).toBe(false);
});
