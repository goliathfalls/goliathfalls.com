import { Group, type Object3D, Quaternion, type Scene, Vector3 } from "three";
import type { Box } from "../sim/boxes";
import type { Giant, Plate } from "../sim/giant";
import { armour } from "./look/armour";
import { bell } from "./look/bell";
import { chalk } from "./look/chalk";
import { cliffs, coastline } from "./look/coast";
import { falls } from "./look/falls";
import { bronze } from "./look/foundry";
import { wrist } from "./look/limbs";
import { quarry, railway } from "./look/quarry";
import { paint } from "./look/sculpt";
import { reflect } from "./look/tide";
import { FLAT, Warning, Wear, WipePath } from "./look/wear";
import type { Weight } from "./look/weight";
import { glow } from "./shapes";

const w = new Vector3();
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const tilt = new Quaternion();

/** How the giant looks. The rules own its shape and movement: every mesh follows a box. */
export class GiantLook {
  private readonly parts: [Box, Object3D][] = [];
  private readonly armour: PlateLook;
  private readonly streams: ReturnType<typeof falls>[] = [];
  private readonly head: ReturnType<typeof bell>;
  private readonly wrists: (() => void)[] = [];
  private readonly town: ReturnType<typeof quarry>;
  private readonly wear?: Wear;
  private readonly warning?: Warning;
  private readonly path?: WipePath;

  constructor(
    scene: Scene,
    private readonly g: Giant,
    /** Called when a torn plate hits the ground. */
    onLand: (at: Vector3, size: number) => void,
    /** False for a giant that only comes to help in another hunt. */
    isFought = false,
  ) {
    const stone = paint();
    const hand = chalk("hand"),
      arm = chalk("arm"),
      track = chalk("track"),
      rock = chalk("stone");
    this.town = quarry(g);
    this.head = bell(stone, glow(), g.head.half);
    if (isFought) {
      this.wear = new Wear();
      this.warning = new Warning(scene);
      this.path = new WipePath(scene);
    }
    this.armour = new PlateLook(scene, onLand, this.wear);
    const slopes = cliffs(g, stone);
    const foot = rock.clone();
    foot.flatShading = false;
    for (const part of g.parts) {
      const body = new Group();
      if (part === g.head) body.add(this.head.group);
      else if (!slopes.parts.has(part)) {
        const mesh = coastline(part, g, stone);
        if (g.hand.includes(part)) {
          mesh.material = hand;
          mesh.layers.enable(1);
        } else if (g.fore.includes(part) || g.upper.includes(part)) mesh.material = arm;
        else mesh.material = g.foot.includes(part) ? foot : rock;
        body.add(mesh);
        const fore = g.fore.indexOf(part);
        if (fore >= 0) this.wrists.push(wrist(mesh, part, g.hand[fore]));
      }
      if (part === g.torso) body.add(this.town.group, slopes.group);
      if (part === g.ridge || part === g.back) body.add(railway(part, track));
      const flank = g.flanks.indexOf(part);
      if (flank >= 0) {
        const stream = falls(flank ? 1 : -1, part.half);
        this.streams.push(stream);
        body.add(stream.mesh);
      }
      this.armour.mount(
        body,
        g.plates.filter((p) => p.part === part),
        g.shin.includes(part),
      );
      if (g.foot.includes(part) || part === g.head) reflect(body);
      scene.add(body);
      this.parts.push([part, body]);
    }
  }

  rip(plate: Plate, toward?: Vector3) {
    this.armour.rip(plate, toward);
  }
  jolt(plate: Plate, amount: number) {
    this.wear?.jolt(plate, amount);
  }
  rock(plate: Plate, at: Vector3, from: Vector3, weight: Weight) {
    this.wear?.rock(plate, at, from, weight);
  }

  /** In the title the giant only stands there. */
  draw(dt: number, time: number, isStill = false) {
    const g = this.g;
    if (!isStill) this.move(dt, time);
    this.town.draw(time);
    for (const stream of this.streams) stream.material.uniforms.time.value = time;
    this.head.flame.visible = g.mood !== "dead";
    this.head.lamp.material.opacity =
      g.mood === "dead"
        ? 0
        : g.mood === "asleep"
          ? 0.4
          : (g.mood === "blind" ? 0.12 : 0.78) + 0.09 * Math.sin(time * 3);
  }

  private move(dt: number, time: number) {
    const g = this.g;
    for (const [part, mesh] of this.parts) {
      mesh.position.copy(part.pos);
      mesh.quaternion.copy(part.quat);
    }
    for (const flex of this.wrists) flex();
    this.armour.draw(dt, time);
    this.warning?.draw(g, time);
    this.path?.draw(g, time);
  }
}

/** The plate on the back of a hand: a breastplate that lies flat. */
function gauntlet(p: Plate, metal: ReturnType<typeof bronze>) {
  const { x, y, z } = p.box.half;
  const box = { half: new Vector3(x, z, y) };
  const flat = armour({ ...p, kind: "chest", box } as Plate, metal);
  const group = new Group();
  flat.group.rotation.x = flat.wound.rotation.x = -Math.PI / 2;
  // Pressed flat, so that whoever stands on it is not sunk into its fittings.
  group.scale.y = FLAT;
  group.add(flat.group);
  return { ...flat, group };
}

/** Shared tearing, wound and falling motion for armour mounted on moving stone. */
export class PlateLook {
  private readonly plates = new Map<Plate, ReturnType<typeof armour>>();
  private readonly loose: { mesh: Object3D; vel: Vector3; spin: Vector3; life: number }[] = [];
  private readonly metal = bronze();
  constructor(
    private readonly scene: Scene,
    private readonly onLand: (at: Vector3, size: number) => void,
    private readonly wear?: Wear,
  ) {}
  mount(body: Object3D, plates: Plate[], reflection: boolean) {
    for (const p of plates) {
      const piece = p.kind === "hand" ? gauntlet(p, this.metal) : armour(p, this.metal);
      piece.wound.position.copy(p.local);
      piece.wound.visible = false;
      body.add(piece.wound);
      if (reflection) reflect(piece.group);
      this.scene.add(piece.group);
      this.plates.set(p, piece);
      this.wear?.add(p, piece.group, body);
    }
  }

  /** `toward` is the way it was pulled off, when someone did. */
  rip(plate: Plate, toward?: Vector3) {
    const piece = this.plates.get(plate);
    if (!piece) return;
    this.wear?.drop(plate);
    const mesh = piece.group;
    mesh.position.copy(plate.box.pos);
    mesh.quaternion.copy(plate.box.quat);
    piece.cracks.visible = true;
    piece.cracks.geometry.setDrawRange(0, Infinity);
    piece.wound.visible = true;
    this.plates.delete(plate);
    this.loose.push({
      mesh,
      vel: toward
        ? // Off to the side of whoever pulled it, so that it does not sweep through them.
          toward.clone().setY(0).normalize().applyAxisAngle(Y, 1.3).multiplyScalar(20).setY(4)
        : plate.kind === "coil" || plate.kind === "collar"
          ? new Vector3(plate.side ? -20 : 20, 12, 4)
          : new Vector3((Math.random() - 0.5) * 9, 7, 15),
      spin: new Vector3(1.1, 0.4, 0.7),
      life: 9,
    });
  }

  draw(dt: number, time: number) {
    for (const [plate, { group, cracks, wound }] of this.plates) {
      const loose = Math.min(1, plate.tear / plate.toughness);
      if (this.wear) {
        wound.visible = loose > 0.02;
        this.wear.draw(plate, group, cracks, dt, time);
        continue;
      }
      const h = plate.box.half;
      group.position.copy(plate.box.pos);
      group.quaternion.copy(plate.box.quat);
      wound.visible = loose > 0.02;
      cracks.visible = loose > 0.04;
      const indices = cracks.geometry.index!.count;
      cracks.geometry.setDrawRange(0, 6 * Math.floor((indices * loose) / 6));
      const peel = loose * loose * (1 + 0.09 * Math.sin(time * 10));
      if (plate.kind === "leg" || plate.kind === "coil" || plate.kind === "collar") {
        group.scale.set(1 + 0.094 * peel, 1, 1 + 0.094 * peel);
        group.quaternion.multiply(tilt.setFromAxisAngle(X, peel * 0.036));
      } else {
        const axis = plate.kind === "chest" ? X : Z;
        const side = plate.kind === "chest" ? 1 : plate.side ? -1 : 1;
        group.position.add(w.set(0, -h.y, 0).applyQuaternion(plate.box.quat));
        group.quaternion.multiply(tilt.setFromAxisAngle(axis, side * peel * 0.074));
        group.position.add(w.set(0, h.y, 0).applyQuaternion(group.quaternion));
      }
    }
    for (let i = this.loose.length - 1; i >= 0; i--) {
      const l = this.loose[i];
      l.life -= dt;
      l.vel.y -= 26 * dt;
      l.mesh.position.addScaledVector(l.vel, dt);
      if (l.mesh.position.y < 1.5 && l.vel.y < 0) {
        if (l.vel.y < -12) this.onLand(l.mesh.position.clone().setY(0), 18);
        l.mesh.position.y = 1.5;
        l.vel.set(0, 0, 0);
        l.spin.set(0, 0, 0);
      }
      l.mesh.rotation.x += l.spin.x * dt;
      l.mesh.rotation.z += l.spin.z * dt;
      if (l.life <= 0) {
        this.scene.remove(l.mesh);
        this.loose.splice(i, 1);
      }
    }
  }
}
