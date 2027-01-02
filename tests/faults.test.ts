import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  BoxGeometry,
  type BufferGeometry,
  CylinderGeometry,
  LatheGeometry,
  Vector2,
  Vector3,
} from "three";
import { drawCustom, loadLook } from "../e2e/faults/custom";
import { Detector, seeded } from "../e2e/faults/detect";
import { Drawn, hit, makeLook } from "../e2e/faults/drawn";
import { fit } from "../e2e/faults/fit";
import { wild } from "../e2e/faults/players";
import { along, mark } from "../e2e/faults/replay";
import { Bare, faultAt, Recorder, readReplay, replayBare } from "../src/replay";

const begin = (map: number, seed: number) =>
  new Bare({ commit: "dev", map, seed, size: 80, friends: [], isFirst: false });

import { again, play, replayName, told } from "../e2e/faults/run";
import { near, Solid } from "../e2e/faults/solid";
import { checkLength, mustReopen, span } from "../e2e/faults/span";
import { block } from "../src/render/look/masonry";
import { Sculpt } from "../src/render/look/sculpt";
import type { Box } from "../src/sim/boxes";
import { idle } from "../src/sim/fighter";
import { newGear, rig } from "../src/sim/gear";
import { Giant } from "../src/sim/giant";
import { Hushbill } from "../src/sim/hushbill";
import { Keelpicker } from "../src/sim/keelpicker";

const solidOf = (g: BufferGeometry) =>
  new Solid(g.attributes.position.array, g.index?.array ?? null);
const inside = (s: Solid, x: number, y: number, z: number) => s.holder(x, y, z) >= 0;

test("overlapping shells are one solid, whichever way they are wound", () => {
  const s = new Sculpt();
  s.oval("#fff", [0, 0, 0], 5, 5, 5, 16);
  s.oval("#fff", [4, 0, 0], 5, 5, 5, 16);
  // Wound the other way round, as mirrored halves are.
  s.oval("#fff", [2, 0, 0], 4, -4, 4, 16);
  const solid = solidOf(s.geometry());
  expect(solid.shells.length).toBe(3);
  expect(inside(solid, 2, 0, 0)).toBe(true);
  expect(inside(solid, 7, 0, 0)).toBe(true);
  expect(inside(solid, 11, 0, 0)).toBe(false);
});

test("a tube with open ends is solid inside and empty beyond its ends", () => {
  const solid = solidOf(new CylinderGeometry(4, 4, 20, 24, 4, true));
  expect(inside(solid, 0, 0, 0)).toBe(true);
  expect(inside(solid, 3, 6, 0)).toBe(true);
  expect(inside(solid, 0, 12, 0)).toBe(false);
  expect(inside(solid, 6, 0, 0)).toBe(false);
});

test("the hollow of a bell is empty and its wall is solid", () => {
  const profile = [
    [8, 0],
    [6, 4],
    [5, 10],
    [0, 12],
    [0, 10],
    [3, 9],
    [4, 4],
    [6, 0],
    [8, 0],
  ].map(([x, y]) => new Vector2(x, y));
  const solid = solidOf(new LatheGeometry(profile, 32));
  expect(inside(solid, 0, 4, 0)).toBe(false);
  expect(inside(solid, 0, 8, 0)).toBe(false);
  expect(inside(solid, 5, 4, 0)).toBe(true);
  expect(inside(solid, 0, 11, 0)).toBe(true);
});

test("the prepared grid agrees with the exact test", () => {
  const solid = solidOf(new BoxGeometry(10, 20, 8, 4, 4, 4));
  solid.prepare();
  const a = near(),
    b = near();
  for (let i = 0; i < 400; i++) {
    const [x, y, z] = [((i * 7.31) % 16) - 8, ((i * 3.77) % 26) - 13, ((i * 5.13) % 14) - 7];
    solid.distance(x, y, z, 0.5, a);
    solid.exact(x, y, z, 0.5, b);
    expect(a.d < 0).toBe(b.d < 0);
    if (Math.abs(b.d) < 0.5) expect(a.d).toBeCloseTo(b.d, 5);
  }
  expect(solid.winding(0, 1, 2, 1, false)).toBeCloseTo(solid.winding(0, 1, 2, 1, true), 1);
});

test("known points on Breakpalm", () => {
  const g = new Giant();
  const d = new Drawn(g, (s) => makeLook(s, g));
  const at = (box: Giant["torso"], x: number, y: number, z: number) =>
    box.toWorld(new Vector3(x, y, z), new Vector3());
  const isIn = (p: Vector3) => !!d.holder(p);
  // Centre of a limb.
  for (const limb of [...g.thigh, ...g.shin, ...g.upper, ...g.fore])
    expect(isIn(limb.pos)).toBe(true);
  expect(d.depth(g.fore[0].pos)).toBeGreaterThan(4);
  // Two metres outside the drawn surface of a forearm.
  const fore = g.fore[0];
  const out = new Vector3(0, 0, 1).applyQuaternion(fore.quat);
  const t = d.ray(fore.pos, out, 20);
  expect(t).toBeGreaterThan(4);
  const off = fore.pos.clone().addScaledVector(out, t + 2);
  expect(isIn(off)).toBe(false);
  expect(d.distance(off, 5, hit(), true).d).toBeCloseTo(2, 0);
  // In the gap between the legs, and under the belly.
  expect(isIn(g.shin[0].pos.clone().lerp(g.shin[1].pos, 0.5))).toBe(false);
  expect(isIn(at(g.torso, 0, -g.torso.half.y - 6, 0))).toBe(false);
  // The recess in the chest is hollow, the stone behind it is not.
  expect(isIn(at(g.torso, 0, -5, g.torso.half.z - 8))).toBe(false);
  expect(isIn(at(g.torso, 0, -5, -6))).toBe(true);
  // Under an arch.
  const spur = g.arches[1];
  expect(isIn(at(spur, 0, 0.81 * spur.half.y, 0))).toBe(true);
  expect(isIn(at(spur, 0, -spur.half.y - 1, 0))).toBe(false);
  // Between two fingers of a hand.
  const hand = g.hand[0];
  expect(isIn(at(hand, 0, 0, hand.half.z * 0.7))).toBe(true);
  expect(isIn(at(hand, hand.half.x / 3, -1, hand.half.z * 0.8))).toBe(false);
  // A torn plate no longer counts.
  const plate = g.plates[0];
  const mine = d.pieces.filter((p) => p.source.plate === plate);
  expect(mine.length).toBeGreaterThan(0);
  plate.broken = true;
  d.rip(plate);
  d.pose(1 / 60, 1);
  expect(mine.some((p) => p.isShown)).toBe(false);
});

test("a replay gives the same position at every step", () => {
  const { world, me } = begin(0, 3);
  const rec = new Recorder(world, 3, "dev");
  const gear = newGear();
  gear.hook.reel = 2;
  world.supply({ reserves: 5, tear: 1.2, cooldown: 1 });
  me.rig = rig(gear);
  rec.equip(gear);
  const brain = wild(11);
  const path: number[][] = [];
  for (let i = 0; i < 2400; i++) {
    const input = brain(world, me);
    input.x *= 0.731;
    world.send(me.id, input);
    world.step();
    path.push(me.pos.toArray());
  }
  expect(path.some((p) => p[1] > 5)).toBe(true);
  const back = replayBare(readReplay(rec.save()));
  for (let i = 0; i < path.length; i++) {
    back.step();
    if (!back.stage.me.pos.toArray().every((v, k) => v === path[i][k]))
      throw new Error(`Replay left the path at step ${i}`);
  }
});

test("the camera of a replay looks along the saved direction", () => {
  const { world, me } = begin(0, 1);
  const rec = new Recorder(world, 1, "dev");
  rec.frame = { width: 800, height: 600 };
  // Away from the giant, where no computer player looks.
  rec.turn = { yaw: 0.6, pitch: -0.15 };
  for (let i = 0; i < 120; i++) {
    world.send(me.id, idle());
    world.step();
  }
  const back = replayBare(readReplay(rec.save()));
  const d = seeded(1, () => {
    const d = new Detector(back.stage.world, back.stage.me, {
      player: "person",
      seed: 1,
      turn: (out) => back.turn(0, out),
    });
    while (!back.isOver) d.run(() => back.step());
    return d;
  });
  const want = along({ yaw: 0.6, pitch: -0.15 }, new Vector3());
  expect(d.look.distanceTo(want)).toBeLessThan(1e-3);
  expect(d.chase.lens.position.clone().sub(me.pos).dot(want)).toBeLessThan(-3);
});

test("the detector counts a hunter put inside a limb", () => {
  seeded(1, () => {
    const { world, me } = begin(0, 1);
    const d = new Detector(world, me, { player: "test", seed: 1 });
    const g = world.giant as Giant;
    for (let i = 0; i < 5; i++) d.advance(idle());
    expect(d.tally.inside.hunter).toBe(0);
    for (let i = 0; i < 10; i++) {
      // Only after the step: the rules themselves push a hunter out of the giant.
      d.run(() => {
        world.step();
        me.state = "air";
        me.pos.copy(g.torso.pos);
      });
    }
    const found = d.finish().faults.filter((f) => f.kind === "hunter");
    expect(found.length).toBe(1);
    expect(found[0].part).toBe("torso");
    expect(found[0].depth).toBeGreaterThan(3);
  });
});

test("separate faces that close a block are sewn into one solid", () => {
  const s = new Sculpt();
  block(s, "#fff", 0, 0, 0, 4, 6, 8);
  block(s, "#fff", 4, 0, 0, 4, 6, 8);
  const solid = solidOf(s.geometry());
  expect(solid.shells.length).toBe(2);
  expect(inside(solid, 0, 0, 0)).toBe(true);
  expect(inside(solid, 4, 1, 1)).toBe(true);
  expect(inside(solid, 0, 5, 0)).toBe(false);
  expect(inside(solidOf(new BoxGeometry(4, 4, 4)), 0, 0, 0)).toBe(true);
});

test("known points on Keelpicker and Hushbill", () => {
  const at = (box: Box, x: number, y: number, z: number) =>
    box.toWorld(new Vector3(x, y, z), new Vector3());
  const k = new Keelpicker();
  const d = new Drawn(k, (s) => makeLook(s, k));
  for (const b of [k.torso, ...k.upper, ...k.fore, ...k.rim])
    expect(d.holder(b.pos)).not.toBeNull();
  // The hollow inside the wheel, above the axle.
  expect(d.holder(k.hub.clone().add(new Vector3(0, 10, 0)))).toBeNull();
  // Two metres beside the wheel.
  const side = at(k.rim[1], k.rim[1].half.x + 12, 0, 0);
  const back = k.rim[1].pos.clone().sub(side).normalize();
  const t = d.ray(side, back, 30);
  expect(d.holder(side.clone().addScaledVector(back, t - 2))).toBeNull();
  expect(d.holder(side.clone().addScaledVector(back, t + 3))).not.toBeNull();

  const h = new Hushbill();
  const e = new Drawn(h, (s) => makeLook(s, h));
  for (const b of [h.torso, h.rump, ...h.thigh, ...h.shin, ...h.neck])
    expect(e.holder(b.pos)).not.toBeNull();
  expect(e.holder(at(h.head, 1, 1, 0))).not.toBeNull();
  expect(e.holder(at(h.bill, 2, 1, 0))).not.toBeNull();
  expect(e.holder(h.shin[0].pos.clone().lerp(h.shin[1].pos, 0.5))).toBeNull();
  expect(e.holder(at(h.torso, 0, -h.torso.half.y - 6, 0))).toBeNull();
});

test("another look is compared with its own boxes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "look-"));
  const three = import.meta.resolve("three");
  const boxes = join(import.meta.dir, "../src/sim/boxes.ts");
  writeFileSync(
    join(dir, "look.ts"),
    `import { BoxGeometry, Mesh, MeshStandardMaterial, Vector3 } from "${three}";
import { Box } from "${boxes}";
export const frame = () => ({ parts: [new Box("trunk", new Vector3(5, 5, 5))] });
export class TrunkLook {
  constructor(scene, g) {
    // One metre too wide in x, two metres too short in y.
    scene.add(new Mesh(new BoxGeometry(12, 6, 10), new MeshStandardMaterial()));
  }
  draw() {}
}`,
  );
  const custom = await loadLook(join(dir, "look.ts"));
  rmSync(dir, { recursive: true });
  const { frame, drawn } = drawCustom(custom, new Giant());
  const [f] = fit(drawn, frame.parts);
  expect(f.part).toBe("trunk");
  expect(f.faces["+x"].median).toBeCloseTo(1, 1);
  expect(f.faces["+y"].median).toBeCloseTo(-2, 1);
  expect(f.outside.most).toBeCloseTo(1, 1);
});

test("the same seed gives the same faults at another picture rate", () => {
  const a = play(0, 2, "wild", 0.4, { fps: 144, kinds: ["hunter", "camera"] });
  const marked = mark(a.replay, { step: 600, seconds: 1 });
  expect(faultAt(readReplay(marked))).toBe(420);
  const b = again(marked, told(replayName(a.hunt)));
  expect(again(marked, told(replayName(a.hunt))).hunt).toEqual(b.hunt);
  expect(b.hunt.faults.filter((f) => f.kind === "hunter" || f.kind === "camera")).toEqual(
    a.hunt.faults,
  );
});

test("overlapping faults each get a whole film", () => {
  const a = span({ step: 1132, worst: 1200, seconds: 7 }, 7200);
  const b = span({ step: 1136, worst: 1200, seconds: 5 }, 7200);
  expect(a).toEqual({ from: 1042, to: 1402, pictures: 180 });
  expect(mustReopen(null, a.from)).toBe(true);
  expect(mustReopen(a.to, b.from)).toBe(true);
  expect(mustReopen(a.to, 3000)).toBe(false);
  expect(span({ step: 7000, worst: 7100, seconds: 1 }, 7150).pictures).toBe(120);
  expect(() => checkLength("x", 2, 180)).toThrow("2 pictures, expected 180");
});
