import {
  DirectionalLight,
  DoubleSide,
  FogExp2,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PointLight,
  RingGeometry,
  Scene,
  type ShaderMaterial,
  Vector3,
  WebGLRenderer,
} from "three";
import type { Box } from "../sim/boxes";
import type { Fighter } from "../sim/fighter";
import { Giant, type Plate } from "../sim/giant";
import { Hushbill } from "../sim/hushbill";
import { Keelpicker } from "../sim/keelpicker";
import type { Feel } from "../sim/stages";
import type { Move } from "../sim/weapons";
import { eye, type Flow, type World } from "../sim/world";
import { BreathShore } from "./breath";
import { ChaseCamera } from "./camera";
import { CampLook } from "./camp";
import { Echoes } from "./echoes";
import { Debris, Spray } from "./effects";
import { FriendsLook } from "./friends";
import { GiantLook } from "./giant";
import { HunterLook } from "./hunter";
import { HushbillLook } from "./hushbill";
import { KeelShore } from "./keel";
import { KeelpickerLook } from "./keelpicker";
import { Breakers } from "./look/breakers";
import { clash } from "./look/clash";
import { Cords } from "./look/cord";
import { Firelight } from "./look/firelight";
import { mouth } from "./look/hollow";
import { portal } from "./look/portal";
import { Runoff } from "./look/runoff";
import { fallingSlate } from "./look/shale";
import { spillways } from "./look/spindrift";
import { Squall } from "./look/squall";
import { STROKES } from "./look/strokes";
import { weightOf } from "./look/weight";
import { OpeningLook } from "./opening";
import { picture } from "./picture";
import { Quality } from "./quality";
import { SKY, STONE } from "./shapes";
import { shelter, shore, sky, water } from "./shore";
import { finish, type Steps } from "./steps";
import { breakLight } from "./storm";
import { TownLook } from "./town";

const v = new Vector3();
const w = new Vector3();

const AHEAD = new Vector3(0, 0, -1);
/** In the title the reflection in the sea is drawn anew this many times a second. */
const MIRROR = 30;
/** So many tenths of a second the hunter and the lens behind them get to come to rest. */
const SETTLE = 12;
/** The lens of the title: low over the water, so far before each giant that its head is in view. */
const LOOM = { far: [215, 165, 225], near: 165, low: 7, at: 24, wide: 50, narrow: 74 };
function loom(lens: PerspectiveCamera, { map, giant: { body } }: World, time: number) {
  const isNarrow = lens.aspect < 0.8;
  const far = isNarrow ? LOOM.near : LOOM.far[map];
  const sway = Math.sin(time * 0.24);
  lens.position.set(body.x + 9 * sway, LOOM.low + 0.6 * Math.sin(time * 0.5), body.z + far);
  lens.fov = isNarrow ? LOOM.narrow : LOOM.wide;
  lens.lookAt(body.x, LOOM.at, body.z);
}

/** Draws one battle. It only reads the world and never changes it. */
export class View {
  readonly renderer: WebGLRenderer;
  readonly quality = new Quality();
  readonly scene = new Scene();
  private readonly chase = new ChaseCamera();
  readonly camera = this.chase.lens;
  private readonly rim = new DirectionalLight("#adceff", 1.65);
  private readonly sun = new DirectionalLight("#ffebc8", 4.65);
  private readonly clouds = sky();
  private readonly rain = new Squall(this.quality.hdr);
  // A broad patch of reflected skylight below the fighter. Its reach stops
  // inside the fight, so distant silhouettes keep their storm lighting.
  private readonly bounce = new PointLight("#a3cdf8", 2.45, 86, 0.16);
  private readonly fill = new HemisphereLight("#c0d3ec", "#606d83", 1.24);
  private readonly giant: GiantLook | KeelpickerLook | HushbillLook;
  private readonly friends: FriendsLook;
  private readonly hunters: HunterLook;
  private readonly cables: Cords;
  private readonly rings: Mesh[] = [];
  private readonly spray = new Spray(this.quality.hdr ? 1850 : 320);
  private readonly impacts = fallingSlate();
  private readonly stones = new Debris(160, STONE, 30);
  private readonly sea: ShaderMaterial;
  private readonly firelight: Firelight;
  private readonly breakers: Breakers;
  private readonly runoff?: Runoff;
  private readonly contacts: Box[];
  readonly town: TownLook;
  private opening?: OpeningLook;
  /** The opening while it is being built. */
  private unbuilt: Steps<OpeningLook> | null = null;
  /** Where every hunt for Breakpalm begins. */
  private readonly camp?: CampLook;
  private readonly menuCamera = new PerspectiveCamera(46, 1, 0.5, 2600);
  private readonly mouth = mouth();
  private readonly ground?: KeelShore | BreathShore;
  private readonly portal = portal();
  /** The portal stands there, dark, while it still needs goods. */
  isWaiting = false;
  private readonly echoes = new Echoes(this.scene);
  private readonly sparks = clash(this.scene);
  private readonly scraps = new Debris(160, "#d39a45", 26);
  /** Rings of light that burst from a heavy blow. */
  private readonly bursts: {
    mesh: Mesh<RingGeometry, MeshBasicMaterial>;
    age: number;
    size: number;
  }[] = [];
  /** Everybody stands where they will stand for as long as the title shows. */
  private isPosed = false;
  /** Seconds since the title drew the reflection. */
  private mirrored = Number.POSITIVE_INFINITY;
  private pulled: Vector3 | null = null;
  private readonly reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");

  constructor(
    canvas: HTMLCanvasElement,
    private readonly world: World,
    /** Leave the opening to `raiseOpening`. */
    raisesLater = false,
  ) {
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: this.quality.smooth,
      stencil: true,
      powerPreference: "high-performance",
    });
    this.renderer.shadowMap.enabled = true;
    const s = this.scene;
    s.background = SKY;
    s.fog = new FogExp2("#607a96", 0.00135);
    this.rim.position.set(-1, 0.41, -0.54);
    s.add(this.fill, this.bounce, this.rim, this.sun, this.sun.target);
    this.sun.castShadow = this.quality.shadows;
    this.sun.shadow.mapSize.set(2048, 2048);
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -150;
    cam.right = cam.top = 150;
    cam.far = 520;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.6;

    s.add(this.clouds, this.rain.mesh);
    this.sea = water(s, this.quality.hdr, true);
    shore(s, this.sea, this.quality.hdr);
    const g = world.giant;
    if (!(g instanceof Giant || g instanceof Hushbill || g instanceof Keelpicker))
      throw new Error("Missing giant model");
    if (g instanceof Giant) this.runoff = new Runoff(s, g);
    this.contacts =
      g instanceof Giant
        ? [...g.foot, ...g.hand]
        : g instanceof Keelpicker
          ? [...g.foot, g.track]
          : g.foot;
    this.firelight = new Firelight(s, world, this.sea.uniforms.fire.value);
    this.breakers = new Breakers(
      s,
      g instanceof Giant ? this.contacts : g.foot,
      this.sea.uniforms.wakes.value,
      this.sea.uniforms.fire.value,
      this.quality.hdr,
    );
    this.town = new TownLook(s);
    const land = (at: Vector3, size: number) => this.kick(at, size, true);
    if (g instanceof Giant) {
      this.camp = new CampLook(s);
      // Made before the first picture, whenever it is going to begin, so that it is made ready too.
      this.unbuilt = OpeningLook.build(s, this.sea, this.spray);
      // Its place in the scene is taken now.
      this.unbuilt.next();
      if (!raisesLater) finish(this.raiseOpening());
    }
    if (world.giant instanceof Keelpicker) this.ground = new KeelShore(s, world.giant);
    if (world.giant instanceof Hushbill) this.ground = new BreathShore(s, world.giant);
    if (g instanceof Giant) this.giant = new GiantLook(s, g, land, true);
    else if (g instanceof Keelpicker) this.giant = new KeelpickerLook(s, g, land, true);
    else this.giant = new HushbillLook(s, g, land);
    this.friends = new FriendsLook(s, land);
    this.friends.sync(world.friends);
    this.hunters = new HunterLook(s, world, (at, speed) =>
      this.spray.burst(at, this.quality.hdr ? 117 : 27, speed, 0.14),
    );
    this.mouth.group.visible = false;
    this.portal.group.visible = false;
    s.add(this.mouth.group, this.portal.group);
    this.cables = new Cords(s, world.fighters.length + 1);
    s.add(this.spray.mesh, this.stones.mesh, this.scraps.mesh, this.impacts.mesh);
    for (let i = 0; i < 8; i++) {
      const ring = new Mesh(
        new RingGeometry(0.93, 1, 72).rotateX(-Math.PI / 2),
        new MeshBasicMaterial({
          color: "#f6fbff",
          transparent: true,
          opacity: 0.8,
          depthWrite: false,
        }),
      );
      ring.visible = false;
      this.rings.push(ring);
      s.add(ring);
    }
    // One lasts a third of a second, and no hunter lands more than a few blows in that time.
    const burst = new RingGeometry(0.9, 1, 48);
    for (let i = 0; i < 8; i++) {
      const mesh = new Mesh(
        burst,
        new MeshBasicMaterial({
          transparent: true,
          depthWrite: false,
          side: DoubleSide,
          fog: false,
        }),
      );
      mesh.visible = false;
      s.add(mesh);
      this.bursts.push({ mesh, age: 1, size: 0 });
    }
    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  private resize() {
    this.rim.visible = this.firelight.detail = this.quality.hdr;
    this.renderer.setPixelRatio(this.quality.pixelRatio);
    this.renderer.setSize(innerWidth, innerHeight, false);
    picture(this.renderer, this.quality).resize();
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  /** Tell the picture how long the last frame took, so a slow computer gets a lighter one. */
  pace(seconds: number) {
    if (this.quality.frame(seconds)) this.resize();
  }

  /** Something heavy landed. Returns how close it was, 0 to 1. */
  kick(at: Vector3, size: number, plate = false) {
    const near = Math.max(0, 1 - at.distanceTo(this.camera.position) / 230);
    this.chase.bump(near * size * 0.022);
    this.breakers.burst(at, size, this.world.time, plate);
    this.impacts.burst(at, 5, 10 + size * 0.24, 0.31, 9);
    return near;
  }
  /** The first hand of the opening comes down, far off and seen by everybody. */
  surf(at: Vector3) {
    this.spray.burst(at, this.quality.hdr ? 370 : 74, 38, 12);
    this.chase.bump(0.9);
  }
  /** A blow met one of the small monsters. */
  swat(at: Vector3, move: Move, weight: number, fell: boolean, me: Fighter) {
    this.blow(at, move, weight, "deep", me);
    if (fell) this.stones.burst(at, 14, 9, 0.22, 1);
  }
  /** The lens is on its way to the hunter, so the middle of the picture is not their aim. */
  get isAway() {
    return !!this.world.opening && !!this.opening?.isAway;
  }
  /** Brings the lens of the opening to the hunter at once. */
  skip() {
    if (this.world.opening) this.opening?.skip();
  }
  mend(plate: Plate) {
    if ("mend" in this.giant) this.giant.mend(plate);
    this.chase.bump(0.6);
  }
  /** How hard your foot comes down in this picture. */
  get footfall() {
    return this.hunters.footfall;
  }
  /** Where the lens points when it had to swing out to keep the hunter in view. */
  get swung() {
    return this.chase.isSwung ? this.chase.seen : null;
  }
  /** How far the aim lies from the middle of the picture while the lens turns toward the hook. */
  get shift() {
    return this.chase.shift;
  }
  /** One bright shape at a time: ring, flash and trail make way for a break or an open seam. */
  private makeWay() {
    for (const b of this.bursts) b.age = 1;
    this.sparks.calm();
    this.hunters.dim();
  }
  rip(plate: Plate) {
    this.makeWay();
    if (this.giant instanceof GiantLook) this.giant.rip(plate, this.pulled ?? undefined);
    else this.giant.rip(plate);
    this.pulled = null;
    this.firelight.rip(plate);
    this.runoff?.rip(plate, this.stones);
    this.stones.burst(plate.box.pos, 46, 17, 1.6, 6);
    this.chase.bump(0.9, 1.7);
  }
  haul(at: Vector3, caught: boolean) {
    this.hunters.strike();
    this.stones.burst(at, caught ? 16 : 4, caught ? 13 : 7, caught ? 0.7 : 0.35, 2);
    if (caught) this.chase.bump(0.55);
  }
  strike(at: Vector3, hit: boolean) {
    this.hunters.strike();
    if (hit) this.stones.burst(at, 21, 7, 0.13, 0.19);
  }
  /**
   * A blow of one of the moves. One that bites deep throws bronze and a ring of light; one that
   * glances off gives a few sparks and nothing breaks.
   */
  blow(at: Vector3, move: Move, weight: number, feel: Feel, me: Fighter) {
    // Where the weapon meets the armour, not somewhere inside it.
    const spot = this.hunters.tip(new Vector3()).lerp(at, 0.5);
    if (move === "wrench") this.pulled = me.vel.clone();
    // A blow on bare stone moves no plate.
    const plate = me.cut?.time === this.world.time ? me.cut.plate : undefined;
    this.hunters.hit(move, feel === "dull");
    if (feel === "dull") {
      this.sparks.strike(spot, false);
      this.scraps.burst(spot, 2, 5, 0.04, 0.3);
      this.chase.bump(0.08, 0.5);
      return;
    }
    const k = feel === "deep" ? 1 : 0.6;
    const hasRing = weight > 0.5 && move !== "quick";
    this.sparks.strike(spot, weight > 0.4, !hasRing);
    this.scraps.burst(
      spot,
      Math.round((5 + 16 * weight) * k),
      6 + 8 * weight,
      0.05 + 0.06 * weight,
      0.4,
    );
    this.chase.bump((0.12 + 0.6 * weight) * k, 1);
    if (plate && this.giant instanceof GiantLook) {
      this.giant.jolt(plate, weight * k);
      if (!this.reduced?.matches) this.giant.rock(plate, at, me.pos, weightOf(move, false));
    }
    // No wider than the hunter is tall: the blow is theirs, and the ring only marks it.
    // The counter gets more, because its ring is the sign that it worked.
    const ring = move === "counter" ? 0.9 + 1.25 * weight : 0.6 + 0.7 * weight;
    if (hasRing) this.burst(spot, ring, STROKES[move].tint);
  }
  private burst(at: Vector3, size: number, tint: { r: number; g: number; b: number }) {
    const b =
      this.bursts.find((x) => x.age >= 1) ??
      this.bursts.reduce((old, x) => (x.age > old.age ? x : old));
    b.age = 0;
    b.size = size;
    b.mesh.position.copy(at);
    b.mesh.quaternion.copy(this.camera.quaternion);
    b.mesh.material.color.setRGB(tint.r * 1.6, tint.g * 1.6, tint.b * 1.6);
  }
  /** A seam opened. It is bright enough by itself. */
  seam() {
    this.makeWay();
  }
  /** Cut while flying in on the cable. */
  arrive(at: Vector3, feel: Feel, me: Fighter) {
    this.hunters.arrive();
    this.blow(at, "arrive", me.cutter.arrive.weight, feel, me);
  }
  /** Cut in full flight. */
  pass(at: Vector3, speed: number, me: Fighter) {
    this.blow(at, "pass", me.cutter.pass.weight, "deep", me);
    this.scraps.burst(at, 12, 6 + speed * 0.2, 0.1, 1);
  }
  /** Pieces fly off when a plate cracks, and bigger ones when it comes loose. */
  crack(plate: Plate, stage: number, me: Fighter) {
    const at = plate.box.pos.clone().lerp(me.pos, me.pos.distanceTo(plate.box.pos) < 25 ? 0.6 : 0);
    this.scraps.burst(at, 18 * stage, 12, 0.12 + 0.08 * stage, 3);
    this.chase.bump(0.35 * stage, 1.2);
  }
  /** Its hand scraped over its own armour. */
  wipe(at: Vector3) {
    this.stones.burst(at, 14, 12, 0.4, 5);
    return this.kick(at, 20);
  }
  slap(at: Vector3) {
    this.stones.burst(at, 30, 18, 0.5, 5);
    this.scraps.burst(at, 24, 16, 0.2, 5);
    this.burst(at, 12, { r: 1, g: 0.9, b: 0.8 });
    return this.kick(at, 48);
  }
  flow(part: Flow, speed: number) {
    this.hunters.flow(part, speed);
  }
  dye(color: string) {
    this.hunters.dye(color);
  }

  /** Builds what is left of the opening, in steps. */
  *raiseOpening(): Steps<void> {
    while (this.unbuilt) {
      const { done, value } = this.unbuilt.next();
      if (!done) {
        yield;
        continue;
      }
      this.opening = value;
      this.unbuilt = null;
    }
  }

  heard(at: Vector3, loud: number) {
    this.echoes.add(at, loud);
  }

  /** What the cable of the player's hunter is doing. */
  get line() {
    return this.hunters.line;
  }
  /** Seconds since the player last turned the view. Until then the camera leaves it alone. */
  set idle(seconds: number) {
    this.chase.idle = seconds;
  }

  /** From the side of the town, far enough back to see all of it go down. */
  private watchFall({ giant }: World) {
    const { lens } = this.chase;
    this.chase.shift.set(0, 0);
    lens.position.set(giant.body.x + 50, 18, giant.body.z + giant.front + 46);
    lens.lookAt(v.copy(giant.body).setY(26));
    lens.updateMatrixWorld();
  }

  /** Before the hunt: the giant of this map stands over you. Where it is down, your town. */
  title(world: World, me: Fighter, isDown: boolean, dt: number, time: number) {
    const lens = this.menuCamera;
    lens.aspect = innerWidth / innerHeight;
    if (isDown) {
      lens.fov = 46;
      this.town.frame(lens, time, 0);
    } else loom(lens, world, time);
    lens.updateProjectionMatrix();
    lens.updateMatrixWorld();
    // Nobody moves before the hunt, so their pose is worked out once. An opening does move.
    if (!this.isPosed)
      for (let i = 0; i < SETTLE; i++) {
        this.hunters.draw(world, me, AHEAD, lens.position, 0.1, time);
        this.chase.follow(world, me, AHEAD, 0.1);
      }
    this.mirrored += dt;
    this.sea.userData.isHeld = this.mirrored < 1 / MIRROR;
    if (!this.sea.userData.isHeld) this.mirrored = 0;
    this.draw(world, me, AHEAD, dt, time, lens, isDown, this.isPosed && !world.opening);
    this.sea.userData.isHeld = false;
    this.isPosed = true;
  }

  /** The turn that the lens of the opening leaves to the player, once they take over the view. */
  takeTurn() {
    return this.opening?.takeTurn();
  }

  /** The bell of the camp swings. */
  ringBell() {
    this.camp?.ring();
  }

  draw(
    world: World,
    me: Fighter,
    look: Vector3,
    dt: number,
    time: number,
    lens = this.camera,
    isTown = false,
    isStill = false,
  ) {
    this.giant.draw(dt, time, isStill);
    this.friends.draw(dt, time);
    this.ground?.draw(time);
    this.town.draw(time);
    this.mouth.group.visible = world.outcome === "calm";
    if (this.mouth.group.visible) {
      world.mouth(this.mouth.group.position);
      this.mouth.material.uniforms.time.value = time;
    }
    // Its light comes on together with the one of the mouth, and is dark until there is a portal.
    this.portal.group.visible = this.mouth.group.visible;
    if (this.portal.group.visible) {
      world.portal(this.portal.group.position);
      const waits = this.isWaiting ? 0.15 + (world.filled < 1 ? 0.7 * world.filled : 0) : 0;
      this.portal.shine(world.portalOpen ? 1 : waits, time);
    }
    if (!isStill) this.hunters.draw(world, me, look, lens.position, dt, time);
    for (const f of isStill ? [] : world.fighters)
      if (
        f !== me &&
        f.hook &&
        f.hook.flight <= 0 &&
        (f.state === "tether" || f.state === "swing" || f.state === "zip") &&
        f.pos.distanceToSquared(lens.position) > 16
      )
        this.cables.add(eye(f, v).setY(f.pos.y + 1.1), f.hook.box.toWorld(f.hook.local, w));
    this.cables.draw();

    for (const [i, mesh] of this.rings.entries()) {
      const r = world.rings[i];
      mesh.visible = !!r;
      if (!r) continue;
      mesh.position.copy(r.at).setY(0.35);
      mesh.scale.set(r.radius, 1, r.radius);
      (mesh.material as MeshBasicMaterial).opacity = 0.85 * (1 - (r.radius / r.max) ** 3);
    }
    this.echoes.draw(dt);
    this.spray.update(dt);
    this.breakers.draw(world.time, this.quality.bloom, dt);
    this.runoff?.draw(dt, world.time, this.quality.bloom);
    this.stones.update(dt, lens.position);
    this.scraps.update(dt, lens.position);
    this.sparks.update(dt);
    for (const b of this.bursts) {
      b.age = Math.min(1, b.age + dt * 3.2);
      b.mesh.visible = b.age < 1;
      b.mesh.scale.setScalar(b.size * (0.2 + 0.8 * Math.sqrt(b.age)));
      b.mesh.material.opacity = 1 - b.age;
    }
    this.impacts.update(dt, lens.position);
    const { line } = this.hunters;
    this.chase.tether = line.isOut && line.state !== "back" ? line.anchor : null;
    if (this.unbuilt) finish(this.raiseOpening());
    const { opening } = world;
    // Without an opening it goes with the first step, and else once nothing of it is seen any more.
    if (opening ? this.opening?.isDone(opening) : world.time > 0) {
      this.opening?.dispose();
      this.opening = undefined;
    }
    if (opening) this.opening?.release(this.camera);
    if (!isStill) this.chase.follow(world, me, look, dt);
    if (opening) {
      this.opening?.frame(opening, world.giant, this.camera, dt, this.chase.idle);
      this.opening?.draw(world, opening, this.camera, dt, time);
    }
    if (world.outcome === "won") this.watchFall(world);
    // What of the camp is drawn depends on the lens, which has its place only now.
    if (world.camp)
      this.camp?.draw(
        world.opening?.built ?? 1,
        world.camp,
        time,
        dt,
        lens.position,
        isStill ? null : me.pos,
      );
    this.sea.uniforms.time.value = time;
    this.sea.uniforms.eyeAt.value.copy(lens.position);
    if (isTown) this.sun.target.position.copy(TownLook.centre);
    else this.sun.target.position.copy(me.pos).lerp(world.giant.body, 0.35).setY(0);
    this.sun.position.copy(this.sun.target.position).addScaledVector(breakLight, 255);
    const calm = world.outcome === "calm";
    this.bounce.intensity = 1.2;
    this.bounce.position.copy(me.pos).setY(-5);
    this.fill.intensity = calm ? 2 : this.quality.hdr ? 0.78 : 0.91;
    this.clouds.material.uniforms.time.value = time;
    this.clouds.material.uniforms.calm.value = calm ? 1 : 0;
    const lamp = this.sea.uniforms.lamp.value;
    this.hunters.lampPosition(lamp);
    this.firelight.hearth = this.camp?.hearth ?? null;
    this.firelight.draw(me, lamp, dt, this.quality.hdr);
    this.rain.draw(lens.position, lamp, time, dt, this.quality.bloom, calm);
    const g = world.giant;
    if (g instanceof Giant) spillways(g.flanks, this.sea.uniforms.falls.value);
    if (!isStill) shelter(this.sea, world, dt);
    this.sea.uniforms.hunter.value.set(me.pos.x, me.pos.z, me.pos.y, 1);
    for (const [i, part] of this.contacts.entries()) {
      this.sea.uniforms.feet.value[i].set(
        part.pos.x,
        part.pos.z,
        part.half.x + 2,
        Math.max(0, 1 - (part.pos.y - part.half.y) * 0.28),
      );
    }
    this.sun.castShadow = this.quality.shadows;
    picture(this.renderer, this.quality).render(this.scene, lens, "outside");
  }
}
