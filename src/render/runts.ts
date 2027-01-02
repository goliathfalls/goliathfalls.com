import { Color, InstancedMesh, MeshBasicMaterial, Object3D, Vector3 } from "three";
import { RUNTS, type Runt } from "../sim/runts";
import { paintMany, Sculpt } from "./look/sculpt";

/** How the stand-ins look: a shell of plain shapes on two arms, with one light in front. */
function shell() {
  const s = new Sculpt();
  s.oval("#3d4c55", [0, 1.15, -0.1], 1.05, 0.78, 1.15, 9);
  s.oval("#2f7c70", [0, 1.5, -0.3], 0.86, 0.6, 0.9, 7);
  s.oval("#27323a", [0, 0.95, 0.85], 0.5, 0.42, 0.45, 7);
  for (const side of [-1, 1]) {
    s.sweep(
      "#4b5a62",
      [
        [side * 0.7, 1.35, 0.2, 0.3],
        [side * 1.3, 1.2, 0.5, 0.26],
        [side * 1.25, 0.25, 0.95, 0.34],
      ],
      6,
    );
    s.oval("#33414a", [side * 1.25, 0.2, 1.05], 0.42, 0.26, 0.5, 7);
    s.sweep(
      "#33414a",
      [
        [side * 0.55, 0.8, -0.6, 0.28],
        [side * 0.8, 0.1, -0.85, 0.2],
      ],
      5,
    );
  }
  return s;
}
function lit() {
  const s = new Sculpt();
  s.oval("#ffffff", [0, 1.0, 1.26], 0.2, 0.15, 0.09, 7);
  for (const side of [-1, 1]) s.oval("#ffffff", [side * 0.42, 1.95, 0.05], 0.1, 0.1, 0.24, 5);
  return s;
}

const o = new Object3D();
const plain = new Color(1, 1, 1);
const hot = new Color(2.6, 2.1, 1.5);

/**
 * One that is nearer to the lens than the hunter by more than `room`, and not farther than `wide`
 * from the line between them, goes down into the surf in `time` seconds until it is out of the way.
 */
const WAY = { room: 0.8, wide: 3.6, time: 0.16, deep: 3.2 };
const line = new Vector3();
const off = new Vector3();
/** Whether something at `at` stands before the hunter at `me`, seen from the lens. */
function hides(at: Vector3, lens: Vector3, me: Vector3) {
  line.copy(me).sub(lens).setY(0);
  const far = line.length();
  if (far < 0.1) return false;
  line.divideScalar(far);
  off.copy(at).sub(lens).setY(0);
  const ahead = off.dot(line);
  // A little behind the lens still counts, because they are wide.
  return (
    ahead > -2 && ahead < far - WAY.room && off.addScaledVector(line, -ahead).length() < WAY.wide
  );
}

/** Draws them all at once. They are there from the first picture on, under the sea. */
export class RuntsLook {
  private readonly shells = new InstancedMesh(shell().geometry(), paintMany(), RUNTS.count);
  private readonly lights = new InstancedMesh(
    lit().geometry(),
    new MeshBasicMaterial({ color: "#ffc45c", fog: false }),
    RUNTS.count,
  );
  private readonly heights: number[] = new Array(RUNTS.count).fill(-9);
  /** How far each has gone out of the way of the lens, 0 to 1. */
  private readonly clear: number[] = new Array(RUNTS.count).fill(0);

  constructor(
    scene: Object3D,
    private readonly splash: (at: Vector3, isBig: boolean) => void,
  ) {
    for (const mesh of [this.shells, this.lights]) {
      mesh.frustumCulled = false;
      scene.add(mesh);
    }
    this.shells.castShadow = this.shells.receiveShadow = true;
    for (let i = 0; i < RUNTS.count; i++) this.shells.setColorAt(i, plain);
  }

  dispose() {
    for (const mesh of [this.shells, this.lights]) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.lights.material.dispose();
  }

  draw(all: readonly Runt[], lens: Vector3, me: Vector3, dt: number) {
    const isSeen = all.some((r) => r.mood !== "gone");
    this.shells.visible = this.lights.visible = isSeen;
    if (!isSeen) return;
    for (const [i, r] of all.entries()) {
      const isStruck = r.mood === "struck" || r.mood === "dead";
      // Up out of the water and down into it again.
      const was = this.heights[i];
      if (was < -0.5 && r.pos.y >= -0.5) this.splash(r.pos, true);
      else if (was > 0.3 && r.pos.y <= 0.3) this.splash(r.pos, false);
      this.heights[i] = r.pos.y;
      o.position.copy(r.pos);
      const goal = hides(r.pos, lens, me) ? 1 : 0;
      const step = dt / WAY.time;
      this.clear[i] += Math.max(-step, Math.min(step, goal - this.clear[i]));
      o.position.y -= WAY.deep * this.clear[i];
      const hop = r.mood === "hop" ? Math.min(1, r.clock / RUNTS.hop.time) : 1;
      // Gathered before a hop and after it, stretched in between.
      const long = r.mood === "hop" ? 1 + 0.16 * Math.sin(Math.PI * hop) : 1;
      const idle = r.mood === "stay" ? 0.05 * Math.sin(r.clock * 11) : 0;
      o.rotation.set(
        r.mood === "dead"
          ? -r.clock * 9
          : isStruck
            ? -0.5 * (1 - r.clock / 0.32)
            : 0.25 * (1 - hop),
        r.yaw,
        0,
        "YXZ",
      );
      o.scale.set(r.size, r.size * (2 - long + idle), r.size * long);
      o.updateMatrix();
      this.shells.setMatrixAt(i, o.matrix);
      this.lights.setMatrixAt(i, o.matrix);
      this.shells.setColorAt(i, isStruck && r.clock < 0.07 ? hot : plain);
    }
    this.shells.instanceMatrix.needsUpdate = this.lights.instanceMatrix.needsUpdate = true;
    if (this.shells.instanceColor) this.shells.instanceColor.needsUpdate = true;
  }
}
