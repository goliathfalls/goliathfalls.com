import { type Object3D, Quaternion, type Scene, Vector3 } from "three";
import type { Box } from "../sim/boxes";
import { type Plate, smooth } from "../sim/giant";
import type { Keelpicker } from "../sim/keelpicker";
import { T } from "../sim/tuning";
import { beak, chitin, claw, leg, mantle } from "./look/chitin";
import { shield, winch } from "./look/moorings";
import { Sculpt } from "./look/sculpt";
import { harbour } from "./look/shipyard";
import { reflect } from "./look/tide";

type Cover = ReturnType<typeof shield>;
const forward = new Vector3(0, 0, 1),
  reach = new Vector3(),
  end = new Vector3(),
  up = new Vector3(),
  turn = new Quaternion();

export class KeelpickerLook {
  private readonly parts: [Box, Object3D][] = [];
  private readonly town = harbour();
  private readonly drum = winch();
  private readonly skin = chitin();
  private readonly face = beak(this.skin);
  private readonly plates = new Map<Plate, Cover>();
  private readonly fallen: { piece: Cover; vel: Vector3; life: number }[] = [];
  private readonly neck;
  private readonly tips: Object3D[] = [];
  private readonly red = shield(false);
  /** Wooden plates that take the place of lost ones. */
  private readonly spares: Cover[] = [];

  constructor(
    private readonly scene: Scene,
    private readonly g: Keelpicker,
    private readonly onLand: (at: Vector3, size: number) => void,
    /** False for a giant that only comes to help in another hunt. */
    isFought = false,
  ) {
    const shell = this.skin;
    this.parts.push([g.head, this.face.group], [g.torso, mantle(shell)]);
    for (const i of [0, 1]) {
      const side = i ? 1 : -1;
      const { heel: foot, blades } = claw(shell, side);
      this.tips.push(blades);
      reflect(foot);
      this.parts.push(
        [g.upper[i], leg(shell, false, side)],
        [g.fore[i], leg(shell, true, side)],
        [g.foot[i], foot],
      );
    }
    reflect(this.face.group);
    // The front of the mantle and the root of the bill separate when the head dips.
    const s = new Sculpt();
    s.sweep(
      "#30272f",
      [
        [0, 0, 0, 11],
        [0, 0, 0.4, 11.8],
        [0, 0, 0.81, 10.6],
        [0, 0, 1, 9],
      ],
      18,
    );
    this.neck = s.mesh(shell);
    for (const [, part] of this.parts) scene.add(part);
    scene.add(this.town.group, this.drum.group, this.neck);
    for (const p of g.plates)
      this.mount(p, this.copy(p === g.chest ? shield(false, true) : this.red));
    // Each pier it eats gives at most one plate. Made now, so that nothing is built in the middle
    // of the fight. A friend never mends.
    if (!isFought) return;
    const timber = shield(true);
    for (let i = 0; i < g.piers.length; i++) {
      const piece = this.copy(timber);
      piece.visible = false;
      this.spares.push(piece);
      scene.add(piece);
    }
  }
  private copy(model: Cover) {
    const piece = model.clone();
    piece.material = model.material.clone();
    // Until it is torn it looks the same as the others made from this one.
    piece.material.userData.like = model.material.uuid;
    return piece;
  }
  private mount(p: Plate, piece: Cover) {
    this.plates.set(p, piece);
    this.scene.add(piece);
  }
  mend(p: Plate) {
    if (this.plates.has(p)) return;
    this.mount(p, this.spares.pop() ?? this.copy(shield(true)));
  }
  rip(p: Plate) {
    const piece = this.plates.get(p);
    if (!piece) return;
    this.plates.delete(p);
    piece.material.emissive.setScalar(0);
    piece.position.copy(p.box.pos);
    piece.quaternion.copy(p.box.quat);
    const vel = new Vector3(0, 1, 0).applyQuaternion(p.box.quat).multiplyScalar(14);
    vel.x += p.box.pos.x > 0 ? 14 : -14;
    vel.y += 10;
    this.fallen.push({ piece, vel, life: 8 });
  }
  draw(dt: number, time: number) {
    const g = this.g;
    this.town.group.position.copy(g.hub);
    this.town.group.quaternion.copy(g.rim[0].quat);
    this.town.draw(g.mood === "dead");
    this.drum.group.position.copy(g.hubPlate.box.pos);
    this.drum.group.quaternion.copy(g.axle.quat);
    this.drum.light.material.color.setScalar(
      g.mood === "dead" ? 0.04 : g.chest.broken ? 1.38 + 0.18 * Math.sin(time * 3) : 0.78,
    );
    this.drum.lamp.visible = !g.chest.broken && g.mood !== "dead";
    this.drum.lamp.material.color.setScalar(1.63 + 0.17 * Math.sin(time * 2.7));
    this.face.draw(g, time);
    // All the limb centres converge on the hub during the roll. Retract the exposed
    // lengths with them so the bill and claws never stick out through the turning wheel.
    const extent = 1 - g.curl;
    const tuck = (g.hubPlate.box.pos.y - g.hub.y) * g.curl;
    for (const [box, part] of this.parts) {
      part.visible = extent > 0.01;
      part.position.copy(box.pos);
      part.position.y += tuck;
      part.quaternion.copy(box.quat);
      // During a curl the boxes turn independently. Aim both collars back along
      // the line between their joint centres to keep the elbow sealed.
      if (g.curl > 0.001 && extent > 0.01) {
        const fore = g.fore.indexOf(box),
          i = fore >= 0 ? fore : g.upper.indexOf(box);
        if (i >= 0) {
          end.copy(g.foot[i].pos).y += 0.5 * extent;
          if (fore < 0) end.lerp(g.fore[i].pos, 2);
          reach.subVectors(box.pos, end).normalize();
          up.set(0, 1, 0).applyQuaternion(box.quat);
          part.quaternion.premultiply(turn.setFromUnitVectors(up, reach));
        }
      }
      part.scale.setScalar(extent);
    }
    // The heel stays level for riders as the four hooks break the surface.
    const k = T.keelpicker;
    const release = k.warn + 2 * (k.pull + k.breath);
    const dig = g.jammed
      ? 1 - smooth(g.clock / 0.7)
      : g.mood === "brace"
        ? smooth((g.clock - 0.37) / 0.43) * (1 - smooth((g.clock - release + 0.52) / 0.52))
        : 0;
    for (const blade of this.tips) blade.rotation.x = 0.31 * dig;
    g.torso.toWorld(this.neck.position.set(0, 0, 11 * extent), this.neck.position);
    g.head.toWorld(reach.set(0, 0, -13 * extent), reach).sub(this.neck.position);
    this.neck.position.y += tuck;
    this.neck.visible = extent > 0.01;
    this.neck.scale.set(extent, extent, reach.length());
    this.neck.quaternion.setFromUnitVectors(forward, reach.normalize());
    for (const [p, piece] of this.plates) {
      const tear = Math.min(1, p.tear / p.toughness);
      piece.position.copy(p.box.pos);
      piece.quaternion.copy(p.box.quat);
      piece.visible = !p.broken;
      const lift = tear * tear * (1 + 0.11 * Math.sin(time * 13));
      piece.scale.x = 1 + 0.101 * lift;
      piece.rotateZ(0.054 * lift);
      if (p === g.chest) {
        this.drum.lamp.scale.x = piece.scale.x;
        this.drum.lamp.rotation.z = 0.054 * lift;
      }
      piece.material.emissive.setRGB(0.076 * tear, 0.014 * tear, 0.003 * tear);
    }
    for (let i = this.fallen.length - 1; i >= 0; i--) {
      const scrap = this.fallen[i],
        { piece, vel } = scrap;
      scrap.life -= dt;
      vel.y -= 26 * dt;
      piece.position.addScaledVector(vel, dt);
      if (piece.position.y > 1.5) {
        piece.rotateX(dt);
        piece.rotateZ(dt * 0.57);
      } else {
        if (vel.y < -12) this.onLand(piece.position.clone().setY(0), 18);
        piece.position.y = 1.5;
        vel.set(0, 0, 0);
      }
      if (scrap.life < 2) piece.position.y -= 12 * (2 - scrap.life);
      if (scrap.life <= 0) {
        this.scene.remove(piece);
        piece.material.dispose();
        this.fallen.splice(i, 1);
      }
    }
  }
}
