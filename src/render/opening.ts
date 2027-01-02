import {
  type BufferGeometry,
  type Color,
  type FogExp2,
  Group,
  type Material,
  type Mesh,
  MeshBasicMaterial,
  type PerspectiveCamera,
  type Scene,
  type ShaderMaterial,
  Sprite,
  type SpriteMaterial,
  Vector2,
  Vector3,
} from "three";
import { random } from "../sim/boxes";
import { OPENING, type Opening } from "../sim/opening";
import type { World } from "../sim/world";
import { LogsLook } from "./camp";
import type { Spray } from "./effects";
import { halo } from "./look/coast";
import { paint, Sculpt } from "./look/sculpt";
import { RuntsLook } from "./runts";
import { glow } from "./shapes";
import { finish, type Steps } from "./steps";

/** Seconds. The lens stays at the quay until `stay`, and is behind the hunter at `home`. */
const LENS = { stay: 2.6, home: 5.7, skip: 0.7 };
/** The end of the quay, toward the giant. The hunter runs past its left side. */
const QUAY = { x: 2, z: OPENING.start + 12, wide: 9, long: 46, deck: 4.3 };
const EBB = { wide: 16, deep: 1.25, out: 1.5, back: 0.7 };
const TIMBER = "#6a4b3a",
  WET = "#1d2a26",
  IRON = "#252f37";

const smooth = (t: number) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

/** Whoever turned the view less than this many seconds ago has a hand on it. */
const HAND = 0.1;
/** Never over the top. */
const STEEP = 1.45;
const ahead = new Vector3();
/** Where a lens looks: round, and up. */
function headingOf(lens: PerspectiveCamera, out: Vector2) {
  lens.getWorldDirection(ahead);
  return out.set(Math.atan2(ahead.x, ahead.z), Math.asin(Math.max(-1, Math.min(1, ahead.y))));
}

function quay() {
  const s = new Sculpt();
  const rand = random(61);
  const { x, z, wide, long, deck } = QUAY;
  const beam = (a: [number, number, number], b: [number, number, number], r: number, c = TIMBER) =>
    s.sweep(
      c,
      [
        [...a, r],
        [...b, r],
      ],
      6,
    );
  for (let d = 0; d <= long; d += 7.5)
    for (const side of [-1, 1]) {
      const px = x + side * (wide / 2 - 0.5) + (rand() - 0.5) * 0.3;
      // What the sea has just left is dark and full of weed.
      beam([px, -4, z + d], [px, 1.5 + rand() * 0.5, z + d], 0.5, WET);
      beam([px, 1.5, z + d], [px, deck + (d % 15 ? 0.2 : 1.3), z + d], 0.45);
      if (side > 0) beam([x - wide / 2, deck - 0.7, z + d], [x + wide / 2, deck - 0.7, z + d], 0.3);
    }
  for (const side of [-1, 1])
    beam([x + side * 3.4, deck - 0.3, z - 0.6], [x + side * 3.4, deck - 0.3, z + long], 0.28);
  for (let d = -0.8; d < long; d += 0.72) {
    const [out, tip, light] = [rand() * 0.5, rand() * 0.08, 0.7 + rand() * 0.45];
    s.grid(4, 2, (_u, _v, i, j) => {
      const l = i % 4;
      const dx = (l < 2 ? -1 : 1) * (wide / 2 + out);
      const dz = (l === 0 || l === 3 ? -1 : 1) * 0.31;
      return [
        [x + (j === 2 ? 0 : dx), deck + tip + (j ? 0.16 : 0), z + d + (j === 2 ? 0 : dz)],
        TIMBER,
        j ? light : light * 0.5,
      ];
    });
  }
  return s;
}

/** A lantern that hangs from a post. Its origin is the hook it swings on. */
function lantern() {
  const body = new Sculpt();
  body.sweep(IRON, [
    [0, 0, 0, 0.04],
    [0, -0.7, 0, 0.04],
  ]);
  body.loft(IRON, [
    [-0.68, 0.02, 0.02],
    [-0.9, 0.42, 0.42],
    [-0.96, 0.3, 0.3],
  ]);
  body.loft(IRON, [
    [-1.62, 0.3, 0.3],
    [-1.74, 0.36, 0.36],
    [-1.8, 0, 0],
  ]);
  const flame = new Sculpt();
  flame.loft("#ffffff", [
    [-1.62, 0.22, 0.22],
    [-0.96, 0.25, 0.25],
  ]);
  const group = new Group();
  const light = flame.mesh(new MeshBasicMaterial({ color: "#ffcf77", fog: false }));
  light.castShadow = false;
  const shine = halo(glow(), 5, "#ffb04d");
  shine.position.y = -1.3;
  group.add(body.mesh(paint()), light, shine);
  return group;
}

/** The picture of the opening: a quay at low tide, the lens that leaves it, and the water. */
export class OpeningLook {
  /** Everything of the opening. It is there from the start, so that it is made ready with the rest. */
  private readonly all = new Group();
  private readonly quay = new Group();
  private readonly lanterns: Group[] = [];
  private runts!: RuntsLook;
  private logs!: LogsLook;
  /** Shows where to go: the place of the camp, then the first plate, also through the limb it lies on. */
  private readonly beacon = halo(glow(), 1, "#ff9a2e");
  private readonly isCalm =
    globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  /** How much of the way down to the hunter the lens has gone, 0 to 1. */
  private way = this.isCalm ? 1 : 0;
  private isSkipped = false;
  private usual = 0;
  private readonly clear: number;
  private next = 0;
  private readonly at = new Vector3();
  /** Heading and tilt of the chase, of the look that the player began with, and from it to the quay. */
  private readonly look = new Vector2();
  private readonly from = new Vector2();
  private readonly off = new Vector2();
  private isFramed = false;
  /** The player has turned the view since the lens left the quay, and has it for themself. */
  private isHanded = false;
  private given: Vector2 | null = null;

  constructor(
    private readonly scene: Scene,
    private readonly sea: ShaderMaterial,
    private readonly spray: Spray,
    isLater = false,
  ) {
    this.clear = (scene.fog as FogExp2).density;
    this.all.visible = false;
    scene.add(this.all);
    if (!isLater) finish(this.furnish());
  }

  /** The same in steps, for a loading screen. */
  static *build(scene: Scene, sea: ShaderMaterial, spray: Spray): Steps<OpeningLook> {
    const look = new OpeningLook(scene, sea, spray, true);
    yield;
    yield* look.furnish();
    return look;
  }

  private *furnish(): Steps<void> {
    this.quay.add(quay().mesh(paint()));
    yield;
    const posts = new Sculpt();
    for (const d of [0.4, 15])
      for (const side of [-1, 1]) {
        const x = QUAY.x + side * (QUAY.wide / 2 - 0.5);
        const z = QUAY.z + d;
        const top = QUAY.deck + 4;
        posts.sweep(TIMBER, [
          [x, QUAY.deck, z, 0.17],
          [x, top, z, 0.13],
          [x + side * 0.5, top + 0.35, z, 0.1],
          [x + side * 1.3, top + 0.3, z, 0.07],
        ]);
        const hung = lantern();
        hung.position.set(x + side * 1.25, top + 0.28, z);
        this.lanterns.push(hung);
        this.quay.add(hung);
        yield;
      }
    this.quay.add(posts.mesh(paint()));
    this.beacon.material.depthTest = false;
    this.beacon.visible = false;
    this.all.add(this.quay, this.beacon);
    yield;
    this.logs = new LogsLook(this.all);
    yield;
    this.runts = new RuntsLook(this.all, (at, isBig) =>
      this.spray.burst(at, isBig ? 54 : 9, isBig ? 11 : 6, isBig ? 1.1 : 0.4),
    );
  }

  /** The lens has not reached the hunter yet. */
  get isAway() {
    return this.way < 1;
  }
  skip() {
    this.isSkipped = true;
  }

  /** Takes everything out of the picture and gives its memory back. What others paint with stays. */
  dispose() {
    this.runts.dispose();
    this.logs.dispose();
    this.all.removeFromParent();
    this.all.traverse((o) => {
      const { geometry, material } = o as Partial<Mesh<BufferGeometry, Material>>;
      // All sprites of the game share one shape.
      if (!(o instanceof Sprite)) geometry?.dispose();
      if (!material || material === paint()) return;
      (material as SpriteMaterial).map?.dispose();
      material.dispose();
    });
  }

  /** Nothing of it will be seen again. */
  isDone(opening: Opening) {
    const { runts, logs, isOver } = opening;
    return (
      isOver &&
      !this.isAway &&
      !this.quay.visible &&
      runts.all.every((r) => r.mood === "gone") &&
      logs.all.every((l) => l.mood === "held")
    );
  }

  draw(world: World, opening: Opening, lens: PerspectiveCamera, dt: number, time: number) {
    const t = opening.time;
    this.all.visible = true;
    this.runts.draw(opening.runts.all, lens.position, opening.me.pos, dt);
    this.logs.draw(opening.logs.all, time);
    const { light } = opening;
    this.beacon.visible = !!light && !this.isAway;
    if (light) {
      const pulse = this.isCalm ? 0.5 : 0.5 + 0.5 * Math.sin(time * 4.2);
      this.beacon.position.copy(light);
      this.beacon.scale.setScalar(opening.phase === "run" ? 9 + 2 * pulse : 19 + 4 * pulse);
      this.beacon.material.opacity = 0.35 + 0.25 * pulse;
    }
    const fog = this.scene.fog as FogExp2 & { color: Color };
    fog.density = this.clear + 0.0062 * (1 - smooth(t / 3.3));
    // The water draws back from the posts, and the blow of the hand sends it in again.
    const ebb = smooth(t / EBB.out) * (1 - smooth((t - OPENING.wait - 2) / EBB.back));
    this.sea.uniforms.ebb.value.set(QUAY.x, QUAY.z + 6, EBB.wide, EBB.deep * ebb);
    for (const [i, hung] of this.lanterns.entries()) {
      const swing = this.isCalm ? 0.03 : 0.16;
      hung.rotation.set(
        Math.sin(time * 1.9 + i * 1.3) * swing,
        0,
        Math.sin(time * 1.5 + i * 2.1) * swing * 0.8,
      );
    }
    if (t < OPENING.rise && t > this.next) {
      // The sea runs off its back while it comes up.
      this.next = t + 0.09;
      const { body } = world.giant;
      for (let i = 0; i < 2; i++) {
        this.at.set(
          body.x + (Math.random() - 0.5) * 130,
          0,
          body.z + 14 + (Math.random() - 0.5) * 30,
        );
        this.spray.burst(this.at, 37, 17 + Math.random() * 14, 9);
      }
    }
    // The giant walks through this place later, so the quay goes once nobody looks.
    if (opening.isOver && this.quay.visible) {
      lens.getWorldDirection(this.at);
      const behind = this.at.z * (QUAY.z - lens.position.z) < 0;
      if (behind) this.quay.visible = false;
    }
  }

  /** Gives the chase its own width of the picture back. */
  release(lens: PerspectiveCamera) {
    if (this.usual) lens.fov = this.usual;
    this.usual = 0;
  }
  /**
   * Once the lens stands behind the hunter: takes it back to the quay, by as much as is left.
   * `idle` is how long ago the player turned the view, and endless for whoever only watches.
   */
  frame(
    opening: Opening,
    { body }: World["giant"],
    lens: PerspectiveCamera,
    dt: number,
    idle = Number.POSITIVE_INFINITY,
  ) {
    if (this.way >= 1) return;
    const isFlying = this.isSkipped || opening.time > LENS.stay;
    if (this.isSkipped) this.way += dt / LENS.skip;
    else if (isFlying) this.way += dt / (LENS.home - LENS.stay);
    if (this.way >= 1) return;
    const k = smooth(this.way);
    this.usual = lens.fov;
    const { position } = lens;
    const at = this.at.copy(position);
    const look = headingOf(lens, this.look);
    position.set(-11, 3, QUAY.z + 25 - 3.5 * smooth(opening.time / 5));
    const { from, off } = this;
    // The hand wins. What they see now is their own look from here on, nothing turns it back, not
    // even for this one frame, and the lens comes to the hunter at once.
    const isTaking = this.isFramed && isFlying && !this.isHanded && idle < HAND;
    // How the quay is seen from, beside the look the player began with. What they turn since then
    // comes on top of it in full. Whoever only watches has no hand, and sees the lens come round.
    if (!this.isFramed || idle === Number.POSITIVE_INFINITY) from.copy(look);
    this.isFramed = true;
    if (!this.isHanded && !isTaking) {
      lens.lookAt(body.x - 4, 37, body.z);
      headingOf(lens, off).sub(from);
      off.x = Math.atan2(Math.sin(off.x), Math.cos(off.x));
      off.multiplyScalar(1 - k);
    }
    const wide = lens.aspect < 0.8 ? 74 : 50;
    lens.fov = wide + (lens.fov - wide) * k;
    position.lerp(at, k);
    look.add(off);
    const tilt = Math.max(-STEEP, Math.min(STEEP, look.y));
    // By heading and tilt alone, so the horizon stays level.
    lens.lookAt(
      position.x + Math.sin(look.x) * Math.cos(tilt),
      position.y + Math.sin(tilt),
      position.z + Math.cos(look.x) * Math.cos(tilt),
    );
    if (isTaking) {
      this.isHanded = this.isSkipped = true;
      this.given = off.clone();
      off.set(0, 0);
    }
    lens.updateProjectionMatrix();
    lens.updateMatrixWorld();
  }

  /** What the look of the player has to turn by, once, when they take over the view: round and up. */
  takeTurn() {
    const { given } = this;
    this.given = null;
    return given;
  }
}
