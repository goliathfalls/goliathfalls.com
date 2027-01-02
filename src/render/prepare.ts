import {
  type BatchedMesh,
  type BufferGeometry,
  type Camera,
  DoubleSide,
  type InstancedBufferGeometry,
  type InstancedMesh,
  type Material,
  Object3D,
  type Scene,
  type Sphere,
  Vector4,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three";

type Drawn = Object3D & {
  isLight?: boolean;
  isInstancedMesh?: boolean;
  isBatchedMesh?: boolean;
  geometry: BufferGeometry;
  material: Material | Material[];
  boundingSphere?: Sphere | null;
};
interface View {
  camera: Camera;
  target: WebGLRenderTarget | null;
}

/** Lights that stay hidden until a later part of the game. */
const later = new WeakSet<Object3D>();
const mirrors = new WeakMap<Object3D, View>();

/**
 * Three.js builds every lit shader again for each number of lights, and a driver that sees them for
 * the first time takes seconds. So a light that goes out keeps its place, with no strength. Only
 * those of a later part of the game may hide until it begins. Name them here, and the shaders for
 * that part are built ahead. All of them have to come on together.
 */
export function comesOn(holder: Object3D) {
  holder.traverse((o) => {
    if ((o as Drawn).isLight) later.add(o);
  });
}
/** Water that draws the scene a second time, through a camera of its own. */
export function reflects(water: Object3D, camera: Camera, target: WebGLRenderTarget) {
  mirrors.set(water, { camera, target });
}

/**
 * Whether Three.js looks for another shader when the number of lights changes. Others keep the
 * first one they got. Should one be missed here, the draw below still builds it.
 */
export function followsLights(m: Material) {
  const kind = m as Material & { isMeshStandardMaterial?: boolean; lights?: boolean };
  if (kind.isMeshStandardMaterial || kind.lights) return true;
  return m.transparent && m.side === DoubleSide && !m.forceSinglePass;
}

function isShown(o: Object3D | null): boolean {
  for (; o; o = o.parent) if (!o.visible) return false;
  return true;
}

/** The sets of lights that can shine in this scene from now on. The present one comes last. */
function lightSets(scene: Scene) {
  const lights: Object3D[] = [];
  scene.traverse((o) => {
    if ((o as Drawn).isLight) lights.push(o);
  });
  const now = new Set(lights.filter(isShown));
  const then = new Set(lights.filter((l) => now.has(l) || later.has(l)));
  return { lights, sets: then.size > now.size ? [then, now] : [now] };
}

function* pieces<T>(list: T[], size: number) {
  // Nothing at all is one empty piece.
  for (let i = 0; i === 0 || i < list.length; i += size) yield list.slice(i, i + size);
}

/** Does something with the renderer and gives it back as it was. */
function lend(renderer: WebGLRenderer, target: WebGLRenderTarget | null, work: () => void) {
  const was = renderer.getRenderTarget();
  const shadows = renderer.shadowMap.autoUpdate;
  const checks = renderer.debug?.checkShaderErrors;
  const viewport = renderer.getViewport(new Vector4());
  try {
    renderer.setRenderTarget(target);
    work();
  } finally {
    renderer.shadowMap.autoUpdate = shadows;
    if (renderer.debug) renderer.debug.checkShaderErrors = checks;
    renderer.setViewport(viewport);
    renderer.setRenderTarget(was);
  }
}

/** Asks the driver about one shader at a time, until all are built. Asking does not wait for it. */
function* built(renderer: WebGLRenderer): Generator<"work" | "wait", void> {
  // The types of Three.js leave `isReady` out.
  const now = () => (renderer.info.programs ?? []) as unknown as { isReady(): boolean }[];
  for (const p of [...now()]) {
    // One that was thrown away meanwhile never gets ready.
    while (now().includes(p) && !p.isReady()) yield "wait";
    yield "work";
  }
}

/** Draws everything in a scene once, all in one go. See `drawInPieces`. */
export function drawAll(renderer: WebGLRenderer, scene: Scene, camera: Camera) {
  const target = renderer.getRenderTarget();
  for (const _ of drawInPieces(renderer, scene, camera, target, Number.POSITIVE_INFINITY));
}

/**
 * Builds every shader a scene can need and draws each thing in it once, hidden or not, into one
 * pixel of `target`. Shadows and reflections come along. Afterwards the scene is as it was.
 *
 * Each piece takes `size` things. Between two pieces other scenes may be drawn, but not this one.
 * It says "wait" while the driver still builds shaders: whoever goes on at once waits for it.
 * Call `return()` on it to stop early.
 */
export function* drawInPieces(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  target: WebGLRenderTarget | null,
  size: number,
): Generator<"work" | "wait", void> {
  const { lights, sets } = lightSets(scene);
  const shine = (set: Set<Object3D>) => {
    for (const light of lights) light.visible = set.has(light);
  };
  const undo: (() => void)[] = [];
  const keep = <O extends object, K extends keyof O>(o: O, k: K, value: O[K] = o[k]) => {
    const was = o[k];
    undo.push(() => {
      o[k] = was;
    });
    o[k] = value;
  };
  /** Something that shows nothing now still has to be drawn once. */
  const fill = (o: Drawn) => {
    const g = o.geometry as InstancedBufferGeometry;
    if (g.drawRange.count <= 0) g.setDrawRange(0, 6);
    if (o.isInstancedMesh) {
      const many = o as unknown as InstancedMesh;
      if (many.count === 0 && many.instanceMatrix.count > 0) many.count = 1;
    }
    if (g.isInstancedBufferGeometry && g.instanceCount === 0) g.instanceCount = 1;
  };
  const views: View[] = [{ camera, target }];
  const all: Drawn[] = [];
  const masks = new Map<Drawn, number>();
  const waters: Drawn[] = [];
  try {
    scene.traverse((thing) => {
      const o = thing as Drawn;
      keep(o, "visible", true);
      keep(o.layers, "mask");
      const g = o.geometry;
      if (!g || !o.material) return;
      all.push(o);
      masks.set(o, o.layers.mask);
      keep(o, "frustumCulled", false);
      // Bounds taken before a shape has moved into place would hide it later.
      keep(g, "boundingSphere");
      keep(g, "boundingBox");
      if (o.boundingSphere !== undefined) keep(o, "boundingSphere");
      keep(g.drawRange, "start");
      keep(g.drawRange, "count");
      if (o.isInstancedMesh) keep(o as unknown as InstancedMesh, "count");
      if ((g as InstancedBufferGeometry).isInstancedBufferGeometry)
        keep(g as InstancedBufferGeometry, "instanceCount");
      if (o.isBatchedMesh) keep(o as unknown as BatchedMesh, "perObjectFrustumCulled", false);
      else if (o.onBeforeRender !== Object3D.prototype.onBeforeRender) {
        const before = o.onBeforeRender;
        keep(o, "onBeforeRender", (...args) => {
          before.apply(o, args);
          fill(o);
        });
      }
      for (const m of Array.isArray(o.material) ? o.material : [o.material])
        if (!m.visible) keep(m, "visible", true);
      fill(o);
      const mirror = mirrors.get(o);
      if (mirror) {
        views.push(mirror);
        waters.push(o);
      }
    });
    // The water only reflects while the sun casts shadows, and lends its lights to the mirror.
    const live = lights.some((l) => l.parent === scene && l.castShadow);
    if (!live) views.length = 1;
    else if (views.length > 1) for (const l of lights) l.layers.enable(1);
    // Asked for all at once, the driver builds the shaders side by side.
    // A material that does not follow the lights keeps the shader of its first draw.
    const asked = views.map(() => new Set<Material>());
    const plan = plans.get(scene);
    const opened = { renderer, scene, camera, target, views };
    const order = plan ? orderOf(sets) : { now: sets, later: [] };
    for (const set of [...order.now, ...order.later]) {
      if (plan && set === order.later[0]) yield* plan.between(opened, false);
      for (const [k, view] of views.entries()) {
        const had = asked[k];
        let seen = all.filter(
          (o) =>
            o.layers.test(view.camera.layers) &&
            (Array.isArray(o.material) || !had.has(o.material) || followsLights(o.material)),
        );
        if (plan) seen = oneOfEach(seen);
        for (const some of pieces(seen, size)) {
          // `compile` would also take parts that no camera ever draws.
          const only = {
            traverse(visit: (o: Object3D) => void) {
              for (const o of some) visit(o);
            },
            traverseVisible() {},
          } as unknown as Object3D;
          shine(set);
          lend(renderer, view.target, () => {
            for (const m of renderer.compile(only, view.camera, scene)) had.add(m);
          });
          counted(scene, () => {
            const count = (n: number) => Math.max(1, Math.ceil(n / size));
            let asks = 0;
            for (const v of views) {
              const each = oneOfEach(all.filter((o) => o.layers.test(v.camera.layers)));
              const lit = each.filter((o) => [o.material].flat().some(followsLights));
              asks += count(each.length) + (sets.length - 1) * count(lit.length);
            }
            return asks;
          });
          yield "work";
        }
      }
      if (plan?.shadows) {
        shine(set);
        yield* plan.shadows(opened);
      }
    }
    // Without pieces there is no later moment to come back in.
    if (plan) {
      plan.asked.done = plan.asked.all;
      yield* plan.between(opened, true);
    } else if (size < all.length) yield* built(renderer);
    // A draw builds what it needs however small it is. Without a graphics card, whole pictures
    // would take seconds here.
    const drawSome = (set: Set<Object3D>, some: Drawn[], wet = true) => {
      // The reflection only draws together with its water.
      const now = new Set(wet ? [...some, ...waters] : some);
      for (const o of all) o.layers.mask = now.has(o) ? masks.get(o)! : 0;
      shine(set);
      lend(renderer, target, () => {
        // Reading the error log of a shader takes 2 to 3 ms. In one go it is still read.
        if (size < all.length) renderer.debug.checkShaderErrors = false;
        const small = views.flatMap((view) => view.target ?? []);
        const were = small.map((t) => t.viewport.clone());
        for (const t of small) t.viewport.set(0, 0, 1, 1);
        if (!target) renderer.setViewport(0, 0, 1, 1);
        // Shadows come along each time: Three.js counts the lights for their shaders too.
        try {
          renderer.render(scene, camera);
        } finally {
          for (const [k, t] of small.entries()) t.viewport.copy(were[k]);
        }
      });
    };
    if (plan?.draw) {
      yield* plan.draw({
        ...opened,
        all,
        // In the order of the asking: an unlit material takes its shader at its first draw.
        sets: [...order.now, ...order.later].map((set) => ({
          shine: () => shine(set),
          draw: (some, wet) => drawSome(set, some as Drawn[], wet),
        })),
      });
      return;
    }
    for (const set of sets) {
      for (const some of pieces(all, size)) {
        drawSome(set, some);
        yield "work";
      }
    }
  } finally {
    for (let i = undo.length - 1; i >= 0; i--) undo[i]();
  }
}

/** How many pieces of some work are done, out of how many. */
export interface Tally {
  done: number;
  all: number;
}
/** A scene in the middle of `drawInPieces`, after all its shaders were asked for. */
export interface Opened {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: Camera;
  target: WebGLRenderTarget | null;
  /** The camera first, then each reflection. */
  views: View[];
}
/** Lets whoever runs `drawInPieces` count its pieces and decide what happens before it draws. */
export interface Plan {
  asked: Tally;
  drawn: Tally;
  /**
   * Runs once the shaders for now are asked for (`isAll` false), and again once those for after
   * the fall are too. Without any of those it runs only the second time.
   */
  between(opened: Opened, isAll: boolean): Generator<"work" | "wait", void>;
  /** Asks for the shaders of the shadow map under the lights that shine now. */
  shadows?(opened: Opened): Generator<"work", void>;
  /** Draws everything in place of the loop below. */
  draw?(stage: Stage): Generator<"work" | "wait", void>;
}
export interface Stage extends Opened {
  all: Object3D[];
  /**
   * The present set of lights first. `draw` draws these things into one pixel, and the water with
   * them unless `wet` is false.
   */
  sets: { shine(): void; draw(some: Object3D[], wet?: boolean): void }[];
}
/** `lightSets` puts the present set last. The one before it holds what comes on after the fall. */
function orderOf(sets: Set<Object3D>[]) {
  return { now: sets.slice(-1), later: sets.slice(0, -1) };
}
export const isWater = (o: Object3D) => mirrors.has(o);
const plans = new WeakMap<Scene, Plan>();
/** The next `drawInPieces` of this scene follows `plan`. */
export function planFor(scene: Scene, plan: Plan | null) {
  if (plan) plans.set(scene, plan);
  else plans.delete(scene);
}
function counted(scene: Scene, total: () => number) {
  const plan = plans.get(scene);
  if (!plan) return;
  if (plan.asked.all === 0) plan.asked.all = total();
  plan.asked.done++;
}
/** Many things share a material. Asking once for each kind of them is enough. */
export function oneOfEach<D extends Drawn>(list: D[]) {
  const known = new Map<Material, Set<string>>();
  return list.filter((o) => {
    if (Array.isArray(o.material)) return true;
    const { attributes: a, morphAttributes } = o.geometry;
    const kind = [
      o.type,
      // Crowds call themselves "Mesh" too.
      !!o.isInstancedMesh,
      !!o.isBatchedMesh,
      !!(o as unknown as InstancedMesh).instanceColor,
      !!a.normal,
      !!a.uv,
      a.color?.itemSize ?? 0,
      morphAttributes.position?.length ?? 0,
    ].join();
    let kinds = known.get(o.material);
    if (!kinds) {
      kinds = new Set();
      known.set(o.material, kinds);
    }
    if (kinds.has(kind)) return false;
    kinds.add(kind);
    return true;
  });
}
