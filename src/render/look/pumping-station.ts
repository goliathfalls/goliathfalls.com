import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  Points,
  PointsMaterial,
  RepeatWrapping,
} from "three";
import { random } from "../../sim/boxes";
import { glow } from "../shapes";
import { weathered } from "./hushbill-paint";
import { block } from "./masonry";
import { forMany, type Point, paint, Sculpt } from "./sculpt";

const brass = "#be9154",
  iron = "#383337",
  slate = "#484447",
  brick = "#99482c";

/** Staggered eaves shed thin lines of water at the corners. */
export function rainCape() {
  const shell = new Sculpt(),
    run = new Sculpt(),
    rand = random(328);
  const group = new Group();
  for (let k = 0; k < 3; k++) {
    const front = 21 - 13 * k;
    for (const side of [-1, 1]) {
      // The centre is a broad, level causeway. The rolled bronze returns
      // overlap down the flanks, with a folded dark underside at each rim.
      function at(u: number, v: number, drop = 0): Point {
        // Beyond the walking surface the skirt follows the rump underneath.
        // Tuck the leading edge of each course under the plate ahead of it.
        const edge = Math.max(0, (u - 0.39) / 0.61);
        const fold = edge * Math.PI * 0.53;
        const tuck = k === 0 ? 0 : Math.max(0, 1 - 3.1 * v);
        const roll = 1 - 0.12 * tuck - 0.037 * k;
        const x =
          (Math.min(u / 0.39, 1) * 11.9 + 7.1 * Math.sin(fold) - drop * 0.78 * Math.sin(fold)) *
          roll;
        const depth = 22 - k * 4.3 + 1.65 * v;
        const y = 3.5 - depth * (1 - Math.cos(fold)) - 3.02 * tuck - drop * Math.cos(fold);
        return [side * x, y, front - 16 * v + 1.5 * edge * edge * v];
      }
      shell.grid(10, 8, (u, v, i, j) => [
        at(u, v),
        j === 8 || i === 10
          ? "#e5bd7a"
          : j === 7 || i === 9
            ? "#8f653d"
            : k === 1
              ? "#447269"
              : "#4f7062",
        (0.73 + 0.44 * rand()) * (j < 2 && k > 0 ? 0.36 : 1),
      ]);
      const lip = [0, 0.42, 0.59, 1.87, 2.14, 2.53, 2.86];
      for (const end of [0, 1, 2]) {
        shell.grid(end === 2 ? 8 : 10, end === 0 ? 1 : lip.length - 1, (u, _v, _i, j) => [
          end === 2 ? at(1, u, lip[j]) : at(u, end, end === 0 ? j * 2.86 : lip[j]),
          ["#dfb36c", brass, "#3d2920", "#315047", "#a17945", "#63422c", "#231e21"][j],
          0.73 + rand() * 0.49,
        ]);
        if (end === 0) continue;
        for (let i = 0; i < 6; i++) {
          const t = (i + 0.5) / 6;
          const [x, y, z] = end === 1 ? at(t, 1, 1.25) : at(1, t, 1.25);
          shell.loft(
            brass,
            [
              [y - 0.33, 0, 0, x, z],
              [y, 0.38, 0.38, x, z],
              [y + 0.33, 0, 0, x, z],
            ],
            4,
          );
        }
      }
      shell.grid(10, 2, (u, v) => [at(u, v, 2.86), "#211d1f"]);
      if (k === 2) {
        // Fold the final course back under the bird. The ribs converge
        // inside the rump so there is no open arch behind the last plate.
        const keel = [
          [1, 0, 0],
          [0.98, 0.12, 0.36],
          [0.91, 0.31, 1.3],
          [0.85, 0.36, 1.63],
          [0.83, 0.4, 1.85],
          [0.73, 0.56, 3.8],
          [0.54, 0.76, 8.9],
          [0, 1, 24],
        ];
        function feather(i: number, j: number): Point {
          const [x, y, z] = at(i / 10, 1, 2.86);
          const [span, rise, along] = keel[j];
          const flute = i % 2 === 0 ? 0.52 * Math.sin(rise * Math.PI) : 0;
          return [x * span, y * (1 - rise) - 23 * rise - flute, z + along + flute];
        }
        shell.grid(10, keel.length - 1, (_u, _v, i, j) => [
          feather(side === 1 ? i : 10 - i, j),
          j === 3 ? brass : j === 4 ? "#403329" : i % 2 ? "#36514b" : "#67604a",
          j === 0 ? 0.35 : 0.91,
        ]);
        if (side === 1)
          shell.sweep(
            brass,
            keel.map((_, j) => [...feather(0, j), j === keel.length - 1 ? 0.07 : 0.41]),
            6,
          );
        // The narrow edge under the last gold corner meets the flank.
        shell.grid(1, keel.length - 1, (u, _v, _i, j) => {
          const [x, y, z] = feather(10, j);
          return [[x + (side * 11 - x) * u, y + u * 5, z + (24 - keel[j][2]) * u], "#302a2b"];
        });
      }
      const [x, y, z] = at(1, 0.72);
      for (let i = 0; i < 5; i++) {
        const w = rand() * 0.72 + 0.21,
          offset = rand() * 3,
          height = 8 + rand() * 19;
        run.grid(1, 7, (u, v) => [
          [x + side * (v ** 0.48 * 1.76 + u * 0.17), y - height * v, z + offset + u * w + v * 1.7],
          "#cfebf4",
          1 - v,
        ]);
      }
    }
  }
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  for (let i = 0; i < 400; i++) {
    ctx.fillStyle = "white";
    ctx.globalAlpha = rand() * 0.62;
    ctx.fillRect(rand() * 64, rand() * 256, rand() * 6, rand() * 48);
  }
  const map = new CanvasTexture(canvas);
  map.wrapT = RepeatWrapping;
  const water = run.mesh(
    new MeshBasicMaterial({
      map,
      vertexColors: true,
      transparent: true,
      side: DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
      opacity: 0.59,
    }),
  );
  water.castShadow = false;
  group.add(shell.mesh(weathered("bronze")), water);
  return {
    group,
    draw(time: number) {
      map.offset.y = -time * 0.67;
    },
  };
}

export function station() {
  const group = new Group(),
    works = new Sculpt(),
    walls = new Sculpt(),
    spill = new Sculpt(),
    truss = new Sculpt(),
    pane = new Sculpt(),
    stamp = new Object3D();
  const stacks: Point[] = [],
    rand = random(507);
  const count = 16,
    stampColor = new Color();
  block(works, iron, 0, 4.14, 0, 20, 1.54, 74);
  block(works, "#725649", 0, 4.9, 0, 19.8, 0.2, 74);
  for (const x of [-3.6, 3.6]) block(works, brass, x, 4.97, 0, 0.14, 0.06, 73.85);
  block(truss, iron, 0, -0.87, 0, 0.67, 9.3, 0.65);
  block(truss, brass, 0, 2.77, 0, 0.92, 0.27, 0.88);
  for (const sign of [-1, 1])
    truss.sweep(
      iron,
      [
        [0, -5, 0, 0.37],
        [0, 3.46, sign * 4.52, 0.29],
      ],
      4,
    );
  const trestle = new InstancedMesh(truss.geometry(), forMany(paint()), count * 2);
  // Pairs of arched windows and their transoms share one lit mesh.
  for (const x of [-1, 1]) {
    pane.grid(2, 1, (u, v) => [
      [x * 1.83, 0.66 + v * (1.54 + 0.25 * Math.sin(u * Math.PI)), (u - 0.5) * 0.84],
      "#ffba58",
      1.94,
    ]);
    pane.grid(1, 1, (u, v) => [[x * 1.86, 1.43 + 0.11 * v, 0.9 * (u - 0.5)], iron]);
    pane.grid(1, 1, (u, v) => [[x * 1.86, 0.66 + 1.7 * v, 0.08 * (u - 0.5)], iron]);
  }
  const lamps = new InstancedMesh(
    pane.geometry(),
    new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }),
    160,
  );
  lamps.count = 0;
  let index = 0;
  for (const side of [-1, 1]) {
    const x = side * 7.75;
    for (let i = 0; i < count; i++) {
      stamp.position.set(x, 0, -34.5 + i * 4.6);
      stamp.updateMatrix();
      trestle.setMatrixAt(index++, stamp.matrix);
    }
    block(works, brass, side * 9.94, 4.55, 0, 0.26, 0.29, 74);
    for (const y of [5.38, 6.12]) block(works, iron, side * 9.95, y, 0, 0.09, 0.09, 73.75);
    for (let i = 0; i < 33; i++)
      works.grid(1, 1, (u, v) => [
        [side * 9.95, 4.91 + 1.26 * v, 2.28 * (i - 16) + 0.12 * u],
        iron,
      ]);
    for (let k = 0; k < 6; k++) {
      const z = 30 - k * 12;
      const h = k === 2 || k === 4 ? 5.7 : 3;
      block(walls, brick, x, 5 + h / 2, z, 3.62, h, 10.96);
      for (const e of [-1, 1]) {
        works.grid(2, 8, (u, v, _i, j) => [
          [x + e * 2.15 * u, 5 + h + 1.46 * (1 - u), z + (v - 0.5) * 11.5],
          j % 2 === 0 ? "#585256" : slate,
          Math.min(1, 0.29 + Math.hypot(u * 1.65, (v - 0.5) * 11.5 - 3 * side) * 0.27),
        ]);
        walls.grid(2, 1, (u, v) => [
          [x + (u - 0.5) * 3.62 * (1 - v), 5 + h + v * 1.46, z + e * 5.48],
          brick,
        ]);
        block(works, brass, x + e * 2.11, 5 + h, z, 0.16, 0.19, 11.58);
        for (let i = 0; i < 8; i++)
          works.grid(2, 1, (_u, v, j) => [
            [x + e * (j === 1 ? 2 : 1.805), 5 + h * v, z + i * 1.5 - 5.25 + (j - 1) * 0.13],
            "#713c30",
          ]);
      }
      block(works, iron, x, 6.46 + h, z, 0.26, 0.31, 11.67);
      if (k % 2 === 0) {
        block(walls, brick, x, 6.52 + h, z - 1.6 * side, 1.68, 1.85, 1.69);
        block(works, slate, x, 7.53 + h, z - 1.6 * side, 2.11, 0.36, 2.14);
      }
      for (let j = 0; j < h - 1; j += 2.7)
        for (let i = -3; i <= 3; i++) {
          stamp.position.set(x, 5 + j, z + i * 1.5);
          stamp.updateMatrix();
          lamps.setMatrixAt(lamps.count, stamp.matrix);
          stampColor.setScalar(rand() < 0.19 ? 0.035 : 0.64 + rand() * 0.67);
          lamps.setColorAt(lamps.count++, stampColor);
          if (!j && stampColor.r > 0.1) {
            // Light pools on the walk and draws the outlines of the piers.
            spill.grid(1, 1, (u, v) => [
              [x - side * (1.79 + u * 3.35), 5.03, z + i * 1.5 + (v - 0.5) * 3.2],
              "#fe8c31",
              stampColor.r,
            ]);
            spill.grid(1, 1, (u, v) => [
              [x - side * 1.995, 5 + u * 2.9, z + i * 1.5 + (v - 0.5) * 2.21],
              "#ff943e",
              stampColor.r * 0.68,
            ]);
          }
        }
      const top = 5 + h + 3.1 + 4 * rand(),
        dz = z + 3 * side;
      walls.loft(
        "#843d2b",
        [
          [5, 1, 1, x, dz],
          [top - 0.95, 0.54, 0.54, x, dz],
          [top - 0.82, 0.75, 0.75, x, dz],
          [top, 0.75, 0.75, x, dz],
        ],
        8,
      );
      works.loft(
        iron,
        [
          [top - 0.38, 0.8, 0.8, x, dz],
          [top, 0.8, 0.8, x, dz],
          [top, 0, 0, x, dz],
        ],
        8,
      );
      works.loft(
        "#36292a",
        [
          [top - 1.15, 0.58, 0.58, x, dz],
          [top - 0.8, 0.78, 0.78, x, dz],
          [top - 0.44, 0.76, 0.76, x, dz],
        ],
        8,
      );
      for (const d of [-1, 1]) block(works, iron, x + d * 0.31, 5 + h / 2, z + 5.57, 0.09, h, 0.09);
      for (let y = 5.28; y < 5 + h; y += 0.43)
        works.grid(1, 1, (u, v) => [[x + 0.68 * (u - 0.5), y + 0.07 * v, z + 5.62], brass]);
      stacks.push([x, top, dz]);
    }
  }
  const steam = new BufferGeometry(),
    pos = new Float32BufferAttribute(new Float32Array(stacks.length * 29 * 3), 3);
  steam.setAttribute("position", pos);
  const plumes = new Points(
    steam,
    new PointsMaterial({
      map: glow(),
      size: 4.12,
      transparent: true,
      opacity: 0.17,
      depthWrite: false,
      color: "#c0c6ce",
    }),
  );
  plumes.frustumCulled = false;
  const pools = spill.mesh(
    new MeshBasicMaterial({
      map: glow(),
      blending: AdditiveBlending,
      vertexColors: true,
      transparent: true,
      opacity: 0.39,
      depthWrite: false,
      side: DoubleSide,
      forceSinglePass: true,
    }),
  );
  pools.castShadow = false;
  group.add(works.mesh(paint()), walls.mesh(weathered("brick")), trestle, lamps, plumes, pools);
  return {
    group,
    draw(time: number, dead: boolean) {
      pools.visible = lamps.visible = plumes.visible = !dead;
      if (dead) return;
      for (let i = 0; i < pos.count; i++) {
        const [x, y, z] = stacks[Math.floor(i / 29)],
          t = (time * 0.25 + i / 29) % 1;
        pos.setXYZ(i, x - 9 * t * t + Math.sin(i * 17) * t, y + 8 * t, z + Math.cos(i * 23) * t);
      }
      pos.needsUpdate = true;
    },
  };
}
