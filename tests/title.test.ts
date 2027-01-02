import { expect, test } from "bun:test";
import "../e2e/faults/canvas";
import {
  Color,
  DirectionalLight,
  InstancedMesh,
  type Material,
  Mesh,
  PerspectiveCamera,
  Scene,
  type WebGLRenderer,
} from "three";
import { CampLook } from "../src/render/camp";
import { GiantLook } from "../src/render/giant";
import { seaMist } from "../src/render/look/coast";
import { forMany, paint } from "../src/render/look/sculpt";
import { tide } from "../src/render/look/tide";
import { RuntsLook } from "../src/render/runts";
import { Giant } from "../src/sim/giant";

test("no material goes between single and instanced meshes, where each change looks for its shader", () => {
  const scene = new Scene();
  new GiantLook(scene, new Giant(), () => {}, true);
  new CampLook(scene);
  new RuntsLook(scene, () => {});
  const kinds = new Map<Material, Set<string>>();
  scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const kind = !(o instanceof InstancedMesh) ? "single" : o.instanceColor ? "coloured" : "many";
    for (const m of [o.material].flat()) kinds.set(m, (kinds.get(m) ?? new Set()).add(kind));
  });
  expect(kinds.has(paint())).toBe(true);
  expect([...kinds.values()].filter((k) => k.size > 1)).toEqual([]);
});

test("the material for many is drawn with the same shader, and made once", () => {
  const stone = seaMist(paint());
  const many = forMany(stone);
  expect(many).not.toBe(stone);
  expect(many.customProgramCacheKey()).toBe(stone.customProgramCacheKey());
  expect(forMany(stone)).toBe(many);
});

test("the sea keeps its reflection while the title holds it, and else draws it in every picture", () => {
  const { material, pool } = tide(new Color());
  const water = new Mesh();
  pool(water);
  const scene = new Scene();
  const sun = new DirectionalLight();
  sun.castShadow = true;
  scene.add(sun);
  let drawn = 0;
  const renderer = {
    shadowMap: {},
    info: {},
    getRenderTarget: () => null,
    setRenderTarget() {},
    render: () => drawn++,
  } as unknown as WebGLRenderer;
  const lens = new PerspectiveCamera();
  const picture = () =>
    water.onBeforeRender(renderer, scene, lens, water.geometry, material, null as never);
  picture();
  picture();
  expect(drawn).toBe(2);
  material.userData.isHeld = true;
  picture();
  expect(drawn).toBe(2);
});

test("in the title the giant is not placed anew, and in the hunt it is", () => {
  const scene = new Scene();
  const giant = new Giant();
  const look = new GiantLook(scene, giant, () => {}, true);
  look.draw(1 / 60, 0);
  const at = scene.children.map((o) => o.position.clone());
  for (const part of giant.parts) part.pos.x += 5;
  look.draw(1 / 60, 1, true);
  expect(scene.children.every((o, i) => o.position.equals(at[i]))).toBe(true);
  look.draw(1 / 60, 1);
  expect(scene.children.every((o, i) => o.position.equals(at[i]))).toBe(false);
});
