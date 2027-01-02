import { expect, test } from "bun:test";
import {
  BoxGeometry,
  Group,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PointLight,
  Scene,
  Vector4,
  type WebGLRenderer,
} from "three";
import { comesOn, drawAll, drawInPieces } from "../src/render/prepare";

function stage() {
  const scene = new Scene();
  const material = new MeshStandardMaterial();
  const many = new InstancedMesh(new BoxGeometry(), material, 4);
  many.count = 0;
  const part = new Mesh(new BoxGeometry(), material);
  part.geometry.setDrawRange(3, 0);
  const holder = new Group();
  holder.visible = false;
  const lamp = new PointLight();
  comesOn(lamp);
  holder.add(part, lamp);
  scene.add(new PointLight(), many, holder);
  return { scene, many, part, holder, lamp };
}

const viewport = new Vector4(0, 0, 800, 600);
interface Program {
  isReady(): boolean;
}
function fake(render: (scene: Scene) => void, programs: Program[] = []) {
  return {
    shadowMap: { autoUpdate: true },
    debug: { checkShaderErrors: true },
    info: { programs },
    getRenderTarget: () => null,
    setRenderTarget() {},
    getViewport: (v: Vector4) => v.copy(viewport),
    setViewport(x: number | Vector4, y = 0, w = 0, h = 0) {
      if (x instanceof Vector4) viewport.copy(x);
      else viewport.set(x, y, w, h);
    },
    compile: () => new Set(),
    render,
  } as unknown as WebGLRenderer;
}

const lit = (scene: Scene) => {
  let n = 0;
  scene.traverseVisible((o) => {
    if (o instanceof PointLight) n++;
  });
  return n;
};

test("everything is drawn once for each set of lights, the present one last", () => {
  const { scene, many, part, holder } = stage();
  const seen: number[] = [];
  const renderer = fake((s) => {
    seen.push(lit(s));
    expect(viewport.toArray()).toEqual([0, 0, 1, 1]);
    expect(holder.visible).toBe(true);
    expect(part.frustumCulled).toBe(false);
    expect(many.count).toBe(1);
    expect(part.geometry.drawRange.count).toBeGreaterThan(0);
  });
  drawAll(renderer, scene, new PerspectiveCamera());
  expect(seen).toEqual([2, 1]);
  expect(viewport.toArray()).toEqual([0, 0, 800, 600]);
});

test("lights that come on later come on together, and one that is dark still counts", () => {
  const scene = new Scene();
  const dark = new PointLight("white", 0);
  const mouth = new PointLight();
  const portal = new PointLight();
  mouth.visible = portal.visible = false;
  for (const light of [mouth, portal]) comesOn(light);
  scene.add(dark, mouth, portal);
  const seen: number[] = [];
  const draw = () =>
    drawAll(
      fake((s) => seen.push(lit(s))),
      scene,
      new PerspectiveCamera(),
    );
  draw();
  expect(seen).toEqual([3, 1]);
  mouth.visible = portal.visible = true;
  draw();
  expect(seen).toEqual([3, 1, 3]);
});

for (const fails of [false, true])
  test(`the scene is put back as it was${fails ? ", also after an error" : ""}`, () => {
    const { scene, many, part, holder, lamp } = stage();
    const renderer = fake(() => {
      part.geometry.computeBoundingSphere();
      many.computeBoundingSphere();
      lamp.layers.enable(1);
      if (fails) throw new Error("no picture");
    });
    const run = () => drawAll(renderer, scene, new PerspectiveCamera());
    if (fails) expect(run).toThrow("no picture");
    else run();
    expect(holder.visible).toBe(false);
    expect(lamp.visible).toBe(true);
    expect(lamp.layers.mask).toBe(1);
    expect(part.frustumCulled).toBe(true);
    expect(many.count).toBe(0);
    expect(many.boundingSphere).toBeNull();
    expect(part.geometry.boundingSphere).toBeNull();
    expect(part.geometry.drawRange).toEqual({ start: 3, count: 0 });
  });

test("in pieces each thing is drawn alone, and between two pieces the renderer is as it was", () => {
  const { scene, many, part } = stage();
  const seen: string[] = [];
  const renderer = fake((s) => {
    const now: string[] = [];
    s.traverse((o) => {
      if (o instanceof Mesh && o.layers.mask) now.push(o === many ? "many" : "part");
    });
    seen.push(`${now} ${lit(s)}`);
    expect(renderer.debug.checkShaderErrors).toBe(false);
  });
  for (const _ of drawInPieces(renderer, scene, new PerspectiveCamera(), null, 1)) {
    expect(viewport.toArray()).toEqual([0, 0, 800, 600]);
    expect(renderer.shadowMap.autoUpdate).toBe(true);
    expect(renderer.debug.checkShaderErrors).toBe(true);
  }
  expect(seen).toEqual(["many 2", "part 2", "many 1", "part 1"]);
  expect([many.layers.mask, part.layers.mask]).toEqual([1, 1]);
});

test("nothing is drawn before the driver has built its shaders, and a lost shader holds up nothing", () => {
  const { scene } = stage();
  let drawn = 0;
  let isReady = false;
  const slow = { isReady: () => isReady };
  const lost = { isReady: () => false };
  const programs = [slow, lost];
  const work = drawInPieces(
    fake(() => drawn++, programs),
    scene,
    new PerspectiveCamera(),
    null,
    1,
  );
  let waits = 0;
  for (const what of work) {
    if (what !== "wait") continue;
    expect(drawn).toBe(0);
    if (++waits === 5) isReady = true;
    if (waits === 9) programs.pop();
    expect(waits).toBeLessThan(20);
  }
  expect(waits).toBe(9);
  expect(drawn).toBe(4);
});

test("stopped halfway, the scene is put back as it was", () => {
  const { scene, many, part, holder } = stage();
  const work = drawInPieces(
    fake(() => {}),
    scene,
    new PerspectiveCamera(),
    null,
    1,
  );
  for (let i = 0; i < 6; i++) work.next();
  expect(holder.visible).toBe(true);
  work.return();
  expect(holder.visible).toBe(false);
  expect(many.count).toBe(0);
  expect(part.layers.mask).toBe(1);
});
