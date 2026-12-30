import { BackSide, Mesh, ShaderMaterial, SphereGeometry } from 'three';

export function sunnySky(sunDirection) {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    uniforms: { sunDirection: { value: sunDirection }, overcast: { value: 0 } },
    vertexShader: `
      varying vec3 direction;
      void main() {
        direction = position;
        vec4 projected = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = projected.xyww;
      }`,
    fragmentShader: `
      varying vec3 direction;
      uniform vec3 sunDirection;
      uniform float overcast;

      float hash(vec2 p) {
        vec3 q = fract(p.xyx * 0.1031);
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
                   mix(hash(i+vec2(0,1)),hash(i+1.0),f.x),f.y);
      }
      float fbm(vec2 p) {
        float result = 0.0, weight = 0.53;
        for(int i=0; i<5; ++i) {
          result += noise(p)*weight;
          p = mat2(1.65,1.13,-1.13,1.65)*p + 7.1;
          weight *= 0.49;
        }
        return result;
      }
      float cumulus(vec2 p) {
        float clusters = smoothstep(0.30,0.69,noise(p*0.36));
        return fbm(p + vec2(noise(p*0.7),noise(p*0.7+9.0))) + clusters*0.24;
      }
      void main() {
        vec3 ray = normalize(direction);
        float elevation = max(0.0,ray.y);
        float angle = length(ray-sunDirection);
        vec3 horizon = vec3(0.58,0.76,0.88);
        vec3 zenith = vec3(0.055,0.25,0.64);
        vec3 sky = mix(horizon,zenith,smoothstep(0.0,0.82,elevation));
        sky += vec3(0.42,0.26,0.12)*exp(-4.8*angle);
        float visibility = smoothstep(0.015,0.13,elevation);

        // Thin ice clouds above the lower, rounded cumulus layer.
        vec2 high = ray.xz / (elevation+0.20);
        float streaks = fbm(vec2(high.x*3.8+high.y*1.7,high.y*12.0)+21.0);
        sky = mix(sky,vec3(0.88,0.94,1.02),smoothstep(0.53,0.75,streaks)*visibility*0.52);

        vec2 low = ray.xz / (elevation+0.13) * 3.4 + vec2(3.4,16.8);
        float density = cumulus(low);
        float body = smoothstep(0.54,0.69,density)*visibility;
        float lit = clamp(0.60+(density-cumulus(low+normalize(sunDirection.xz)*0.20))*4.5,0.0,1.0);
        vec3 cloud = mix(vec3(0.42,0.54,0.68),vec3(1.31,1.24,1.16),lit);
        cloud += vec3(0.53,0.36,0.18)*exp(-6.0*angle)*(1.0-body);
        sky = mix(sky,cloud,body);
        sky += vec3(1.0,0.86,0.61)*(0.48*exp(-23.0*angle) +
          9.0*(1.0-smoothstep(0.009,0.014,angle)))*(1.0-body);
        vec3 storm = mix(vec3(.47,.54,.62), vec3(.13,.18,.25), smoothstep(0., .76, elevation));
        storm *= .79 + .24 * density;
        gl_FragColor = vec4(mix(sky,storm,overcast),1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new Mesh(new SphereGeometry(1,32,24), material);
  sky.name = 'Sunny sky';
  sky.frustumCulled = false;
  sky.renderOrder = -1000;
  return sky;
}
