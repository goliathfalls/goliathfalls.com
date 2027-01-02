import { CircleGeometry, DoubleSide, Group, Mesh, PointLight, ShaderMaterial } from "three";
import { comesOn } from "../prepare";

/** A standing pool of light from another sky, half hidden by the falling water in front of it. */
export function portal() {
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: { time: { value: 0 }, power: { value: 1 } },
    vertexShader:
      "varying vec2 q; void main(){ q=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
    fragmentShader: `varying vec2 q; uniform float time; uniform float power;
      void main(){
        float r=length(q);
        float turn=atan(q.y,q.x);
        float swirl=.5+.5*sin(turn*3.+r*11.-time*1.7+sin(turn*5.+time)*.6);
        float edge=(1.-smoothstep(.9,1.,r));
        float rim=smoothstep(.62,.94,r)*edge;
        vec3 deep=mix(vec3(.004,.03,.06),vec3(.03,.34,.42),swirl*smoothstep(.1,.9,r));
        gl_FragColor=vec4((deep+vec3(.35,.9,1.)*rim*(.6+.4*swirl))*power,edge*.96);
        #include <colorspace_fragment>
      }`,
  });
  const group = new Group();
  const pool = new Mesh(
    new CircleGeometry(1, 64).scale(3.6, 5.4, 1).translate(0, 4.6, 0),
    material,
  );
  const light = new PointLight("#5fdcff", 190, 40, 1.6);
  light.position.set(0, 5, 5);
  group.add(pool, light);
  comesOn(light);
  /** `power` from 0 to 1: nothing there, dark while it waits, bright once it is open. */
  const shine = (power: number, time: number) => {
    pool.visible = power > 0;
    material.uniforms.time.value = time * power;
    material.uniforms.power.value = power;
    light.intensity = 190 * power;
  };
  return { group, shine };
}
