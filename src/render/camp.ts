import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix3,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  Quaternion,
  type Scene,
  Sphere,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { random } from "../sim/boxes";
import { BUILDINGS, type Building, CAMP, type Camp, type Log } from "../sim/camp";
import { RUNTS } from "../sim/runts";
import type { Hearth } from "./look/firelight";
import { type Point, paint, paintMany, Sculpt } from "./look/sculpt";

const WOOD = "#a98258",
  CUT = "#c9a673",
  GRAVEL = "#6d6a60",
  SLATE = "#39434a",
  STEEL = "#a9bac4",
  BRONZE = "#a8743a";

/** A rough log of length 1 along y, with its pale ends. Everything made of wood here is one of these. */
function log() {
  const s = new Sculpt();
  s.loft(
    WOOD,
    [
      [-0.5, 1, 1],
      [-0.2, 0.9, 1.05],
      [0.2, 1.05, 0.92],
      [0.5, 0.94, 0.94],
    ],
    7,
  );
  for (const end of [-0.5, 0.5])
    s.loft(
      CUT,
      [
        [end, end < 0 ? 0 : 0.94, end < 0 ? 0 : 0.94],
        [end, end < 0 ? 1 : 0, end < 0 ? 1 : 0],
      ],
      7,
    );
  return s.geometry();
}

/** Without the triangles that have no area, such as half of those in the tip of a loft. */
function lean(g: BufferGeometry) {
  const at = g.getAttribute("position");
  const index = g.index!;
  const kept: number[] = [];
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  for (let i = 0; i < index.count; i += 3) {
    const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    a.fromBufferAttribute(at, corners[0]);
    b.fromBufferAttribute(at, corners[1]).sub(a);
    c.fromBufferAttribute(at, corners[2]).sub(a);
    if (b.cross(c).lengthSq() > 1e-12) kept.push(...corners);
  }
  g.setIndex(kept);
  return g;
}
const p = new Vector3();
const turn = new Matrix3();
/**
 * A few small shapes in one mesh, each with its own place. It is worked out corner by corner, so
 * this is for what seldom moves, and nothing is done for a shape that lies where it lay.
 */
class Pieces {
  readonly geometry: BufferGeometry;
  private readonly starts: number[] = [];
  private readonly places: Matrix4[] = [];

  constructor(private readonly shapes: readonly BufferGeometry[]) {
    this.geometry = mergeGeometries([...shapes]);
    let n = 0;
    for (const shape of shapes) {
      this.starts.push(n);
      this.places.push(new Matrix4());
      n += shape.getAttribute("position").count;
    }
  }

  lay(i: number, to: Matrix4) {
    if (this.places[i].equals(to)) return;
    this.places[i].copy(to);
    turn.getNormalMatrix(to);
    for (const name of ["position", "normal"]) {
      const from = this.shapes[i].getAttribute(name);
      const into = this.geometry.getAttribute(name);
      for (let k = 0; k < from.count; k++) {
        p.fromBufferAttribute(from, k);
        if (name === "normal") p.applyNormalMatrix(turn);
        else p.applyMatrix4(to);
        into.setXYZ(this.starts[i] + k, p.x, p.y, p.z);
      }
      into.needsUpdate = true;
    }
  }
}

interface Beam {
  readonly at: Vector3;
  readonly turn: Quaternion;
  readonly size: Vector3;
  /** When it flies in, as a share of the building time. */
  readonly when: number;
  /** What breaks when this log does. The logs of the fire never do. */
  readonly of?: Building;
}
const UP = new Vector3(0, 1, 0);
const LYING = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2 - 0.06);
function beam(from: Point, to: Point, thick: number, when: number, of?: Building): Beam {
  const a = new Vector3(...from);
  const way = new Vector3(...to).sub(a);
  const long = way.length();
  return {
    at: a.addScaledVector(way, 0.5),
    turn: new Quaternion().setFromUnitVectors(UP, way.divideScalar(long)),
    size: new Vector3(thick, long, thick),
    when,
    of,
  };
}

/** Beside the way through the camp, so that nobody runs into it. */
const RACK = { x: 4.6, z: -5.2 };
/** On the side of the giant, so that whoever defends the camp sees its bell ring. */
const MAST = { x: -6, z: -11.5, high: 8.6 };
function beams() {
  const rand = random(83);
  const all: Beam[] = [];
  // The fire.
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    all.push(
      beam([Math.sin(a) * 1.1, 0.3, Math.cos(a) * 1.1], [0, 1.15, 0], 0.15, 0.02 + i * 0.02),
    );
  }
  // Two lean-tos, open toward the fire: a pole on two posts, and logs that lean on it from behind.
  for (const side of [-1, 1]) {
    const x = side * 7;
    const z = side < 0 ? 1.2 : -0.6;
    const start = side < 0 ? 0.14 : 0.34;
    const of = side < 0 ? "left" : "right";
    for (const end of [-2.3, 2.3])
      all.push(beam([x, 0, z + end], [x, 2.75 + rand() * 0.2, z + end], 0.15, start, of));
    all.push(beam([x, 2.65, z - 2.9], [x, 2.7, z + 2.9], 0.15, start + 0.05, of));
    for (let i = 0; i < 11; i++) {
      const at = z - 2.5 + i * 0.5;
      const out = rand() * 0.3;
      all.push(
        beam(
          [x + side * (3 + out), 0.15, at + (rand() - 0.5) * 0.2],
          [x - side * (0.15 + rand() * 0.35), 2.95 + rand() * 0.25, at],
          0.22 + rand() * 0.06,
          start + 0.08 + i * 0.012,
          of,
        ),
      );
    }
  }
  // The rack.
  const { x: r, z: back } = RACK;
  for (const end of [-1.2, 1.2])
    all.push(beam([r + end, 0, back], [r + end, 1.7, back], 0.11, 0.56, "rack"));
  all.push(beam([r - 1.5, 1.45, back], [r + 1.5, 1.45, back], 0.09, 0.6, "rack"));
  // The mast, with its arm and two struts.
  const { x, z, high } = MAST;
  all.push(
    beam([x, 0, z], [x + 0.15, high, z], 0.2, 0.66, "mast"),
    beam([x - 0.3, high - 0.5, z], [x + 1.9, high - 0.35, z], 0.11, 0.74, "mast"),
    beam([x - 1.4, 0, z + 0.5], [x, 2.6, z], 0.12, 0.7, "mast"),
    beam([x + 1.3, 0, z + 0.8], [x, 2.6, z], 0.12, 0.72, "mast"),
  );
  return all;
}

/** Everything that is no wood: the bank it stands on, stones round the fire and the blades. */
function ground() {
  const s = new Sculpt();
  const rand = random(29);
  s.loft(
    GRAVEL,
    [
      [-1.2, 14, 15],
      [0.05, 12, 13],
      [0.2, 9.6, 10.4],
      [0.22, 0, 0],
    ],
    18,
  );
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const r = 0.3 + rand() * 0.14;
    s.oval(SLATE, [Math.sin(a) * 1.55, 0.35, Math.cos(a) * 1.55], r, r * 0.8, r, 6);
  }
  return s;
}
function blades() {
  const s = new Sculpt();
  for (const [i, at] of [-0.8, -0.2, 0.5].entries()) {
    const x = RACK.x + at;
    const z = RACK.z;
    const lean = (i - 1) * 0.1;
    s.sweep(WOOD, [
      [x + lean, 1.95, z + 0.1, 0.05],
      [x, 1.5, z + 0.18, 0.05],
    ]);
    s.sweep(
      STEEL,
      [
        [x, 1.5, z + 0.18, 0.1],
        [x - lean, 0.8, z + 0.3, 0.09],
        [x - lean * 2, 0.25, z + 0.4, 0.01],
      ],
      4,
    );
  }
  return s;
}
function bell() {
  const s = new Sculpt();
  s.loft(
    BRONZE,
    [
      [0, 0, 0],
      [-0.08, 0.16, 0.16],
      [-0.3, 0.3, 0.3],
      [-0.75, 0.38, 0.38],
      [-0.95, 0.56, 0.56],
      [-0.9, 0.44, 0.44],
    ],
    12,
  );
  s.oval("#2b2420", [0, -0.98, 0], 0.11, 0.13, 0.11, 6);
  return s;
}

/** The fire, from small flames: where each stands, its height and its colour. */
const TONGUES: [x: number, z: number, high: number, color: string][] = [
  [0.05, 0, 2, "#ff8f2b"],
  [-0.42, 0.2, 1.4, "#ff6a18"],
  [0.46, 0.12, 1.5, "#ff7420"],
  [0.1, -0.4, 1.2, "#ff6a18"],
  [-0.1, 0.42, 1.25, "#ffb648"],
  [0.14, 0.5, 0.8, "#ffe2a0"],
];

const smooth = (t: number) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};
/** What the lens can run into behind a hunter who fights here, and the seconds in which it makes way. */
const IN_THE_WAY = ["left", "right", "rack"] as const;
const FADE = 0.15;
/** Whether it stands between the lens and the hunter, looked at in 8 places between them. */
function hides(what: Building, lens: Vector3, me: Vector3) {
  const [low, high] = BUILDINGS[what];
  for (let i = 0; i < 8; i++) {
    const p = between
      .copy(me)
      .setY(me.y + 1.2)
      .lerp(lens, (i + 1) / 8)
      .sub(CAMP.at);
    const isIn = (["x", "y", "z"] as const).every(
      (k) => p[k] > low[k] - 1.2 && p[k] < high[k] + 1.2,
    );
    if (isIn) return true;
  }
  return false;
}
const between = new Vector3();
/** Seconds until what was trodden on lies still. */
const CRASH = 0.9;
/** The glow of the fire, and the widest it may be for each metre between it and the lens. */
const GLOW = { size: 4.5, near: 0.15 };
/** Farther than this from the lens the camp has no shadow, and its fire is only a glow. */
const FAR = { shadow: 75, fire: 110 };
/** So long the bell swings once it has been rung. */
const SWING = 7;
/** How far from the fire its wood ever gets, while it flies in and when it is thrown about. */
const ROOM = new Sphere(new Vector3(0, 4, 0), 24);
const o = new Object3D();
const WHITE = new Color(1, 1, 1);
const flat = new Quaternion();
const still = new Quaternion();

/** The corners of a flame: its tip, and five round its foot. */
const FOOT = 5;
/** The fire as one shape. It flickers corner by corner, so it has as few of them as it can. */
function flames() {
  const g = new BufferGeometry();
  const colors: number[] = [];
  const none = new Array(TONGUES.length * (FOOT + 1) * 3).fill(0);
  const index: number[] = [];
  for (const [i, [, , , color]] of TONGUES.entries()) {
    const tip = i * (FOOT + 1);
    const { r, g, b } = new Color(color);
    for (let k = 0; k <= FOOT; k++) colors.push(r, g, b);
    for (let k = 0; k < FOOT; k++) index.push(tip, tip + 1 + k, tip + 1 + ((k + 1) % FOOT));
  }
  g.setAttribute("position", new Float32BufferAttribute(none, 3));
  // Nothing looks at these, but without them Three.js would build a shader for this fire alone.
  g.setAttribute("normal", new Float32BufferAttribute(none, 3));
  g.setAttribute("color", new Float32BufferAttribute(colors, 3));
  g.setIndex(index);
  g.boundingSphere = ROOM;
  return g;
}

/**
 * The camp on the shore. While it is being built every log flies to its place from the fire. It
 * stands in every hunt for Breakpalm, so it is few draws: the wood, the rest, and the fire.
 */
export class CampLook {
  private readonly group = new Group();
  private readonly beams = beams();
  private readonly logs = new InstancedMesh(lean(log()), paintMany(), this.beams.length);
  /** The ground, the blades and the bell. */
  private readonly rest = new Pieces([ground(), blades(), bell()].map((s) => lean(s.geometry())));
  // The same kind of paint as the embers in the armour, so no new shader has to be built.
  private readonly fire = new Mesh(
    flames(),
    new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, fog: false }),
  );
  private shown = -1;
  private rung = -99;
  private now = 0;
  /** How far each thing is gone, 0 to 1, because it stands before the lens. */
  private readonly clear: Record<Building, number> = { left: 0, right: 0, rack: 0, mast: 0 };
  /** When each thing broke. */
  private readonly fell = new Map<Building, number>();
  private readonly flame: Hearth = {
    at: CAMP.at.clone().add(new Vector3(0, 4.2, 0)),
    heart: CAMP.at.clone().add(new Vector3(0, 2.35, 0)),
    size: 0,
    power: 0,
  };
  /** Where its fire burns, once it does. */
  hearth: Hearth | null = null;

  constructor(scene: Scene) {
    const { group, fire, logs } = this;
    const rest = this.rest.geometry;
    // White one by one: so the shader of the small ones in the surf is the one for this wood too.
    for (let i = 0; i < logs.count; i++) logs.setColorAt(i, WHITE);
    logs.castShadow = logs.receiveShadow = true;
    logs.boundingSphere = rest.boundingSphere = ROOM;
    const ground = new Mesh(rest, paint());
    ground.receiveShadow = true;
    group.position.copy(CAMP.at);
    group.add(logs, ground, fire);
    scene.add(group);
  }

  /** It swings from now on. */
  ring() {
    this.rung = this.now;
  }

  /** `built`: how much of it stands, 0 to 1. In the title it hides nobody, and there is no `me`. */
  draw(built: number, camp: Camp, time: number, dt: number, lens: Vector3, me: Vector3 | null) {
    this.now = time;
    this.group.visible = built > 0;
    this.hearth = built > 0.2 ? this.flame : null;
    if (!built) return;
    let isFalling = false;
    for (const what of camp.broken.keys()) {
      if (!this.fell.has(what)) this.fell.set(what, time);
      isFalling ||= time - this.fell.get(what)! < CRASH + 0.2;
    }
    let isClearing = false;
    for (const what of IN_THE_WAY) {
      const goal = me && !camp.broken.has(what) && hides(what, lens, me) ? 1 : 0;
      const was = this.clear[what];
      this.clear[what] += Math.max(-dt / FADE, Math.min(dt / FADE, goal - was));
      isClearing ||= this.clear[what] !== was;
    }
    if (built !== this.shown || isFalling || isClearing) this.place(built, camp, time);
    else if (time - this.rung < SWING) this.swing(built, time);
    this.shown = built;
    const far = lens.distanceTo(CAMP.at);
    this.logs.castShadow = far < FAR.shadow;
    this.fire.visible = far < FAR.fire;
    if (this.fire.visible) this.burn(smooth((built - 0.14) / 0.14), time);
    // A glow of one size would hang before the sky and the giant once the lens stands by the fire.
    this.flame.size = Math.min(GLOW.size, GLOW.near * lens.distanceTo(this.flame.heart));
    this.flame.power = 0.6 * (0.9 + 0.08 * Math.sin(time * 11) + 0.05 * Math.sin(time * 27));
  }

  private burn(size: number, time: number) {
    const at = this.fire.geometry.getAttribute("position");
    for (let i = 0; i < TONGUES.length; i++) {
      const [x, z, high] = TONGUES[i];
      const k = 1 + 0.16 * Math.sin(time * (9 + i * 3.7) + i) + 0.1 * Math.sin(time * 23 + i * 2);
      const lean = -x * 0.35 + 0.12 * Math.sin(time * (5 + i) + i * 2);
      const tip = i * (FOOT + 1);
      const wide = high * 0.2 * (1.1 - 0.1 * k) * size;
      const tall = high * k * size;
      at.setXYZ(tip, x * size - Math.sin(lean) * tall, 0.35 + Math.cos(lean) * tall, z * size);
      for (let n = 0; n < FOOT; n++) {
        const a = i + (n / FOOT) * Math.PI * 2;
        at.setXYZ(tip + 1 + n, x * size + Math.sin(a) * wide, 0.35, z * size + Math.cos(a) * wide);
      }
    }
    at.needsUpdate = true;
  }

  private swing(built: number, time: number) {
    const at = this.fell.get("mast");
    const down = at === undefined ? 0 : Math.min(1, (time - at) / CRASH);
    const since = time - this.rung;
    const rings = Math.exp(-since * 0.7) * Math.max(0, Math.min(1, SWING - since));
    o.position.set(MAST.x + 1.5, (MAST.high - 0.5) * (1 - down ** 2) + 0.55 * down, MAST.z);
    o.rotation.set(Math.sin(time * 6.5) * 0.7 * rings, 0, 1.3 * down, "XYZ");
    o.scale.setScalar(smooth((built - 0.84) / 0.1));
    o.updateMatrix();
    this.rest.lay(2, o.matrix);
  }

  private place(built: number, camp: Camp, time: number) {
    /** How far something has fallen, 0 to 1. */
    const down = (what?: Building) => {
      const at = what && this.fell.get(what);
      return at === undefined ? 0 : Math.min(1, (time - at) / CRASH);
    };
    for (const [i, b] of this.beams.entries()) {
      const k = smooth((built - b.when) / 0.16);
      o.position.copy(b.at).multiplyScalar(k);
      o.position.y += Math.sin(Math.PI * k) * 3.2;
      o.quaternion.copy(still).slerp(b.turn, k);
      if (k < 1) o.rotateX((1 - k) * 7);
      o.scale.copy(b.size).multiplyScalar(k ? 0.35 + 0.65 * k : 0);
      if (b.of) o.scale.multiplyScalar(1 - this.clear[b.of]);
      const d = down(b.of);
      if (d) {
        // Thrown away from what struck it, and then it lies flat in the mud.
        const from = camp.broken.get(b.of!)!;
        const turn =
          Math.atan2(b.at.x + CAMP.at.x - from.x, b.at.z + CAMP.at.z - from.z) + (i % 5) * 0.5 - 1;
        const far = (1.5 + (i % 7) * 0.8) * (1 - (1 - d) ** 2);
        o.position.x += Math.sin(turn) * far;
        o.position.z += Math.cos(turn) * far;
        o.position.y = b.at.y * (1 - d) ** 2 + Math.sin(Math.PI * d) * (1 + (i % 3)) + 0.22 * d;
        flat.setFromAxisAngle(UP, i * 2.4).multiply(LYING);
        o.quaternion.slerp(flat, d);
      }
      o.updateMatrix();
      this.logs.setMatrixAt(i, o.matrix);
    }
    this.logs.instanceMatrix.needsUpdate = true;
    o.rotation.set(0, 0, 0);
    o.scale.setScalar(1);
    o.position.set(0, -1.3 * (1 - smooth(built / 0.14)), 0);
    o.updateMatrix();
    this.rest.lay(0, o.matrix);
    o.position.y = 0;
    o.scale.setScalar(smooth((built - 0.66) / 0.1) * (1 - this.clear.rack));
    // Pressed flat into the sand with its rack.
    o.scale.y *= 1 - 0.94 * down("rack");
    o.updateMatrix();
    this.rest.lay(1, o.matrix);
    this.swing(built, time);
  }
}

/** The logs in the surf, with a small light on each so that they are found. */
export class LogsLook {
  private readonly logs = new InstancedMesh(log(), paintMany(), RUNTS.count);
  private readonly lights = new InstancedMesh(
    new CylinderGeometry(1.04, 1.04, 0.05, 7, 1, true),
    new MeshBasicMaterial({ color: "#ffc45c", fog: false }),
    RUNTS.count,
  );

  constructor(scene: Object3D) {
    this.logs.castShadow = this.logs.receiveShadow = true;
    // Coloured one by one like the small ones, and so drawn with the same shader.
    for (let i = 0; i < RUNTS.count; i++) this.logs.setColorAt(i, WHITE);
    for (const mesh of [this.logs, this.lights]) {
      mesh.frustumCulled = false;
      scene.add(mesh);
    }
  }

  dispose() {
    for (const mesh of [this.logs, this.lights]) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.lights.material.dispose();
  }

  draw(all: readonly Log[], time: number) {
    let n = 0;
    for (const [i, { pos, mood, clock }] of all.entries()) {
      if (mood === "held" || n === RUNTS.count) continue;
      const isFloating = mood === "float";
      o.position.copy(pos);
      o.position.y += isFloating ? 0.4 + 0.12 * Math.sin(time * 2.3 + i) : 0.4;
      o.rotation.set(
        0.08 * Math.sin(time * 1.9 + i),
        i * 1.9 + (isFloating ? 0 : clock * 9),
        Math.PI / 2,
        "YXZ",
      );
      o.scale.set(0.25, 1.7, 0.25);
      o.updateMatrix();
      this.logs.setMatrixAt(n, o.matrix);
      this.lights.setMatrixAt(n++, o.matrix);
    }
    for (const mesh of [this.logs, this.lights]) {
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
