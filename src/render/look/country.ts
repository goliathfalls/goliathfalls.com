import { CircleGeometry, Color, Mesh, PlaneGeometry, type Scene, Vector3, Vector4 } from "three";
import { random } from "../../sim/boxes";
import { Hollow } from "../../sim/hollow";
import { type Floor, HEART, type Inside } from "../../sim/inside";
import { LANDING } from "../../sim/salt";
import { TUBE } from "../../sim/street";
import type { Made } from "../steps";
import { mist, mistShape } from "./banks";
import { cascade } from "./falls";
import { Sculpt, solid, tau } from "./sculpt";
import { type Island, island, islandShape, rock, terraceShapes } from "./terraces";
import { noise, reflect, tide } from "./tide";
import { Plants, undergrowth, undergrowthShapes } from "./undergrowth";
import { vault, vaultShapes } from "./vault";

export const dusk = new Color("#988596");
/** The air in a dead body: cold, and green from the sea. */
export const drowned = new Color("#587079");

/**
 * Everything that stands in the country. `hall` belongs to this recipe alone. One stream of random
 * numbers runs through all of it, so the order matters.
 */
export function* countryShapes(hall: Inside) {
  const rand = random(57);
  const hollow = hall instanceof Hollow;
  const falls = new Sculpt(),
    trees = new Plants(),
    lilies = new Plants();
  const roof = yield* vaultShapes(rand, falls, !!hall.street);
  const fog = mistShape(rand, true);
  yield;
  // Each hunt throws the steps of a small dungeon to the left or to the right. Both are made, with
  // the same random numbers, and the hunt picks one.
  const tapes: number[][] = [];
  const islands: Island[][] = [];
  for (const [i, f] of hall.floors.entries()) {
    islands[i] = [];
    if (f.moves) continue;
    // Overflow at the exposed lip of a high, dry terrace. Leave its centre clear for the zip.
    if (!f.wet && f.hx > 12) {
      for (const [x, width] of [
        [-0.53, 0.21],
        [-0.31, 0.058],
        [0.33, 0.2],
        [0.87, 0.082],
      ]) {
        falls.grid(6, 9, (u, v) => [
          [
            (x + width * u) * f.hx,
            f.top + 0.095 - (f.top + 11) * v,
            f.z + f.hz - 0.34 + Math.sqrt(v) * 2.6,
          ],
          "#fff",
        ]);
      }
    }
    if (f.round)
      for (const angle of [-1.32, -0.81, -0.73, 0.27, 0.39, 0.98, 1.69, 2.38]) {
        falls.grid(6, 9, (u, v) => {
          const a = angle + 0.13 * u,
            r = f.hx - 0.16 + 2.42 * Math.sqrt(v);
          return [
            [f.x + Math.sin(a) * r, f.top + 0.13 - v * (f.top + 11), f.z + Math.cos(a) * r],
            "#fff",
          ];
        });
      }
    const tape: number[] = [];
    tapes[i] = tape;
    const write = () => {
      const x = rand();
      tape.push(x);
      return x;
    };
    const land = yield* islandShape(f, hollow ? write : rand, trees, hall);
    // Plane off the landing's loose stones where the moving floor passes its edge.
    if (hall.street && f.z === LANDING.z) {
      const p = land.shape.attributes.position;
      for (let k = 2; k < p.length; k += 3) p[k] = Math.max(TUBE.front, p[k]);
    }
    islands[i].push(land);
    if (!f.wet) continue;
    if (f.round) {
      const sprout = random(364);
      for (let i = 0; i < 26; i++) {
        const angle = (i * tau) / 26 + sprout() * 0.09;
        const radius = f.hx - 2 - sprout() * 8;
        for (let j = 0; j < 7; j++) {
          const a = angle + 0.13 * sprout(),
            r = radius + sprout() * 2;
          lilies.add(
            f.x + r * Math.sin(a),
            f.top + 0.041,
            f.z + r * Math.cos(a),
            0.68 + sprout() * 0.98,
            sprout() * tau,
          );
        }
      }
    }
  }
  if (hollow) {
    for (const f of hall.floors) f.x = -f.x;
    for (const [i, f] of hall.floors.entries()) {
      if (!f.x) continue;
      let k = 0;
      islands[i].push(yield* islandShape(f, () => tapes[i][k++], trees, hall));
    }
  }
  const { banks, fringe } = yield* terraceShapes(rand, trees, falls, hollow);
  return {
    vault: roof,
    mist: fog,
    islands,
    banks,
    fringe,
    falls: falls.cast(),
    trees: trees.places(),
    lilies: lilies.places(),
    plants: yield* undergrowthShapes(hollow),
  };
}

/** The island of a floor, on the side where this hunt has it. */
const sideOf = (islands: Island[], f: Floor) => islands.find((i) => i.x === f.x)!;

function joined(lists: Float64Array[]) {
  const all = new Float64Array(lists.reduce((sum, list) => sum + list.length, 0));
  let at = 0;
  for (const list of lists) {
    all.set(list, at);
    at += list.length;
  }
  return all;
}

/** `tideAt` gives the height of the rising sea in a small dungeon. */
export function* country(
  scene: Scene,
  hall: Inside,
  living: boolean,
  shapes: Made<typeof countryShapes>,
  tideAt?: () => number,
  /** Told of each floor that stands. */
  stood?: () => void,
) {
  const air = living ? dusk : drowned;
  const { material: water, pool } = tide(air, true);
  // Keep the shared tide camera and quality switch. Sheltered pools have much shorter ripples.
  water.uniforms.heart = { value: HEART };
  water.uniforms.pulse = { value: 0 };
  water.uniforms.hunter = { value: new Vector3() };
  water.uniforms.guardian = { value: hall.guardian?.pos ?? new Vector3(0, -999, 0) };
  const impacts = Array.from({ length: 3 }, () => new Vector4(0, 0, -10, 0));
  let nextImpact = 0;
  water.uniforms.impacts = { value: impacts };
  water.fragmentShader = `
  varying vec3 p;
  varying vec4 reflected;
  uniform sampler2D image;
  uniform bool liveReflection;
  uniform vec3 eyeAt,heart,fog,hunter,guardian;
  uniform float time,pulse;
  uniform vec4 impacts[3];
  ${noise}
  vec2 wake(vec3 at,float scale) {
    float r=distance(at.xz,p.xz)/scale;
    float weight=(1.-smoothstep(.15,1.5,abs(p.y-at.y)))*(1.-smoothstep(.3,2.4,r));
    return vec2((1.-smoothstep(.1,.76,r))*weight,sin(r*13.-time*6.)*weight);
  }
  void main(){
    vec3 ray=p-eyeAt;
    vec2 ripples=wake(hunter,.72)+wake(guardian,1.27);
    float d=length(ray);
    vec2 dir=normalize(ray.xz+.0001);
    float low=n(p.xz*.52+vec2(time*.23,0.))-.5;
    vec2 q=vec2(p.x+low,p.z+low*.13);
    float ripple=n(q*vec2(1.15,7.3)+time*vec2(.26,1.13))-.5;
    float silk=n(q*vec2(2.4,16.)-vec2(0.,time*1.7))-.5;
    float crossWave=n(q*vec2(4.,1.4)+vec2(time*.67,0.))-.5;
    for(int i=0;i<3;i++){
      vec4 hit=impacts[i];
      float age=time-hit.z;
      if(age>1.17)continue;
      float radius=distance(p.xz,hit.xy);
      float band=radius-age*5.7+low*.23;
      ripples.y+=hit.w*cos(10.*band)*exp(-abs(band)*2.1)*(1.-smoothstep(.17,1.17,age));
    }
    ripples.y*=.63+.55*ripple+.32*crossWave;
    float slope=(.32*low+.56*ripple+.26*silk+.23*crossWave+.16*ripples.y)/(1.+d*.018);
    float shine=pow(1.-clamp(-ray.y/d,0.,1.),2.);
    vec3 reflection=fog*(.34+.44*n(q*.12+low*.13));
    if(liveReflection){
      vec2 uv=reflected.xy/reflected.w*.5+.5+vec2(.011*ripple,slope*.098);
      reflection=texture2D(image,clamp(uv,.002,.998)).rgb;
    }
    vec3 bed=vec3(.023,.037,.052)*(.56+n(q*.34));
    vec3 c=mix(bed,reflection,clamp(.19+.57*shine+slope*.27,.12,.87));
    vec2 light=normalize(heart.xz-eyeAt.xz+.001);
    float path=exp(-abs(dir.x*light.y-dir.y*light.x+slope*.19)*14.)*max(0.,dot(dir,light));
    float glow=path*(.075+smoothstep(.05,.29,slope)*2.19)*(.45+.55*shine);
    float ring=distance(p.xz,heart.xz+vec2(-.68,0.));
    float wave=ring-9.*fract(time*.51+.018);
    glow+=exp(-ring*.46)*(.69+.26*cos(wave*6.)*exp(-abs(wave)));
    float rose=smoothstep(.04,.31,reflection.r-reflection.b*.74);
    c+=pulse*vec3(1.,.388,.117)*glow;
    c+=vec3(.62,.19,.13)*rose*(.06+.69*smoothstep(.11,.34,slope));
    c+=vec3(.49,.208,.114)*pulse*smoothstep(.21,.41,slope)*(.31+n(q*.24));
    c+=vec3(.29,.32,.4)*smoothstep(.18,.48,slope)*.3;
    c+=vec3(.46,.29,.16)*smoothstep(.41,1.13,ripples.y);
    c*=1.-.56*clamp(ripples.x,0.,1.);
    gl_FragColor=vec4(mix(c,fog,1.-exp(-d*d*.000061)),1.);
    #include <colorspace_fragment>
  }`;
  const time = water.uniforms.time;
  const falling = new Vector4(0, 0, 0, 0);
  const rays = yield* vault(scene, air, living, time, shapes.vault);
  scene.add(mist(shapes.mist, true, time));
  const deep = new Mesh(new PlaneGeometry(160, 400).rotateX(-Math.PI / 2), water);
  deep.position.set(0, -10, -110);
  deep.frustumCulled = false;
  pool(
    deep,
    (eye) =>
      tideAt?.() ?? hall.floors.find((f) => f.wet && Math.abs(eye.z - f.z) < f.hz + 16)?.top ?? -10,
  );
  scene.add(deep);
  const ferns: Float64Array[] = [];
  for (const [i, f] of hall.floors.entries()) {
    if (f.moves) continue;
    yield;
    const own = sideOf(shapes.islands[i], f);
    ferns.push(own.ferns);
    scene.add(island(f, own, falling));
    stood?.();
    if (!f.wet) continue;
    const wet = new Mesh(
      (f.round ? new CircleGeometry(f.hx, 96) : new PlaneGeometry(f.hx * 2, f.hz * 2)).rotateX(
        -Math.PI / 2,
      ),
      water,
    );
    wet.position.set(f.x, f.top + 0.014, f.z);
    scene.add(wet);
  }
  yield;
  const banks = rock(shapes.banks),
    fringe = rock(shapes.fringe);
  scene.add(banks, fringe);
  reflect(banks);
  const sway = yield* undergrowth(
    scene,
    time,
    shapes.plants,
    shapes.trees,
    shapes.lilies,
    joined(ferns),
  );
  const stream = solid(shapes.falls, cascade(time));
  stream.castShadow = false;
  scene.add(stream);
  return {
    water,
    deep,
    ripple(at: Vector3, strength: number) {
      const floor = hall.floorAt(at.x, at.z, Infinity);
      if (Math.abs(at.y - floor) > 3.2 || !hall.floors.some((f) => f.wet && f.top === floor))
        return;
      impacts[nextImpact++ % impacts.length].set(at.x, at.z, time.value, strength);
    },
    breathe(detail: boolean, eye: Vector3, fall?: Vector3) {
      if (fall) falling.set(fall.x, fall.y + 1, fall.z, 1);
      else falling.w = 0;
      sway(detail, eye);
      rays.visible = fringe.visible = detail;
    },
  };
}
