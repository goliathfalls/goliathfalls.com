import {
  type Camera,
  DepthStencilFormat,
  DepthTexture,
  HalfFloatType,
  type Mesh,
  type PerspectiveCamera,
  type Scene,
  ShaderMaterial,
  UnsignedInt248Type,
  Vector2,
  Vector3,
  Vector4,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { drawAll, drawInPieces } from "./prepare";
import type { Quality } from "./quality";
import { breakLight } from "./storm";

const vertexShader = `varying vec2 st;
void main(){ st=uv; gl_Position=vec4(position.xy,0.,1.); }`;

const pictures = new WeakMap<WebGLRenderer, Picture>();

/** One set of buffers shared by the shore, hall and every subsequent visit. */
export function picture(renderer: WebGLRenderer, quality: Quality) {
  let result = pictures.get(renderer);
  if (!result) {
    result = new Picture(renderer, quality);
    pictures.set(renderer, result);
  }
  return result;
}

const grades = {
  outside: { exposure: 0.79, warmth: 0.0, glow: 0.42 },
  inside: { exposure: 1, warmth: 1, glow: 0.24 },
};

/** Leaves the time of one call for whoever measures the loading. */
function timed(name: string, work: () => void) {
  const start = performance.now();
  work();
  performance.measure(`loading part: ${name}`, { start });
}

class Picture {
  private readonly size = new Vector2();
  private readonly frame = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    stencilBuffer: true,
    depthTexture: new DepthTexture(1, 1, UnsignedInt248Type),
  });
  private readonly bright = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    depthBuffer: false,
  });
  private readonly soft = this.bright.clone();
  private readonly haze = this.bright.clone();
  private readonly wide = this.bright.clone();
  private readonly pixel = new Vector2();
  private readonly extract = new ShaderMaterial({
    uniforms: {
      source: { value: this.frame.texture },
      pixel: { value: this.pixel },
      shore: { value: false },
    },
    vertexShader,
    fragmentShader: `varying vec2 st; uniform sampler2D source; uniform vec2 pixel; uniform bool shore;
    vec3 glint(vec2 offset){
      vec4 s=texture2D(source,st+pixel*offset);
      vec3 c=s.rgb*clamp(s.a,0.,1.);
      float gold=smoothstep(.22,.62,c.r-c.b);
      float peak=max(c.r,max(c.g,c.b));
      if(shore){
        vec3 hot=vec3(1.,.51,.19)*gold*smoothstep(.67,1.6,peak);
        return min(c,vec3(3.))*smoothstep(.88,1.7,peak)+hot*1.72;
      }
      return min(c,vec3(6.))*smoothstep(1.05-.43*gold,1.8-.7*gold,peak);
    }
    void main(){
      gl_FragColor=vec4(.25*(glint(vec2(1,1))+glint(vec2(-1,1))+glint(vec2(1,-1))+glint(vec2(-1,-1))),1.);
    }`,
  });
  private readonly blur = new ShaderMaterial({
    uniforms: { source: { value: this.bright.texture }, stepSize: { value: new Vector2() } },
    vertexShader,
    fragmentShader: `varying vec2 st; uniform sampler2D source; uniform vec2 stepSize;
    void main(){
      vec2 a=stepSize*1.38,b=stepSize*3.23;
      gl_FragColor=texture2D(source,st)*.228
        +(texture2D(source,st+a)+texture2D(source,st-a))*.316
        +(texture2D(source,st+b)+texture2D(source,st-b))*.07;
    }`,
  });
  private readonly finish = new ShaderMaterial({
    uniforms: {
      source: { value: this.frame.texture },
      depth: { value: this.frame.depthTexture },
      bloom: { value: this.bright.texture },
      wide: { value: this.wide.texture },
      shore: { value: false },
      sun: { value: new Vector3() },
      frustum: { value: new Vector2() },
      pixel: { value: this.pixel },
      contact: { value: false },
      clipPlanes: { value: new Vector2() },
      exposure: { value: 1 },
      warmth: { value: 0 },
      glow: { value: 0 },
    },
    vertexShader,
    toneMapped: false,
    fragmentShader: `
    #include <tonemapping_pars_fragment>
    varying vec2 st;
    uniform sampler2D source,depth,bloom,wide;
    uniform bool shore;
    uniform vec3 sun;
    uniform vec2 frustum;
    uniform float exposure, warmth, glow;
    uniform bool contact;
    uniform vec2 clipPlanes;
    uniform vec2 pixel;
    // Opposed samples cancel the slope of a flat surface. Reject unrelated silhouettes.
    float crease(float z,vec2 offset){
      float a=texture2D(depth,st+offset).r,b=texture2D(depth,st-offset).r;
      vec2 delta=(z-vec2(a,b))/max(.0001,1.-z);
      float jump=max(abs(delta.x),abs(delta.y));
      return smoothstep(.009,.058,delta.x+delta.y)*(1.-smoothstep(.042,.103,jump));
    }
    // Look towards the opening for a gap in the depth buffer. Catch light
    // on the near side of a silhouette, tapering away from the sky.
    vec3 backlight(vec2 q){
      float z=texture2D(depth,st).r;
      vec2 dir=normalize(sun.xy+2.*q*frustum*sun.z+.00001);
      vec2 stepUV=dir*pixel;
      vec2 farDepth=vec2(texture2D(depth,st+stepUV*1.3).r,texture2D(depth,st+stepUV*3.4).r);
      vec2 edge=smoothstep(.09,.48,(farDepth-z)/max(.00001,1.-z));
      float exposed=smoothstep(-.4,.74,-sun.z);
      float rim=dot(edge,vec2(.34,.093))*exposed;
      return vec3(1.,.79,.49)*rim;
    }
    void main(){
      vec4 s=texture2D(source,st);
      vec3 c=s.rgb;
      // What is drawn over the picture, as the cable is, takes its share out of the alpha. No glow
      // from around it washes over it.
      float under=clamp(s.a,0.,1.);
      if(contact){
        float z=texture2D(depth,st).r;
        // The scene is already fogged. Keep contact within the foreground
        // instead of tracing distant branches and ribs over the mist.
        float distanceZ=clipPlanes.x*clipPlanes.y/mix(clipPlanes.y,clipPlanes.x,z);
        float weight=(1.-smoothstep(7.,20.,distanceZ))*under;
        if(weight>0.){
          vec2 r=pixel*min(6.,62./distanceZ);
          c*=1.-.072*weight*(crease(z,vec2(r.x,0))+crease(z,vec2(0,r.y))
            +crease(z,r*.56)+crease(z,vec2(-r.x,r.y)*.56));
        }
      }
      vec2 q=st-.5;
      if(shore){
        c+=backlight(q)*under;
        if(glow>0.) c+=glow*under*(texture2D(bloom,st).rgb+.93*texture2D(wide,st).rgb);
        c*=exposure*(1.-.41*smoothstep(.027,.43,dot(q,q)));
        float luma=dot(c,vec3(.2126,.7152,.0722));
        c=mix(vec3(luma),c,1.12);
        c*=mix(vec3(.84,.94,1.11),vec3(1.04,1.,.93),smoothstep(.04,.77,luma));
        // Compress only the shoulder so the hot cloud border holds its colour.
        c/=1.+.11*max(0.,max(c.r,max(c.g,c.b))-1.4);
        c=ACESFilmicToneMapping(max(vec3(.0),c));
        c+=vec3(.0015,.003,.006)*(1.-c);
      }else{
        if(glow>0.) c+=texture2D(bloom,st).rgb*glow*under;
        c*=exposure*(1.-.22*smoothstep(.08,.51,dot(q,q)));
        c*=mix(vec3(.94,.99,1.065),vec3(1.04,1.,.98),warmth);
        c=ACESFilmicToneMapping(c);
        c+=mix(vec3(.003,.006,.011),vec3(.006,.004,.008),warmth)*(1.-c);
      }
      gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }`,
  });
  private readonly quad = new FullScreenQuad();
  private readonly supported: boolean;
  private readonly samples: number;
  private readonly prepared = new WeakMap<Scene, string>();
  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly quality: Quality,
  ) {
    if (this.frame.depthTexture) this.frame.depthTexture.format = DepthStencilFormat;
    this.supported = renderer.extensions.has("EXT_color_buffer_float");
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const counts =
      this.supported && quality.smooth
        ? (gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) as Int32Array)
        : [];
    this.samples = counts.find((n) => n <= 4) ?? 0;
  }

  resize() {
    const { x, y } = this.renderer.getDrawingBufferSize(this.size);
    this.pixel.set(1 / x, 1 / y);
    this.frame.setSize(x, y);
    this.frame.samples = this.samples;
    for (const target of [this.bright, this.soft])
      target.setSize(Math.ceil(x / 4), Math.ceil(y / 4));
    for (const target of [this.haze, this.wide])
      target.setSize(Math.ceil(x / 16), Math.ceil(y / 16));
  }

  private pass(material: ShaderMaterial, target: WebGLRenderTarget | null) {
    this.renderer.setRenderTarget(target);
    this.quad.material = material;
    this.quad.render(this.renderer);
  }

  /** Asks for the shaders of the passes over the scene, and makes their buffers. */
  *passes(): Generator<"work" | "rest", void> {
    if (this.isDirect) return;
    const { renderer, quad } = this;
    const ask = (material: ShaderMaterial, target: WebGLRenderTarget | null) => {
      const was = renderer.getRenderTarget();
      quad.material = material;
      try {
        renderer.setRenderTarget(target);
        // The quad only knows how to draw itself. Here that draw becomes a question.
        quad.render({
          render: (mesh: Mesh, camera: Camera) => renderer.compile(mesh, camera),
        } as unknown as WebGLRenderer);
      } finally {
        renderer.setRenderTarget(was);
      }
    };
    const glow = this.quality.bloom;
    for (const target of glow ? [this.bright, this.soft, this.haze, this.wide] : []) {
      timed("buffer", () => renderer.initRenderTarget(target));
      yield "rest";
    }
    if (glow) {
      timed("ask extract", () => ask(this.extract, this.bright));
      yield "rest";
      timed("ask blur", () => ask(this.blur, this.soft));
      yield "rest";
    }
    timed("ask finish", () => ask(this.finish, null));
    yield "rest";
  }

  /** Each pass over the scene once, into one pixel. One step for each. */
  *warm(): Generator<"work", void> {
    if (this.isDirect) return;
    const { renderer } = this;
    const one = (material: ShaderMaterial, target: WebGLRenderTarget | null) => {
      const viewport = renderer.getViewport(new Vector4());
      const was = target?.viewport.clone();
      try {
        if (target) target.viewport.set(0, 0, 1, 1);
        else renderer.setViewport(0, 0, 1, 1);
        this.pass(material, target);
      } finally {
        if (target && was) target.viewport.copy(was);
        renderer.setViewport(viewport);
        renderer.setRenderTarget(null);
      }
    };
    if (this.quality.bloom) {
      one(this.extract, this.bright);
      yield "work";
      this.blur.uniforms.source.value = this.bright.texture;
      one(this.blur, this.soft);
      yield "work";
    }
    one(this.finish, null);
    yield "work";
  }

  /** While set, `render` only tells what it would draw. */
  instead: ((scene: Scene, camera: PerspectiveCamera) => void) | null = null;

  /** Draws a part of a scene at full size, without the passes. */
  part(scene: Scene, camera: PerspectiveCamera) {
    const { renderer } = this;
    try {
      renderer.setRenderTarget(this.isDirect ? null : this.frame);
      renderer.render(scene, camera);
    } finally {
      renderer.setRenderTarget(null);
    }
  }

  /** Without light beyond white the scene goes straight to the screen. */
  private get isDirect() {
    const { quality } = this;
    return !this.supported || !quality.hdr || (quality.smooth && !this.samples);
  }
  /** What changes the shaders a scene needs. */
  get kind() {
    return `${this.quality.shadows} ${this.quality.hdr}`;
  }

  /**
   * Builds every shader this scene can need, so that none stops the game later. A picture that
   * has become lighter needs others, so it prepares once more.
   */
  prepare(scene: Scene, camera: PerspectiveCamera) {
    const kind = this.kind;
    if (this.prepared.get(scene) === kind) return;
    this.prepared.set(scene, kind);
    const { info } = this.renderer;
    const reset = info.autoReset;
    try {
      drawAll(this.renderer, scene, camera);
    } finally {
      info.autoReset = reset;
      info.reset();
    }
  }

  /** The same for a scene that shows later, in small pieces between the pictures of another. */
  *ahead(scene: Scene, camera: PerspectiveCamera): Generator<"work" | "wait", void> {
    const kind = this.kind;
    const target = this.isDirect ? null : this.frame;
    yield* drawInPieces(this.renderer, scene, camera, target, 1);
    this.prepared.set(scene, kind);
  }

  render(scene: Scene, camera: PerspectiveCamera, mood: keyof typeof grades) {
    if (this.instead) return this.instead(scene, camera);
    const { renderer, quality } = this;
    if (this.isDirect) {
      this.prepare(scene, camera);
      return renderer.render(scene, camera);
    }
    if (this.size.x !== renderer.domElement.width || this.size.y !== renderer.domElement.height)
      this.resize();
    const reset = renderer.info.autoReset;
    if (reset) renderer.info.reset();
    renderer.info.autoReset = false;
    try {
      // All scene shaders (including their colorspace chunks) output linear light here.
      // Only the last pass maps to the display. Direct draws keep the renderer defaults.
      renderer.setRenderTarget(this.frame);
      this.prepare(scene, camera);
      renderer.render(scene, camera);
      const grade = grades[mood],
        u = this.finish.uniforms;
      u.shore.value = this.extract.uniforms.shore.value = mood === "outside";
      if (u.shore.value) {
        u.sun.value.copy(breakLight).transformDirection(camera.matrixWorldInverse);
        const projection = camera.projectionMatrix.elements;
        u.frustum.value.set(1 / projection[0], 1 / projection[5]);
      }
      u.contact.value = quality.contact;
      u.clipPlanes.value.set(camera.near, camera.far);
      u.warmth.value = grade.warmth;
      u.exposure.value = grade.exposure;
      u.glow.value = quality.bloom ? grade.glow : 0;
      if (quality.bloom) {
        this.pass(this.extract, this.bright);
        const b = this.blur.uniforms;
        b.source.value = this.bright.texture;
        b.stepSize.value.set(1.45 / this.bright.width, 0);
        this.pass(this.blur, this.soft);
        b.source.value = this.soft.texture;
        b.stepSize.value.set(0, 1.45 / this.bright.height);
        this.pass(this.blur, this.bright);
        if (u.shore.value) {
          b.source.value = this.bright.texture;
          b.stepSize.value.set(1.86 / this.wide.width, 0);
          this.pass(this.blur, this.haze);
          b.source.value = this.haze.texture;
          b.stepSize.value.set(0, 1.86 / this.wide.height);
          this.pass(this.blur, this.wide);
        }
      }
      this.pass(this.finish, null);
    } finally {
      renderer.setRenderTarget(null);
      renderer.info.autoReset = reset;
    }
  }
}
