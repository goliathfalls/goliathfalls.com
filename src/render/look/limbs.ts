import { InstancedMesh, type Material, type Mesh, Object3D, Vector3 } from "three";
import { type Box, random } from "../../sim/boxes";
import { smooth } from "../../sim/giant";
import { forMany, type Point, Sculpt, tau } from "./sculpt";

const ivory = "#fff3dd",
  ash = "#b5b5af",
  wet = "#414f4b";

/** The elbow overlaps both bones. The wrist ends inside the heel of the hand. */
export function arm(s: Sculpt, h: Vector3, fore: boolean, side: number) {
  const rand = random(fore ? 261 : 77);
  // From the wrist to the elbow, or the elbow to the shoulder.
  const stations = [
    [-h.y - 2.8, 0],
    [-h.y - 1.6, 0.69],
    [-h.y, 0.86],
    [-h.y + 2, 0.92],
    [-16, 0.91],
    [-14, fore ? 0.86 : 0.99],
    [-12.5, 0.87],
    [-11, 0.86],
    [-8, fore ? 0.84 : 0.94],
    [-3, 0.92],
    [3, 0.99],
    [9, 1.035],
    [15, 1.05],
    [19, 0.99],
    [21, 0.94],
    [23, 0.77],
    [24.6, 0.48],
    [25, 0],
  ];
  s.grid(24, stations.length - 1, (u, v, i, j) => {
    const [y, width] = stations[j];
    const a = u * tau;
    const sine = Math.sin(a),
      cosine = Math.cos(a);
    const flute = Math.sin(6 * a + v * 3) + 0.6 * Math.cos(9 * a - v * 4);
    const chip = i % 24 === 0 ? 0 : rand() - 0.5;
    const r = width * (1 + 0.037 * flute + 0.079 * chip);
    const curve = Math.sin(Math.PI * v);
    return [
      [h.x * sine * r + side * 0.51 * curve, y + chip * width, h.z * cosine * r - 0.58 * curve],
      cosine < -0.65 || flute < -0.91 ? ash : ivory,
      0.88 + 0.1 * flute + 0.19 * chip - 0.24 * Math.abs(2 * v - 1) ** 6,
      [u + 0.5, y / 52 + 0.5],
    ];
  });
}

/** When the forearm lies across the heel after a slam the two boxes overlap.
 * Flatten the wrist into the hand there, easing back to a round section as the arm rises. */
export function wrist(mesh: Mesh, fore: Box, hand: Box) {
  const pos = mesh.geometry.getAttribute("position");
  const rest = pos.clone();
  const p = new Vector3();
  let bent = false;
  return () => {
    // Seen from the hand, which lies flat on the ground or on the chest.
    const up = hand.toLocal(p.set(0, 1, 0).applyQuaternion(fore.quat).add(hand.pos), p).y;
    const weight = 1 - smooth((Math.abs(up) - 0.48) / 0.34);
    if (!weight && !bent) return;
    bent = weight > 0;
    for (let i = 0; i < pos.count; i++) {
      if (rest.getY(i) > -5) continue;
      p.fromBufferAttribute(rest, i);
      if (weight) {
        hand.toLocal(fore.toWorld(p, p), p);
        const dz = Math.abs(p.z) - hand.half.z;
        const dx = Math.abs(p.x) - hand.half.x;
        const blend = 1 - smooth((Math.max(dx, dz) - 1.8) / 4);
        const excess = Math.max(0, p.y - hand.half.y + 0.08);
        p.y -= weight * blend * excess;
        fore.toLocal(hand.toWorld(p, p), p);
      }
      pos.setXYZ(i, p.x, p.y, p.z);
    }
    pos.needsUpdate = true;
  };
}

function limpet() {
  const s = new Sculpt();
  s.grid(5, 2, (u, _v, i, j) => {
    const a = tau * u,
      r = [1, 0.62, 0.31][j];
    return [
      [r * Math.sin(a), r * Math.cos(a), [-0.18, 0.87, 0.58][j]],
      j === 2 ? "#171f20" : j === 0 ? "#9e865e" : ivory,
      i % 2 ? 0.69 : 1.06,
    ];
  });
  return s.geometry();
}

const shell = limpet();

/** Three blunt digits share one walkable surface. The clefts open underneath. */
export function palm(h: Vector3, material: Material, side: number) {
  const s = new Sculpt(),
    rand = random(side > 0 ? 731 : 51);
  const colonies = 20,
    end = new Vector3();
  const shells = new InstancedMesh(shell, forMany(material), 3 * colonies);
  const o = new Object3D();
  let count = 0;
  // Distances along the hand and radii at each cut. The end follows a quarter
  // ellipse all the way to the box edge, even when the length changes.
  const sections = [
    [-1, 1],
    [-0.62, 1],
    [-0.38, 1],
    [-0.04, 1],
    [0.26, 1],
    [0.58, 1],
    [0.66, 1],
    [0.75, 0.97],
    [0.84, 0.88],
    [0.92, 0.72],
    [0.97, 0.5],
    [0.993, 0.27],
    [1, 0],
  ];
  // From the flat back around the pad to the opposite side.
  const profile = [
    [-1, 1],
    [-0.87, 1],
    [-0.58, 1],
    [-0.28, 1],
    [0, 1],
    [0.28, 1],
    [0.58, 1],
    [0.87, 1],
    [1, 1],
    [1, 0.56],
    [1, 0.14],
    [1, -0.24],
    [0.91, -0.6],
    [0.67, -0.92],
    [0.32, -1],
    [0, -1],
    [-0.32, -1],
    [-0.67, -0.92],
    [-0.91, -0.6],
    [-1, -0.24],
    [-1, 0.14],
    [-1, 0.56],
    [-1, 1],
  ];
  for (const finger of [-1, 0, 1]) {
    function at(i: number, j: number): Point {
      const [z, r] = sections[j],
        [x, y] = profile[i];
      const tip = smooth((z - 0.38) / 0.62);
      const split = smooth((z + 0.36) / 0.94);
      const angle = ((i - 4) * tau) / (profile.length - 1);

      const round = y === 1 ? smooth((z - 0.66) / 0.23) : split;
      // The web stays at the height of the palm as the flutes open underneath.
      const px = x + (Math.sin(angle) * 0.86 - x) * round;
      const edge = Math.abs(x + 2 * finger) === 3;
      const bevel = edge && y === 1 ? 0.31 + 0.09 * Math.cos(7 * z) : 0;
      const py = y - bevel + (Math.cos(angle) - y + bevel) * round;
      const stagger = Math.abs(finger) * 0.073 + finger * side * 0.035;
      // Tuck the underside of the heel into the wrist, leaving the rear lip
      // level for hunters who board from behind.
      const heel = smooth((-z - 0.55) / 0.45) * (1 - Math.max(0, py) ** 3);
      const grain = Math.sin(z * 13 + side) * Math.cos(y * 6);
      const width = 1 - heel * 0.08 - (edge ? 0.012 * (1 + grain) : 0);
      return [
        ((2 * finger + px * r) * h.x * width) / 3,
        h.y * (py * r - (1 - r) * 0.34 + 0.18 * heel) - 0.36 * smooth(-py) * r,
        h.z * (z + 0.09 * heel - tip * (stagger + 0.072 * Math.max(0, py) * r)),
      ];
    }
    s.grid(profile.length - 1, sections.length - 1, (_u, _v, i, j) => {
      const p = at(i, j);
      const [x, y] = profile[i];
      const cleft = Math.abs(x + 2 * finger) < 2.5 && Math.abs(x) > 0.8;
      const seam = cleft ? smooth((sections[j][0] + 0.34) / 0.95) * sections[j][1] ** 2 : 0;
      const stain = p[1] + rand() * 0.83;
      const color =
        stain < -0.55 * h.y ? wet : stain < -0.27 * h.y ? "#777348" : y < 0 ? ash : ivory;
      return [p, color, (0.69 + rand() * 0.49) * (1 - seam * (y === 1 ? 0.94 : 0.97))];
    });
    // The rear edge is the first place a hunter can board after calling a slam.
    s.grid(profile.length - 1, 1, (_u, v, i) => [
      v ? [(finger * 2 * h.x) / 3, 0, -h.z] : at(i, 0),
      ash,
    ]);
    // Scatter colonies across the bottom arc of each cut. Interpolating on
    // an edge keeps each shell rooted on a facet when the hand changes size.
    for (let i = 0; i < colonies; i++) {
      const t = 11 + (8 * (i + rand())) / colonies;
      const k = Math.floor(t);
      const row = sections.length - 2 - Math.floor(rand() * 4 + Math.abs(15 - t) * 0.6);
      const a = at(k, row),
        b = at(k + 1, row);
      o.position.fromArray(a).lerp(end.fromArray(b), t - k);
      const size = h.y * (0.038 + 0.062 * rand());
      const yaw = (15 - t) * 0.27;
      o.scale.setScalar(size);
      o.rotation.set(0.27 + 0.13 * (sections.length - 2 - row), yaw, rand() * tau);
      o.updateMatrix();
      shells.setMatrixAt(count++, o.matrix);
      const { x, y, z } = o.position;
      const length = h.y * (0.26 + rand() * 0.44);
      const lean = Math.sin(yaw) * size + (rand() - 0.5) * 0.72;
      s.grid(1, 3, (u, v) => [
        [
          x + u * size * (1 - v) + v * lean + size * Math.sin(6 * v) * 0.29,
          y + v * length,
          z + Math.sin(v * Math.PI) * size * 1.55 + 0.21 * v,
        ],
        v > 0.6 ? "#d3b965" : "#697139",
      ]);
    }
  }
  const mesh = s.mesh(material);
  // Project each face along its strongest normal so the stone never smears around the tips.
  mesh.geometry = mesh.geometry.toNonIndexed();
  mesh.geometry.computeVertexNormals();
  const { position, normal, uv } = mesh.geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const x = Math.abs(normal.getX(i)),
      y = Math.abs(normal.getY(i)),
      z = Math.abs(normal.getZ(i));
    const px = position.getX(i),
      py = position.getY(i),
      pz = position.getZ(i);
    // Keep the entire back in one chart. Wet sides use only the salt fringe.
    if (y >= x && y > z && normal.getY(i) < 0)
      uv.setXY(i, 0.5 + px / (2 * h.x), 0.5 + pz / (2 * h.z));
    else uv.setXY(i, 0.14 + (x > y && x > z ? py : px) / 81, (z > x && z >= y ? py : pz) / 26);
  }
  mesh.add(shells);
  return mesh;
}
