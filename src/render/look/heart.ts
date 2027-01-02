import {
  type BufferGeometry,
  DoubleSide,
  Group,
  MeshBasicMaterial,
  PointLight,
  type Scene,
  ShaderMaterial,
  type Vector3,
} from "three";
import { random } from "../../sim/boxes";
import { type Bud, HEART } from "../../sim/inside";
import { glow } from "../shapes";
import type { Made } from "../steps";
import { weather } from "../storm";
import { halo } from "./coast";
import { geometryOf, type Point, paint, Sculpt, solid, tau } from "./sculpt";
import { reflect } from "./tide";

export function flowerShapes() {
  const stem = new Sculpt(),
    petal = new Sculpt(),
    core = new Sculpt();
  for (let i = 0; i < 4; i++) {
    const x = Math.sin(i * 1.6),
      z = Math.cos(i * 1.6);
    stem.sweep(i % 2 ? "#774e4a" : "#473037", [
      [0, 1, 0, 0.33],
      [x * 0.36, 2, z * 0.36, 0.26],
      [z * 0.5, 4, x * 0.5, 0.21],
      [-x * 0.52, 8, -z * 0.52, 0.31],
      [x * 1.6 + z * 2, 11, z * 1.4 - x * 2, 0.5],
      [x * 4 + z, 14, z * 3 - x, 0.6],
      [x * 8, 18, z * 4, 0.83],
      [x * 13, 22, z * 9, 1.15],
      [x * 18, 30, z * 12, 1.6],
    ]);
  }
  petal.grid(7, 10, (u, v) => {
    const w = u * 2 - 1,
      r = Math.sin(v * Math.PI) ** 0.72;
    return [
      [
        w * r * 0.99 + Math.sin(v * Math.PI) * v * 0.54,
        -v * 3.1,
        r * (1.53 - 0.48 * w * w + 0.09 * Math.cos(w * 9)) + v * 0.15,
      ],
      Math.abs(w) > 0.98 ? "#ffdaa0" : v < 0.3 ? "#89364b" : "#fa8e86",
      0.7 + v * 0.44,
    ];
  });
  core.oval("#ffdb89", [0, 0, 0], 0.89, 1.17, 0.89, 12);
  return { stem: stem.cast(), petal: petal.cast(), core: core.cast() };
}

/** Flowers hang from the vault. All in a hall share their shapes. */
export function flowers(scene: Scene, buds: Bud[], shapes: ReturnType<typeof flowerShapes>) {
  const stem = geometryOf(shapes.stem),
    petal = geometryOf(shapes.petal),
    core = geometryOf(shapes.core);
  return buds.map((bud) => flower(scene, bud, stem, petal, core));
}

/** The shell opens out and up, exposing the hook point. */
function flower(
  scene: Scene,
  bud: Bud,
  stem: BufferGeometry,
  petal: BufferGeometry,
  core: BufferGeometry,
) {
  const place = new Group();
  place.position.copy(bud.box.pos);
  const group = new Group();
  const piece = solid(petal, paint());
  const petals = Array.from({ length: 8 }, (_, i) => {
    const p = piece.clone();
    p.castShadow = false;
    p.position.y = 1.5;
    p.rotation.set(0, (i * tau) / 8, 0, "YXZ");
    group.add(p);
    return p;
  });
  const lamp = solid(core, new MeshBasicMaterial({ vertexColors: true, fog: false }));
  const light = new PointLight("#ffc065", 0, 46, 1.6);
  const shine = halo(glow(), 9, "#ff922f");
  lamp.add(shine);
  group.add(solid(stem, paint()), lamp);
  // The light stays when the flower hides, because another number of lights needs other shaders.
  place.add(group, light);
  scene.add(place);
  let open = 0;
  return (dt: number, time: number, eye: Vector3, hunter: Vector3) => {
    // During a zip the flower can pass between the lens and the hunter.
    const d = eye.distanceTo(place.position);
    group.visible =
      d > 4 && !(bud.open && d + hunter.distanceTo(place.position) < eye.distanceTo(hunter) + 1.85);
    open += ((bud.open ? 1 : 0) - open) * (1 - Math.exp(-4 * dt));
    petals.forEach((p, i) => {
      p.rotation.x = -open * (1.24 + (i % 2) * 0.44) - 0.025 * Math.cos(time * 2 + i);
    });
    light.intensity = group.visible ? open * 250 : 0;
    lamp.visible = bud.open;
    lamp.scale.setScalar(0.9 + Math.sin(time * 4) * 0.1);
  };
}

export function* heartShapes() {
  const muscle = new Sculpt(),
    cords = new Sculpt(),
    roots = new Sculpt(),
    rand = random(88);

  // Each bundle winds from a different height into a root. Sculpt the valley
  // and both banks in one skin so no shell edge can cut through a lit area.
  const bundles = [
    [-0.87, 0.94, 0.06, 0.47, 1.12],
    [-1.42, 0.49, 0.26, 0.26, 0.81],
    [0.86, -0.97, 0.13, 0.38, 1.42],
    [1.49, -1.23, 0.23, 0.31, 0.89],
    [2.41, 0.84, 0.09, 0.63, 1.17],
    [-2.46, 0.65, 0.16, 0.63, 1.03],
  ];
  const lowerFolds = [
    [-1.76, 1.48, 0.21, 0.78],
    [-0.63, -0.68, 0.15, 0.55],
    [0.84, 1.05, 0.24, 0.93],
    [1.94, -1.42, 0.18, 0.63],
  ];
  const surface = (a: number, v: number, pad = 0): [Point, string, number, [number, number]] => {
    const belly = Math.sin(Math.PI * v) ** 0.47;
    let rise = 0,
      groove = 0,
      pull = 0;
    for (const [angle, turn, start, span, height] of bundles) {
      if (v <= start) continue;
      const t = (v - start) / (1 - start);
      const axis =
        angle +
        turn * (t - 0.46) +
        0.115 * Math.sin(t * 5 + angle) +
        0.034 * Math.sin(t * 17 + 2 * angle);
      const d = ((1 - Math.cos(a - axis)) * 2) / (span * span);
      const arch = Math.sin(Math.PI * t) ** 0.52;
      rise += height * arch * Math.exp(-d * 1.35);
      groove += arch * Math.exp(-((d - 1.08) ** 2) * 2.1);
      pull += Math.exp(-d * 1.75) * t ** 4;
    }
    // Carry the shoulders down into the underside. A narrow crest on each
    // bundle turns into a broad fold before it meets the weight at the tip.
    let keel = 0;
    for (const [axis, turn, width, drop] of lowerFolds) {
      const across = a - axis - v * turn + 0.06 * Math.sin(v * 14 + axis);
      const bank = Math.sqrt(2 * (1 - Math.cos(across))) / width;
      keel += drop * Math.max(0, 1 - bank * 0.6) ** 2 * belly * Math.exp(-((v - 0.14) ** 2) * 14);
    }
    rise += keel;
    const dent = Math.exp(-9 * (1 - Math.cos(a + 1.25)) - (v - 0.59) ** 2 * 132);
    const swell = Math.exp(-3 * (1 - Math.cos(a - 0.98)) - (v - 0.41) ** 2 * 23);
    const seam = a - 0.46 + 1.45 * (v - 0.47) + 0.14 * Math.sin(v * 7);
    const cleft = Math.exp(-19 * (1 - Math.cos(seam)));
    const shape =
      1 -
      0.14 * cleft -
      0.19 * dent +
      0.21 * swell +
      0.071 * Math.sin(2 * a - v * 4) +
      0.034 * Math.cos(5 * a + v * 3) +
      0.015 * Math.sin(11 * a - v * 9);
    const r = 6.11 * belly * (0.92 + 0.19 * v) * shape + rise - 0.3 * groove + pad;
    const point: Point = [
      Math.sin(a) * r - 2.67 * (1 - v) ** 2 + 0.36 * Math.sin(v * 5),
      -7.65 +
        14.2 * v -
        1.19 * keel +
        belly * (1.15 * Math.sin(a + 0.44) * v + 2.18 * pull - 1.25 * swell - 0.75 * cleft * v),
      Math.cos(a) * r * 0.83 + 0.45 * Math.sin(v * 6),
    ];
    return [point, "#fff", 1, [rise, groove]];
  };
  muscle.grid(102, 54, (u, v) => surface(tau * (u - 0.5), v));
  yield;

  // Branch from a point on the parent vessel. Sink both ends into
  // the membrane, allowing the middle to bridge the recess of the chamber.
  const vein = (start: number, end: number, width: number, angle: (t: number) => number) => {
    const points: [...Point, number][] = [];
    const segments = width < 0.1 ? 22 : 42;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const r = width * (1.24 - 0.38 * t) * (1 - t) ** 0.61 * (1 + 0.11 * Math.cos(25 * t));
      const lift = 0.028 - 0.17 * r - 0.11 * t ** 10 - (width * 1.27 + 0.09) * (1 - t) ** 8;
      points.push([...surface(angle(t), start + (end - start) * t, lift)[0], r]);
    }
    cords.sweep("#555", points, width < 0.1 ? 5 : 7);
  };
  const path = (t: number) =>
    -0.33 + 0.87 * t + 0.15 * Math.sin(t * 6) + 0.046 * Math.sin(t * 19) + 0.018 * Math.sin(t * 46);
  vein(0.97, 0.09, 0.31, path);
  for (const [start, length, bend, size] of [
    [0.28, 0.48, 0.46, 0.115],
    [0.45, 0.38, -0.54, 0.102],
    [0.58, 0.26, 0.19, 0.068],
    [0.35, 0.27, -0.32, 0.052],
  ]) {
    vein(
      0.97 - start * 0.88,
      0.97 - (start + length) * 0.88,
      size,
      (t) => path(start + length * t) + bend * t + 0.05 * Math.sin(t * 9),
    );
  }
  vein(0.96, 0.24, 0.21, (t) => 1.15 + 0.82 * t + 0.1 * Math.sin(t * 11));
  vein(0.94, 0.16, 0.26, (t) => -1.26 - 0.84 * t + 0.15 * Math.sin(t * 8));
  vein(0.95, 0.12, 0.32, (t) => 2.49 - 0.98 * t + 0.21 * Math.sin(t * 7));

  yield;
  // Small cords peel off the inner banks into the window of thin skin.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const v = 0.28 + rand() * 0.63,
        length = 0.09 + rand() * 0.24;
      const a = side * (0.83 - 0.85 * (v - 0.48));
      const reach = 0.29 + 0.39 * rand();
      vein(
        v,
        Math.max(0.06, v - length),
        0.037 + 0.047 * rand(),
        (t) => a - side * (t * reach + 0.046 * Math.sin(7 * t + i) + 0.012 * Math.sin(21 * t + i)),
      );
    }
  }

  for (const [angle, turn, start, span, height] of bundles) {
    yield;
    const branch: [...Point, number][] = [];
    const bend = (rand() - 0.5) * 1.3;
    const width = height + span + 0.61;
    // The roots divide into broad tendons below the shoulder. The lowest
    // ring is buried, the upper rings run past the ceiling into the vault.
    const a = angle + turn * 0.54 + 0.115 * Math.sin(5 + angle);
    for (let i = 0; i < 12; i++) {
      const t = i / 12,
        v = 0.47 + start * 0.5 + t * (0.4 - start * 0.5);
      const k = (v - start) / (1 - start);
      const theta = angle + turn * (k - 0.46) + 0.115 * Math.sin(5 * k + angle);
      const r = width * t ** 1.36;
      const [x, y, z] = surface(theta, v, -0.77 * r - 0.29 * (1 - t))[0];
      const blend = t ** 2;
      branch.push([
        x + (3.48 * Math.sin(a) - x) * blend,
        y + (7.42 - y) * blend,
        z + (2.68 * Math.cos(a) - z) * blend,
        r,
      ]);
    }
    for (let i = 0; i <= 19; i++) {
      const t = i / 19,
        d = 3.48 + (26 + 11 * height) * t ** 1.84;
      const theta = a + bend * t + 0.18 * Math.sin(t * 8);
      branch.push([
        d * Math.sin(theta),
        7.42 + 27 * t - 2.7 * Math.sin(t * 6 + a) * t,
        d * Math.cos(theta) * 0.77,
        width * (1 - 0.53 * t + 0.085 * Math.sin(14 * t + a)),
      ]);
    }
    roots.sweep("#666", branch, 11);
    for (const side of [-1, 1]) {
      roots.sweep(
        "#777",
        branch.map(([x, y, z, r], i) => {
          const theta = a + side * (0.52 + i * 0.056) + 0.21 * Math.sin(i * 0.62);
          return [
            x + Math.sin(theta) * r * 0.84,
            y + 0.13 * r,
            z + Math.cos(theta) * r * 0.84,
            r * (0.28 + 0.069 * Math.sin(i * 0.8)),
          ];
        }),
        5,
      );
    }
  }
  const drop = new Sculpt();
  drop.loft("#ffd379", [
    [0, 0, 0],
    [0.08, 0.132, 0.132],
    [0.21, 0.17, 0.17],
    [0.48, 0.094, 0.094],
    [1, 0, 0],
  ]);
  const flesh = muscle.cast();
  yield;
  return { flesh, cords: cords.cast(), roots: roots.cast(), drop: drop.cast() };
}

export function heart(scene: Scene, shapes: Made<typeof heartShapes>) {
  const root = new Group();
  root.position.copy(HEART);
  // Signed distance to the blade and half the opening. Use the same incision
  // on the membrane and the cords so both pull back from the wound together.
  const incision = `
    vec2 wound(vec3 at, float index){
      float x=at.x+.8-index*.54;
      float across=at.y+3.46-index*2.39+x*(.37-index*.34)
        +(.17-index*.095)*(at.z-4.)+.24*sin(.84*x+index*2.4)+.09*sin(2.36*x-index);
      float tip=max(0.,1.-x*x*.033);
      float span=(.47+.08*sin(x*1.73+index))*tip*smoothstep(-.8,1.9,at.z);
      return vec2(across,span);
    }
  `;
  const flesh = new ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      cuts: { value: 0 },
      spared: { value: 0 },
      lastBeat: { value: 0 },
      grain: { value: weather },
      heartAt: { value: HEART },
    },
    vertexColors: true,
    side: DoubleSide,
    vertexShader: `
      uniform float time,cuts;
      varying vec3 p,m,eye;
      varying vec2 relief;
      varying float skin,pulse;
      ${incision}
      void main(){
        p=position;
        skin=color.r;
        relief=uv;
        float down=clamp((6.-p.y)/13.,0.,1.);
        float phase=time*2.4-down*.69;
        pulse=(pow(max(0.,sin(phase)),6.)+.5*pow(max(0.,sin(phase-.9)),8.))*(1.-cuts/3.);
        vec3 pos=p;
        for(int i=0;i<3;i++){
          if(float(i)>=cuts)break;
          vec2 slit=wound(p,float(i));
          float d=abs(slit.x);
          float cavity=1.-smoothstep(.0,slit.y+.09,d);
          float lip=1.-smoothstep(.0,.32,abs(d-slit.y));
          pos.z+=slit.y*(.36*lip-1.05*cavity);
          pos.y+=slit.y*.26*sign(slit.x)*lip;
        }
        pos.xz*=1.+pulse*.054*down;
        pos.y+=pulse*.61*down;
        vec4 seen=modelViewMatrix*vec4(pos,1.);
        eye=-seen.xyz;
        m=normalMatrix*normal;
        gl_Position=projectionMatrix*seen;
      }`,
    fragmentShader: `
      uniform sampler2D grain;
      uniform float cuts,spared,lastBeat;
      uniform vec3 heartAt;
      varying vec3 p,m,eye;
      varying vec2 relief;
      varying float skin,pulse;
      ${incision}
      vec3 field(vec2 q){return texture2D(grain,q/256.).rgb;}
      void main(){
        // Pigment and relief stay put as the viewer moves. A second, deeper
        // set of folds shifts behind them along the ray through the skin.
        vec2 q=vec2(p.x-.35*p.z,p.y+.27*p.z);
        vec3 mass=field(q*.83);
        q.x+=.42*abs(p.x)*sin(p.y*.38)+.27*mass.g;
        vec3 tissue=field(q*vec2(4.,2.8));
        vec3 small=field(q*vec2(19.,9.)+tissue.xy);
        float fibre=dot(small,vec3(.48,.31,.21))-.5;
        float ridge=skin>.5?relief.x:1.;
        float recess=skin>.5?relief.y:0.;
        float shade=1.-.83*smoothstep(.03,.85,recess);
        vec3 N=normalize(m);
        vec3 V=normalize(eye);
        if(dot(N,V)<0.)N=-N;
        N=normalize(N+vec3(tissue.xy-.5,0.)*.23+vec3(fibre,-fibre,0.)*.32);
        float face=clamp(dot(N,V),0.,1.);
        float wet=max(0.,dot(N,normalize(V+vec3(-.69,.67,-.23))));
        float rim=1.-face;
        float top=smoothstep(2.,21.,p.y);
        float light=.48+.32*N.y-.19*N.x+.23*mass.b+.23*fibre;
        vec3 c=mix(vec3(.045,.009,.021),vec3(.201,.048,.045),mass.g*.7+.3*tissue.r)*light;
        c*=shade*(.57+skin*.46)*(.86+.55*ridge);
        float bead=smoothstep(.47,.86,small.b+.26*(tissue.g-.5));
        c+=vec3(.44,.49,.59)*(.035*pow(wet,13.)+1.25*pow(wet,155.)*bead*skin+.107*rim*rim)*shade;
        c=mix(c,vec3(.04,.023,.047),top*.69);
        vec3 ray=normalize(p+heartAt-cameraPosition);
        vec2 deep=p.xy+ray.xy*1.47;
        vec2 foldUV=vec2(deep.x+.45*sin(deep.y*1.15)+.37*mass.r,deep.y);
        vec3 fold=field(foldUV*vec2(2.4,.74));
        float veil=field(foldUV*vec2(6.7,2.1)+fold.gb*1.63).r;
        float membrane=.11+.89*smoothstep(.13,.89,fold.r+.44*(mass.r-.5)+.31*fibre+.36*(veil-.5));
        vec3 pores=field(q*vec2(34.,25.)+tissue.rg);
        membrane*=.68+.54*pores.r+.16*small.b;
        membrane*=.42+.58*smoothstep(.02,.23,abs(fold.g+.09*veil-.43));
        float thin=skin*(1.-smoothstep(.0,.85,ridge+.26*recess+.32*(tissue.x-.5)+.21*fibre));
        vec2 center=deep+vec2(1.53,2.75);
        float core=exp(-dot(center*center,vec2(.43,.29)));
        float warmth=exp(-dot(center*center,vec2(.054,.052)));
        float energy=(1.+pulse*.51+spared*1.42)*(1.-cuts/3.+lastBeat);
        float farLight=smoothstep(39.,147.,length(eye));
        float glow=thin*membrane*(.44+.56*face);
        c+=energy*(vec3(.68,.119,.022)*warmth*(.078*skin+glow)
          +vec3(2.94,1.17,.16)*core*glow+vec3(1.,.51,.1)*farLight*2.*skin);
        for(int i=0;i<3;i++){
          if(float(i)>=cuts)break;
          vec2 slit=wound(p,float(i));
          float rag=.34*(tissue.g-.5)+.19*(small.r-.5)+.12*(pores.g-.5);
          float across=slit.x+rag*slit.y;
          float d=abs(across);
          float width=slit.y*(.8+.38*mass.b+.3*fibre);
          float bank=d-width;
          float lip=1.-smoothstep(.0,.18,abs(bank-.064));
          float split=1.-smoothstep(-.09,.025,bank);
          float inside=1.-smoothstep(.0,width+.02,d);
          vec3 wall=mix(vec3(.016,.006,.014),vec3(.112,.034,.027),tissue.b*(1.-inside));
          wall+=energy*vec3(3.1,1.16,.19)*inside*(.47+.66*veil+.22*fibre);
          vec3 torn=c*(.55+.53*mass.r)+vec3(.14,.042,.022)*(.5+small.g);
          torn*=across>0. ? .62 : 1.28;
          c=mix(c,mix(mix(c,torn,lip),wall,split),smoothstep(.0,.105,slit.y));
        }
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  });
  const bloom = halo(glow(), 27, "#ff9b37");
  bloom.position.set(-1.5, -2.4, 6.6);
  bloom.renderOrder = 3;
  const tear = solid(shapes.drop, new MeshBasicMaterial({ vertexColors: true, fog: false }));
  const glint = halo(glow(), 1.36, "#ffaf3d");
  tear.add(glint);
  root.add(solid(shapes.flesh, flesh), bloom, tear);
  reflect(root);
  const vessels = solid(shapes.cords, flesh);
  vessels.castShadow = false;
  root.add(vessels);
  const wood = solid(shapes.roots, flesh);
  wood.castShadow = false;
  wood.position.copy(HEART);
  scene.add(root, wood);
  let takenAt = 0;
  return (beat: number, cuts: number, time: number, spared: boolean, eye: Vector3) => {
    if (cuts === 3 && flesh.uniforms.cuts.value !== 3) takenAt = time;
    flesh.uniforms.lastBeat.value = cuts === 3 ? Math.max(0, 1 - (time - takenAt) * 1.9) : 0;
    flesh.uniforms.time.value = time;
    flesh.uniforms.spared.value = Number(spared);
    flesh.uniforms.cuts.value = cuts;
    const far = Math.min(1, Math.max(0, (eye.distanceTo(HEART) - 45) / 117));
    bloom.material.opacity = far * (spared ? 0.72 : 0.52 + beat * 0.039) * (1 - cuts / 3);
    tear.visible = cuts < 3;
    tear.position.set(-2.67, -7.7 - 7.5 * ((time * 0.51) % 1) ** 2, -0.13);
  };
}
