import {
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  RepeatWrapping,
  SRGBColorSpace,
} from "three";
import { random } from "../../sim/boxes";
import { T } from "../../sim/tuning";
import { block } from "./masonry";
import { hullWood } from "./salt";
import { forMany, type Point, paint, Sculpt, tau } from "./sculpt";

const tar = "#302830",
  iron = "#4b4143",
  oak = "#936b52",
  brass = "#d2a778";
const radius = T.keelpicker.radius;
function polar(x: number, r: number, a: number): Point {
  return [x, r * Math.cos(a), r * Math.sin(a)];
}

// Revolve the ship's hull around X as a single skin. All ribs share this centre, even
// as they pass the corners of the eight rim boxes.
function band(s: Sculpt, x: number, r: number, w: number, h: number, color: string, n = 72) {
  const loop = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
    [0, 0],
  ];
  s.grid(
    n,
    4,
    (u, _v, _i, j) => {
      const [a, b] = loop[j];
      return [polar(x + (a - 0.5) * w, r + (b - 0.5) * h, u * tau), color, j === 0 ? 0.55 : 1];
    },
    16,
  );
}

function repeat(s: Sculpt, count: number, offset = 0, wood = false) {
  const mesh = wood ? hullWood(s) : s.mesh(forMany(paint()));
  const m = new InstancedMesh(mesh.geometry, mesh.material, count),
    o = new Object3D();
  for (let i = 0; i < count; i++) {
    o.rotation.x = (tau * (i + offset)) / count;
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
    if (wood) m.setColorAt(i, new Color().setScalar(0.72 + 0.34 * Math.sin(7.23 * i)));
  }
  m.receiveShadow = true;
  return m;
}

// The lamps and the reveals share a mipmapped strip. At speed even subpixel windows
// contribute their share of light instead of popping on and off as the rim turns.
function galleries() {
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = 64;
  const c = canvas.getContext("2d")!,
    rand = random(572);
  c.fillStyle = "#201c23";
  c.fillRect(0, 0, 2048, 64);
  for (let i = 0; i < 96; i++) {
    const x = (i * 2048) / 96;
    c.fillStyle = i % 4 ? "#58443b" : "#947461";
    c.fillRect(x, 0, 3, 64);
    c.fillStyle = "#0d0e18";
    c.fillRect(x + 4, 6, 16, 54);
    c.fillStyle = rand() < 0.52 ? "#35282b" : rand() < 0.6 ? "#ff9b36" : "#ffda85";
    c.fillRect(x + 7, 17, 9, 29);
    c.fillStyle = "#422a29";
    c.fillRect(x + 11, 14, 1.8, 40);
    c.fillRect(x + 5, 25, 14, 4);
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.wrapS = RepeatWrapping;
  map.anisotropy = 4;
  const material = new MeshBasicMaterial({ map, side: DoubleSide });
  const s = new Sculpt();
  for (const side of [-1, 1]) {
    for (const r of [30.4, 34.4, 40.5])
      s.grid(128, 1, (u, v) => [polar(side * 12.54, r + (v - 0.5) * 2.13, u * tau), "#ffffff"]);
    for (const x of [2.4, 10.1])
      s.grid(128, 1, (u, v) => [polar(side * (x + (v - 0.5) * 2.42), 28.21, u * tau), "#ffffff"]);
  }
  // The UVs in each ring cover a whole deck. Stagger the lit bays between decks.
  const geo = s.geometry(),
    uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) + Math.floor(i / 258) * 0.071);
  return new Mesh(geo, material);
}

function derrick() {
  const s = new Sculpt();
  const beam = (a: Point, b: Point, r: number, c = iron) =>
    s.sweep(
      c,
      [
        [...a, r],
        [...b, r],
      ],
      4,
    );
  for (const side of [-1, 1]) {
    const x = side * 12.6;
    block(s, tar, x, 43.8, 0, 3.8, 2.4, 4.2);
    block(s, brass, x, 45, 0, 4, 0.26, 4.4);
    for (const z of [-1, 1]) {
      beam([x - 1, 45, z], [x, 50, 0], 0.22);
      beam([x + 1, 45, z], [x, 50, 0], 0.22);
      beam([x, 46, z], [x + side * 7.7, 51, z * 0.29], 0.18);
      beam([x, 50, 0], [x + side * 7.7, 51, z * 0.29], 0.089);
      beam([x, 46, z], [x + side * 7.7, 50.4, z * 0.29], 0.082);
    }
    for (let i = 0; i < 6; i++)
      beam(
        [x + side * (i + 1), 46.3 + i * 0.58, 1 - i * 0.1],
        [x + side * (i + 1.6), 47 + i * 0.62, 1 - i * 0.1],
        0.11,
        brass,
      );
    beam([x + side * 7.7, 51, 0], [x + side * 7.7, 44, 0], 0.08);
    block(s, brass, x + side * 7.7, 43.7, 0, 0.68, 1.14, 0.68);
  }
  return repeat(s, 7, 0.21);
}

export function harbour() {
  const group = new Group(),
    hull = new Sculpt(),
    rib = new Sculpt(),
    plank = new Sculpt(),
    flags = new Sculpt(),
    rand = random(492);
  const core = new Sculpt();
  band(core, 0, radius - 8.6, 24.8, 16, tar, 96);
  for (const side of [-1, 1]) {
    for (const [r, w] of [
      [28.7, 0.67],
      [32, 0.46],
      [36.2, 0.7],
      [39, 0.51],
      [42, 0.42],
      [44, 0.68],
    ]) {
      band(hull, side * 12.56, r, 1.95, w, oak);
      hull.grid(72, 1, (u, v) => [polar(side * 13.58, r + 0.02 + 0.14 * v, u * tau), brass], 16);
    }
    for (const x of [0, 4.8, 9.7]) if (side > 0 || x) band(hull, side * x, 28.27, 0.64, 0.77, oak);
    // The ends of salvaged hull strakes rise in pairs framing the quays.
    for (const z of [-0.61, 0.61]) {
      rib.sweep(
        oak,
        [
          [side * 11, 27.7, z, 0.48],
          [side * 13, 28.6, z, 0.6],
          [side * 13.12, 35, z, 0.52],
          [side * 12.67, 43, z, 0.44],
          [side * 11.4, 44.7, z, 0.58],
        ],
        4,
      );
    }
    for (const r of [29.1, 36.9, 42.7]) {
      block(rib, iron, side * 13.34, r, 0, 0.52, 0.62, 3.1);
      rib.grid(1, 1, (u, v) => [[side * 13.65, r + (u - 0.5) * 0.37, (v - 0.5) * 0.65], brass]);
    }
    // A hawser sags between successive ribs. The lamp hangs from the
    // iron clamp, clear of the cargo deck and the hunter's running line.
    rib.grid(8, 3, (u, v) => {
      const a = (tau * u) / 27;
      return [
        polar(
          side * (13.66 + 0.097 * Math.cos(tau * v)),
          37 - 0.85 * Math.sin(u * Math.PI) + 0.097 * Math.sin(tau * v),
          a,
        ),
        "#bb8b55",
      ];
    });
    block(rib, iron, side * 13.8, 37.24, 0, 0.81, 0.19, 0.98);
    block(rib, iron, side * 13.8, 36.41, 0, 0.73, 0.16, 0.74);
    // The narrow gallery rails are continuous between the upright posts.
    for (const r of [31.13, 35.18]) {
      hull.grid(72, 1, (u, v) => [polar(side * 13.37, r + 0.15 * v, u * tau), brass], 16);
      for (const z of [-2, 2]) block(rib, oak, side * 13.36, r + 0.43, z, 0.15, 1.06, 0.16);
    }
  }
  // The barrel is built of twelve curved staves per sector with sunk
  // caulking between them. The iron running strips ride just above the wood.
  plank.grid(24, 10, (u, v, i, j) => [
    polar((u - 0.5) * 25.4, radius + (i % 2 ? 0.02 : -0.32), (tau * v) / 8),
    i % 2 ? "#ffeede" : "#b9aaa1",
    j === 0 || j === 10 ? 0.72 : 0.83 + 0.35 * rand(),
  ]);
  for (const x of [-10.2, -4.5, 4.5, 10.2]) {
    hull.grid(72, 1, (u, v) => [polar(x + (v - 0.5) * 0.72, radius + 0.12, u * tau), iron], 16);
    hull.grid(72, 1, (u, v) => [polar(x + 0.25 + v * 0.11, radius + 0.145, u * tau), brass], 16);
  }
  // Curved ribs pass across the ceiling between the two rows of lanterns.
  for (const z of [-0.32, 0.32])
    rib.sweep(
      oak,
      [
        [-12.6, 28.6, z, 0.43],
        [-10, 27.7, z, 0.39],
        [0, 27.3, z, 0.48],
        [10, 27.7, z, 0.39],
        [12.6, 28.6, z, 0.43],
      ],
      4,
    );
  for (let i = 0; i < 9; i++) {
    const a = (tau * (i + 0.58)) / 9,
      side = i % 2 ? -1 : 1;
    flags.sweep(
      oak,
      [
        [...polar(11 * side, 42, a), 0.19],
        [...polar(12 * side, 52, a), 0.08],
      ],
      5,
    );
    for (const k of [0, 1]) {
      const len = 6 + rand() * 12;
      flags.grid(17, 2, (u, v) => [
        polar(
          side * (11.9 + Math.sin(10 * u) * 0.74 + 1.8 * u),
          51.8 - 0.93 * k - 0.98 * v * (1 - u) - 2 * u + Math.sin(12 * u) * 0.6,
          a - (u * len) / 51,
        ),
        v > 0.5 ? "#8e2227" : "#d64236",
      ]);
    }
  }
  const glass = new Sculpt();
  for (let i = 0; i < 27; i++)
    for (const side of [-1, 1]) {
      glass.grid(4, 1, (u, v) => [
        polar(
          side * (13.8 + 0.32 * Math.cos(u * tau)),
          36.47 + 0.71 * v,
          (tau * (i + 0.5)) / 27 + 0.008 * Math.sin(u * tau),
        ),
        v ? "#fff1c6" : "#ff8b22",
      ]);
    }
  const lanterns = glass.mesh(new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }));
  lanterns.castShadow = false;
  const shell = hull.mesh(paint()),
    lamps = galleries(),
    cloth = flags.mesh(paint());
  shell.castShadow = cloth.castShadow = false;
  group.add(
    core.mesh(paint()),
    shell,
    repeat(plank, 8, 0, true),
    repeat(rib, 27, 0.5),
    lamps,
    lanterns,
    derrick(),
    cloth,
  );
  const live = new Color().setScalar(1.68),
    dark = new Color().setScalar(0.09);
  return {
    group,
    draw(dead: boolean) {
      lamps.material.color.copy(dead ? dark : live);
      lanterns.material.color.setScalar(dead ? 0.03 : 2.5);
    },
  };
}
