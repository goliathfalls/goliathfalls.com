import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  type Material,
  Mesh,
  MeshStandardMaterial,
  RepeatWrapping,
  Vector3,
} from "three";
import { random } from "../../sim/boxes";

export const tau = Math.PI * 2;
export type Point = [number, number, number];
type Ring = [y: number, width: number, depth: number, x?: number, z?: number];
type Vertex = [point: Point, color: string, light?: number, uv?: [number, number]];

/** A shape as plain numbers, so that a worker can make it and hand it over. */
export interface Cast {
  attributes: Record<string, Float32Array>;
  index: Uint16Array | Uint32Array | null;
}

export function castOf(g: BufferGeometry): Cast {
  const attributes: Cast["attributes"] = {};
  for (const [name, { array }] of Object.entries(g.attributes))
    attributes[name] = array as Float32Array;
  return { attributes, index: g.index ? (g.index.array as Uint16Array | Uint32Array) : null };
}

/** The geometry uses the arrays of the cast itself. */
export function geometryOf({ attributes, index }: Cast) {
  const g = new BufferGeometry();
  for (const [name, array] of Object.entries(attributes))
    g.setAttribute(name, new BufferAttribute(array, name === "uv" ? 2 : 3));
  if (index) g.setIndex(new BufferAttribute(index, 1));
  return g;
}

export function solid<M extends Material>(shape: Cast | BufferGeometry, material: M) {
  const m = new Mesh(shape instanceof BufferGeometry ? shape : geometryOf(shape), material);
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** One indexed surface per moving piece, including the trim and small details. */
export class Sculpt {
  private positions: number[] = [];
  private colors: number[] = [];
  private uv: number[] = [];
  private indices: number[] = [];
  private tint = new Color();

  constructor(private readonly defaultUV?: [number, number]) {}

  grid(
    cols: number,
    rows: number,
    sample: (u: number, v: number, i: number, j: number) => Vertex,
    repeat = 1,
    byHeight = false,
  ) {
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        const u = i / cols,
          v = j / rows;
        const [p, color, light = 1, uv = this.defaultUV] = sample(u, v, i, j);
        const n = this.positions.length / 3;
        this.positions.push(...p);
        const c = this.tint.set(color).multiplyScalar(light);
        this.colors.push(c.r, c.g, c.b);
        if (uv) this.uv.push(...uv);
        else this.uv.push(u * repeat, byHeight ? p[1] / 14 : v);
        if (i < cols && j < rows) {
          const b = n + cols + 1;
          this.indices.push(n, n + 1, b, b, n + 1, b + 1);
        }
      }
  }

  loft(color: string, rings: Ring[], sides = 12) {
    this.grid(sides, rings.length - 1, (u, _v, _i, j) => {
      const [y, w, d, x = 0, z = 0] = rings[j];
      return [[x + w * Math.sin(u * tau), y, z + d * Math.cos(u * tau)], color];
    });
  }

  oval(color: string, [x, y, z]: Point, w: number, h: number, d: number, sides = 8) {
    this.loft(
      color,
      [
        [y - h, 0, 0, x, z],
        [y - h * 0.53, w * 0.83, d * 0.83, x, z],
        [y, w, d, x, z],
        [y + h * 0.64, w * 0.78, d * 0.78, x, z],
        [y + h, 0, 0, x, z],
      ],
      sides,
    );
  }

  /** Sweep a varying radius along a bent branch, strap or finger. */
  sweep(color: string, points: [...Point, number][], sides = 6) {
    const path = points.map(([x, y, z]) => new Vector3(x, y, z));
    const a = new Vector3(1, 0, 0),
      b = new Vector3(),
      t = new Vector3();
    this.grid(sides, path.length - 1, (u, _v, _i, j) => {
      if (u === 0) {
        t.subVectors(path[Math.min(j + 1, path.length - 1)], path[Math.max(0, j - 1)]).normalize();
        if (Math.abs(t.dot(a)) > 0.98) a.set(0, 0, 1);
        b.crossVectors(a, t).normalize();
        a.crossVectors(t, b).normalize();
      }
      const r = points[j][3];
      const p = path[j]
        .clone()
        .addScaledVector(a, r * Math.sin(u * tau))
        .addScaledVector(b, r * Math.cos(u * tau));
      return [p.toArray(), color];
    });
  }

  get vertexCount() {
    return this.positions.length / 3;
  }

  /** Stand a newly planted tree upright on a sloping section of rock. */
  tilt(first: number, x: number, y: number, angle: number) {
    const c = Math.cos(angle),
      s = Math.sin(angle);
    for (let i = first * 3; i < this.positions.length; i += 3) {
      const dx = this.positions[i] - x,
        dy = this.positions[i + 1] - y;
      this.positions[i] = x + c * dx - s * dy;
      this.positions[i + 1] = y + s * dx + c * dy;
    }
  }

  geometry() {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
    g.setAttribute("color", new Float32BufferAttribute(this.colors, 3));
    g.setAttribute("uv", new Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    return g;
  }

  mesh<M extends Material>(material: M) {
    return solid(this.geometry(), material);
  }

  cast() {
    return castOf(this.geometry());
  }
}

let painted: MeshStandardMaterial | undefined;
let scattered: MeshStandardMaterial | undefined;

/**
 * The same material for an instanced mesh. Three.js looks for the shader of a material anew each
 * time it goes from a single mesh to an instanced one and back, in every picture. So the two never
 * share one. The shaders stay the same, so none has to be built for this.
 */
export function forMany<M extends Material>(material: M): M {
  let many = manys.get(material) as M | undefined;
  if (!many) {
    many = material.clone();
    many.onBeforeCompile = material.onBeforeCompile;
    manys.set(material, many);
  }
  return many;
}
const manys = new WeakMap<Material, Material>();
/** The paint for instanced meshes that are coloured one by one. */
export function paintMany() {
  scattered ??= paint().clone();
  return scattered;
}

/** Layer torn, dry strokes at three scales. The same small tile follows the grain of each mesh. */
export function paint() {
  if (painted) return painted;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const g = canvas.getContext("2d")!;
  const rand = random(721);
  g.fillStyle = "#dadada";
  g.fillRect(0, 0, 512, 512);
  for (const size of [65, 23, 5]) {
    for (let i = 0; i < 60000 / size; i++) {
      const x = rand() * 512,
        y = rand() * 512,
        w = size * (0.1 + rand() * 0.45),
        h = size * (0.4 + rand() * 1.5);
      g.fillStyle = ["#4d606b", "#ffdd94", "#73908e", "#ffffff", "#ffffff"][i % 5];
      g.globalAlpha = (0.16 + rand() * 0.47) * (size === 5 ? 0.55 : 1);
      for (const dx of [0, x < 256 ? 512 : -512])
        for (const dy of [0, y < 256 ? 512 : -512]) {
          g.setTransform(1, 0, -0.38, 1, x + dx, y + dy);
          g.beginPath();
          g.moveTo(0, 0);
          g.lineTo(w * 0.8, -h * 0.17);
          g.lineTo(w, h * 0.55);
          g.lineTo(w * 0.35, h);
          g.lineTo(w * 0.27, h * 0.67);
          g.lineTo(0, h * 0.93);
          g.fill();
        }
    }
  }
  const map = new CanvasTexture(canvas);
  map.wrapS = map.wrapT = RepeatWrapping;
  painted = new MeshStandardMaterial({
    map,
    vertexColors: true,
    side: DoubleSide,
    flatShading: true,
    roughness: 0.85,
  });
  return painted;
}
