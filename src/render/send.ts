import {
  type BufferGeometry,
  type Camera,
  type DirectionalLight,
  type InstancedMesh,
  type Light,
  type Material,
  type MeshDepthMaterial,
  Object3D,
  Scene,
  type ShaderMaterial,
  type Texture,
  Vector4,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three";
import { followsLights, isWater, type Opened, oneOfEach, type Stage, type Tally } from "./prepare";

type Drawn = Object3D & {
  isLight?: boolean;
  isInstancedMesh?: boolean;
  isBatchedMesh?: boolean;
  geometry: BufferGeometry;
  material: Material | Material[];
};
type Work = Generator<"work", void>;
/** Things in one piece while shadows are asked for, and while shapes are sent. */
const SHADOWS = 40;
const SENT = 8;

function thingsIn({ scene, camera }: Opened) {
  const all: Drawn[] = [];
  const lights: Light[] = [];
  scene.traverse((thing) => {
    const o = thing as Drawn;
    if (o.isLight && o.visible) lights.push(o as unknown as Light);
    if (o.geometry && o.material && o.layers.test(camera.layers)) all.push(o);
  });
  return { all, lights };
}

/** `compile` takes these things and no others. */
const only = (some: Object3D[]) =>
  ({
    traverse(visit: (o: Object3D) => void) {
      for (const o of some) visit(o);
    },
    traverseVisible() {},
  }) as unknown as Object3D;

const root = new Object3D();
root.matrixWorldAutoUpdate = false;

/**
 * Lets Three.js go through a draw of a few things without drawing them. They stand in a holder of
 * their own meanwhile, so that one piece does not walk the whole scene.
 */
function dry(
  renderer: WebGLRenderer,
  target: WebGLRenderTarget | null,
  some: Object3D[],
  note: WebGLRenderer["renderBufferDirect"],
  work: (root: Object3D) => void,
) {
  root.children = some;
  const was = renderer.getRenderTarget();
  const viewport = renderer.getViewport(new Vector4());
  const direct = renderer.renderBufferDirect;
  const shadows = renderer.shadowMap.autoUpdate;
  try {
    renderer.setRenderTarget(target);
    renderer.renderBufferDirect = note;
    work(root);
  } finally {
    renderer.renderBufferDirect = direct;
    renderer.shadowMap.autoUpdate = shadows;
    renderer.setViewport(viewport);
    renderer.setRenderTarget(was);
    root.children = [];
  }
}

/** An InstancedMesh and a BatchedMesh call themselves "Mesh" too. */
const kindOf = (o: Drawn) =>
  `${o.type} ${!!o.isInstancedMesh} ${!!o.isBatchedMesh} ${!!(o as unknown as InstancedMesh).instanceColor}`;

/** What decides which shader a thing gets in the shadow map. */
function shadowKey(o: Drawn, depth: MeshDepthMaterial) {
  const g = o.geometry;
  return [
    depth.uuid,
    depth.side,
    !!depth.map,
    !!depth.alphaMap,
    depth.alphaTest > 0,
    !!o.isInstancedMesh,
    !!(o as unknown as InstancedMesh).instanceColor,
    !!o.isBatchedMesh,
    !!g.attributes.normal,
    g.morphAttributes.position?.length ?? 0,
  ].join();
}

/**
 * Three.js asks for the shaders of the shadow map only when it draws, and then waits for them.
 * Here it is led through that draw without drawing, and the same shaders are asked for at once.
 */
export function* askShadows(opened: Opened): Work {
  const { renderer, scene, camera, target, views } = opened;
  if (!renderer.shadowMap.enabled) return;
  const { all, lights } = thingsIn(opened);
  const casters = lights.filter((l) => l.castShadow && l.layers.test(camera.layers));
  if (casters.length === 0) return;
  // The shadow map takes the number of lights that was counted last for this scene.
  const last: Camera = views[views.length - 1].camera;
  renderer.compile(only([]), last, scene);
  const bare = new Scene();
  bare.traverseVisible = (visit) => {
    for (const l of lights) visit(l);
  };
  const known = new Set<string>();
  const alike = new Set<string>();
  const throwing = all.filter((o) => {
    if (!o.castShadow) return false;
    const g = o.geometry;
    const looks = [o.material].flat().map((m) => {
      const cut = m as MeshDepthMaterial;
      return `${m.side} ${m.shadowSide} ${!!cut.map} ${cut.alphaTest > 0 ? m.uuid : ""}`;
    });
    const key = [
      kindOf(o),
      !!g.attributes.normal,
      g.morphAttributes.position?.length,
      ...looks,
    ].join();
    if (alike.has(key)) return false;
    alike.add(key);
    return true;
  });
  for (let i = 0; i < throwing.length; i += SHADOWS) {
    const wanted: { o: Drawn; depth: Material }[] = [];
    dry(
      renderer,
      target,
      throwing.slice(i, i + SHADOWS),
      (_camera, _scene, _geometry, material, object) => {
        const depth = material as MeshDepthMaterial;
        const o = object as Drawn;
        const key = shadowKey(o, depth);
        if (known.has(key)) return;
        known.add(key);
        wanted.push({ o, depth: depth.clone() });
      },
      (root) => {
        renderer.shadowMap.autoUpdate = true;
        renderer.shadowMap.render(casters, root as Scene, camera);
      },
    );
    const map = (casters[0] as DirectionalLight).shadow.map as WebGLRenderTarget | null;
    const was = renderer.getRenderTarget();
    renderer.setRenderTarget(map);
    try {
      for (const { o, depth } of wanted) {
        const own = o.material;
        o.material = depth;
        try {
          renderer.compile(only([o]), last, bare);
        } finally {
          o.material = own;
        }
      }
    } finally {
      renderer.setRenderTarget(was);
    }
    yield "work";
  }
}

/** The textures a material reads, also those that its own shader code adds. */
function texturesOf(renderer: WebGLRenderer, m: Material, into: Set<Texture>) {
  const take = (value: unknown) => {
    const t = value as Texture | null;
    if (t?.isTexture && !t.isRenderTargetTexture && t.version > 0 && t.image) into.add(t);
  };
  for (const value of Object.values(m)) take(value);
  const kept = renderer.properties.get(m) as { uniforms?: Record<string, { value?: unknown }> };
  for (const uniforms of [(m as ShaderMaterial).uniforms, kept.uniforms])
    for (const uniform of Object.values(uniforms ?? {})) {
      const value = uniform?.value;
      if (Array.isArray(value)) value.forEach(take);
      else take(value);
    }
}

/** Hands the shapes and textures of a scene to the graphics card. That needs no shader. */
export function* send(opened: Opened, tally: Tally): Work {
  const { renderer, camera, target, views } = opened;
  const things = thingsIn(opened).all;
  const textures = new Set<Texture>();
  for (const m of new Set(things.flatMap((o) => o.material))) texturesOf(renderer, m, textures);
  // Water only reflects in its own scene.
  const all = things.filter((o) => !isWater(o));
  tally.all = views.length + textures.size + Math.ceil(all.length / SENT);
  for (const view of views) {
    if (view.target) renderer.initRenderTarget(view.target);
    tally.done++;
    yield "work";
  }
  for (const texture of textures) {
    renderer.initTexture(texture);
    tally.done++;
    yield "work";
  }
  for (let i = 0; i < all.length; i += SENT) {
    dry(
      renderer,
      target,
      all.slice(i, i + SENT),
      () => {},
      (root) => {
        renderer.shadowMap.autoUpdate = false;
        renderer.render(root, camera);
      },
    );
    tally.done++;
    yield "work";
  }
}

type Paced = Generator<"work" | "wait", void>;
/** Milliseconds of looking at a fence in every turn of the page before a timer takes over. */
const EAGER = 30;
let eagerUntil = 0;
/** Whether the wait just asked for is a short one for the graphics card. */
export const isEager = () => performance.now() < eagerUntil;
/** Draws that may be under way on the graphics card at the same time. */
const UNDER_WAY = 4;

/** Keeps a few draws under way, so that the page neither stops for the card nor floods it. */
export class Queue {
  private readonly open: { fence: WebGLSync; done: () => void }[] = [];
  constructor(private readonly gl: WebGL2RenderingContext) {}

  /** What was drawn until now is under way. `done` runs once the card has finished it. */
  *push(done: () => void = () => {}): Paced {
    const { gl } = this;
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!fence) {
      done();
      return;
    }
    gl.flush();
    this.open.push({ fence, done });
    this.look();
    if (this.open.length >= UNDER_WAY) yield* this.until(UNDER_WAY - 1);
  }
  /** Waits for all that is under way. */
  *drain(): Paced {
    yield* this.until(0);
  }
  private look() {
    const { gl, open } = this;
    while (open.length && gl.clientWaitSync(open[0].fence, 0, 0) !== gl.TIMEOUT_EXPIRED) {
      const { fence, done } = open.shift()!;
      gl.deleteSync(fence);
      done();
    }
  }
  private *until(most: number): Paced {
    const until = performance.now() + EAGER;
    this.look();
    while (this.open.length > most) {
      eagerUntil = until;
      yield "wait";
      this.look();
    }
  }
  drop() {
    for (const { fence } of this.open.splice(0)) this.gl.deleteSync(fence);
  }
}

/** Waits until the graphics card has done all it was given, without stopping the page. */
export function* settled(gl: WebGL2RenderingContext): Paced {
  const queue = new Queue(gl);
  try {
    yield* queue.push();
    yield* queue.drain();
  } finally {
    queue.drop();
  }
}

/** Things in one piece once every shader has drawn. */
const REST = 48;

/** What the driver builds anew at the first draw: a shader, its target and how it blends. */
function pipelineOf(renderer: WebGLRenderer, m: Material, target: number) {
  const kept = renderer.properties.get(m) as { currentProgram?: { id: number } };
  const blend = m.transparent
    ? [m.blending, m.blendSrc, m.blendDst, m.blendSrcAlpha, m.blendDstAlpha, m.premultipliedAlpha]
    : [];
  return [kept.currentProgram?.id, target, m.colorWrite, ...blend].join();
}

/**
 * Draws each thing once. The first draw with a shader makes the driver build more, so one thing
 * for each shader and target goes first, a few at a time. The rest follows in larger pieces.
 */
export function* drawPaced(stage: Stage, tally: Tally): Paced {
  const { renderer, scene, views } = stage;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const all = stage.all as Drawn[];
  const known = new Set<string>();
  const rounds: { draw: Stage["sets"][number]["draw"]; first: Drawn[]; rest: Drawn[][] }[] = [];
  // The water draws along with everything, so it goes first by itself.
  const sorted = [...all.filter(isWater), ...all.filter((o) => !isWater(o))];
  for (const set of stage.sets) {
    set.shine();
    const first: Drawn[] = [];
    const rest: Drawn[] = [];
    const fresh = new Set<Drawn>();
    for (const [k, view] of views.entries()) {
      const was = renderer.getRenderTarget();
      renderer.setRenderTarget(view.target);
      try {
        for (const o of oneOfEach(sorted.filter((o) => o.layers.test(view.camera.layers)))) {
          // Others keep the shader they got first.
          if (rounds.length === 0 || [o.material].flat().some(followsLights))
            renderer.compile(only([o]), view.camera, scene);
          for (const m of [o.material].flat()) {
            const key = pipelineOf(renderer, m, k);
            if (known.has(key)) continue;
            known.add(key);
            fresh.add(o);
          }
        }
      } finally {
        renderer.setRenderTarget(was);
      }
      yield "work";
    }
    // Each kind of shadow under these lights.
    if (renderer.shadowMap.enabled)
      for (const o of sorted) {
        if (!o.castShadow || !o.layers.test(stage.camera.layers)) continue;
        const cut = [o.material].flat()[0] as MeshDepthMaterial;
        const key = `shadow ${rounds.length} ${kindOf(o)} ${cut.side} ${!!cut.map} ${cut.alphaTest > 0}`;
        if (known.has(key)) continue;
        known.add(key);
        fresh.add(o);
      }
    for (const o of sorted) (fresh.has(o) ? first : rest).push(o);
    const pieces: Drawn[][] = [];
    for (let i = 0; i < rest.length; i += REST) pieces.push(rest.slice(i, i + REST));
    rounds.push({ draw: set.draw, first, rest: pieces });
  }
  // A first draw costs far more than one of the rest.
  const weight = 8;
  tally.all = rounds.reduce((sum, r) => sum + r.first.length * weight + r.rest.length, 0);
  const queue = new Queue(gl);
  const count = (n: number) => () => {
    tally.done += n;
  };
  try {
    for (const [i, set] of stage.sets.entries()) {
      const { draw, first, rest } = rounds[i];
      // The shadow map takes the number of lights counted last, so count those of this set.
      set.shine();
      renderer.compile(only([]), stage.camera, scene);
      // One water is enough to reflect through. The others are drawn in their own turn.
      const mirror = views.length > 1 ? sorted.filter(isWater).slice(0, 1) : [];
      const one = (some: Drawn[]) =>
        draw(some.some((o) => o.layers.isEnabled(1)) ? [...mirror, ...some] : some, false);
      for (const o of first) {
        one([o]);
        yield* queue.push(count(weight));
        yield "work";
      }
      yield* queue.drain();
      for (const some of rest) {
        one(some);
        yield* queue.push(count(1));
        yield "work";
      }
    }
    yield* queue.drain();
  } finally {
    queue.drop();
  }
}

/** Draws what shows in a scene at full size, a few things at a time. */
export function* inParts(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  draw: () => void,
  tally: Tally,
): Paced {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const shown: { o: Drawn; mask: number }[] = [];
  const water: { o: Drawn; mask: number }[] = [];
  scene.traverseVisible((thing) => {
    const o = thing as Drawn;
    if (!o.geometry || !o.material || o.layers.mask === 0) return;
    if (isWater(o)) water.push({ o, mask: o.layers.mask });
    else if (o.layers.test(camera.layers) || o.layers.isEnabled(1))
      shown.push({ o, mask: o.layers.mask });
  });
  // What the water reflects comes first, together with the water.
  shown.sort((a, b) => Number(b.o.layers.isEnabled(1)) - Number(a.o.layers.isEnabled(1)));
  tally.all = Math.ceil(shown.length / PART);
  // The bounds of each shape, which the first whole picture would measure all at once.
  for (const { o } of shown) {
    const many = o as unknown as InstancedMesh;
    if (many.boundingSphere !== undefined) {
      if (many.boundingSphere !== null) continue;
      many.computeBoundingSphere();
    } else {
      if (o.geometry.boundingSphere !== null) continue;
      o.geometry.computeBoundingSphere();
    }
    yield "work";
  }
  const queue = new Queue(gl);
  try {
    for (const { o } of shown) o.layers.mask = 0;
    for (let i = 0; i < shown.length; i += PART) {
      const some = shown.slice(i, i + PART);
      const reflects = some.some(({ o }) => o.layers.isEnabled(1)) || i === 0;
      for (const { o, mask } of water) o.layers.mask = reflects ? mask : 0;
      for (const { o, mask } of some) o.layers.mask = mask;
      draw();
      for (const { o } of some) o.layers.mask = 0;
      yield* queue.push(() => {
        tally.done++;
      });
      yield "work";
    }
    yield* queue.drain();
  } finally {
    queue.drop();
    for (const { o, mask } of [...shown, ...water]) o.layers.mask = mask;
  }
}
const PART = 32;
