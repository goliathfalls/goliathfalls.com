import { expect, test } from "bun:test";
import {
  type Camera,
  Color,
  DirectionalLight,
  Group,
  type Light,
  Mesh,
  type Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Scene,
  type WebGLRenderer,
} from "three";
import { tide } from "../src/render/look/tide";

test("the reflection sees every light, also one that came later, and only those of the sky shine", () => {
  const scene = new Scene();
  const sun = new DirectionalLight();
  sun.castShadow = true;
  const lamp = new PointLight("#ffffff", 3);
  const hunter = new Group().add(lamp);
  const { material, pool } = tide(new Color());
  const water = new Mesh(new PlaneGeometry(), material);
  pool(water);
  scene.add(sun, hunter, water);

  let seen: [Object3D, number][] = [];
  const renderer = {
    shadowMap: { autoUpdate: true },
    info: { autoReset: true },
    getRenderTarget: () => null,
    setRenderTarget() {},
    render(_: Scene, mirror: Camera) {
      seen = [];
      scene.traverse((o) => {
        if ("isLight" in o && o.layers.test(mirror.layers)) seen.push([o, (o as Light).intensity]);
      });
    },
  } as unknown as WebGLRenderer;
  const draw = () =>
    water.onBeforeRender(
      renderer,
      scene,
      new PerspectiveCamera(),
      water.geometry,
      material,
      hunter,
    );

  draw();
  expect(seen).toEqual([
    [sun, 1],
    [lamp, 0],
  ]);
  // Preparing a scene gives each thing its layers back, and a new hunter brings a lamp.
  sun.layers.set(0);
  const other = new PointLight("#ffffff", 5);
  scene.add(new Group().add(other));
  draw();
  expect(seen).toEqual([
    [sun, 1],
    [lamp, 0],
    [other, 0],
  ]);
  expect([lamp.intensity, other.intensity]).toEqual([3, 5]);
});
