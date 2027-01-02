import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Group,
  InstancedMesh,
  type Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Points,
  PointsMaterial,
  Quaternion,
  type Scene,
  Vector3,
} from "three";
import { faceNormal, joint } from "../sim/boxes";
import type { Fighter } from "../sim/fighter";
import { Giant } from "../sim/giant";
import { T } from "../sim/tuning";
import { CUTTERS, type Move } from "../sim/weapons";
import type { Flow, World } from "../sim/world";
import { Cable } from "./cable";
import { halo } from "./look/coast";
import { dyeCloth } from "./look/dye";
import { Belt, clearOf, heldModel, sheath, sideOf } from "./look/held";
import { Loads } from "./look/loads";
import {
  coat,
  extremity,
  ghost,
  head,
  lantern,
  lanternShapes,
  limb,
  noOutline,
  oilskin,
  tail,
} from "./look/outfit";
import { geometryOf, Sculpt, solid } from "./look/sculpt";
import { Arc, FAINT, Slash } from "./look/slash";
import { along, CHAIN, STROKES, strokeOf, takesPart } from "./look/strokes";
import { reflect } from "./look/tide";
import {
  CARRY,
  DIVE,
  GLANCE,
  held as heldAge,
  isHeavy,
  kickback,
  smooth,
  WIND,
  WOUND,
  weightOf,
} from "./look/weight";
import { glow, UP } from "./shapes";

const o = new Object3D();
const toward = new Vector3(),
  right = new Vector3();
const at = new Vector3(),
  normal = new Vector3(),
  start = new Vector3(),
  end = new Vector3(),
  bend = new Vector3(),
  middle = new Vector3(),
  delta = new Vector3(),
  across = new Vector3(),
  flat = new Vector3();
const basis = new Matrix4();
/** The least angle between the spine and a cable that holds the hips. */
const CLEAR = 0.85;
type Company = Pick<World, "fighters"> & { giant?: Pick<World["giant"], "isDirect"> };

function soldier() {
  const s = new Sculpt();
  s.loft(
    "#253a52",
    [
      [0.37, 0.37, 0.31, 0, -0.12],
      [0.93, 0.203, 0.151],
      [1.37, 0.29, 0.19],
      [1.5, 0.15, 0.13],
      [1.54, 0, 0],
    ],
    8,
  );
  s.oval("#201f24", [0, 1.66, 0.038], 0.156, 0.195, 0.161, 6);
  s.oval("#314159", [0, 1.46, -0.08], 0.235, 0.117, 0.19, 6);
  for (const side of [-1, 1]) {
    s.sweep(
      "#292732",
      [
        [side * 0.13, 0.68, 0, 0.115],
        [side * 0.14, 0.38, side * 0.13, 0.093],
        [side * 0.15, 0.075, side * 0.19 - 0.08, 0.075],
        [side * 0.15, 0.053, side * 0.19 + 0.08, 0.06],
      ],
      5,
    );
    s.sweep(
      "#293951",
      [
        [side * 0.2, 1.39, 0, 0.109],
        [side * 0.337, 1.085, -0.025, 0.092],
        [side * 0.411, side > 0 ? 1.32 : 0.91, 0.21, 0.067],
      ],
      5,
    );
  }
  s.sweep(
    "#453225",
    [
      [0.409, 0.34, 0.15, 0.029],
      [0.411, 2.77, 0.3, 0.026],
    ],
    5,
  );
  s.loft(
    "#ffcd69",
    [
      [2.55, 0.088, 0.088, 0.411, 0.29],
      [2.75, 0.096, 0.096, 0.411, 0.3],
      [2.82, 0, 0, 0.411, 0.3],
    ],
    5,
  );
  return s.cast();
}

/** Each piece is made apart, left and right too: dyeing the coat changes the colours of a piece. */
const reachShapes = (leg: boolean) => ({
  upper: limb(leg, false),
  lower: limb(leg, true),
  tip: extremity(leg),
});
export function hunterShapes() {
  return {
    soldier: soldier(),
    coat: coat(),
    head: head(),
    lantern: lanternShapes(),
    sides: [-1, 1].map((side) => ({
      side,
      arm: reachShapes(false),
      leg: reachShapes(true),
      skirt: tail(side),
    })),
  };
}

/** One rigid mesh between each pair of animated joints. */
function reach(
  parent: Group,
  material: Material,
  leg: boolean,
  shapes: ReturnType<typeof reachShapes>,
) {
  const upper = solid(shapes.upper, material),
    lower = solid(shapes.lower, material),
    tip = solid(shapes.tip, material);
  parent.add(upper, lower, tip);
  function segment(m: Object3D, a: Vector3, b: Vector3) {
    m.position.copy(a);
    m.scale.y = delta.subVectors(b, a).length();
    m.quaternion.setFromUnitVectors(UP, delta.normalize());
  }
  return (a: Vector3, b: Vector3, pole: Vector3, pitch: number) => {
    joint(a, b, leg ? 0.44 : 0.326, leg ? 0.439 : 0.305, pole, middle);
    segment(upper, a, middle);
    segment(lower, middle, b);
    tip.position.copy(b);
    tip.rotation.x = pitch;
  };
}

/** The player's hunter and the company around them. */
export class HunterLook {
  private readonly coats: InstancedMesh;
  private readonly lanterns: Points;
  private readonly hero = new Group();
  private readonly torso = new Group();
  private readonly material = oilskin();
  private readonly belt = new Belt(this.material);
  /** One piece of the weapon for each hand that holds one. `at` and `to` are where the pose wants it. */
  private readonly tools: {
    side: number;
    group: Group;
    at: Vector3;
    to: Vector3;
    slash: Slash;
    arc: Arc;
    shine: number;
  }[];
  private readonly model: Omit<ReturnType<typeof heldModel>, "mesh">;
  /** Where plates are still torn with the cable, the weapon stays sheathed at the belt. */
  private readonly isSheathed: boolean;
  /** How the body tilts from the hips on the cable. */
  private tilt = 0;
  /** How much the cable pulls the body by the hips, 0 to 1, and the way it pulls in the body's frame. */
  private haul = 0;
  private readonly pull = new Vector3(0, 0, 1);
  private readonly pulled = new Vector3(0, 0, 1);
  private readonly rope = new Vector3();
  private readonly seat = new Vector3();
  private readonly inverse = new Quaternion();
  /** The blow you see, and where in it. */
  private blow = {
    stroke: CHAIN[0],
    age: 9,
    lands: 0.07,
    time: 0.24,
    id: 0,
    count: 0,
    isHeld: false,
    /** Seconds on the way to what it will strike. */
    carried: 0,
    move: "quick" as Move,
    /** How the arm and the body take the impact. Known once it has landed. */
    weight: GLANCE,
    hasHit: false,
    /** Something brighter shows, so the rest of its trail stays faint. */
    isDim: false,
    /** Seconds since the arm met the armour. */
    since: 0,
  };
  private hips = 0;
  /** How far a dive has turned the body head first. */
  private plunge = 0;
  /** How far shoulders and hips are wound up for a heavy blow, in seconds. */
  private winding = 0;
  private lastStrike = 0;
  private wound = 0;
  private yaw = 0;
  /** Follows the hunter without turning with a spin, so that arcs stay where they were cut. */
  private readonly arcs = new Group();
  private readonly flare = halo(glow(), 1, "#ffb347");
  private readonly hair;
  private readonly lamp;
  private readonly sides;
  private stride = 0;
  /** How hard your foot comes down in this picture as you walk: 1 at a run, 0 for no foot. */
  footfall = 0;
  private swing = 0;
  private pace = 0;
  private readonly cable: Cable;
  private readonly loads: Loads;
  private readonly outline: ReturnType<typeof ghost>;
  private readonly reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
  private vault = 0;
  private kick = 0;
  private roll = 1;
  private slide = 0;
  private skim = 0;
  private wasSwinging = false;

  private airborne = false;
  constructor(
    scene: Scene,
    world: Company,
    private readonly splash?: (at: Vector3, speed: number) => void,
    shapes = hunterShapes(),
  ) {
    this.hair = solid(shapes.head, this.material);
    this.lamp = lantern(shapes.lantern, this.material, glow());
    this.sides = shapes.sides.map(({ side, arm, leg, skirt }) => ({
      side,
      arm: reach(this.hero, this.material, false, arm),
      leg: reach(this.hero, this.material, true, leg),
      skirt: solid(skirt, this.material),
      foot: new Vector3(side * 0.15, -0.8, 0),
      hand: new Vector3(side * 0.35, 0.1, 0.2),
    }));
    this.cable = new Cable(scene, !world.giant);
    this.loads = new Loads(scene);
    const count = world.fighters.length;
    this.coats = new InstancedMesh(
      geometryOf(shapes.soldier),
      // Someone who runs past in front is no stone to see the player through.
      noOutline(new MeshStandardMaterial({ vertexColors: true, flatShading: true })),
      count,
    );
    this.coats.frustumCulled = false;
    this.coats.renderOrder = 4;
    // The company is reflected in the tide, which has no shadow receiver.
    const lights = new BufferGeometry();
    lights.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3));
    this.lanterns = new Points(
      lights,
      new PointsMaterial({
        map: glow(),
        color: "#ffb54d",
        size: 0.68,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        fog: false,
      }),
    );
    (this.lanterns.material as PointsMaterial).color.multiplyScalar(2.75);
    this.lanterns.frustumCulled = false;
    this.hair.position.y = 0.6;
    this.torso.add(solid(shapes.coat, this.material), this.hair, this.lamp);
    // On the hips, so that leaning the chest does not swing the cable around.
    this.hero.add(this.belt.group);
    const owner = world.fighters.find((f) => f.driver === "person") ?? world.fighters[0];
    const cutter = owner?.cutter ?? CUTTERS.knives;
    this.isSheathed = !!world.giant && !world.giant.isDirect;
    const models = cutter.hands.map(() => heldModel(cutter.id, this.material));
    this.model = models[0];
    this.tools = cutter.hands.map((hand, i) => {
      const side = sideOf(hand);
      const group = new Group();
      group.add(models[i].mesh);
      this.hero.add(group);
      if (this.isSheathed) {
        group.add(sheath(this.material, models[i].mesh));
        // Hung from the belt below winch and lantern, trailing back along the hip.
        group.position.set(side * 0.3, 0.02, 0.3);
        delta.set(side * 0.12, -0.5, -0.86).normalize();
        across.set(-1, 0, 0);
        across.addScaledVector(delta, -across.dot(delta)).normalize();
        flat.crossVectors(across, delta);
        basis.makeBasis(across, delta, flat);
        group.quaternion.setFromRotationMatrix(basis);
      }
      return {
        side,
        group,
        at: new Vector3(side * 0.4, 0.1, 0.2),
        to: new Vector3(side * 0.3, -0.4, -0.9),
        slash: new Slash(scene),
        arc: new Arc(this.arcs),
        shine: 0,
      };
    });
    this.flare.visible = false;
    this.hero.add(this.flare);
    for (const { skirt } of this.sides) this.hero.add(skirt);
    this.hero.add(this.torso);
    reflect(this.coats);
    reflect(this.lanterns);
    reflect(this.hero);
    const cloth: Mesh[] = [];
    this.hero.traverse((m) => {
      if (m instanceof Mesh && m.material === this.material) cloth.push(m);
    });
    // After all the stone, so that stone in front has already won its pixels.
    for (const m of cloth) m.renderOrder = 4;
    this.outline = ghost(cloth);
    scene.add(this.coats, this.lanterns, this.hero, this.outline.mesh, this.arcs);
  }

  /** Colours the cloth of the player's own coat. */
  dye(color: string) {
    dyeCloth(this.hero, color);
  }

  /** The point of the weapon in the leading hand. */
  tip(out: Vector3) {
    return this.tools[0].group.localToWorld(out.copy(this.model.tip));
  }

  /** The one place the cable leaves the hunter, in the world. */
  private leaves(out: Vector3) {
    return this.belt.ring.getWorldPosition(out);
  }
  /** What the cable of the player's hunter is doing. */
  get line() {
    return this.cable.line;
  }

  lampPosition(out: Vector3) {
    this.lamp.localToWorld(out.set(0, -0.208, 0));
  }

  strike() {
    this.swing = 1;
  }
  arrive() {
    Object.assign(this.blow, {
      stroke: STROKES.arrive,
      move: "arrive",
      age: 0,
      // The rules cut on arrival, so the arm is in the armour two pictures later.
      lands: 0.035,
      time: 0.35,
      isHeld: false,
    });
    this.forget();
    this.layArcs();
  }
  /** Something brighter shows: what the weapon left in the air steps back. */
  dim() {
    this.blow.isDim = true;
    for (const { slash, arc } of this.tools) {
      slash.dim();
      arc.dim();
    }
  }
  /** The blow landed: the arm stays in the cut for a moment, and then the body springs back. */
  hit(move: Move, isDull: boolean) {
    if (this.reduced?.matches) return;
    const { blow } = this;
    blow.weight = weightOf(move, isDull);
    blow.hasHit = true;
    blow.since = move === "arrive" ? -blow.lands : 0;
    // In flight the edge is out already, and meets the armour at any moment.
    if (move === "pass") blow.lands = blow.age;
    // The trail of the fall makes way for the cut at its end.
    if (move === "dive") for (const { slash } of this.tools) slash.dim();
  }
  private forget() {
    this.blow.weight = GLANCE;
    this.blow.hasHit = this.blow.isDim = false;
  }
  /** Follows the move the rules run. Where there are no moves they only count seconds. */
  private follow(me: Fighter, dt: number, isDirect: boolean) {
    const { blow } = this;
    const { chain } = me.cutter;
    if (isDirect) {
      const { act, isOut } = me.moves;
      if (act) {
        if (act.id !== blow.id) {
          blow.id = act.id;
          this.forget();
          blow.move = act.move;
          blow.stroke = strokeOf(act.move, act.index, chain.length);
          for (const t of this.tools) t.slash.tint(blow.stroke.tint);
          this.layArcs();
        }
        blow.isHeld = act.isCarried;
        // A dive cuts in the step it arrives.
        blow.lands = Math.max(1 / 60, act.lands);
        blow.time = act.time;
        blow.age = act.isCarried ? 0 : act.age;
        if (act.isCarried) blow.carried = act.age;
        return;
      }
      blow.isHeld = false;
      if (isOut) {
        if (blow.move !== "pass" || blow.age > blow.time) {
          blow.move = "pass";
          blow.stroke = STROKES.pass;
          this.forget();
          blow.age = 0;
          blow.lands = 0.12;
          blow.time = 0.5;
          for (const t of this.tools) t.slash.tint(blow.stroke.tint);
        }
        blow.age = Math.min(blow.age + dt, 0.3);
        return;
      }
      blow.age += dt;
      return;
    }
    blow.age += dt;
    const isNew = me.strike > this.lastStrike + 0.01;
    this.lastStrike = me.strike;
    if (!isNew) return;
    const isHeavy = me.strike > 0.45;
    blow.time = me.strike + dt;
    blow.lands = 0.04;
    blow.count++;
    blow.stroke = isHeavy ? STROKES.heavy : CHAIN[blow.count % 2];
    blow.move = isHeavy ? "heavy" : "quick";
    blow.age = dt;
  }

  flow(part: Flow, speed: number) {
    if (part === "vault") this.vault = 1;
    if (part === "leap") this.kick = 1;
    if (part === "leap" || (part === "release" && speed >= 38)) this.roll = 0;
  }

  draw(world: Company, me: Fighter, look: Vector3, camera: Vector3, dt: number, time: number) {
    this.footfall = 0;
    const lights = this.lanterns.geometry.getAttribute("position") as BufferAttribute;
    let count = 0;
    for (const f of world.fighters) {
      if (f === me || f.pos.distanceToSquared(camera) < 16 || (f.state === "down" && f.downFor > 3))
        continue;
      const run = Math.min(1, Math.hypot(f.vel.x, f.vel.z) / 9);
      const step = Math.sin(time * 9 + f.id) * run;
      const down = f.state === "down";
      o.position.copy(f.pos);
      o.position.y += down ? 0.2 : Math.abs(step) * 0.106;
      o.rotation.set(down ? 1.52 : run * 0.13, f.facing, step * 0.061, "YXZ");
      o.updateMatrix();
      this.coats.setMatrixAt(count, o.matrix);
      at.set(0.411, 2.71, 0.3).applyMatrix4(o.matrix);
      lights.setXYZ(count++, at.x, down ? -100 : at.y, at.z);
    }
    this.loads.draw(world.fighters);
    this.coats.count = count;
    this.coats.instanceMatrix.needsUpdate = true;
    this.lanterns.geometry.setDrawRange(0, count);
    lights.needsUpdate = true;
    const onBell =
      "giant" in world && world.giant instanceof Giant && me.on?.box === world.giant.head;
    const reduced = this.reduced?.matches ?? false;
    // The buds inside have no flow events.
    if (!("giant" in world) && this.wasSwinging && me.state === "air")
      this.flow("release", me.vel.length());
    this.wasSwinging = me.state === "swing";
    const isDirect = "giant" in world && world.giant instanceof Giant && world.giant.isDirect;
    this.cable.follow(me, dt);
    // The wide view of the fall belongs to the giant.
    if ("outcome" in world && world.outcome === "won") this.cable.line.stow();
    this.drawHero(me, look, dt, time, onBell, reduced, isDirect);
    const fast = (me.vel.length() - T.swing.flow) / (T.swing.fast - T.swing.flow);
    const edge: { value: number } = this.material.userData.rush;
    const bright = me.state === "ground" ? 0 : Math.max(0, Math.min(1, fast));
    edge.value += (bright - edge.value) * (1 - Math.exp(-6 * dt));
    const held: { value: number } = this.material.userData.held;
    held.value += ((me.onGiant ? 1 : 0) - held.value) * (1 - Math.exp(-6 * dt));
    this.hero.updateMatrixWorld();
    this.outline.follow(this.hero.visible);
    // The ring stays on the side of the cable until the last of it is back.
    this.belt.follow(this.cable.isOut ? this.cable.anchor : null, dt);
    this.cable.draw(me, this.leaves(at), dt, time, reduced);
    this.belt.wind(Math.max(-45, Math.min(45, this.cable.line.reel)), dt);
    const wide = isDirect ? (this.blow.isHeld ? 1.3 : this.blow.stroke.wide * 0.8) : 1;
    const travels = !isDirect || this.travels;
    this.arcs.position.copy(this.hero.position);
    this.arcs.rotation.y = this.yaw;
    for (const { group, slash, arc, shine } of this.tools) {
      if (this.isSheathed) break;
      group.localToWorld(end.copy(this.model.root));
      group.localToWorld(at.copy(this.model.tip));
      at.sub(end).multiplyScalar(wide).add(end);
      slash.draw(at, end, travels ? shine * this.edge : 0, dt);
      arc.draw(this.blow.age > this.blow.time ? 1 : this.through(this.armAge), dt);
    }
    this.lamp.getWorldPosition(at);
    this.cable.trail(at, reduced ? 0 : edge.value, dt);
  }

  /** How bright the trail of the edge is. A dive shows it once the body has turned. */
  private get edge() {
    const { isDim, isHeld, move, carried } = this.blow;
    if (isHeld && move === "dive") return smooth(carried / DIVE.tuck) ** 2;
    return isDim ? FAINT : 1;
  }
  /** Moves that travel leave a trail behind them. The others cut an arc on the spot. */
  private get travels() {
    const { move, isHeld } = this.blow;
    return isHeld || move === "pass" || move === "rise" || move === "wrench";
  }
  private layArcs() {
    const { stroke, move } = this.blow;
    const length = this.model.tip.y;
    for (const [i, { side, arc }] of this.tools.entries()) {
      if (
        move === "rise" ||
        move === "wrench" ||
        move === "pass" ||
        !takesPart(stroke, i, this.tools.length)
      ) {
        arc.clear();
        continue;
      }
      arc.lay((t, tip, root) => {
        along(stroke, side, t, start, toward);
        // Flattened toward the viewer's side, so the armour in front does not swallow it.
        toward.z = toward.z * 0.4 - 0.1;
        toward.normalize();
        // Widest in the middle, pointed at both ends.
        const swell = Math.sin(Math.PI * (0.08 + 0.84 * t));
        tip.copy(start).addScaledVector(toward, length * stroke.wide);
        root.copy(tip).addScaledVector(toward, -length * stroke.wide * 0.55 * swell);
      }, stroke.tint);
    }
  }

  /** How far through the cut the blow is: 0 wound up, 1 cut through. */
  private through(age: number) {
    const { blow } = this;
    if (blow.isHeld) return blow.move === "pass" ? 1 : 0;
    if (blow.move === "rise" || blow.move === "pass" || blow.move === "wrench")
      return Math.min(1, age / (blow.time * 0.7));
    const span = blow.move === "quick" ? 0.13 : 0.15;
    return Math.min(1, Math.max(0, (age - blow.lands + span * 0.5) / span));
  }
  /** The age the striking arm shows. It stands still in the cut while the blow goes on. */
  private get armAge() {
    const { age, lands, weight } = this.blow;
    return heldAge(age, lands, weight.hold);
  }
  /** The arm is in the cut and stands still. */
  private get isStuck() {
    const { since, weight, hasHit } = this.blow;
    return hasHit && since < weight.hold;
  }
  /** How far the body is thrown back after the hold, 0 to 1. */
  private get thrown() {
    const { since, weight, hasHit } = this.blow;
    return hasHit ? kickback((since - weight.hold) / weight.recoil) : 0;
  }
  /** How much of the pose the blow owns. */
  private get owned() {
    const { blow } = this;
    if (blow.isHeld) return 1;
    if (blow.age >= blow.time) return 0;
    const into =
      blow.move === "heavy" || blow.move === "dive" ? 1 : Math.min(1, blow.age / 0.04 + 0.3);
    const over = Math.max(0, (blow.age - blow.time * 0.72) / (blow.time * 0.28));
    return into * (1 - over * over);
  }

  /** Where the hands and the weapon go. Seen from the hunter: +z is ahead. */
  private pose(
    p: {
      /** Which way the cable leaves the belt, in the hunter's frame. Zero without one. */
      rope: Vector3;
      flying: boolean;
      hanging: boolean;
      wall: boolean;
      down: boolean;
      tuck: number;
      /** How far the body is curled up at the start of a dive. */
      curl: number;
      run: number;
      wave: number;
    },
    dt: number,
    time: number,
  ) {
    const { blow } = this;
    const { stroke } = blow;
    const owned = this.owned;
    const age = this.armAge;
    const cut = this.through(age);
    const isLong = blow.move === "rise" || blow.move === "pass" || blow.move === "wrench";
    const isCutting = blow.isHeld
      ? true
      : owned > 0 && (isLong ? cut < 1 : age > blow.lands - 0.08 && age < blow.lands + 0.16);
    for (const [i, tool] of this.tools.entries()) {
      const { side, at: hand, to } = tool;
      let quick = 18;
      if (p.down) {
        normal.set(side * 0.46, -0.11, 0.78);
        bend.set(side * 0.3, 0, 1);
      } else if (p.flying || p.hanging) {
        normal.set(side * 0.62, 0.3 - 0.3 * p.tuck, -0.08 + 0.3 * p.tuck);
        bend.set(side * 0.6, -0.2, -0.8);
      } else if (p.wall) {
        // Held out to the sides, ready, where they show from behind.
        normal.set(side * 0.5, 0.3 + (i ? 0.25 : 0), 0.3);
        bend.set(side * 0.75, i ? 0.6 : 0.15, 0.3);
      } else {
        normal.set(side * 0.42, 0.06 + 0.06 * p.run, 0.1 + 0.3 * p.wave * -side * p.run);
        bend.set(side * 0.4, -0.3 + 0.1 * p.run, -0.85);
      }
      // With the cable out, hold the weapon on the far side of it.
      const isRoped = !p.down && p.rope.lengthSq() > 0;
      if (isRoped) {
        const isThatSide = p.rope.x * side > 0.15;
        const away = p.rope.z > 0 ? -1 : 1;
        if (p.flying || p.hanging) {
          normal.set(side * (isThatSide ? 0.4 : 0.6), isThatSide ? 0.1 : 0.35, away * 0.3);
          bend.set(side * (isThatSide ? 0.1 : 0.5), -0.7, away * 0.7);
        } else {
          normal.y = Math.max(normal.y, 0.4);
          normal.z = away * 0.15;
          bend.set(side * 0.7, 0.6, away * 0.3);
        }
      }
      if (this.haul > 0.01 && !p.down) {
        // Arms swept back by the pull.
        const q = this.torso.quaternion;
        start.set(side * 0.24, 0.48, 0).applyQuaternion(q);
        toward.set(side * 0.7, -0.2 - this.pull.y, -this.pull.z).normalize();
        start.addScaledVector(toward, 0.6);
        normal.lerp(start, this.haul);
        bend.lerp(toward.set(side * 0.45, -0.1 - this.pull.y, -this.pull.z), this.haul);
      }
      const mine = takesPart(stroke, i, this.tools.length);
      tool.shine = mine && isCutting ? 1 : 0;
      if (this.wound > 0.02 && !p.down) {
        const { from } = STROKES.heavy;
        const shake = this.wound >= 1 ? Math.sin(time * 70) * 0.015 : 0;
        const k = Math.min(1, Math.max(0.35 + this.wound, smooth(this.winding / WIND)));
        normal.lerp(start.set(side * from.hand[0], from.hand[1] + shake, from.hand[2]), k);
        bend.lerp(toward.set(side * from.to[0], from.to[1], from.to[2]).normalize(), k);
        quick = 30;
      } else if (owned > 0 && mine) {
        // The second hand trails a little, so the two do not move as one block.
        const c = i && stroke.by === "all" ? Math.max(0, cut * 1.15 - 0.15) : cut;
        along(stroke, side, c, start, toward);
        // On the way in the pull shows first. The blow takes over as it lands.
        const share =
          (1 - 0.7 * p.curl) * owned * (blow.isHeld ? 1 - 0.6 * this.haul : 1 - 0.3 * this.haul);
        // Off the armour again.
        start.z -= (isHeavy(blow.move) ? 0.3 : 0.16) * this.thrown;
        normal.lerp(start, share);
        bend.normalize().lerp(toward, share);
        quick = this.isStuck ? 160 : 70;
      }
      const k = 1 - Math.exp(-quick * dt);
      hand.lerp(normal, k);
      to.lerp(bend, k);
      if (to.lengthSq() < 0.01) to.set(0, 0, 1);
      if (isRoped) clearOf(this.seat, p.rope, hand, to, this.model.tip.y);
      // The flat of the weapon faces back, so that its shape reads from behind.
      delta.copy(to).normalize();
      across.set(side, -0.6, 0.25);
      if (Math.abs(across.normalize().dot(delta)) > 0.95) across.set(1, 0, 0);
      across.addScaledVector(delta, -across.dot(delta)).normalize();
      basis.makeBasis(flat.crossVectors(delta, across), delta, across);
      tool.group.quaternion.setFromRotationMatrix(basis);
    }
    this.flare.visible = this.wound > 0.05;
    if (this.flare.visible) {
      const lead = this.tools[0];
      this.flare.position
        .copy(lead.at)
        .addScaledVector(delta.copy(lead.to).normalize(), this.model.tip.y * 0.6);
      this.flare.scale.setScalar(
        0.4 + this.wound * 1.1 + (this.wound >= 1 ? 0.3 * Math.sin(time * 30) : 0),
      );
      this.flare.material.opacity = 0.25 + this.wound * 0.45;
    }
  }

  private drawHero(
    me: Fighter,
    look: Vector3,
    dt: number,
    time: number,
    onBell: boolean,
    reduced: boolean,
    isDirect: boolean,
  ) {
    this.follow(me, dt, isDirect);
    const { blow } = this;
    const charge = isDirect ? me.moves.charge : 0;
    this.wound = charge > 0 ? charge : blow.age < 0.05 ? 0 : Math.max(0, this.wound - dt * 8);
    this.winding = reduced || charge <= 0 ? 0 : this.winding + dt;
    const wind = smooth(this.winding / WIND);
    const owned = isDirect ? this.owned : 0;
    // A heavy blow stops the body with the arm. In a light one it goes on.
    const heavy = isHeavy(blow.move);
    const cut = this.through(heavy ? this.armAge : blow.age);
    const thrown = isDirect ? this.thrown : 0;
    // The shoulders of a light blow stay where it took them until the next one picks them up.
    const over = smooth((blow.age - blow.time) / CARRY.time);
    const bodied =
      isDirect && blow.move === "quick" && !blow.isHeld
        ? Math.min(1, blow.age / 0.04 + 0.3) * (1 - over)
        : owned;
    const { stroke } = blow;
    const h = this.hero,
      hook = me.hook;
    const hanging = me.state === "tether" && !!hook?.hanging;
    const down = me.state === "down",
      zip = me.state === "zip",
      air = me.state === "air";
    const line = this.cable.line;
    // Pulled by the hips: on a straight pull, in a carried move, and while the reel draws in fast.
    const isDrawn =
      !down &&
      line.pulls &&
      (zip || line.isCarrying || (line.state === "reeling" && me.vel.length() > 12));
    const isTowed = isDrawn || (!down && line.isCarrying);
    if (isTowed) this.pulled.copy(line.way);
    this.haul += ((isDrawn ? 1 : 0) - this.haul) * (1 - Math.exp(-(isDrawn ? 28 : 9) * dt));
    const towed = this.haul;
    const climb = me.state === "climb" && me.on;
    const wall = climb && faceNormal(climb.face, climb.box, normal).y <= 0.55;
    const dodge = me.dodge > 0 && !hook && me.state === "ground";
    const k = 1 - Math.exp(-19 * dt);
    const speed = me.vel.length();
    const cast = hook && hook.flight > 0;
    const riding = me.state === "swing" || zip || (hanging && speed > T.swing.flow);
    const flying = air || riding;
    const isHung = isDirect && !!hook && hook.flight <= 0 && (me.state === "swing" || hanging);
    const rush = Math.min(1, speed / T.swing.fast);
    const sliding = me.state === "ground" && me.isSliding && !dodge;
    this.slide += ((sliding ? 1 : 0) - this.slide) * k;
    this.kick = Math.max(0, this.kick - dt * 4);
    this.vault = climb ? Math.max(0, this.vault - dt * 3) : 0;
    const vault = Math.sin(Math.PI * this.vault);
    // Give the boot time to push away. On a low, quick release leave the arms
    // open for another throw instead of starting a roll that cannot finish.
    if (owned > 0 || isTowed) this.roll = 1;
    if (reduced || (this.roll < 0.14 && (cast || !air || (!this.kick && me.vel.y < 12))))
      this.roll = 1;
    if (!air && this.roll < 0.5) this.roll = Math.max(0, this.roll - dt * 5);
    else this.roll = Math.min(1, this.roll + dt * (!air ? 5 : cast ? 3.8 : 1.85));
    const turnOver = Math.max(0, (this.roll - 0.14) / 0.86);
    // A dive begins with the knees drawn up, and the body turns over them.
    const isDiving = blow.isHeld && blow.move === "dive" && !isTowed;
    const dived = isDiving ? Math.min(1, blow.carried / DIVE.tuck) : 1;
    const curl = Math.sin(Math.PI * dived);
    const tuck = Math.max(Math.sin(Math.PI * turnOver) ** 2, curl);
    const stride = (me.state === "ground" || climb) && !sliding ? Math.min(1, speed / 9) : 0;
    this.pace += (stride - this.pace) * k;
    const lastLift = Math.cos(this.stride);
    this.stride += dt * (5 + Math.min(speed, 14) * 0.76) * this.pace;
    this.swing = Math.max(0, this.swing - dt * (hook ? 2.45 : 3));
    const wave = Math.sin(this.stride),
      run = this.pace;
    // The impact already happened in the sim. Snap into the load, then let the
    // shoulders and weapon follow through more slowly than the hips.
    const pull = Math.min(1, (1 - this.swing) * 5) * this.swing ** 0.56;
    const planted = me.state === "tether" && !hanging;
    const load = planted ? Math.min(1, me.strain * 1.6 + me.taut * 2) : 0;
    const haul = hook && !isDirect ? pull : 0,
      hit = hook || isDirect ? 0 : pull;
    if (hook) hook.box.toWorld(hook.local, at);
    else if (line.isCarrying) at.copy(line.anchor);
    if (hook || line.isCarrying) at.sub(me.pos).y -= 1.3;
    let yaw = me.facing;
    if (wall) yaw = Math.atan2(-normal.x, -normal.z);
    // The hips face the way the cable pulls.
    else if (isTowed && Math.hypot(this.pulled.x, this.pulled.z) > 0.25)
      yaw = Math.atan2(this.pulled.x, this.pulled.z);
    else if (owned > 0 && (blow.move === "rise" || blow.move === "wrench")) yaw = me.facing;
    else if (flying && Math.hypot(me.vel.x, me.vel.z) > 2) yaw = Math.atan2(me.vel.x, me.vel.z);
    // Hanging from the hips, the body faces where you look and the cable may leave on any side.
    else if (isHung) yaw = Math.atan2(look.x, look.z);
    else if (hook) yaw = Math.atan2(at.x, at.z);
    else if (hit || owned > 0 || this.wound > 0) yaw = Math.atan2(look.x, look.z);
    const turn = yaw - this.yaw;
    const facing = this.yaw + Math.atan2(Math.sin(turn), Math.cos(turn)) * k;
    this.yaw = facing;
    const lead = this.tools[0].side * (stroke.by === "next" && this.tools.length > 1 ? -1 : 1);
    const spun =
      owned > 0 && stroke.spin && !blow.isHeld && !isTowed
        ? stroke.spin * lead * Math.PI * 2 * Math.min(1, this.armAge / (blow.time * 0.75)) ** 0.8
        : 0;
    right.set(Math.cos(facing), 0, -Math.sin(facing));
    const wallRun = wall ? Math.max(0, Math.min(1, (speed - T.fighter.climbWall) / 8)) : 0;
    this.rope.set(0, 0, 0);
    if ((hook || line.isCarrying) && !down) {
      const far = Math.max(1, at.length());
      this.rope.set(
        right.dot(at) / far,
        at.y / far,
        (at.x * Math.sin(facing) + at.z * Math.cos(facing)) / far,
      );
    }
    // Hung from the hips, the body turns about them: the hips lead toward the hook and the chest
    // tips away, just far enough that the cable leaves clear of shoulders and head.
    let tipX = 0,
      tipZ = 0;
    if (isHung) {
      const level = Math.hypot(this.rope.x, this.rope.z);
      const steep = Math.atan2(level, this.rope.y);
      const need = Math.max(0, Math.min(1.1, CLEAR - steep)) + 0.15 * rush;
      const x = level > 0.05 ? this.rope.x / level : 0;
      const z = level > 0.05 ? this.rope.z / level : 1;
      tipX = -z * need;
      tipZ = x * need;
    }
    const most = STROKES.dive.plunge ?? 0;
    if (isDiving) this.plunge = Math.max(this.plunge, most * smooth(dived));
    else this.plunge = Math.max(0, this.plunge - (most / DIVE.rise) * dt);
    if (isTowed) {
      // The whole body hangs off the hips, its front toward the cable.
      const rise = Math.asin(Math.max(-1, Math.min(1, this.pulled.y)));
      tipX = -Math.max(-0.5, Math.min(0.6, rise * 0.5));
    }
    this.tilt += (tipX - this.tilt) * (isTowed ? 1 - Math.exp(-24 * dt) : k);
    const bank = isTowed
      ? 0
      : isHung
        ? tipZ
        : riding
          ? (-right.dot(at) / Math.max(1, at.length())) * (0.62 + 0.65 * rush)
          : wallRun
            ? (-right.dot(me.vel) / speed) * wallRun * 1.12
            : -this.slide * 0.32;
    const flip = turnOver < 1 ? turnOver * turnOver * (3 - 2 * turnOver) * Math.PI * 2 : 0;
    h.rotation.set(
      flip + this.tilt + this.plunge,
      facing + spun + this.hips,
      h.rotation.z + (bank - h.rotation.z) * k,
      "YZX",
    );

    // Root at the pelvis, so a change of lean doesn't lift both boots off the beach.
    h.position.copy(me.pos);
    let height = 0.93 + run * (0.07 * wave * wave - 0.09) - hit * 0.16;
    let lean = 0.048 + 0.36 * run + 0.49 * hit;
    if (down) {
      height = 0.22;
      lean = 1.54;
    } else if (dodge) {
      height = 0.553;
      lean = 1.14;
    } else if (isHung) {
      lean = 0.12 + 0.3 * rush;
      height = 0.9;
    } else if (riding) {
      lean = zip ? -0.8 : 0.22 + 0.46 * rush - (0.4 * at.y) / Math.max(1, at.length());
      height = 0.78;
    } else if (air) {
      lean = 0.42 + rush * 0.45 + tuck * 0.56 - this.kick * 0.52;
    } else if (vault) {
      lean = 0.5 + vault * 0.85;
      height += vault * 0.27;
    } else if (me.state === "ground" && this.slide > 0.01) {
      height -= this.slide * 0.45;
      lean = 0.28 + this.slide * 0.44;
    } else if (wall) {
      // The glowing lip projects beyond the flat climb face. Keep the torso in front
      // of it as the head tips down, without moving the fighter or hook in the sim.
      const lip =
        onBell && climb.face.axis === 2 && climb.face.sign === 1
          ? Math.max(0, 1 - Math.abs(climb.local.x) / 3) *
            Math.max(0, 1 - Math.abs(climb.local.y + 2) / 7)
          : 0;
      h.position.addScaledVector(
        normal,
        (isDirect ? 0.15 : 0.43) + lip * (0.9 + Math.max(0, -normal.y)),
      );
      // Coming out of a dive, the body turns upright beside the wall and not through it.
      h.position.addScaledVector(normal, 0.45 * Math.sin(this.plunge));
      height = 0.74;
      lean = 0.19 - wallRun * 0.21;
    } else if (hanging) {
      height = 0.63;
      lean = -0.53 - haul * 0.34;
    } else if (cast) {
      lean = 0.6;
    } else if (planted) {
      height = 0.795 - haul * 0.071 - load * 0.066;
      lean = -0.22 - haul * 0.36 - load * 0.24;
    }
    let twist = hook ? 0.2 + 0.21 * load + 0.22 * haul : run * wave * 0.29 - hit * 1.08;
    let turnK = k;
    let hips = 0;
    if (this.wound > 0.02 && !down) {
      const wound = Math.max(this.wound, wind);
      lean += (STROKES.heavy.lean[0] - 0.12 * wind - lean) * wound;
      twist = lead * WOUND.shoulders * wind;
      hips = lead * WOUND.hips * wind;
      if (!flying) height -= 0.12 * wound + 0.06 * wind;
    } else if (bodied > 0 && !down) {
      const want = stroke.lean[0] + (stroke.lean[1] - stroke.lean[0]) * cut;
      // On a wall the body has less room to lean in.
      lean += ((wall ? want * 0.6 : want) - lean) * owned;
      const [back, out] = stroke.twist;
      const carried = heavy || reduced ? 0 : smooth((blow.age - blow.lands - 0.03) / CARRY.time);
      twist =
        lead * (back + (out - back) * cut + Math.sign(out - back) * CARRY.turn * carried) * bodied;
      hips = 0.35 * twist;
      if (!flying) height -= (stroke.sink ?? 0.06) * cut * owned;
      turnK = 1 - Math.exp(-(heavy && this.isStuck ? 90 : 40) * dt);
      // Thrown back off the armour, hips and all.
      lean -= (heavy ? 0.45 : 0.1) * thrown;
      const off = (heavy ? 0.22 : 0.05) * thrown;
      h.position.x -= Math.sin(facing) * off;
      h.position.z -= Math.cos(facing) * off;
    }
    if (reduced || onBell) hips = 0;
    this.hips += (hips - this.hips) * turnK;
    // Seen from the tilted body.
    this.pull.copy(this.pulled).applyQuaternion(this.inverse.copy(h.quaternion).invert());
    if (towed > 0.01 && !down && !wall) {
      // The chest falls behind the hips.
      // A quarter turn and more away from the cable.
      const back = Math.max(-1.3, Math.min(0.3, -Math.atan2(this.pull.y, this.pull.z) - 0.35));
      lean += (back - lean) * towed;
      twist *= 1 - 0.7 * towed;
      height += (1 - height) * towed;
      if (isDrawn) turnK = Math.max(turnK, 1 - Math.exp(-30 * dt));
    }
    h.position.y += height;
    const body = this.torso;
    body.rotation.x += (lean - body.rotation.x) * turnK;
    body.rotation.y += (twist - body.rotation.y) * turnK;
    body.rotation.z += ((dodge ? 0.52 : run * wave * 0.08) - body.rotation.z) * k;
    const trail = 1 - Math.exp(-11 * dt);
    this.hair.rotation.x +=
      (-body.rotation.x * 0.68 -
        0.145 +
        (flying ? 0.1 * rush * Math.sin(time * 21) : 0) -
        this.hair.rotation.x) *
      trail;
    this.hair.rotation.y += (-body.rotation.y * 0.7 - bank * 0.32 - this.hair.rotation.y) * trail;
    this.lamp.rotation.set(
      0.46 + run * 0.49 + wave * run * 0.123 - body.rotation.x,
      -0.14,
      -0.32 + 0.1 * Math.sin(time * 5),
    );
    // On the right, across from the winch.
    this.lamp.position.set(hanging ? -0.292 : -0.242, 0.081, hanging ? -0.266 : -0.213);
    // The cable as the tilted body sees it.
    if (this.rope.lengthSq() > 0) {
      this.rope.copy(at).normalize().applyQuaternion(this.inverse.copy(h.quaternion).invert());
      this.belt.seat(this.rope, this.seat);
    }
    if (!this.isSheathed)
      this.pose(
        { rope: this.rope, flying, hanging, wall: !!wall, down, tuck, curl, run, wave },
        dt,
        time,
      );

    for (const { side, leg, arm, skirt, foot, hand } of this.sides) {
      const step = wave * side;
      const lift = Math.max(0, side * Math.cos(this.stride));
      start.set(side * 0.117, 0, 0);
      end.set(
        side * (0.15 + 0.04 * run),
        0.125 - height + run * lift * 0.275,
        run * step * 0.48 + 0.048 * side,
      );
      let pitch = lift * run * 0.96;
      if (down) end.set(side * 0.17, -0.1, -0.82);
      else if (dodge) end.set(side * 0.21, -0.415, side * 0.62);
      else if (vault) {
        end.lerp(delta.set(side * 0.32, -0.23, side * 0.48), vault);
        pitch += vault * 0.7;
      } else if (sliding) {
        end.set(side * 0.29, 0.13 - height, side > 0 ? 0.67 : -0.38);
        pitch = side > 0 ? -0.5 : 0.88;
      } else if (flying || (towed > 0.5 && !climb && me.state !== "ground")) {
        const drift = 0.07 * Math.sin(time * 7);
        if (side > 0) end.set(0.31, -0.32 + drift, -0.08 + drift);
        else end.set(-0.26, -0.69, -0.48 - drift);
        if (riding && !isTowed && this.rope.lengthSq() > 0) {
          // Swinging, the legs trail away from the hook.
          delta.set(
            -this.rope.x * 0.8 + side * 0.16,
            -this.rope.y * 0.8 - 0.25,
            -this.rope.z * 0.8,
          );
          delta.setLength(side > 0 ? 0.7 : 0.84);
          delta.z += side * 0.1 + drift;
          end.lerp(delta, 0.35 + 0.65 * rush);
        }
        end.lerp(delta.set(side * 0.19, -0.22, side > 0 ? 0.24 : 0.09), tuck);
        end.lerp(
          delta.set(side * 0.28, side > 0 ? -0.2 : -0.64, side > 0 ? 0.42 : -0.54),
          this.kick,
        );
        if (towed > 0.01) {
          // Dragged after the hips.
          const a = Math.atan2(this.pull.y, this.pull.z) + (side > 0 ? 0.95 : 0.7);
          const r = side > 0 ? 0.8 : 0.87;
          delta.set(side * 0.2, -Math.sin(a) * r + drift * 0.4 * side, -Math.cos(a) * r);
          end.lerp(delta, towed);
        }
        pitch = 0.82 + tuck * 0.64;
      } else if (hanging && isHung) {
        end.set(side * 0.2, -0.62 + side * 0.1, 0.22 + side * 0.1);
        pitch = 0.5;
      } else if (hanging) {
        end.set(side * 0.267, -0.38 + side * 0.166, 0.67 + side * 0.08);
        pitch = -0.78;
      } else if (wall) {
        end.set(side * 0.225, -0.48 + step * run * 0.32, 0.33 - lift * wallRun * 0.4);
        pitch = -0.42 + lift * wallRun;
      } else if (planted || hit || owned > 0.3) {
        end.set(
          side * (0.245 + 0.065 * load),
          0.125 - height,
          side * (planted ? 0.37 + load * 0.1 : 0.45 * Math.max(hit, owned)),
        );
        pitch = 0;
      }
      foot.lerp(end, 1 - Math.exp(-(flying && !isDiving ? 15 : 36) * dt));
      leg(start, foot, bend.set(side * 0.29, 0, 1), pitch);
      if (climb && speed > T.fighter.climbTop && lastLift * side > 0 && lift === 0)
        this.cable.scrape(delta.copy(foot).applyQuaternion(h.quaternion).add(h.position), me.vel);
      if (
        me.state === "ground" &&
        (this.airborne || (run > 0.4 && lastLift * side > 0 && lift === 0))
      ) {
        if (!this.airborne) this.footfall = run;
        if (me.pos.y < 0.15)
          this.splash?.(
            delta.copy(end).applyQuaternion(h.quaternion).add(h.position),
            this.airborne ? 5.4 : 4.5 * run,
          );
      }

      start.set(side * 0.239, 0.485, 0).applyQuaternion(body.quaternion);
      const tool = this.isSheathed ? undefined : this.tools.find((t) => t.side === side);
      if (tool) end.copy(tool.at);
      else if (this.isSheathed && hook && !down && !wall) {
        // Both hands on the cable, hauling.
        this.belt.seat(this.rope, end);
        end.addScaledVector(this.rope, (side > 0 ? 0.75 : 0.5) - haul * 0.25);
        end.y += 0.12;
      } else if (this.isSheathed && hit > 0 && side < 0)
        end.set(-0.45 + hit * 0.5, 0.2 + hit * 0.4, 0.3 + hit * 0.35);
      else if (flying || hanging) end.set(side * 0.55, 0.35, 0.1);
      else if (wall) end.set(side * 0.32, 0.8, 0.35);
      else end.set(side * 0.36, -0.05 + 0.2 * owned, 0.1 + 0.3 * step * run + 0.2 * owned);
      delta.copy(end).sub(start).clampLength(0, 0.625).add(start);
      hand.copy(delta);
      tool?.group.position.copy(hand);
      arm(start, hand, bend.set(side * 0.8, -1, -0.63), 0);
      const hem = down
        ? 1.5
        : wall
          ? 0.15
          : 0.12 +
            run * (0.58 - step * 0.2) +
            load * 0.21 +
            (flying ? 0.37 + rush * (0.43 + 0.115 * Math.sin(time * 19 + side)) - 0.32 * tuck : 0) +
            this.slide * 0.79 +
            vault * 0.69 +
            (hanging ? 0.08 : 0) +
            0.07 * Math.sin(time * 6 + side);
      const streams = Math.max(0, Math.PI / 2 - 0.8 - Math.atan2(this.pull.y, this.pull.z));
      skirt.rotation.x += (hem + (streams - hem) * towed - skirt.rotation.x) * trail;
      skirt.rotation.z +=
        (side * (0.04 + run * 0.084 + 0.17 * hit + 0.19 * rush) + bank * 0.28 - skirt.rotation.z) *
        trail;
    }
    this.skim = Math.max(0, this.skim - dt);
    if (
      this.splash &&
      !this.skim &&
      (flying || sliding) &&
      me.pos.y < 1.1 &&
      speed > T.swing.flow
    ) {
      this.splash(me.pos, 5 + 3 * rush);
      this.skim = 0.045;
    }
    this.airborne = flying;
    blow.since += dt;
  }
}
