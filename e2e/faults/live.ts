// Runs inside the game page for proof.ts: plays as a person and watches the same hunt directly.
import { Vector3 } from "three";
import type { Controls } from "../../src/input";
import { Bare, BYTES, pack, packTurn, type Turn, unpack, unpackTurn } from "../../src/replay";
import { random } from "../../src/sim/boxes";
import type { Fighter, Input } from "../../src/sim/fighter";
import { type Gear, rig } from "../../src/sim/gear";
import type { Perks } from "../../src/sim/town";
import { CUTTERS } from "../../src/sim/weapons";
import type { World } from "../../src/sim/world";
import { Detector } from "./detect";
import { wild } from "./players";

interface Hunt {
  world: World;
  me: Fighter;
  controls: Controls;
  draw(ms: number): void;
}

/**
 * Drives the page's own hunt through its controls. Beside it a second hunt takes the same inputs
 * and camera turns as they happen, and the detector watches that one.
 */
export function live(seed: number, perks: Perks, gear: Gear) {
  const hunt = (globalThis as unknown as { hunt: Hunt }).hunt;
  const { world, me, controls } = hunt;
  const dice = random(seed + 101);
  const inDice = <V>(run: () => V) => {
    const real = Math.random;
    Math.random = dice;
    try {
      return run();
    } finally {
      Math.random = real;
    }
  };
  const twin = new Bare({
    commit: "dev",
    map: world.map,
    seed,
    size: world.fighters.length,
    friends: [],
    isFirst: world.isFirst,
  });
  twin.world.supply(perks);
  twin.me.rig = rig(gear);
  twin.me.moves.cutter = CUTTERS[gear.weapons[0].id];
  const cell = new DataView(new ArrayBuffer(BYTES));
  const turn: Turn = { yaw: 0, pitch: 0 };
  const see = () => {
    packTurn(controls.yaw, controls.pitch, cell, 0);
    unpackTurn(cell, 0, turn);
  };
  see();
  const d = inDice(
    () =>
      new Detector(twin.world, twin.me, {
        player: "person",
        seed,
        fps: 60,
        aspect: innerWidth / innerHeight,
        turn: (out) => Object.assign(out, turn),
      }),
  );
  const brain = wild(seed);
  let input: Input | null = null;
  const read = controls.read.bind(controls);
  const aim = new Vector3();
  controls.read = (dt) => {
    const out = read(dt);
    const want = brain(world, me);
    pack({ ...want, look: want.look.clone() }, cell, 0);
    input = unpack(cell, 0, out);
    aim.copy(out.look);
    return out;
  };
  // The page aims through its shaken camera. Keep the chosen aim, so that every run is the same.
  const send = world.send.bind(world);
  world.send = (id, sent) => {
    sent.look.copy(aim);
    send(id, sent);
  };
  const step = world.step.bind(world);
  let steps = 0;
  world.step = () => {
    see();
    step();
    steps++;
    const now = input!;
    inDice(() => d.advance(now));
    if (!twin.me.pos.equals(me.pos)) throw new Error(`The twin left the path at step ${steps}`);
  };
  const to = new Vector3();
  return {
    play(n: number) {
      for (let i = 0; i < n; i++) {
        controls.active = true;
        // Turn toward the giant, swinging a little from side to side.
        to.subVectors(world.giant.torso.pos, me.pos).normalize();
        controls.yaw = Math.atan2(to.x, to.z) + 0.5 * Math.sin(steps / 90);
        controls.pitch = Math.max(-0.6, Math.min(0.8, Math.asin(to.y)));
        const was = steps;
        for (let k = 0; k < 40 && steps === was; k++) hunt.draw(1000 / 60 + 1e-6);
        if (steps !== was + 1) throw new Error("The page did not move one step");
      }
    },
    finish: () => d.finish(),
  };
}
