import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Vector3 } from "three";
import { missingSounds } from "../cdn/packs";
import { Sound } from "../src/render/audio";
import { PageSound } from "../src/render/ears";
import { PACKS } from "../src/render/packs";
import { Recorded } from "../src/render/recorded";
import { World } from "../src/sim/world";

const NAMES = ["core", "breakpalm", "town", "music"];
/** A pack without a sound in it. */
const empty = new Uint8Array([2, 0, 0, 0, 123, 125]);
/** The packs that do not come. */
let lost: string[] = [];
// All test files share one page, so what stands in for the browser's own goes away again.
const { AudioContext, OfflineAudioContext, fetch } = globalThis;
beforeAll(() => {
  Object.assign(globalThis, {
    AudioContext: class {},
    OfflineAudioContext: class {},
    fetch: async (name: string) =>
      lost.includes(name) ? new Response("", { status: 404 }) : new Response(empty),
  });
});
afterAll(() => {
  Object.assign(globalThis, { AudioContext, OfflineAudioContext, fetch });
  for (const name of NAMES) delete PACKS[name];
});
const fill = () => Object.assign(PACKS, Object.fromEntries(NAMES.map((n) => [n, n])));

test("a pack that does not come, or is broken, is no error", async () => {
  fill();
  for (const name of ["core", "breakpalm", "town"]) {
    lost = [name];
    // A page asks only once, so each of these is a page of its own.
    const page: typeof import("../src/render/recordings") = await import(
      `../src/render/recordings?without=${name}`
    );
    expect(await page.loadSounds(0)).toBe(false);
  }
});

test("without the music the sounds made in code come back, also inside a giant", async () => {
  fill();
  lost = ["music"];
  const calls: string[] = [];
  const old = {
    start: Sound.prototype.start,
    stop: Sound.prototype.stop,
    inside: Sound.prototype.inside,
  };
  const { start, stop } = Recorded.prototype;
  Sound.prototype.start = () => void calls.push("start");
  Sound.prototype.stop = () => void calls.push("stop");
  Sound.prototype.inside = () => void calls.push("inside");
  Recorded.prototype.start = () => void calls.push("recordings start");
  Recorded.prototype.stop = () => void calls.push("recordings stop");
  try {
    const sound = new PageSound(0);
    const world = new World(1, 0);
    const me = world.join()!;
    sound.start();
    sound.inside();
    sound.picture(world, null, me, new Vector3(), 0, 0);
    await Bun.sleep(50);
    expect(calls).toEqual([
      ...["recordings start", "start", "inside"],
      ...["stop", "recordings stop", "start", "inside"],
    ]);
    // From now on as in a build without recordings.
    calls.length = 0;
    sound.start();
    sound.step(world, null, me, new Vector3());
    expect(calls).toEqual(["start"]);
  } finally {
    Object.assign(Sound.prototype, old);
    Object.assign(Recorded.prototype, { start, stop });
  }
});

/** A pack with these recordings, each one byte long. */
function pack(names: string[], size = names.length) {
  const head = new TextEncoder().encode(
    JSON.stringify(Object.fromEntries(names.map((name, i) => [name, [i, 1]]))),
  );
  const data = new Uint8Array(4 + head.length + size);
  new DataView(data.buffer).setUint32(0, head.length, true);
  data.set(head, 4);
  return data;
}

test("a build with recordings says what is missing in the packs", () => {
  const folder = mkdtempSync(join(tmpdir(), "goliath-falls-"));
  const put = (name: string, data: Uint8Array) => writeFileSync(join(folder, name), data);
  const wanted = { core: ["whiff", "sea-loop", "seam"], music: ["music-fight"] };
  try {
    put("core.pack", pack(["whiff-1", "whiff-2", "sea-loop", "seam"]));
    expect(missingSounds(folder, wanted)).toEqual(["music.pack is missing"]);
    put("music.pack", pack(["music-fight"]));
    expect(missingSounds(folder, wanted)).toEqual([]);
    // The game asks for a loop by its whole name.
    put("core.pack", pack(["whiff-1", "sea-loop-1"]));
    expect(missingSounds(folder, wanted)).toEqual(["core.pack has no sea-loop, seam"]);
    // Cut off on its way.
    put("core.pack", pack(["whiff-1", "sea-loop", "seam"], 2));
    expect(missingSounds(folder, wanted)).toEqual(["core.pack has no seam"]);
    put("core.pack", new Uint8Array([9, 9]));
    expect(missingSounds(folder, wanted)).toEqual(["core.pack is broken"]);
  } finally {
    rmSync(folder, { recursive: true });
  }
});
