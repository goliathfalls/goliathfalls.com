import {
  type Color,
  type Light,
  Matrix4,
  type Mesh,
  type Object3D,
  PerspectiveCamera,
  ShaderMaterial,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from "three";
import { reflects } from "../prepare";

export const noise = `
  float h(vec2 p){vec3 q=fract(p.xyx*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
  float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y); }`;

/** Layer one contains only silhouettes that read at the scale of a ripple. */
export function reflect(object: Object3D) {
  object.traverse((m) => m.layers.enable(1));
}

export function tide(fog: Color, inside = false) {
  const target = new WebGLRenderTarget(576, 324);
  const mirror = new PerspectiveCamera();
  mirror.layers.set(1);
  const projection = new Matrix4();
  const material = new ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      /** Where the water has drawn back: middle, radius and depth. */
      ebb: { value: new Vector4(0, 0, 1, 0) },
      eyeAt: { value: new Vector3() },
      fog: { value: fog },
      image: { value: target.texture },
      liveReflection: { value: true },
      mirror: { value: projection },
    },
    vertexShader: inside
      ? `varying vec3 p; varying vec4 reflected; uniform mat4 mirror;
    void main(){ vec4 w=modelMatrix*vec4(position,1.);p=w.xyz; reflected=mirror*w;gl_Position=projectionMatrix*viewMatrix*w; }`
      : swell,
    fragmentShader: inside
      ? `varying vec3 p; varying vec4 reflected; uniform sampler2D image;uniform vec3 fog,eyeAt;uniform float time;uniform bool liveReflection;
    ${noise}
    void main(){
      vec3 ray=p-eyeAt;
      float d=length(ray);
      vec2 dir=normalize(ray.xz+.0001);
      vec2 q=p.xz*vec2(1.,2.3);
      float wave=n(q*.6+time*vec2(.36,.8))-.5;
      float r=n(q*2.+time*vec2(-.28,.6))-.5;
      float chop=h(floor(vec2(q.x*2.,q.y*4.)+wave*1.5))-.5;
      float slope=(wave*.5+r*.34+chop*.24)/(1.+d*.012);
      vec3 reflection=fog*(.54+.34*n(q*.09+wave*.18));
      if(liveReflection){
        vec2 uv=reflected.xy/reflected.w*.5+.5+vec2(r*.025,slope*.19);
        reflection=texture2D(image,clamp(uv,.002,.998)).rgb;
      }
      float shine=pow(1.-clamp(-ray.y/d,0.,1.),2.);
      vec3 bed=vec3(.029,.049,.063)*(.5+n(q*.19));
      vec3 c=mix(bed,reflection,clamp(.24+.54*shine+slope*.5,.1,.9));
      c+=vec3(.38,.47,.56)*max(.0,slope+.02)*(.4+shine);
      float gold=abs(dir.x+(.3*slope)+(eyeAt.x/max(1.,eyeAt.z+224.)));
      float path=exp(-gold*32.)*max(0.,-dir.y)*shine;
      c+=vec3(1.,.51,.14)*path*(.06+smoothstep(.05,.25,slope)*1.5);
      c=mix(c,fog,1.-exp(-d*d*.000085));
      gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }`
      : surf,
  });
  // Render once before the nearest pool. Keep the main frame's counters and shadow map.
  // With as many lights as the picture, the reflection shares its shaders. Those on things, such as
  // the hunter's lamp, never shone in it. They are dark there.
  const lights: Light[] = [];
  const were: number[] = [];
  function pool(mesh: Mesh, height: (eye: Vector3) => number = () => mesh.position.y) {
    mesh.renderOrder = -100;
    reflects(mesh, mirror, target);
    mesh.onBeforeRender = (renderer, scene, camera) => {
      if (camera === mirror) return;
      // Both views set the sun's shadow flag from Quality immediately before drawing.
      // In light mode keep the ripples and glints without drawing a second scene.
      const live = scene.children.some((light) => "isLight" in light && light.castShadow);
      material.uniforms.liveReflection.value = live;
      if (!live) return;
      // The image goes with the view it was drawn from, so it stays in place under a moving lens.
      if (material.userData.isHeld) return;
      // Asked for each time, because a hunter who joins or changes brings another lamp.
      lights.length = 0;
      scene.traverse((o) => {
        if (!("isLight" in o)) return;
        o.layers.enable(1);
        if (o.parent !== scene) lights.push(o as Light);
      });
      mirror.projectionMatrix.copy(camera.projectionMatrix);
      mirror.matrixAutoUpdate = false;
      mirror.matrix.copy(camera.matrixWorld);
      // Reflect world Y, then reverse camera X to keep a right-handed view.
      const e = mirror.matrix.elements;
      e[0] *= -1;
      e[2] *= -1;
      e[5] *= -1;
      e[9] *= -1;
      e[13] = 2 * height(camera.position) - e[13];
      mirror.updateMatrixWorld(true);
      projection.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse);
      const previous = renderer.getRenderTarget(),
        shadows = renderer.shadowMap.autoUpdate,
        reset = renderer.info.autoReset;
      renderer.shadowMap.autoUpdate = false;
      renderer.info.autoReset = false;
      for (const [i, light] of lights.entries()) {
        were[i] = light.intensity;
        light.intensity = 0;
      }
      try {
        renderer.setRenderTarget(target);
        renderer.render(scene, mirror);
      } finally {
        for (const [i, light] of lights.entries()) light.intensity = were[i];
        renderer.setRenderTarget(previous);
        renderer.info.autoReset = reset;
        renderer.shadowMap.autoUpdate = shadows;
      }
    };
  }
  return { material, pool };
}

// Three crossing wave trains. Sharpen the tops and stretch the troughs.
// The flooded path stays below the rings (0.35 m), even at a spring crest.
export const waveHeight = `
vec3 phases(vec2 p){
  float warp=sin(dot(p,vec2(.127,.081))-time*.71);
  return vec3(dot(p,vec2(-.106,.215)),dot(p,vec2(.083,.358)),dot(p,vec2(-.41,.56)))
    +vec3(.62,-.54,.48)*warp-time*vec3(1.34,1.77,2.2);
}
float waveHeight(vec2 p){
  vec3 waves=sin(phases(p));
  float surge=dot(waves,vec3(.56,.29,.15));
  float chop=.046*sin(dot(p,vec2(.34,.95))-time*2.1)+.027*sin(dot(p,vec2(-.88,1.64))-time*2.6);
  float range=distance(p,cameraPosition.xz);
  float scale=.12+.062*smoothstep(2.,11.,range);
  return scale*(surge+.36*surge*surge-.09)+chop*(1.-smoothstep(18.,44.,range));
}`;

// The spray and the displaced grid share a surface. Keep their short
// waves in sync with the wet line on the reefs.
export const openWater = `
${waveHeight}
uniform sampler2D company;
uniform vec4 warnings[8];
float swellAt(vec2 xz){
  float range=distance(xz,cameraPosition.xz);
  float exposed=1.-texture2D(company,vec2(.5,.78125)+xz/vec2(512.,1024.)).r;
  for(int i=0;i<8;i++){
    vec4 ring=warnings[i];
    if(ring.z<0.) continue;
    float gap=abs(distance(ring.xy,xz)-ring.z);
    float shelter=smoothstep(5.+range*.04,15.+range*.04,gap);
    exposed=min(exposed,mix(shelter,1.,smoothstep(0.,1.,ring.w)));
  }
  float ridge=dot(sin(phases(xz)),vec3(.56,.29,.15));
  float peak=.5+.5*ridge;
  float amplitude=.84*smoothstep(5.,18.,range)+2.55*smoothstep(16.,44.,range)+3.6*smoothstep(46.,100.,range);
  return amplitude*exposed*peak*peak*peak;
}
`;

// Spend most vertices in the first few metres. The mirror stays on the
// mean waterline so a crest can't fold the reflected image over itself.
const swell = `varying vec3 p; varying vec4 reflected; uniform mat4 mirror; uniform float time; uniform vec4 ebb;
${openWater}
void main(){
  // A fan of concentric arcs follows the horizontal field of view.
  // Widen it into a disc for a steep downward look or a banking camera.
  vec3 axis=-vec3(viewMatrix[0].z,viewMatrix[1].z,viewMatrix[2].z);
  vec2 forward=normalize(axis.xz+.000001);
  float nearEdge=length(axis.xz)-abs(axis.y)/projectionMatrix[1].y;
  float halfArc=atan(1./projectionMatrix[0].x,max(.001,nearEdge))+.21;
  float arc=mix(3.141593,halfArc,smoothstep(.04,.65,nearEdge-abs(viewMatrix[1].x)));
  float angle=-position.x*arc;
  float t=.5+.5*position.z;
  float range=t*(13.+t*(54.+96.*t*t))+1650.*pow(t,18.);
  vec2 xz=cameraPosition.xz+range*(cos(angle)*forward+sin(angle)*vec2(-forward.y,forward.x));
  vec2 off=(xz-ebb.xy)/ebb.z;
  p=vec3(xz.x,waveHeight(xz)+swellAt(xz)-ebb.w*exp(-dot(off,off)),xz.y);
  reflected=mirror*vec4(p.x,0.,p.z,1.);
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;

const surf = `
varying vec3 p; varying vec4 reflected;
uniform sampler2D image,grain,rocks;
uniform vec3 fog,eyeAt,sun,lamp;
uniform vec4 feet[4],hunter,wakes[5],fire;
uniform float time;
uniform bool liveReflection;
vec4 field(vec2 q){return texture2D(grain,q/256.);}
${waveHeight}
void main(){
  vec3 ray=p-eyeAt;
  float d=length(ray);
  vec2 dir=normalize(ray.xz+.0001);
  vec2 q=vec2(p.x,p.z+.17*p.x);
  float nearSea=1.-smoothstep(3.,14.,d);
  vec2 wind=vec2(-1.35,.76)*time;
  vec3 wash=field(q*vec2(.23,.58)-wind*.43).rgb-.5;
  vec3 broad=field(q*vec2(.96,2.8)-wind+wash.xy*1.78).rgb-.5;
  vec3 ripple=field(q*vec2(3.1,10.4)+wind+broad.rg*1.63).rgb-.5;
  // Bias the short ripples toward the sharper mip at grazing angles.
  vec3 chop=texture2D(grain,(q*vec2(14.,42.)-wind*3.+ripple.xy*2.)/256.,-1.).rgb-.5;
  vec3 phase=phases(p.xz);
  vec3 waves=sin(phase);
  float face=dot(cos(phase),vec3(.39,.28,.33));
  float ridge=dot(waves,vec3(.56,.29,.15));
  float slope=dot(vec4(wash.y,broad.x,ripple.y,chop.z),vec4(.24,.44,.38,.31))+.13*waves.z+.19*face;
  float shine=pow(1.-clamp(-ray.y/d,0.,1.),2.);
  // Keep the churn under the giant. In open water only the lip breaks.
  float nearest=1000.;
  float foam=0.;
  for(int i=0;i<4;i++){
    vec4 foot=feet[i];
    float gap=length((p.xz-foot.xy)*vec2(1.,.79))-foot.z;
    if(foot.z>0.) nearest=min(nearest,gap);
    foam=max(foam,foot.w*(1.-smoothstep(-2.,6.,gap+3.*wash.b)));
  }
  float calm=smoothstep(23.,71.,nearest);
  slope=mix(slope,.24*wash.y+.38*broad.x+.23*ripple.y+.09*chop.z+.11*waves.z+.17*face,calm);
  vec3 reflection=fog*(.22+.24*shine);
  if(liveReflection){
    vec2 uv=reflected.xy/reflected.w*.5+.5+vec2(.035*ripple.x,.21*slope)/(1.+d*.015);
    reflection=texture2D(image,clamp(uv,.002,.998)).rgb;
    vec3 streak=texture2D(image,clamp(uv+vec2(.005*broad.x,.095*ripple.y),.002,.998)).rgb;
    float amber=smoothstep(.12,.56,max(reflection.r-reflection.b,streak.r-streak.b));
    reflection+=vec3(3.6,1.45,.24)*amber*smoothstep(-.06,.28,chop.r+ripple.y);
    float ledge=texture2D(rocks,vec2(.5,.21484375)+p.xz/vec2(512.,-1024.)).a;
    foam=max(foam,ledge*.79*(1.-smoothstep(38.,61.,length(ray.xz)))*mix(1.,.1,calm));
  }
  // Backwash expands behind a strike. Its broken edge is slower and
  // wider than the sharp, solid warning ring.
  for(int i=0;i<5;i++){
    vec4 wake=wakes[i];
    float gap=distance(p.xz,wake.xy)-wake.z+wash.x*6.+broad.z;
    foam=max(foam,min(1.,wake.w)*(1.-smoothstep(.2,5.6,abs(gap))));
  }
  vec3 bed=vec3(.009,.021,.036)*(.85+broad.y);
  vec3 c=mix(bed,reflection,clamp(.12+.23*shine+slope*.64,.045,.68));
  // Use the unattenuated slope for the light, even in ankle-deep water.
  vec2 tilt=mat3x2(vec2(-.106,.215),vec2(.083,.358),vec2(-.41,.56))*(cos(phase)*vec3(.56,.29,.15));
  vec3 normal=normalize(vec3(-tilt.x, .38-.18*ridge,-tilt.y));
  float back=dot(normal.xz,normalize(sun.xz));
  c*=clamp(.68+.39*ridge+.28*wash.r+.73*back,.23,1.51);
  c+=vec3(.051,.132,.16)*smoothstep(.04,.89,back+.4*ridge+.49*broad.r);
  c+=vec3(.065,.14,.18)*smoothstep(.19,.81,ridge)*max(0.,face+.31*wash.y);
  c+=vec3(.09,.17,.22)*max(0.,slope+.31*ridge+.08);
  // Only steep, sunward facets catch the break in the clouds.
  float crossWind=length(dir-normalize(sun.xz)+vec2(.145*ripple.r+.072*broad.z,0.));
  float glint=smoothstep(.128,.38,slope+chop.y*.46);
  float lane=exp(-crossWind*14.);
  c+=vec3(1.,.93,.84)*lane*(.037+glint*2.7)*sqrt(shine);
  vec2 light=lamp.xz-eyeAt.xz;
  float along=dot(dir,light);
  float across=abs(dot(vec2(-dir.y,dir.x),light)+ripple.x*.42+broad.z*.27);
  float focus=along*eyeAt.y/max(.1,eyeAt.y+lamp.y);
  float trail=exp(-across*6.-abs(length(ray.xz)-focus)*.9);
  c+=vec3(4.6,1.84,.29)*hunter.w*trail*glint*(1.-smoothstep(1.,3.,lamp.y));
  float reach=distance(p.xz,hunter.xy);
  float contact=hunter.w*(1.-smoothstep(.1,1.,hunter.z));
  c*=1.-contact*.67*(1.-smoothstep(.08,.84,reach));
  foam=max(foam,contact*(1.-smoothstep(.18,.87,reach+ripple.y*.32)));
  // A crest supplies foam, but even fresh white water has open channels.
  float crest=smoothstep(.22,.74,ridge+.32*wash.x+.18*broad.y);
  // A thin windward lip unravels into long streaks down the back.
  float peak=ridge+.18*wash.x+.096*broad.y;
  float cap=smoothstep(.64,.79,peak)*(1.-smoothstep(.03,.22,abs(face+.19*wash.y+.07*broad.z)));
  float tail=smoothstep(.29,.72,peak)*smoothstep(.04,.31,face);
  vec2 torn=vec2(q.x*2.7+.61*q.y,q.y*.74)-wind*.43+wash.xy*1.98+broad.rg*.84;
  float strand=smoothstep(.55,.81,field(torn).r+.32*broad.x+.13*ripple.g);
  float breaker=max(cap,.71*tail*strand);
  foam=max(foam,mix(crest,breaker,calm));
  vec2 comb=field(q*vec2(3.2,9.)-wind*1.6+wash.xy*4.+broad.rg*.8).xy;
  vec2 cell=texture2D(grain,(q*vec2(16.,24.)-wind*4.+comb*2.+broad.rg*3.)/256.,-2.1).rg;
  float streak=.48*comb.x+.28*(broad.b+.5)+.24*(ripple.r+.5);
  float lace=1.-smoothstep(.03,.16,abs(streak-.55+.18*(cell.r-.5)));
  float holes=smoothstep(.37,.69,streak+.28*(cell.g-.5)+.26*wash.y);
  float white=foam*(.58*lace+.61*holes)*smoothstep(.34,.69,comb.y+.43*chop.y);
  white*=1.-nearSea*.66*(1.-smoothstep(.33,.68,cell.y+.52*ripple.x));
  float veil=smoothstep(.28,.65,streak+.26*wash.r)*(.16+.48*comb.g+.17*holes+.24*lace);
  white=mix(white,foam*veil,calm);
  c*=mix(.64+.42*smoothstep(.19,.82,cell.x+.41*ripple.y),.72+.13*wash.x+.12*ripple.r,calm);
  c=mix(c,vec3(.52,.67,.76)*(.85+.5*back+.81*lane),min(.96,white));
  // Narrow facets flash in the light path. Keep small reflections distinct
  // even where a low viewing angle stretches the footprint of a texel.
  vec2 facet=texture2D(grain,(q*vec2(47.,46.)-wind*9.+ripple.xy*3.)/256.,-2.4).rg;
  float spark=smoothstep(.74,.91,facet.r+.34*ripple.x+.24*broad.r+.31*chop.y);
  float broken=smoothstep(.23,.7,.54*facet.g+.46*cell.r+.25*ripple.y)*(1.-.8*calm*(1.-lane));
  c+=vec3(.11,.18,.23)*broken*max(0.,.26+face+.35*broad.y);
  // Fine, irregular capillaries run along the broken lip of the crest.
  float lip=abs(ridge-.52+.18*wash.y+.14*broad.z+.16*ripple.x);
  float curl=sin(dot(q,vec2(-.76,2.1))-time*3.1+2.7*wash.y+1.7*broad.r+.87*sin(phase.x));
  float fold=smoothstep(.35,1.,curl+.37*ripple.y+.35*chop.z);
  c+=vec3(.031,.076,.109)*fold*(.16+broken+.53*wash.x)*(1.-nearSea*.62)*(1.-smoothstep(8.,28.,d));
  c+=vec3(.39,.55,.63)*(1.-smoothstep(.01,.12,lip))*(.08+holes)*broken;
  c+=vec3(14.,12.,10.)*spark*spark*lane*(.26+crest+white)*sqrt(shine);
  vec3 towardsFire=fire.xyz-p;
  float hearth=exp(-length(towardsFire)*.071)*fire.w;
  float reflectionFire=0.;
  if(liveReflection){
    vec2 path=fire.xz-eyeAt.xz;
    float beam=abs(dot(vec2(-dir.y,dir.x),path)+ripple.y*1.5+broad.x);
    reflectionFire=exp(-beam*.85)*step(0.,dot(path,dir));
  }
  c+=vec3(1.,.263,.04)*hearth*(.14+.68*glint+reflectionFire*(.8+3.*glint));
  c+=vec3(1.,.29,.041)*exp(-2.2*distance(p,lamp))*(.21+glint);
  c=mix(c,fog,1.-exp(-d*d*.000005));
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
}`;
