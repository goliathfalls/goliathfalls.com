import {
  AdditiveBlending,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  PointLight,
  type Scene,
  ShaderMaterial,
} from "three";
import { random } from "../../sim/boxes";
import type { Good } from "../../sim/goods";
import type { Deposit } from "../../sim/hollow";
import { comesOn } from "../prepare";
import { glow } from "../shapes";
import { halo } from "./coast";
import { paint, Sculpt, tau } from "./sculpt";

const SHINE: Record<Good, string> = {
  timber: "#ffb469",
  stone: "#cfe6ff",
  bronze: "#5ff0c0",
  hide: "#ffd9b0",
  oil: "#ffcf3f",
};
/** Two colours in turn. Lamp oil and hide borrow the shape of bronze until they get their own. */
const COLOURS: Record<Good, readonly [string, string]> = {
  timber: ["#7c5942", "#a87852"],
  stone: ["#a9bcc9", "#e9eef0"],
  bronze: ["#d9a94e", "#3f9a80"],
  hide: ["#7a5a45", "#a98a6c"],
  oil: ["#ffb52e", "#6b3d1a"],
};

/** Goods grown into the wall: a driftwood knot, a pale crystal or a cluster of old bronze. */
export function deposit(scene: Scene, d: Deposit) {
  const s = new Sculpt();
  const rand = random(d.area * 31 + Math.round(d.box.pos.x * 7));
  const big = d.high ? 1.35 : 1;
  for (let i = 0; i < 9; i++) {
    const turn = (i * tau) / 9 + rand() * 0.5;
    const out = (i % 3 ? 0.75 : 0.25) * big;
    const x = Math.sin(turn) * out;
    const z = Math.cos(turn) * out;
    const h = (1.1 + rand() * 1.5) * big * (i % 3 ? 0.8 : 1.25);
    if (d.good === "timber")
      s.sweep(
        COLOURS.timber[i % 2],
        [
          [x * 0.5, -1.2, z * 0.5, 0.3],
          [x, h * 0.3 - 0.7, z, 0.26],
          [x * 1.9, h - 0.8, z * 1.9, 0.05],
        ],
        5,
      );
    else
      s.loft(
        COLOURS[d.good][i % 2],
        [
          [-1.3, 0.34 * big, 0.3 * big, x * 0.6, z * 0.6],
          [h * 0.45 - 0.9, 0.38 * big, 0.3 * big, x * 1.1, z * 1.1],
          [h - 0.7, 0, 0, x * 1.7, z * 1.7],
        ],
        d.good === "stone" ? 5 : 4,
      );
  }
  const group = new Group();
  const body = s.mesh(paint());
  const shine = halo(glow(), 5 * big, SHINE[d.good]);
  group.add(body, shine);
  group.position.copy(d.box.pos);
  scene.add(group);
  if (d.high) {
    // A root holds it out from the bank, where only a hook can reach it.
    const root = new Sculpt();
    const side = Math.sign(d.box.pos.x);
    const { x, y, z } = d.box.pos;
    root.sweep("#4b3a37", [
      [x, y - 1.1, z, 0.5],
      [x + side * 4, y - 1.6, z + 1, 0.75],
      [x + side * 11, y - 0.4, z + 2, 1.1],
      [x + side * 20, y - 5, z + 3, 1.9],
    ]);
    scene.add(root.mesh(paint()));
  }
  let health = d.health;
  let shake = 0;
  return (dt: number, time: number) => {
    if (d.health < health) shake = 1;
    health = d.health;
    shake = Math.max(0, shake - dt * 4);
    group.visible = d.health > 0;
    body.rotation.z = Math.sin(time * 55) * 0.11 * shake;
    shine.material.opacity = 0.34 + 0.14 * Math.sin(time * 2.6 + d.box.pos.x) + shake * 0.5;
  };
}

/** Daylight falling through the dead body. Standing in it means: the way out is here. */
export function shaft(radius: number, height: number, color = "#ffe2a6") {
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    uniforms: { time: { value: 0 }, strength: { value: 1 } },
    vertexShader:
      "varying vec2 q; varying float rim; void main(){ q=uv; vec4 p=modelViewMatrix*vec4(position,1.); rim=abs(dot(normalize(normalMatrix*normal),normalize(p.xyz))); gl_Position=projectionMatrix*p; }",
    fragmentShader: `varying vec2 q; varying float rim; uniform float time,strength;
      void main(){
        float band=.72+.28*sin(q.x*44.+sin(time*.6+q.y*3.)*1.6);
        float a=pow(1.-q.y,1.35)*band*strength*smoothstep(.0,.75,rim)*.3;
        gl_FragColor=vec4(vec3(${color === "#ffe2a6" ? "1.,.82,.5" : "1.,.66,.25"})*a,a);
      }`,
  });
  const group = new Group();
  const beam = new Mesh(
    new CylinderGeometry(radius * 0.62, radius, height, 36, 1, true).translate(0, height / 2, 0),
    material,
  );
  const ring = new Mesh(
    new CylinderGeometry(radius, radius, 0.16, 48, 1, true).translate(0, 0.14, 0),
    new MeshBasicMaterial({ color, side: DoubleSide, transparent: true, opacity: 0.9 }),
  );
  const light = new PointLight(color, 130, radius * 7, 1.6);
  light.position.y = 4;
  group.add(beam, ring, light);
  return { group, material };
}

/** The split on the giant's back: torn stone around a warm opening, and a light to find it by. */
export function mouth() {
  const s = new Sculpt();
  const rand = random(19);
  for (let i = 0; i < 13; i++) {
    const a = (i * tau) / 13;
    const x = Math.sin(a) * 3.6;
    const z = Math.cos(a) * 4.6;
    const h = 1.3 + rand() * 2.7;
    s.loft(
      i % 2 ? "#8f8b7c" : "#6d6a63",
      [
        [-1.6, 1.3, 1.1, x, z],
        [h * 0.4, 1, 0.8, x * 1.1, z * 1.1],
        [h, 0, 0, x * 1.4, z * 1.4],
      ],
      5,
    );
  }
  const { group, material } = shaft(3.4, 95, "#ffb04a");
  const fire = halo(glow(), 13, "#ff9a2e");
  fire.position.y = 1;
  group.add(s.mesh(paint()), fire);
  comesOn(group);
  return { group, material };
}
