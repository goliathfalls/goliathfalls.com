import { DoubleSide, Group, type Material, MeshBasicMaterial } from "three";
import { random } from "../../sim/boxes";
import type { Plate } from "../../sim/giant";
import { glow } from "../shapes";
import { coastRadius, halo } from "./coast";
import { metal, tackle } from "./foundry";
import { type Point, Sculpt, tau } from "./sculpt";

const brass = metal("#ffd07a", "#5f5240"),
  edge = metal("#ffe3a2", "#75664f"),
  bronze = "#88643d",
  patina = "#ffffff";
const ember = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, fog: false });

/** The curved surface of a plate and of each scale on it. `x` runs across, -1 to 1. */
export function shapeOf(p: Pick<Plate, "kind" | "side"> & { box: Pick<Plate["box"], "half"> }) {
  const h = p.box.half,
    wrap = p.kind === "leg",
    shoulder = p.kind === "shoulder";
  const width = shoulder ? h.z : h.x;
  const depth = shoulder ? h.x : h.z;
  const count = p.kind === "chest" ? 1 : 2;
  const span = (h.y * 2) / count;
  // Leg armour wraps all four faces. The other plates curve back into the cliff.
  function at(face: number, x: number, y: number, offset: number): Point {
    if (wrap) {
      const angle = face * Math.PI * 0.5 + Math.atan(x);
      const r = coastRadius(angle, 6) * (width + offset);
      return [r * Math.sin(angle), y, r * Math.cos(angle)];
    }
    // The breastplate curves down to a central keel, recessed under the head.
    if (!shoulder) {
      const t = y / h.y;
      const arc = x * x;
      const taper = 1 - 0.24 * t * t + 0.055 * t;
      return [
        x * width * taper,
        y + arc * (1.16 - 2.1 * t),
        depth + offset - 1.62 * arc - 0.64 * t * t + 0.41 * (1 - Math.abs(x)),
      ];
    }
    const z = depth + offset - 3.2 * x * x;
    return [(p.side ? 1 : -1) * z, y, x * width];
  }
  function scale(face: number, k: number, x: number, v: number, raise: number): Point {
    const notch = 1.6 * Math.min(1, Math.abs(x) * 4) - 1.2 * x * x;
    const crown = wrap ? 0 : (1 - 2 * x * x) * 1.1 * v;
    const y = -h.y + span * (k + v) + (notch - 0.55) * (1 - v * 0.7) + crown;
    const swell = 0.38 * Math.sin(v * Math.PI) + 0.24 - v * 0.54;
    return at(face, x, y, swell + raise);
  }
  return { faces: wrap ? 4 : 1, width, depth, count, span, at, scale };
}

export function armour(p: Plate, metal: Material) {
  const group = new Group(),
    shell = new Sculpt([0.5, 0.035]),
    splits = new Sculpt(),
    scar = new Sculpt();
  const h = p.box.half,
    wrap = p.kind === "leg",
    shoulder = p.kind === "shoulder";
  const fractures: ((step: number) => void)[] = [];
  const rand = random(361 + p.side);
  const shape = shapeOf(p);
  const { faces, width, depth, count } = shape;
  for (let face = 0; face < faces; face++) {
    const at = (x: number, y: number, offset: number) => shape.at(face, x, y, offset);
    if (!wrap || face === 0 || face === (p.side ? 1 : 3))
      tackle(shell, at, width, count === 1 ? 0 : -h.y * 0.29, count === 1 ? 2.45 : 1.53);
    for (let k = 0; k < count; k++) {
      const { span } = shape;
      const scale = (x: number, v: number, raise: number) => shape.scale(face, k, x, v, raise);
      // Rolled lip, bright bevel, narrow dark reveal, field and upper return.
      const profile: [number, number, string][] = [
        [0, -0.7, bronze],
        [0, 0.12, bronze],
        [0.012, 0.18, edge],
        [0.012 + 0.63 / span, 0.19, brass],
        [0.012 + 0.72 / span, 0.14, edge],
        [0.012 + 0.72 / span, 0, bronze],
        [0.012 + 0.82 / span, 0, patina],
        [0.5, 0, patina],
        [0.93, 0, patina],
        [0.95, 0.05, bronze],
        [0.96, 0.1, brass],
        [1, 0.1, brass],
        [1, -0.95, bronze],
      ];
      const columns = wrap ? 8 : 16;
      const field = (v: number) => (v < 0.05 ? 0.014 + v : v > 0.94 ? 0.96 : v);
      shell.grid(columns, profile.length - 1, (u, _v, i, j) => {
        const [v, z, color] = profile[j];
        const rim = !wrap && (i === 0 || i === columns);
        const paint = color === patina;
        const stain = 0.94 + 0.2 * Math.sin(i * 0.68 + j * 0.52) + rand() * 0.29;
        return [
          scale(u * 2 - 1, v, z + (rim ? 0.11 : 0)),
          rim ? brass : paint && rand() < 0.14 ? "#c4ba87" : color,
          paint ? stain : 1.04 + rand() * 0.39,
          [0.05 + 0.9 * u, field(v)],
        ];
      });

      // The leading edge of each pauldron turns onto the front of the upper arm.
      if (shoulder) {
        shell.grid(12, 1, (u, v) => [scale(2 * u - 1, v, -1.3), bronze]);
        shell.grid(9, profile.length - 1, (u, _v, _i, j) => {
          const [v, z, color] = profile[j];
          const [x, y, front] = scale(1, v, z);
          const lip = Math.sin(u * Math.PI);
          const side = p.side ? 1 : -1;
          return [
            [
              x - side * u * 9.4,
              y + lip * (2.6 - 1.1 * v) - 1.8 * u ** 4,
              front + lip * (0.32 - 0.5 * v) - 5.7 * u ** 3 + z * u,
            ],
            color,
            0.88 + rand() * 0.36,
            [0.05 + 0.9 * u, field(v)],
          ];
        });
      }
      if (!wrap)
        for (const side of [-1, 1]) {
          if (shoulder && side === 1) continue;
          shell.grid(1, 8, (u, v) => [scale(side, v, 0.11 - u * depth * 2), bronze]);
        }
      // Branches are built in growth order. drawRange reveals the split as tension rises.
      let x = 0.24 + rand() * 0.21;
      const trace: [number, number][] = [];
      for (let j = 0; j <= 16; j++) {
        trace.push([x, 1 - j / 16]);
        x = Math.max(-0.86, Math.min(0.86, x + rand() * 0.26 - 0.175));
      }
      fractures.push((j) => {
        const [x0, y0] = trace[j],
          [x1, y1] = trace[j + 1];
        const radius = 0.019 * (1.25 - j / 20);
        splits.grid(4, 1, (u, v) => {
          const sy = v ? y1 : y0;
          const raise = sy < 0.12 || sy > 0.94 ? 0.24 : 0.085;
          return [
            scale((v ? x1 : x0) + (u - 0.5) * radius * 2, sy, raise),
            u === 0.5 ? "#ffbf43" : "#261b1a",
          ];
        });
        if (j === 5 || j === 10) {
          const direction = j === 5 ? -1 : 1;
          splits.grid(2, 4, (u, v) => [
            scale(
              x0 + direction * v * 0.28,
              y0 - v * 0.12 + Math.sin(v * 7) * 0.017 + (u - 0.5) * 0.026 * (1 - v),
              0.08,
            ),
            u === 0.5 ? "#ffac32" : "#462618",
          ]);
        }
      });
    }
    // A bed of charred rock threaded with light, anchored to the exposed bone.
    function wound(x: number, v: number, z: number) {
      const lip = 0.87 + 0.085 * Math.cos(8 * x + face * 2) + 0.048 * Math.sin(16 * x);
      const width = 0.95 - (v - 0.5) ** 2 * 0.67 + 0.033 * Math.sin(v * 18);
      return at(x * width, h.y * (2 * v - 1) * lip, (wrap ? -0.44 : shoulder ? -1.82 : -0.85) + z);
    }
    if (p.kind === "chest") {
      // A throat of concentric folds narrows into a distant, backlit slit.
      const throat = (u: number, v: number, raise = 0): Point => {
        const a = tau * u + 0.5 * v + 0.047 * Math.sin(7 * u * tau + v * 8);
        const r =
          (1 - 0.93 * v) * (0.96 + 0.035 * Math.sin(a * 7 + v * 11) + 0.04 * Math.sin(v * 31)) +
          raise;
        return [
          Math.sin(a) * 10.7 * r,
          Math.cos(a) * 8.35 * r,
          0.7 - 8 * v + 0.34 * Math.sin(32 * v + 2 * Math.sin(a * 3)),
        ];
      };
      scar.grid(40, 24, (u, v) => {
        const glow = Math.sin(30 * v + u * 5);
        return [
          throat(u, v),
          v > 0.96
            ? "#fff1ad"
            : v > 0.86
              ? "#ffb039"
              : glow > 0.47
                ? "#b26443"
                : glow > -0.3
                  ? "#833945"
                  : "#462a37",
          0.6 + rand() * 0.44 + 0.72 * v * v,
        ];
      });
      for (let i = 0; i < 24; i++) {
        const angle = i / 24,
          length = 0.53 + rand() * 0.47;
        for (const [w, c] of [
          [0.011, "#ff8624"],
          [0.004, "#fff4af"],
        ] as const) {
          scar.grid(1, 14, (u, v) => [
            throat(
              angle + 0.028 * Math.sin(v * 6 + i) + 0.12 * v + (u - 0.5) * w * (1 - v),
              v * length,
              -0.024 + w,
            ),
            c,
          ]);
        }
      }
      scar.oval("#fff6c1", [0, 0, -7.2], 1.1, 1.1, 0.6);
      continue;
    }
    scar.grid(12, 8, (u, v) => {
      const x = u * 2 - 1;
      const rim = Math.max(Math.abs(x), Math.abs(v * 2 - 1));
      return [
        wound(x, v, -0.28 * rand() - 0.59 * rim ** 6),
        rim > 0.9 ? "#79756a" : rim > 0.74 ? "#4d4040" : "#342323",
        0.7 + rand() * 0.7,
      ];
    });
    for (let i = 0; i < 8; i++) {
      const phase = rand() * 6;
      const y = rand() * 0.62 + 0.03;
      const curve = (u: number) =>
        y + 0.24 * u + 0.073 * Math.sin(u * 6 + phase) + 0.013 * Math.sin(u * 14 + phase);
      for (const [size, tint] of [
        [0.029, "#ab5019"],
        [0.012, "#ffc441"],
        [0.004, "#fff7b2"],
      ] as const) {
        scar.grid(10, 1, (u, v) => [
          wound(
            (u * 2 - 1) * 0.96,
            curve(u) + (v - 0.5) * size * Math.sin(Math.PI * u),
            0.114 - size * 2,
          ),
          tint,
        ]);
      }
    }
  }
  // Interleave the cracks so a partial draw exposes damage on all four faces.
  for (let step = 0; step < 16; step++) {
    for (const fracture of fractures) fracture(step);
  }
  const cracks = splits.mesh(ember),
    wound = scar.mesh(ember);
  cracks.castShadow = wound.castShadow = false;
  if (p.kind === "chest") {
    const light = halo(glow(), 17, "#ff931c");
    light.position.z = 0.83;
    light.material.opacity = 0.28;
    wound.add(light);
  }
  const plate = shell.mesh(metal);
  // The supporting stone already casts the shadow of each limb.
  plate.castShadow = false;
  group.add(plate, cracks);
  return { group, cracks, wound };
}
