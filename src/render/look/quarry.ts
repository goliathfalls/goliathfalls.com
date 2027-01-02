import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  type Material,
  Object3D,
  Points,
  PointsMaterial,
  Vector3,
} from "three";
import { type Box, random } from "../../sim/boxes";
import type { Giant } from "../../sim/giant";
import { glow } from "../shapes";
import { seaMist } from "./coast";
import { canvas, lamp, texture } from "./foundry";
import { block } from "./masonry";
import { forMany, type Point, paint, Sculpt } from "./sculpt";

const iron = "#2b323b",
  slate = "#394654",
  stone = "#9c9989",
  brass = "#deb875";

// Each terrace has over a hundred windows. Paint the small panes into the
// wall instead of drawing two triangles per light at every distance.
function rowHouses() {
  const s = new Sculpt([0.5, 0.93]);
  const face = canvas(256, 192, "#ded2ba");
  const lights = canvas(256, 192, "black");
  const rand = random(456);
  for (let y = 27; y < 192; y += 12) {
    face.fillStyle = "#736a5b88";
    face.fillRect(0, y, 256, 2);
    for (let x = 0; x < 256; x += 32) face.fillRect(x + (y % 24), y, 2, 12);
  }
  for (const x of [0, 54, 118, 182, 248]) {
    face.fillStyle = iron;
    face.fillRect(x, 25, 8, 167);
  }
  for (const y of [26, 107, 182]) {
    face.fillStyle = "#3c3830";
    face.fillRect(0, y, 256, 11);
  }
  for (const x of [32, 91, 154, 215])
    for (const y of [66, 142]) {
      face.fillStyle = "#27282a";
      face.fillRect(x - 18, y - 25, 36, 55);
      if (rand() < 0.28) continue;
      lamp(lights, x, y, 47);
      lights.fillStyle = rand() < 0.55 ? "#ffbb52" : "#d67322";
      for (const dx of [-13, 2]) for (const dy of [-21, 2]) lights.fillRect(x + dx, y + dy, 11, 18);
    }
  const shade = face.createLinearGradient(0, 27, 0, 192);
  shade.addColorStop(0, "#171f27e6");
  shade.addColorStop(0.35, "#30353752");
  shade.addColorStop(1, "#2121259e");
  face.fillStyle = shade;
  face.fillRect(0, 27, 256, 165);
  for (let i = 0; i < 4; i++) {
    face.fillStyle = i % 2 ? "#716857" : "#39434d";
    face.fillRect(0, 4 * i, 256, 1);
  }
  const material = paint().clone();
  lights.fillStyle = "black";
  lights.fillRect(0, 0, 256, 26);
  material.map = texture(face);
  material.emissiveMap = texture(lights);
  material.emissive.set(0xffffff);
  for (const side of [-1, 1]) {
    s.grid(1, 1, (u, v) => [
      [(u - 0.5) * 2.86, 1.69 * v, side * 0.96],
      "#e9dcc3",
      1,
      [u, v * 0.86],
    ]);
    s.grid(1, 1, (u, v) => [
      [side * 1.43, 1.69 * v, (u - 0.5) * 1.92],
      "#d4c6b1",
      1,
      [u * 0.72, v * 0.86],
    ]);
    s.grid(1, 1, (u, v) => [
      [(u - 0.5) * 3.11, 1.68 + 0.72 * v, side * 1.14 * (1 - v)],
      slate,
      1,
      [u, 0.92 + 0.07 * v],
    ]);
    s.grid(1, 1, (u, v) => [[side * 1.44, 1.64 + v * 0.76, (u - 0.5) * 2 * (1 - v)], stone]);
  }
  return new InstancedMesh(s.geometry(), material, 144);
}

function crane() {
  const s = new Sculpt();
  const beam = (a: Point, b: Point, r: number, c = iron) =>
    s.sweep(
      c,
      [
        [...a, r],
        [...b, r],
      ],
      3,
    );
  for (const side of [-1, 1]) {
    beam([side * 0.94, 0, 0], [0, 4.2, 0], 0.21);
    beam([0, 4, side * 0.33], [5.3, 7, side * 0.33], 0.16);
    beam([-1.6, 4.1, side * 0.52], [0.2, 7.8, 0], 0.085);
    beam([0.2, 7.8, 0], [5.3, 7, side * 0.33], 0.063);
  }
  beam([0, 3.8, 0], [0.2, 7.8, 0], 0.13);
  beam([5.3, 7, -0.33], [5.3, 7, 0.33], 0.14);
  beam([5.3, 7, 0], [5.3, 2.9, 0], 0.064);
  beam([0, 4, 0], [5.3, 6.35, 0], 0.1);
  for (let i = 0; i < 6; i++)
    beam([i, 4 + 0.44 * i, 0], [i + 0.45, 4.25 + 0.57 * i, 0], 0.073, brass);
  block(s, iron, 0, 3.35, 0, 3.5, 1.58, 1.74);
  block(s, brass, 0, 4.16, 0, 3.76, 0.18, 2);
  block(s, stone, 5.3, 2.54, 0, 1.13, 0.77, 0.94);
  for (const x of [-0.96, -0.3, 0.36])
    s.grid(1, 1, (u, v) => [[x + u * 0.36, 3.23 + v * 0.51, 0.89], "#ffbd50", 2.6]);
  return s.geometry();
}

// Service runs are flush against the cutting. The top rail sits inside the
// walkable edge and the rungs return into the stone at both ends.
function cutting(s: Sculpt, g: Giant, part: Box, side: number) {
  const h = part.half;
  const flank = g.flanks.includes(part);
  const lip = flank ? h.z : h.x;
  const at = (d: number, rise: number, depth: number): Point => {
    const p = flank
      ? new Vector3(side * d, h.y + rise, -lip + depth)
      : new Vector3(side * (lip - depth), h.y + rise, d);
    return g.torso.toLocal(part.toWorld(p, p), p).toArray();
  };
  const beam = (color: string, from: Point, to: Point, r: number) =>
    s.sweep(
      color,
      [
        [...from, r],
        [...to, r],
      ],
      3,
    );
  const count = flank ? 18 : 10;
  const start = flank ? -88 : -27;
  const end = flank ? 11 : 27;
  const step = (end - start) / count;
  for (let i = 0; i <= count; i++) {
    const d = start + i * step;
    const lit = i % 4 === 1;
    beam(iron, at(d, -0.68, 1.98), at(d, lit ? 1.52 : 1, 1.98), 0.115);
    if (lit) {
      s.grid(5, 2, (u, _v, _i, j) => {
        const a = u * Math.PI * 2,
          r = j === 2 ? 0 : 0.19;
        return [
          at(d + Math.cos(a) * r, [1.14, 1.52, 1.74][j], 1.98 + Math.sin(a) * r),
          j === 2 ? iron : "#ffb843",
          j === 2 ? 1 : 3.9,
        ];
      });
    }
    if (i === count) break;
    s.sweep(
      "#bc965c",
      [
        [...at(d, 0.94, 1.98), 0.055],
        [...at(d + step * 0.5, 0.62, 1.98), 0.055],
        [...at(d + step, 0.94, 1.98), 0.055],
      ],
      3,
    );
    // Offset courses with a broken, sunlit cap over a dark recess.
    for (let j = 0; j < (flank ? 2 : 1); j++) {
      const left = d + (j ? step * 0.45 : 0);
      const y = -1.05 - j * 6.28;
      s.grid(1, 4, (u, _v, _i, k) => [
        at(
          left + u * (step - 0.085),
          y + [0, -0.12, -0.33, -0.74, -0.98][k],
          [1.3, -0.17, -0.3, -0.25, 1.3][k],
        ),
        ["#43574c", "#c5c6ab", "#9b9983", "#535855", "#303741"][k],
        i % 3 === 0 ? 0.8 : 1,
      ]);
    }
    if (i % 5 !== 2) continue;
    const x = d + 0.5 * step;
    const bottom = flank ? -16 : -6.5;
    for (const dx of [-0.54, 0.54]) {
      beam(iron, at(x + dx, 0.61, 1.95), at(x + dx, -0.75, -0.53), 0.087);
      beam(iron, at(x + dx, -0.75, -0.53), at(x + dx, bottom, -0.53), 0.087);
      beam(iron, at(x + dx, bottom, -0.53), at(x + dx, bottom, 1.2), 0.087);
    }
    for (let j = -1; j > bottom; j -= 0.65)
      s.grid(1, 1, (u, v) => [
        at(x + (u - 0.5) * 1.23, j + v * 0.117, -0.56),
        v ? "#f0c77b" : "#885a36",
      ]);
  }
}

/** All ledges share the torso's motion. Bake their fixed slopes into one set of instances. */
export function quarry(g: Giant) {
  const group = new Group(),
    works = new Sculpt(),
    rand = random(361);
  const stonework = seaMist(paint());
  const houses = rowHouses();
  const cranes = new InstancedMesh(crane(), forMany(stonework), 12);
  houses.count = cranes.count = 0;
  const stacks: Vector3[] = [];
  const o = new Object3D();
  function place(mesh: InstancedMesh, x: number, y: number, z: number, angle: number, k: number) {
    o.position.set(x, y, z);
    o.rotation.y = angle;
    o.scale.set(k, k * (0.91 + rand() * 0.62), k);
    o.updateMatrix();
    mesh.setMatrixAt(mesh.count++, o.matrix);
  }
  // The salt pans step down the seaward wall. Leave the centre of every slope clear for climbing.
  for (const side of [-1, 1]) {
    const flank = g.flanks[side > 0 ? 1 : 0];
    cutting(works, g, flank, side);
    cutting(works, g, g.haunches[side > 0 ? 1 : 0], side);
    const local = (x: number, y: number, z: number) =>
      g.torso.toLocal(flank.toWorld(new Vector3(side * x, y, z), new Vector3()), new Vector3());
    for (const [i, x] of [-81, -70, -60, -36, -27, -11, 2, 15].entries()) {
      const high = i % 2 === 1;
      const p = local(x, high ? 12.6 : -1, high ? 11 : 19.8);
      const width = high ? 10 : 12;
      const y = p.y,
        z = p.z;
      block(works, stone, p.x, y - 2.44, z, width, 4.88, 4.15);
      block(works, iron, p.x, y - 0.32, z, width + 0.23, 0.53, 4.49);
      block(works, "#f8ead4", p.x, y, z, width + 0.28, 0.14, 4.54);
      for (let j = 0; j < 4; j++) {
        place(houses, p.x + (j - 1.5) * 2.34, y, z + 0.59, 0, 0.62 + rand() * 0.16);
        if (!high) place(houses, p.x + (j - 1.5) * 2.48, y, z - 0.85, 0, 0.76);
      }
      if (high)
        place(cranes, p.x + side * 2.7, y, z - 1.74, side < 0 ? 3.5 : -0.47, 0.83 + rand() * 0.22);
      else
        for (let j = 0; j < 3; j++) {
          block(
            works,
            "#dad6c5",
            p.x,
            y - 1.42 - j,
            z + 2.17 + j * 0.18,
            width - 0.39 * j,
            0.39,
            0.61,
          );
        }
      if (i === 1 || i === 5) {
        const sx = p.x - side * 3.2,
          sz = z - 1.4;
        works.loft(
          slate,
          [
            [y, 0.65, 0.65, sx, sz],
            [y + 5.9, 0.45, 0.45, sx, sz],
            [y + 6, 0.56, 0.56, sx, sz],
            [y + 6.42, 0.56, 0.56, sx, sz],
          ],
          8,
        );
        stacks.push(new Vector3(sx, y + 6.3, sz));
      }
    }
    // A continuous incline railway, with trestles and brass guardrails.
    for (const [dy, dz, r, c] of [
      [0, 0, 0.57, slate],
      [0.64, 0, 0.11, brass],
      [0.64, 1, 0.11, brass],
    ] as const) {
      const a = local(-91, -6 + dy, 21 + dz),
        b = local(23, -6 + dy, 21 + dz);
      works.sweep(
        c,
        [
          [...a.toArray(), r],
          [...b.toArray(), r],
        ],
        5,
      );
    }
    for (let i = 0; i < 37; i++) {
      const p = local(-91 + 3.1 * i, -6, 21);
      works.sweep(
        iron,
        [
          [p.x, p.y - 2.7, p.z - 4.9, 0.21],
          [p.x, p.y, p.z + 0.5, 0.15],
          [p.x, p.y + 1, p.z + 0.5, 0.09],
        ],
        3,
      );
      // Loaded quarry carts and lamps mark the line at night.
      if (i % 7 === 1 || i % 7 === 2) {
        const first = works.vertexCount;
        block(works, iron, p.x, p.y + 1.12, p.z + 0.27, 2.38, 1.04, 1.62);
        works.oval("#fff2d6", [p.x, p.y + 1.59, p.z + 0.27], 1.04, 0.47, 0.74, 5);
        works.tilt(first, p.x, p.y, -g.flankAngle * side);
      }
      works.grid(1, 1, (u, v) => [
        [p.x + u * 0.19, p.y + 0.98 + v * 0.32, p.z + 0.55],
        "#ffae46",
        2.7,
      ]);
    }
    for (let i = 0; i < 8; i++) {
      const p = g.torso.toLocal(
        g.ridge.toWorld(new Vector3(side * 11.7, 8.28, 14 - 4.1 * i), new Vector3()),
        new Vector3(),
      );
      block(works, slate, p.x, p.y - 1, p.z, 7.4, 2.1, 4.15);
      for (let j = -1; j <= 1; j++) {
        const x = p.x + j * 2.15;
        place(houses, x, p.y, p.z + 0.22, (side * Math.PI) / 2, 0.83 + rand() * 0.21);
      }
      block(works, stone, p.x + side * 3.48, p.y - 0.88, p.z, 0.47, 2.38, 4.12);
      block(works, brass, p.x + side * 3.48, p.y + 0.36, p.z, 0.59, 0.15, 4.15);
      if (i === 1 || i === 6) place(cranes, p.x + side * 3, p.y, p.z, side > 0 ? -0.3 : 3.48, 0.98);
    }
  }
  const bank = works.mesh(stonework);
  bank.castShadow = false;
  const steam = new BufferGeometry();
  const pos = new Float32BufferAttribute(new Float32Array(stacks.length * 21 * 3), 3);
  steam.setAttribute("position", pos);
  const plumes = new Points(
    steam,
    new PointsMaterial({
      map: glow(),
      size: 3.8,
      color: "#ebf5ff",
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    }),
  );
  plumes.frustumCulled = false;
  group.add(bank, houses, cranes, plumes);
  return {
    group,
    draw(time: number) {
      for (let i = 0; i < pos.count; i++) {
        const p = stacks[Math.floor(i / 21)];
        const t = (i / 21 + time * 0.22) % 1;
        pos.setXYZ(
          i,
          p.x - 7 * t * t + Math.sin(33 * i) * t,
          p.y + t * 9,
          p.z + t * Math.cos(i * 13),
        );
      }
      pos.needsUpdate = true;
    },
  };
}

// A flush tram bed through the salt works. The centre stays clear all the way
// up the slope. Brass posts and slack cable frame the edge of each crossing.
export function railway(part: Box, material: Material) {
  const h = part.half,
    road = new Sculpt([0.19, 0.5]);
  const length = h.z - 1.6;
  const repeats = part.name === "ridge" ? 1 : 2;
  road.grid(1, 1, (u, v) => [
    [(u - 0.5) * 14.4, h.y + 0.026, length * (2 * v - 1)],
    "#ffffff",
    1,
    [0.275 + 0.45 * u, v * repeats],
  ]);
  for (const side of [-1, 1]) {
    const x = side * 6.37,
      count = 4 * repeats,
      stride = (2 * length) / count;
    for (let i = 0; i < count; i++) {
      const z = -length + (i + 0.5) * stride;
      road.loft(
        "#4b4230",
        [
          [h.y - 0.16, 0.14, 0.14, x, z],
          [h.y + 1.3, 0.1, 0.1, x, z],
        ],
        5,
      );
      road.grid(6, 2, (u, _v, _i, j) => {
        const r = [0.19, 0.19, 0][j];
        return [
          [
            x + Math.cos(u * Math.PI * 2) * r,
            h.y + [1.14, 1.52, 1.69][j],
            z + Math.sin(u * Math.PI * 2) * r,
          ],
          j === 2 ? "#674d2a" : "#ffbd50",
          j === 2 ? 1 : 2,
          [0.0625, 0.9375],
        ];
      });
      if (i + 1 < count)
        road.sweep(
          "#684929",
          [
            [x, h.y + 1, z, 0.057],
            [x, h.y + 0.64, z + stride * 0.5, 0.057],
            [x, h.y + 1, z + stride, 0.057],
          ],
          3,
        );
    }
  }
  const mesh = road.mesh(material);
  mesh.castShadow = false;
  return mesh;
}
