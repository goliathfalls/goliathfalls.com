import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { Sound } from "../src/render/audio";
import { PageSound } from "../src/render/ears";
import { PACKS } from "../src/render/packs";
import { Recorded } from "../src/render/recorded";
import { Shelf } from "../src/render/samples";

const param = () => ({
  value: 0,
  setTargetAtTime() {},
  setValueAtTime() {},
  cancelScheduledValues() {},
  linearRampToValueAtTime() {},
  exponentialRampToValueAtTime() {},
});
class Node {
  gain = param();
  frequency = param();
  detune = param();
  Q = param();
  pan = param();
  playbackRate = param();
  threshold = param();
  knee = param();
  ratio = param();
  attack = param();
  release = param();
  to: unknown[] = [];
  buffer: { name?: string } | null = null;
  loop = false;
  isOn = false;
  constructor(readonly ctx: Fake) {}
  connect(to: unknown) {
    this.to.push(to);
    return to;
  }
  disconnect() {
    this.to = [];
  }
  start() {
    this.isOn = true;
    this.ctx.started.push(this);
  }
  stop() {
    this.isOn = false;
  }
  /** Whether it has a way to the speakers. */
  get isHeard(): boolean {
    if (this === this.ctx.destination) return true;
    return this.to.some((n) => n instanceof Node && n.isHeard);
  }
}
/** Stands in for the browser's sound, which waits for a click. */
class Fake {
  static all: Fake[] = [];
  static refuses = false;
  state = "suspended";
  currentTime = 0;
  sampleRate = 800;
  destination = new Node(this);
  started: Node[] = [];
  constructor() {
    if (Fake.refuses) throw new Error("not before a click");
    Fake.all.push(this);
  }
  private make = () => new Node(this);
  createGain = this.make;
  createOscillator = this.make;
  createBufferSource = this.make;
  createBiquadFilter = this.make;
  createStereoPanner = this.make;
  createDynamicsCompressor = this.make;
  createConvolver = this.make;
  createBuffer(_: number, length: number) {
    return { duration: length / this.sampleRate, getChannelData: () => new Float32Array(length) };
  }
  async resume() {
    this.state = "running";
  }
  async close() {
    this.state = "closed";
  }
  /** Sources that sound now. */
  get on() {
    return this.started.filter((n) => n.isOn && n.isHeard);
  }
}

const { AudioContext } = globalThis;
beforeAll(() => {
  Object.assign(globalThis, { AudioContext: Fake });
});
afterAll(() => {
  Object.assign(globalThis, { AudioContext });
});
beforeEach(() => {
  Fake.all = [];
  Fake.refuses = false;
});

test("sound made ahead is silent until it starts, and then only resumes", () => {
  const sound = new Sound();
  expect(sound.prepare()).toBe(true);
  const [ctx] = Fake.all;
  // Also where a browser lets it run before the click.
  ctx.state = "running";
  sound.mood("hunt");
  sound.roar();
  sound.inside();
  sound.rush(40);
  expect(ctx.started).toHaveLength(0);
  ctx.state = "suspended";
  sound.start();
  expect(Fake.all).toHaveLength(1);
  expect(ctx.state).toBe("running");
  expect(ctx.on.length).toBeGreaterThan(0);
  sound.stop();
  expect(ctx.state).toBe("closed");
  sound.start();
  expect(Fake.all).toHaveLength(2);
  expect(Fake.all[1].on.length).toBeGreaterThan(0);
  sound.stop();
});

test("where the browser refuses sound before a click, it is opened at the click", () => {
  const sound = new Sound();
  Fake.refuses = true;
  expect(sound.prepare()).toBe(false);
  Fake.refuses = false;
  sound.start();
  expect(Fake.all).toHaveLength(1);
  expect(Fake.all[0].on.length).toBeGreaterThan(0);
  sound.stop();
});

test("nothing piles up while the sound stands still", () => {
  const sound = new Sound();
  sound.start();
  const [ctx] = Fake.all;
  const before = ctx.started.length;
  sound.roar();
  sound.mood("hunt");
  expect(ctx.started).toHaveLength(before);
  ctx.state = "running";
  sound.roar();
  expect(ctx.started.length).toBeGreaterThan(before);
  sound.stop();
});

test("a page with recordings opens one context for both, and keeps it silent", () => {
  const names = ["core", "breakpalm", "town", "music"];
  for (const name of names) PACKS[name] = name;
  const sound = new PageSound(0);
  for (const name of names) delete PACKS[name];
  expect(sound.prepare()).toBe(true);
  const [ctx] = Fake.all;
  ctx.state = "running";
  sound.inside();
  sound.roar();
  expect(ctx.started).toHaveLength(0);
  ctx.state = "suspended";
  sound.start();
  expect(Fake.all).toHaveLength(1);
  expect(ctx.state).toBe("running");
  sound.stop();
  expect(ctx.on).toHaveLength(0);
  expect(ctx.state).toBe("running");
});

test("on a shared context each player ends only its own sounds", () => {
  class Sharing extends Sound {
    constructor() {
      super();
      this.isShared = true;
    }
    lend = () => this.context();
  }
  const shelf = new Shelf();
  for (const name of ["sea-storm-loop", "music-approach"])
    shelf.add(name, { name, duration: 3 } as unknown as AudioBuffer);
  const sound = new Sharing();
  const play = new Recorded(0, shelf, sound.lend);
  sound.prepare();
  play.prepare();
  const [ctx] = Fake.all;
  ctx.state = "running";
  play.mood("approach");
  play.places();
  expect(ctx.started).toHaveLength(0);

  // As on the page: both start, the recordings take over, and later they give up.
  play.start();
  play.mood("approach");
  sound.start();
  const recorded = ctx.on.filter((n) => n.buffer?.name);
  const made = ctx.on.filter((n) => !n.buffer?.name);
  expect(recorded).toHaveLength(2);
  expect(made.length).toBeGreaterThan(0);
  sound.mood("hunt");
  sound.stop();
  expect(ctx.on).toEqual(recorded);
  expect(made.some((n) => n.isOn)).toBe(false);
  expect(ctx.started.filter((n) => !n.buffer?.name && n.isHeard)).toHaveLength(0);

  play.stop();
  expect(recorded.some((n) => n.isOn || n.isHeard)).toBe(false);
  sound.start();
  expect(ctx.on).toHaveLength(made.length);
  expect(ctx.state).toBe("running");
  expect(Fake.all).toHaveLength(1);
});

test("the sound service is asked once, and only an answer counts", async () => {
  const before = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const woken = async (mediaDevices: unknown) => {
    Object.defineProperty(globalThis, "navigator", {
      value: { mediaDevices },
      configurable: true,
    });
    const sound = new Sound();
    sound.wake();
    await Bun.sleep(1);
    return sound.isAwake;
  };
  try {
    let asked = 0;
    const enumerateDevices = async () => {
      asked++;
      return [];
    };
    expect(await woken({ enumerateDevices })).toBe(true);
    expect(asked).toBe(1);
    expect(await woken(undefined)).toBe(false);
    expect(await woken({ enumerateDevices: () => Promise.reject(new Error("no")) })).toBe(false);
    expect(
      await woken({
        enumerateDevices: () => {
          throw new Error("no");
        },
      }),
    ).toBe(false);
    expect(await woken({ enumerateDevices: () => new Promise(() => {}) })).toBe(false);
    expect(Fake.all).toHaveLength(0);
  } finally {
    if (before) Object.defineProperty(globalThis, "navigator", before);
    else Reflect.deleteProperty(globalThis, "navigator");
  }
});
