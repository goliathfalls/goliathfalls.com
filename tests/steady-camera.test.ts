import { expect, spyOn, test } from "bun:test";
import { Vector3 } from "three";
import { ChaseCamera, near, type Solid } from "../src/render/camera";
import { createBot } from "../src/sim/bot";
import { Box } from "../src/sim/boxes";
import { T } from "../src/sim/tuning";
import { World } from "../src/sim/world";

const stone = (x: number, y: number, z: number, hx: number, hy: number, hz: number) => {
  const b = new Box("stone", new Vector3(hx, hy, hz));
  b.pos.set(x, y, z);
  b.remember();
  return b;
};

/** One hunter 30 m up among a few stones, and a camera that notes its roughest step. */
function stage(...parts: Box[]) {
  const me = new World(1, 0, 1).join()!;
  me.pos.set(0, 30, 0);
  me.vel.set(0, 0, 0);
  me.state = "air";
  me.on = null;
  me.hook = null;
  const world: Solid = {
    giant: { parts, plates: [], isDirect: true },
    outcome: "fighting",
    aimAt: () => null,
    touching: (p, pad) =>
      parts.find((b) => {
        const at = b.toLocal(p, new Vector3());
        return (
          Math.abs(at.x) < b.half.x + pad &&
          Math.abs(at.y) < b.half.y + pad &&
          Math.abs(at.z) < b.half.z + pad
        );
      }) ?? null,
  };
  const chase = new ChaseCamera();
  chase.lens.aspect = 16 / 9;
  chase.tether = null;
  const look = new Vector3(0, 0, -1);
  const chest = new Vector3(),
    way = new Vector3(),
    last = new Vector3();
  const seen = { grow: 1, turn: 0, nearest: 99, inside: 0, lost: 0, far: 0 };
  const step = () => {
    chase.follow(world, me, look, T.step);
    chase.lens.updateMatrixWorld();
    chest.copy(me.pos).setY(me.pos.y + 1.3);
    const far = chest.distanceTo(chase.lens.position);
    chase.lens.getWorldDirection(way);
    if (seen.far) {
      seen.grow = Math.max(seen.grow, far / seen.far, seen.far / far);
      seen.turn = Math.max(seen.turn, way.angleTo(last));
    }
    seen.far = far;
    last.copy(way);
    seen.nearest = Math.min(seen.nearest, far);
    if (near(world, chase.lens.position, 0.1)) seen.inside++;
    const at = chest.project(chase.lens);
    if (Math.abs(at.x) > 0.95 || Math.abs(at.y) > 0.92 || at.z > 1) seen.lost++;
  };
  const play = (seconds: number, each?: () => void) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      for (const b of parts) b.remember();
      each?.();
      me.pos.addScaledVector(me.vel, T.step);
      step();
    }
  };
  const cling = (box: Box) => {
    me.vel.set(0, 0, 0);
    me.state = "climb";
    me.on = { box, face: { axis: 2, sign: 1 }, local: box.toLocal(me.pos, new Vector3()) };
  };
  const leave = () => {
    me.state = "air";
    me.on = null;
  };
  return { me, chase, look, seen, play, cling, leave };
}

/** No step changes the hunter's size by more than a fifth or turns the view like a cut. */
function steady(s: ReturnType<typeof stage>["seen"]) {
  expect(s.grow).toBeLessThan(1.2);
  expect(s.turn).toBeLessThan(0.12);
  expect(s.nearest).toBeGreaterThan(2.5);
  expect(s.lost).toBe(0);
}

test("taking hold of a wall and leaving it moves the lens without a cut", () => {
  const wall = stone(0, 30, -5.5, 20, 20, 5);
  const f = stage(wall, stone(8, 30, 6, 3, 20, 6));
  // Looking along the wall, so that the view beside it lies well to the side.
  f.look.set(-1, 0, -0.2).normalize();
  f.play(1);
  for (let i = 0; i < 3; i++) {
    f.cling(wall);
    f.play(1);
    expect(f.chase.isSwung).toBe(true);
    expect(f.seen.far).toBeGreaterThan(6);
    f.leave();
    f.me.vel.set(-12, 2, 3);
    f.play(0.4);
    f.me.vel.set(12, -2, -3);
    f.play(0.4);
  }
  steady(f.seen);
  expect(f.seen.inside).toBe(0);
});

test("stone that comes behind the hunter draws the lens in early and evenly", () => {
  const f = stage(stone(30, 30, 9, 20, 20, 4));
  f.play(1);
  const open = f.seen.far;
  f.me.vel.set(30, 0, 0);
  // The wall begins at 10 m. The lens gives way before the hunter is in front of it.
  f.play(0.3);
  expect(f.seen.far).toBeLessThan(open);
  f.play(0.7);
  expect(f.seen.far).toBeLessThan(open - 1);
  steady(f.seen);
  expect(f.seen.inside).toBe(0);
});

test("when the rules set the hunter elsewhere, the lens comes along and adds no jump", () => {
  const wall = stone(0, 30, -5.5, 20, 20, 5);
  const f = stage(wall);
  f.play(1);
  for (const [x, y, z] of [
    [3, 0, 0],
    [0, 3, 0],
    [0, 0, 3],
    [-2, -2, -1],
  ]) {
    const was = f.seen.far;
    f.me.pos.add(new Vector3(x, y, z));
    f.play(T.step);
    expect(Math.abs(f.seen.far - was)).toBeLessThan(0.3);
    f.play(0.3);
  }
  f.cling(wall);
  f.play(0.5);
  f.me.pos.x += 6;
  f.cling(wall);
  f.play(0.5);
  steady(f.seen);
});

test("stone that sweeps through the place of the lens moves it aside without a cut", () => {
  const arm = stone(-30, 31, 8, 5, 5, 5);
  const f = stage(arm);
  f.play(1);
  f.play(3, () => {
    arm.pos.x += 20 * T.step;
  });
  // And one that comes down from above.
  arm.pos.set(0, 60, 8);
  arm.remember();
  f.play(3, () => {
    arm.pos.y -= 15 * T.step;
  });
  steady(f.seen);
  expect(f.seen.inside).toBeLessThan(6);
});

test("the hand on the camera turns the view in the same step", () => {
  const f = stage();
  f.play(1);
  const before = f.chase.lens.getWorldDirection(new Vector3());
  f.look.applyAxisAngle(new Vector3(0, 1, 0), 0.5);
  f.play(T.step);
  const after = f.chase.lens.getWorldDirection(new Vector3());
  expect(before.angleTo(after)).toBeCloseTo(0.5, 2);
});

test("while the hand turns the view nothing else does, and the hunter stays in the picture", () => {
  const wall = stone(0, 30, 14, 30, 30, 5);
  const f = stage(wall, stone(9, 30, 4, 2, 30, 6));
  f.chase.idle = 0;
  f.me.state = "swing";
  f.chase.tether = f.me.pos.clone().add(new Vector3(30, 25, -10));
  const view = new Vector3();
  let off = 0,
    lost = 0;
  const up = new Vector3(0, 1, 0);
  f.play(3, () => {
    f.look.applyAxisAngle(up, 1.5 * T.step);
    f.me.vel.set(0, 0, 20);
    if (f.me.pos.z > 4) f.me.pos.z = 4;
  });
  // The lens faces where the hand looks, in every step of another turn.
  for (let i = 0; i < 120; i++) {
    f.look.applyAxisAngle(up, -2 * T.step);
    f.play(T.step);
    off = Math.max(off, f.chase.lens.getWorldDirection(view).angleTo(f.look));
    lost = f.seen.lost;
  }
  expect(off).toBeLessThan(0.01);
  expect(lost).toBe(0);
});

test("without the hand the view turns by itself at most 60 degrees a second", () => {
  const f = stage();
  f.me.state = "swing";
  f.chase.idle = 9;
  f.play(0.5);
  f.seen.turn = 0;
  for (const x of [30, -30, 30]) {
    f.chase.tether = f.me.pos.clone().add(new Vector3(x, 25, -10));
    f.play(0.8);
  }
  expect(f.seen.turn).toBeGreaterThan(0);
  expect(f.seen.turn).toBeLessThan((Math.PI / 3) * T.step + 1e-4);
});

test("an opponent behind the hunter is no wall for the lens in the halls", () => {
  const at = (opponent: boolean) => {
    const world: Solid = {
      touching: () => null,
      aimAt: () =>
        opponent ? ({ distance: 2, point: new Vector3() } as ReturnType<World["aimAt"]>) : null,
    };
    const me = new World(1, 0, 1).join()!;
    const chase = new ChaseCamera();
    for (let i = 0; i < 120; i++) chase.follow(world, me, new Vector3(0, 0, -1), T.step);
    return chase.lens.position;
  };
  expect(at(true).distanceTo(at(false))).toBeLessThan(1e-6);
});

test("of several blows at once only the strongest shakes the lens", () => {
  const random = spyOn(Math, "random").mockReturnValue(1);
  const shaken = (...blows: number[]) => {
    const f = stage();
    f.play(1);
    const still = f.chase.lens.position.clone();
    for (const blow of blows) f.chase.bump(blow);
    f.play(T.step);
    return f.chase.lens.position.distanceTo(still);
  };
  const one = shaken(0.6),
    many = shaken(0.3, 0.6, 0.5, 0.6);
  random.mockRestore();
  expect(one).toBeGreaterThan(0.05);
  expect(many).toBeCloseTo(one, 6);
});

test("letting go of a hook and throwing another at once turns the view without a cut", () => {
  const f = stage();
  f.me.state = "swing";
  f.play(0.5);
  const right = f.me.pos.clone().add(new Vector3(30, 25, -10)),
    left = f.me.pos.clone().add(new Vector3(-30, -10, -10));
  f.chase.tether = right;
  f.play(0.6);
  expect(f.chase.shift.length()).toBeGreaterThan(0.1);
  for (const gap of [0, 1, 3, 10]) {
    f.chase.tether = null;
    f.play(gap * T.step);
    f.chase.tether = left;
    f.play(0.4);
    f.chase.tether = null;
    f.play(gap * T.step);
    f.chase.tether = right;
    f.play(0.4);
  }
  f.chase.tether = null;
  f.play(2);
  steady(f.seen);
  expect(f.seen.turn).toBeLessThan(0.06);
});

test("in a hunt the camera makes no jump of its own and keeps the hunter in the picture", () => {
  const world = new World(5, 0);
  const me = world.join()!;
  const bot = createBot(false);
  const chase = new ChaseCamera();
  chase.lens.aspect = 16 / 9;
  const look = new Vector3(0, 0, -1),
    chest = new Vector3();
  let was = 0,
    jumps = 0,
    lost = 0,
    close = 0,
    sized = 0,
    fought = 0;
  const steps = 60 * 30;
  for (let i = 0; i < steps; i++) {
    const input = bot(world, me);
    world.send(me.id, input);
    world.step();
    look.lerp(input.look, 1 - Math.exp(-2.5 / 60)).normalize();
    chase.follow(world, me, look, T.step);
    chase.lens.updateMatrixWorld();
    chest.copy(me.pos).setY(me.pos.y + 1.3);
    const far = chest.distanceTo(chase.lens.position);
    if (i > 60 && (was / far > 1.35 || was / far < 0.74)) jumps++;
    was = far;
    if (far < 2.5) close++;
    if (me.state !== "ground") {
      const share = 0.9 / (far * Math.tan((chase.lens.fov * Math.PI) / 360));
      fought++;
      if (share > 0.12 && share < 0.25) sized++;
    }
    const at = chest.project(chase.lens);
    if (Math.abs(at.x) > 0.95 || Math.abs(at.y) > 0.92 || at.z > 1) lost++;
  }
  expect(jumps).toBe(0);
  expect(close).toBe(0);
  expect(lost / steps).toBeLessThan(0.01);
  expect(sized / fought).toBeGreaterThan(0.85);
});
