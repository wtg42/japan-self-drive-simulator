import * as THREE from 'three';

// A single draw for falling rain outside the car. Geometry provides depth and
// lets buildings and roadside objects occlude the streaks naturally.
export function heavyRain(night = false) {
  const positions = [];
  const seeds = [];
  const tips = [];
  let seedState = 381;
  const random = () => (seedState = (Math.imul(seedState, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let drop = 0; drop < 2900; drop++) {
    const x = (random() - .5) * 33;
    const y = random() * 7;
    const z = -2.1 - random() ** 1.55 * 42;
    const seed = random();
    for (const tip of [0, 1]) {
      positions.push(x, y, z);
      seeds.push(seed);
      tips.push(tip);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('seed', new THREE.Float32BufferAttribute(seeds, 1));
  geometry.setAttribute('tip', new THREE.Float32BufferAttribute(tips, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: { time: {value:0}, speed: {value:0}, night: {value:Number(night)} },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform float time;
      uniform float speed;
      uniform float night;
      attribute float seed;
      attribute float tip;
      varying float end;
      varying float visibility;
      void main() {
        vec3 p = position;
        float fall = mod(p.y - time * (7.0 + 3.0 * seed), 7.0);
        p.x += fall * .16 - tip * .08;
        p.y = fall + tip * (.25 + seed * .35);
        p.z -= tip * min(speed, 33.0) * .035;
        vec4 view = modelViewMatrix * vec4(p, 1.);
        end = tip;
        visibility = smoothstep(1.8, 4., -view.z) * (1. - smoothstep(16., 46., -view.z));
        float beam = 1.0 - smoothstep(.8, 5., abs(p.x));
        beam *= 1.0 - smoothstep(.85, 2.5, p.y);
        visibility *= mix(1.0, .36 + .64 * beam, night);
        visibility *= smoothstep(0., .25, fall) * (1. - smoothstep(6.65, 7., fall));
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `
      varying float end;
      varying float visibility;
      void main() {
        gl_FragColor = vec4(.66, .75, .83, .34 * visibility * sin(3.14159 * end));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const drops = new THREE.LineSegments(geometry, material);
  drops.frustumCulled = false;
  drops.visible = false;
  return drops;
}
