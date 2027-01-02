import { CanvasTexture, SRGBColorSpace } from "three";
import { random } from "../../sim/boxes";
import { type Point, paint, type Sculpt, tau } from "./sculpt";

// Plates in dark worn metal, so that only cracks and wounds shine. For now only with `?worn`.
const isWorn = () =>
  typeof location !== "undefined" && new URLSearchParams(location.search).has("worn");
export const metal = <T>(bright: T, worn: T) => (isWorn() ? worn : bright);

export function canvas(w: number, h: number, base: string) {
  const tile = document.createElement("canvas");
  tile.width = w;
  tile.height = h;
  const g = tile.getContext("2d")!;
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  return g;
}

export function texture(g: CanvasRenderingContext2D) {
  const map = new CanvasTexture(g.canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export function disc(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  g.fillStyle = color;
  g.beginPath();
  g.arc(x, y, r, 0, tau);
  g.fill();
}

export function lamp(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  const spill = g.createRadialGradient(x, y, 0, x, y, r);
  spill.addColorStop(0, "#ffb43c");
  spill.addColorStop(0.18, "#e37021");
  spill.addColorStop(0.53, "#9d3c1055");
  spill.addColorStop(1, "#80320000");
  g.fillStyle = spill;
  g.fillRect(x - r, y - r, 2 * r, 2 * r);
}

export function rivet(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  disc(g, x, y + r * 0.36, r * 1.35, "#122022c9");
  disc(g, x, y, r, "#926437");
  disc(g, x, y - r * 0.21, r * 0.78, "#eab967");
  disc(g, x - r * 0.2, y - r * 0.49, r * 0.38, "#ffedb4");
}

// One field per scallop. Reserve the margins for the turned lip and forged fittings.
export function bronze() {
  const g = canvas(1024, 640, "#17242a");
  const light = canvas(1024, 640, "black");
  const rand = random(732);
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 5; i++) {
      const x = i * 256 - (row === 1 ? 128 : 0),
        y = 56 + row * 176;
      const shade = g.createLinearGradient(0, y, 0, y + 176);
      shade.addColorStop(0, "#153335");
      shade.addColorStop(0.11, "#326862");
      shade.addColorStop(0.65, rand() < 0.5 ? "#598f80" : "#467f79");
      shade.addColorStop(1, "#274c4a");
      g.fillStyle = shade;
      g.fillRect(x + 3, y + 3, 250, 169);
      g.strokeStyle = "#bfcd9c80";
      g.lineWidth = 2;
      g.strokeRect(x + 6, y + 6, 244, 163);
      for (const dx of [18, 238])
        for (const dy of [19, 154]) {
          for (let j = 0; j < 13; j++) {
            g.fillStyle = j % 3 ? "#b4531d57" : "#48c5a255";
            g.fillRect(x + dx + rand() * 22 - 11, y + dy, 1 + rand() * 5, rand() ** 2 * 125);
          }
          rivet(g, x + dx, y + dy, 6);
        }
    }
  }
  // Old impacts with a shadow on the upper edge and a sliver of bare metal below.
  for (let i = 0; i < 130; i++) {
    const x = rand() * 1024,
      y = 50 + rand() * 540,
      r = 1 + rand() ** 4 * 12;
    disc(g, x, y + 2, r, "#c0c78e99");
    disc(g, x, y, r, "#142d31af");
  }
  for (const x of [112, 912]) {
    g.fillStyle = "#132827";
    g.fillRect(x - 18, 50, 36, 540);
    g.fillStyle = "#a66c36";
    g.fillRect(x - 12, 50, 24, 540);
    g.fillStyle = "#ecc576";
    g.fillRect(x - 10, 50, 6, 540);
    for (let j = 0; j < 9; j++) rivet(g, x, 68 + j * 62, 8);
    // Hood with a caged amber light, reflected in the copper strap.
    lamp(light, x, 276, 127);
    g.fillStyle = "#20292b";
    g.fillRect(x - 27, 225, 54, 93);
    g.fillRect(x - 38, 230, 76, 15);
    for (const dx of [-16, 2]) {
      light.fillStyle = "#ffd883";
      light.fillRect(x + dx, 250, 14, 54);
    }
    g.fillStyle = "#ffcb71";
    g.fillRect(x - 33, 311, 66, 5);
  }
  // Worn double lines mark the running edge. Leave gaps along the lower line for drainage.
  for (const y of [65, 558]) {
    g.fillStyle = "#0d2427";
    g.fillRect(0, y, 1024, 22);
    g.fillStyle = metal("#ffcf70", "#6d5c42");
    g.fillRect(0, y + 4, 1024, 4);
    for (let i = 0; i < 16; i++) g.fillRect(i * 64 + 3, y + 11, 54, 7);
  }
  for (let j = 0; j < 24000; j++) {
    const x = rand() * 1024,
      y = rand() * 640;
    g.fillStyle = ["#19283445", "#fdf4c534", "#49cea630", "#ad5f2841"][j % 4];
    g.fillRect(x, y, 1 + rand() * 5, rand() ** 5 * 48 + 1);
  }
  for (const y of [0, 592]) {
    g.fillStyle = "#f1dfbf";
    g.fillRect(0, y, 1024, 48);
    for (let j = 0; j < 800; j++) {
      g.fillStyle = j % 2 ? "#7c542952" : "#38352788";
      g.fillRect(rand() * 1024, y + rand() * 48, rand() * 5, rand() * 5);
    }
  }
  // The rolled inner edge catches the light even under the belly.
  light.fillStyle = "#c98129";
  light.fillRect(0, 604, 38, 36);
  const m = paint().clone();
  m.map = m.bumpMap = texture(g);
  m.bumpScale = 0.15;
  m.metalness = 0.23;
  m.roughness = 0.55;
  m.emissive.setScalar(metal(1, 0.4));
  m.emissiveMap = texture(light);
  return m;
}

// The eye and its short boarding ladder are cast into the moving plate.
export function tackle(
  s: Sculpt,
  at: (x: number, y: number, d: number) => Point,
  width: number,
  y: number,
  radius: number,
) {
  function fitting(x: number, dy: number, d: number): Point {
    return at(x / width, y + dy, d);
  }
  const brass = metal("#ffca5b", "#5c4e3c");
  s.grid(16, 5, (u, _v, _i, j) => {
    const a = tau * u;
    const r = radius * [1.32, 1.14, 1.04, 0.83, 0.72, 0.72][j];
    const d = [-0.18, 0.61, 0.83, 0.83, 0.58, -0.24][j];
    return [
      fitting(Math.sin(a) * r, Math.cos(a) * r, d),
      [
        "#162727",
        metal("#96612c", "#43382c"),
        metal("#ffe2a2", "#77694f"),
        brass,
        "#88532a",
        "#302a25",
      ][j],
      j === 2 || j === 3 ? metal(1.65, 1) : 1,
      [j === 2 || j === 3 ? 0.022 : 0.08, 0.035],
    ];
  });
  // Dark dogs divide the lit bevel into quarters and pin the ring to its seat.
  for (let i = 0; i < 4; i++) {
    const a = (tau * (i + 0.5)) / 4;
    s.grid(2, 1, (u, v) => {
      const r = radius * (0.94 + 0.31 * v);
      const angle = a + 0.17 * (u - 0.5);
      return [
        fitting(Math.sin(angle) * r, Math.cos(angle) * r, 0.88 - 0.24 * v),
        u === 0.5 ? metal("#ffe298", "#77694f") : metal("#633d20", "#3a2f26"),
      ];
    });
  }
  for (const sign of [-1, 1]) {
    s.sweep(
      "#443630",
      [
        [...fitting(sign * 0.61, -radius, 0.68), 0.105],
        [...fitting(sign * 0.61, -radius - 2.42, 0.65), 0.105],
      ],
      4,
    );
  }
  for (let i = 0; i < 5; i++) {
    const dy = -radius - i * 0.48 - 0.33;
    s.sweep(
      brass,
      [
        [...fitting(-0.74, dy, 0.69), 0.094],
        [...fitting(0.74, dy, 0.69), 0.094],
      ],
      4,
    );
  }
}
