import {
  AdditiveBlending,
  AmbientLight,
  BufferAttribute,
  BufferGeometry,
  DirectionalLight,
  DoubleSide,
  FogExp2,
  HemisphereLight,
  InstancedMesh,
  type Material,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PointLight,
  Points,
  PointsMaterial,
  RingGeometry,
  Scene,
  type ShaderMaterial,
  SphereGeometry,
  Sprite,
  Texture,
  Vector3,
  type WebGLRenderer,
} from "three";
import { random } from "../sim/boxes";
import type { Fighter } from "../sim/fighter";
import { Hollow } from "../sim/hollow";
import { HEART, type Inside } from "../sim/inside";
import { ChaseCamera } from "./camera";
import { Debris } from "./effects";
import { placeOf, Shapes } from "./forge";
import { HunterLook } from "./hunter";
import { clash } from "./look/clash";
import { country, drowned, dusk } from "./look/country";
import { flowers, heart } from "./look/heart";
import { deposit, shaft } from "./look/hollow";
import { paint } from "./look/sculpt";
import { SpiritLook, spiritPieces } from "./look/spirits";
import { LungLook } from "./lung";
import { picture } from "./picture";
import type { Quality } from "./quality";
import { SaltFloor } from "./salt";
import { GOLD, glow } from "./shapes";
import type { Made, Steps } from "./steps";
import { StreetLook } from "./street";

const v = new Vector3();
const w = new Vector3();
const o = new Object3D();

type Land = Made<typeof country>;

export class InsideView {
  readonly scene = new Scene();
  private readonly chase = new ChaseCamera();
  readonly camera = this.chase.lens;
  private hunters!: HunterLook;
  private spirits!: SpiritLook[];
  private buds!: ReturnType<typeof flowers>;
  private pulse!: ReturnType<typeof heart> | null;
  private readonly deposits: ReturnType<typeof deposit>[] = [];
  private readonly shafts: ReturnType<typeof shaft>[] = [];
  private readonly heartLight = new PointLight("#ffab5a", 900, 90, 1.7);

  private water!: ShaderMaterial;
  private deep!: Mesh;
  private breathe!: Land["breathe"];

  private pollen!: Points;
  private shots!: InstancedMesh;
  private readonly rings: Mesh[] = [];
  private readonly sparks = clash(this.scene);
  private ripple!: Land["ripple"];
  private readonly wood = new Debris(140, "#8c6453", 15, 1, true);
  private readonly splash = new Debris(160, "#c9c3c9", 22, 0.6);
  private salt!: SaltFloor | null;
  private street!: StreetLook | null;
  private lung!: LungLook | null;
  private readonly sun = new DirectionalLight("#ffdbb0", 3.65);

  private constructor(
    private readonly renderer: WebGLRenderer,
    private readonly quality: Quality,
  ) {}

  /** Puts a hall together. Shapes that no worker has made are made here, by the same recipe. */
  static *build(
    renderer: WebGLRenderer,
    quality: Quality,
    hall: Inside,
    shapes = new Shapes(placeOf(hall)),
  ): Steps<InsideView> {
    const view = new InsideView(renderer, quality);
    yield* view.furnish(hall, shapes);
    view.resize();
    window.addEventListener("resize", view.resize);
    return view;
  }

  private *furnish(hall: Inside, shapes: Shapes): Steps<void> {
    const { quality } = this;
    const s = this.scene;
    const rand = random(5);
    const hollow = hall instanceof Hollow ? hall : null;
    const dead = !!hollow && !hollow.living;
    s.background = dead ? drowned : dusk;
    s.fog = new FogExp2(dead ? drowned : dusk, dead ? 0.0125 : 0.0083);
    s.add(
      dead
        ? new HemisphereLight("#cfe4e8", "#42565c", 1.5)
        : new HemisphereLight("#c8bcdb", "#6583a4", 1.1),
      new AmbientLight("#7995ba", 0.31),
      this.sun,
      this.sun.target,
      this.heartLight,
    );
    this.sun.castShadow = quality.shadows;
    this.sun.shadow.mapSize.set(2048, 2048);
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -42;
    cam.right = cam.top = 42;
    cam.far = 130;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.15;

    // Each floor, guard and find counts as one part, and each larger piece between them too.
    shapes.parts =
      6 +
      hall.floors.filter((f) => !f.moves).length +
      hall.spirits.length +
      (hollow?.deposits.length ?? 0);
    const stood = () => {
      shapes.stood++;
    };
    const ground = yield* shapes.of("country");
    const land = yield* country(
      s,
      hall,
      !dead,
      ground,
      hollow ? () => hollow.tide : undefined,
      stood,
    );
    stood();
    this.water = land.water;
    this.ripple = land.ripple;
    this.deep = land.deep;
    this.breathe = land.breathe;
    yield;
    this.salt = null;
    if (hall.salt) {
      const detail = quality.shadows;
      const crust = yield* shapes.of(detail ? "salt" : "saltLight");
      this.salt = new SaltFloor(s, hall.salt, detail, this.deep.position.y, crust, this.water);
    }
    this.street =
      hall.street && (yield* StreetLook.build(s, hall.street, yield* shapes.of("street")));
    this.lung = hall.lung && new LungLook(s, hall.lung, yield* shapes.of("lung"));
    stood();
    yield;
    this.buds = flowers(s, hall.buds, yield* shapes.of("flower"));
    this.pulse = hollow ? null : heart(s, yield* shapes.of("heart"));
    stood();
    for (const d of hollow?.deposits ?? []) {
      yield;
      this.deposits.push(deposit(s, d));
      stood();
    }
    for (const way of hollow?.shafts ?? []) {
      const light = shaft(4, 46);
      light.group.position.copy(way.at);
      // One shaft shines at a time. The shaders made ahead count the lights that shine.
      light.group.visible = way.area === hall.area;
      s.add(light.group);
      this.shafts.push(light);
    }
    this.heartLight.position.set(HEART.x, 14, HEART.z + 3);
    const dust = new Float32Array(900 * 3);
    for (let i = 0; i < 900; i++)
      dust.set([(rand() - 0.5) * 80, rand() * 34 - 2, 24 - rand() * 270], i * 3);
    this.pollen = new Points(
      new BufferGeometry().setAttribute("position", new BufferAttribute(dust, 3)),
      new PointsMaterial({
        map: glow(),
        color: "#ffc46b",
        size: 0.32,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    );
    s.add(this.pollen);
    stood();

    yield;
    const pieces = spiritPieces(yield* shapes.of("spirits"));
    this.spirits = [];
    for (const spirit of hall.spirits) {
      yield;
      const x = new SpiritLook(spirit, pieces);
      this.spirits.push(x);
      s.add(x.root);
      if (x.warning) s.add(x.warning);
      stood();
    }
    const body = yield* shapes.of("hunter");
    yield;
    this.hunters = new HunterLook(s, hall, undefined, body);
    stood();
    yield;
    this.shots = new InstancedMesh(
      new SphereGeometry(0.42, 8, 6),
      new MeshBasicMaterial({ color: "#ffd9a0", fog: false }),
      24,
    );
    this.shots.frustumCulled = false;
    s.add(this.shots, this.wood.mesh, this.splash.mesh);
    for (let i = 0; i < 4; i++) {
      const ring = new Mesh(
        new RingGeometry(0.93, 1, 64).rotateX(-Math.PI / 2),
        new MeshBasicMaterial({
          color: GOLD,
          transparent: true,
          depthWrite: false,
          side: DoubleSide,
        }),
      );
      ring.visible = false;
      this.rings.push(ring);
      s.add(ring);
    }
    stood();
  }

  /** The paint and its brush tile are also used on shore. Everything else belongs to this visit. */
  leave() {
    window.removeEventListener("resize", this.resize);
    const owned = new Set<Material>();
    this.scene.traverse((m) => {
      if (m instanceof Mesh || m instanceof Points || m instanceof Sprite) {
        for (const mat of Array.isArray(m.material) ? m.material : [m.material])
          if (mat !== paint()) owned.add(mat);
      }
      if (m instanceof Mesh || m instanceof Points) m.geometry.dispose();
      if (m instanceof InstancedMesh) m.dispose();
    });
    for (const mat of owned) {
      if ("map" in mat && mat.map instanceof Texture && mat.map !== paint().map) mat.map.dispose();
      mat.dispose();
    }
    const mirror = this.water.uniforms.image.value as Texture;
    mirror.renderTarget?.dispose();
    this.sun.shadow.dispose();
  }
  /** How hard your foot comes down in this picture. */
  get footfall() {
    return this.hunters.footfall;
  }

  private readonly resize = () => {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  };

  strike(at: Vector3, hit: boolean, heavy: boolean) {
    this.hunters.strike();
    if (!hit) return;
    // The event reports the centre of the struck box. Bring the flash to its facing surface.
    const tip = this.hunters.tip(v);
    const contact = w.copy(at).lerp(tip, Math.min(0.62, 1.56 / Math.max(0.01, tip.distanceTo(at))));
    this.sparks.strike(contact, heavy);
    this.ripple(at, heavy ? 1.25 : 0.84);
    this.wood.burst(contact, heavy ? 16 : 9, heavy ? 11 : 7, 0.11, 0.15);
    this.chase.bump(heavy ? 0.5 : 0.26, 0.7);
  }
  haul(at: Vector3, caught: boolean) {
    this.hunters.strike();
    this.wood.burst(at, caught ? 12 : 4, 9, 0.11, 0.4);
    if (caught) this.chase.bump(0.5);
  }
  burst(at: Vector3, count: number) {
    this.wood.burst(at, count, 6, 0.075, 0.5);
  }
  land(at: Vector3) {
    this.ripple(at, 1.6);
    this.splash.burst(at, 85, 11, 0.125, 2.7);
    this.chase.bump(0.85);
  }
  rumble(amount: number) {
    this.chase.bump(amount, 0.8);
  }

  draw(hall: Inside, me: Fighter, look: Vector3, dt: number, time: number) {
    this.hunters.draw(hall, me, look, this.camera.position, dt, time);
    const beat =
      Math.max(0, Math.sin(time * 2.4)) ** 6 + 0.5 * Math.max(0, Math.sin(time * 2.4 - 0.9)) ** 8;
    this.heartLight.intensity = this.pulse ? (365 + beat * 395) * (1 - hall.cuts / 3) : 0;
    for (const d of this.deposits) d(dt, time);
    this.street?.draw(time, dt, me.pos, this.quality.shadows);
    this.lung?.draw(time, dt);
    if (hall instanceof Hollow) {
      this.deep.position.y = hall.tide;
      for (const [i, way] of this.shafts.entries()) {
        way.group.visible = hall.shafts[i].area === hall.area;
        way.material.uniforms.time.value = time;
        way.material.uniforms.strength.value = 0.8 + hall.mercy * 0.8;
      }
    }
    this.water.uniforms.time.value = time;
    this.water.uniforms.hunter.value.copy(me.pos);
    this.water.uniforms.pulse.value = this.pulse ? (1 + 0.45 * beat) * (1 - hall.cuts / 3) : 0;

    this.pollen.position.set(Math.sin(time * 0.13) * 3, Math.sin(time * 0.2) * 1.5, 0);
    let n = 0;
    for (const shot of hall.shots.slice(0, 24)) {
      o.position.copy(shot.pos);
      o.rotation.set(0, 0, 0);
      o.scale.setScalar(1 + Math.sin(time * 20) * 0.15);
      o.updateMatrix();
      this.shots.setMatrixAt(n++, o.matrix);
    }
    this.shots.count = n;
    this.shots.instanceMatrix.needsUpdate = true;
    for (const [i, mesh] of this.rings.entries()) {
      const r = hall.rings[i];
      mesh.visible = !!r;
      if (!r) continue;
      mesh.position.copy(r.at);
      mesh.position.y += 0.25;
      mesh.scale.set(r.radius, 1, r.radius);
      (mesh.material as MeshBasicMaterial).opacity = 1 - (r.radius / r.max) ** 3;
    }
    this.chase.follow(hall, me, look, dt);
    // Looking up at the heart can put the chase camera below a raised pool.
    // Keep the entire sight line above each terrace the camera crosses.
    const eye = this.camera.position;
    const floor = hall.floorAt(me.pos.x, me.pos.z, me.pos.y);
    this.salt?.draw(time, me, me.state === "air" && !Number.isFinite(floor));
    if (Number.isFinite(floor) || me.state === "zip") {
      const base = me.pos.y + 1.6;
      for (let i = 1; i <= 16; i++) {
        const t = i / 16;
        v.lerpVectors(me.pos, eye, t);
        const top = hall.floorAt(v.x, v.z, Infinity);
        if (top === -Infinity) continue;
        if (top > base && t < 0.55) {
          eye.lerpVectors(me.pos, eye, (i - 1) / 16).setY(base + 0.6);
          break;
        }
        eye.y = Math.max(eye.y, base + (top + 0.48 - base) / t);
      }
    }
    for (const bud of this.buds) bud(dt, time, eye, me.pos);
    this.pulse?.(beat, hall.cuts, time, hall.outcome === "spare", eye);
    this.breathe(
      this.quality.shadows,
      eye,
      me.state === "air" && !Number.isFinite(floor) ? me.pos : undefined,
    );
    this.sparks.update(dt);
    this.wood.update(dt, eye);
    this.splash.update(dt, eye);
    for (const s of this.spirits) s.draw(dt, time, eye, me.pos);
    this.water.uniforms.eyeAt.value.copy(this.camera.position);
    this.sun.target.position.copy(me.pos);
    this.sun.position.copy(me.pos).add(w.set(-41, 54, -24));
    this.sun.castShadow = this.quality.shadows;
    picture(this.renderer, this.quality).render(this.scene, this.camera, "inside");
  }
}
