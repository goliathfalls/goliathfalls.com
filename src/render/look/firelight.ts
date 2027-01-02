import {
  AdditiveBlending,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  PointLight,
  type Scene,
  ShaderMaterial,
  Vector3,
  type Vector4,
} from "three";
import type { Fighter } from "../../sim/fighter";
import { Giant, type Plate } from "../../sim/giant";
import { Hushbill } from "../../sim/hushbill";
import type { World } from "../../sim/world";

/** A fire on the shore: where its light stands, and the middle, radius and strength of its glow. */
export interface Hearth {
  readonly at: Vector3;
  readonly heart: Vector3;
  size: number;
  power: number;
}

/** Keep one unshadowed source on the active seam. During the tear it
 * travels out of the wound, lighting the hunter as well as the stone.
 * The belt lamp and open seams share one depth-tested glow draw. */
export class Firelight {
  private readonly light = new PointLight("#ff912a", 0, 72, 1.48);
  private readonly source = new Vector3();
  private readonly local = new Vector3();
  private readonly out = new Vector3();
  private readonly mesh;
  private readonly centres;
  private readonly levels;
  /** A fire on the shore. While the hunter is near it and no seam glows, the light stands there. */
  hearth: Hearth | null = null;
  private age = Infinity;
  private torn?: Plate;
  private count = 0;

  constructor(
    scene: Scene,
    private readonly world: World,
    private readonly fire: Vector4,
  ) {
    const slots = world.giant.plates.length + 3;
    this.centres = new InstancedBufferAttribute(new Float32Array(slots * 4), 4);
    this.levels = new InstancedBufferAttribute(new Float32Array(slots * 2), 2);
    const geo = new InstancedBufferGeometry();
    const card = new PlaneGeometry(2, 2);
    geo.index = card.index;
    geo.setAttribute("position", card.attributes.position);
    geo.setAttribute("centre", this.centres);
    geo.setAttribute("glow", this.levels);
    this.mesh = new Mesh(
      geo,
      new ShaderMaterial({
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        vertexShader: `attribute vec4 centre;attribute vec2 glow;
        varying vec2 q; varying float intensity;
        void main(){
          vec4 view=viewMatrix*vec4(centre.xyz,1.);
          q=position.xy;
          intensity=glow.x*smoothstep(1.,3.,-view.z)*smoothstep(.6,1.8,-view.z/centre.w);
          view.xy+=q*centre.w*vec2(glow.y,1.);
          gl_Position=projectionMatrix*view;
        }`,
        fragmentShader: `varying vec2 q;varying float intensity;
        void main(){
          float r=dot(q,q);
          float haze=max(0.,1.-r);
          vec3 c=vec3(1.,.218,.023)*haze*haze*exp(-r*3.2);
          c+=vec3(1.7,.73,.11)*exp(-r*54.);
          gl_FragColor=vec4(c*intensity,1.);
          #include <colorspace_fragment>
        }`,
      }),
    );
    this.mesh.frustumCulled = this.mesh.visible = false;
    scene.add(this.mesh, this.light);
  }

  /** Without detail nothing but the glow is drawn. */
  set detail(on: boolean) {
    this.light.visible = on;
  }

  rip(plate: Plate) {
    this.torn = plate;
    this.age = 0;
  }

  private glow(at: Vector3, radius: number, power: number, aspect = 1) {
    this.centres.setXYZW(this.count, at.x, at.y, at.z, radius);
    this.levels.setXY(this.count++, power, aspect);
  }

  draw(me: Fighter, lamp: Vector3, dt: number, detail: boolean) {
    this.count = 0;
    this.age += dt;
    const g = this.world.giant;
    const p = this.source;
    const flash = Math.max(0, 1 - this.age / 0.86) ** 2;
    const target =
      flash > 0 ? this.torn : me.hook && me.hook.flight <= 0 ? me.hook.plate : undefined;
    this.light.intensity = 0;
    if (g.mood !== "dead") {
      const head = g.head;
      if (g instanceof Giant) {
        head.toWorld(p.set(0, 0, head.half.z * 1.11), p);
        this.glow(p, 10, g.mood === "blind" ? 0.033 : 0.325, 0.43);
      }
      if (!target) {
        // The long bill would bury a light placed directly in front of the head.
        p.set(0, g instanceof Hushbill ? head.half.y + 4 : 0, head.half.z * 1.11 + 5);
        head.toWorld(p, this.light.position);
        this.light.intensity = g instanceof Giant ? 71 : 112;
        const near = this.hearth ? 1 - this.hearth.at.distanceTo(me.pos) / 62 : 0;
        if (this.hearth && near > 0) {
          this.light.position.copy(this.hearth.at);
          this.light.intensity = 70 * Math.min(1, near * 2.5);
        }
      }
      for (const plate of g.plates) {
        const pull = plate.broken ? 0.34 : Math.min(1, plate.tear / plate.toughness);
        if (plate !== target && pull < 0.08) continue;
        const box = plate.box;
        plate.outward(me.pos, this.out);
        box.toWorld(p.set(0, -box.half.y * 0.74, 0), p);
        // Measure the radius along the local axes even while the limb turns.
        box.toLocal(this.local.copy(box.pos).add(this.out), this.local);
        const radius = this.local.multiply(box.half).length();
        p.addScaledVector(this.out, 1 + radius);
        const burst = plate === this.torn ? flash : 0;
        this.glow(p, 7 + 7 * burst, (detail ? 0.27 : 0.49) * pull + 1.24 * burst);
        if (plate === target) {
          this.light.position.copy(p).addScaledVector(this.out, 6 + 4 * burst);
          this.light.intensity = 14 + 83 * pull + 510 * burst;
        }
      }
    }
    const l = this.light;
    this.fire.set(l.position.x, l.position.y, l.position.z, l.intensity / 169);
    if (this.hearth) this.glow(this.hearth.heart, this.hearth.size, this.hearth.power);
    this.glow(lamp, 0.59, detail ? 0.56 : 0.18);
    this.mesh.geometry.instanceCount = this.count;
    this.mesh.visible = true;
    this.centres.needsUpdate = this.levels.needsUpdate = true;
  }
}
