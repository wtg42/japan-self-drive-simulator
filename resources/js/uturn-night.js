import * as THREE from 'three';
import { nightLampHaloMaterial } from './night-atmosphere.js';

const streetPlans = {
  parking: {
    lamps: [[3.45, 8], [-3.45, 23], [3.45, -10], [-3.45, -34], [3.45, -57], [-3.45, -79]],
    porch: [1, 7],
  },
  'green-right': {
    lamps: [[8.75, 69], [-8.75, 51], [8.75, 31], [-8.75, 12], [8.75, -12], [-8.75, -33]],
    porch: [1, 15],
  },
};

export function nightPorchPosition(street, profile) {
  const porch = streetPlans[profile]?.porch;
  if (!porch) return null;
  const [side, z] = porch;
  const house = street.children.find(node => node.userData.model?.startsWith('house_')
    && Math.sign(node.position.x) === side && node.position.z === z);
  // The shared house library places its porch on the road-facing wall.
  return house?.localToWorld(new THREE.Vector3(-4.38, 2.224, 0)) ?? null;
}

export function lightNightStreet(scene, street, profile, layout, porch) {
  scene.background = new THREE.Color('#142034');
  scene.fog = new THREE.FogExp2(scene.background, .016);
  scene.add(new THREE.HemisphereLight('#a3bdf3', '#726780', .85));

  const haloMaterial = profile === 'uturn' ? nightLampHaloMaterial() : null;
  const pole = new THREE.MeshStandardMaterial({ color: '#414956', roughness: .74 });
  const lens = new THREE.MeshBasicMaterial({ color: '#ffe6bb', toneMapped: false });
  const post = new THREE.CylinderGeometry(.06, .105, 6, 9);
  const arm = new THREE.BoxGeometry(1.65, .11, .13);
  const housing = new THREE.BoxGeometry(.67, .17, .29);
  const diffuser = new THREE.BoxGeometry(.56, .035, .23);

  const lamps = streetPlans[profile]?.lamps ?? [-26, -6.5, 7, 26, 46, 63].map(z => {
    const { laneWidth, pocketFull, pocketStart } = layout;
    const side = z === -6.5 || z === 26 || z === 63 ? 1 : -1;
    const pocket = side < 0 && z > 0
      ? laneWidth * THREE.MathUtils.clamp((pocketStart - z) / (pocketStart - pocketFull), 0, 1)
      : 0;
    return [side * (2 * laneWidth + pocket + .78), z];
  });
  for (const [x, z] of lamps) {
    const side = Math.sign(x);
    const lamp = new THREE.Group();
    lamp.position.set(x, 0, z);
    scene.add(lamp);

    function part(geometry, material, x, y) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, 0);
      lamp.add(mesh);
    }

    part(post, pole, 0, 3);
    part(arm, pole, -side * .76, 5.92);
    part(housing, pole, -side * 1.53, 5.92);
    part(diffuser, lens, -side * 1.53, 5.82);

    if (haloMaterial) {
      const halo = new THREE.Sprite(haloMaterial);
      halo.position.set(-side * 1.53, 5.72, 0);
      halo.scale.set(.92, .92, 1);
      lamp.add(halo);
    }
    const light = new THREE.SpotLight('#ffddb0', profile === 'uturn' ? 220 : 310, 24, 1.04, .72);
    light.position.set(x - side * 1.53, 5.79, z);
    light.target.position.set(side * 1.8, 0, z);
    scene.add(light, light.target);
  }

  street.traverse(mesh => {
    const material = mesh.material;
    if (material?.name.startsWith('Window') && material.emissive) {
      material.emissive.set('#ffbb71');
      material.emissiveMap = material.map;
      material.emissiveIntensity = .76;
    }
    if (material?.name === 'Corner house warm glazing') {
      material.emissive.set('#ffc180');
      material.emissiveIntensity = .65;
    }
    if (material?.name !== 'Corner porch lens') return;

    material.emissive.set('#ffd6a0');
    material.emissiveIntensity = 1.7;
    mesh.geometry.computeBoundingBox();
    const position = mesh.geometry.boundingBox.getCenter(new THREE.Vector3());
    lightPorch(scene, mesh.localToWorld(position), -1);
  });
  if (porch) {
    const fixture = new THREE.Mesh(new THREE.BoxGeometry(.19, .035, .36), lens);
    fixture.position.copy(porch);
    fixture.position.y -= .03;
    scene.add(fixture);
    lightPorch(scene, porch, -streetPlans[profile].porch[0]);
  }
}

function lightPorch(scene, position, towardStreet) {
  const light = new THREE.SpotLight('#ffcea0', 85, 7, .75, .67);
  light.position.copy(position);
  light.position.y -= .065;
  light.target.position.copy(light.position).add(new THREE.Vector3(towardStreet * .65, -2.15, 0));
  scene.add(light, light.target);
}

export function addLowBeams(car, intensity = 520) {
  for (const x of [-.53, .53]) {
    const beam = new THREE.SpotLight('#fff3db', intensity, 48, .37, .68);
    beam.position.set(x, .84, -1.82);
    beam.target.position.set(x, .12, -24);
    car.add(beam, beam.target);
  }
}

export function illuminateHeadlamps(cars) {
  const illuminated = new Map();
  for (const car of cars) car.traverse(mesh => {
    const original = mesh.material;
    if (original?.name !== 'Headlamp guide' && original?.name !== 'Headlamp lenses') return;
    if (!illuminated.has(original)) {
      const lamp = original.clone();
      lamp.emissive.set('#fff3db');
      lamp.emissiveIntensity = original.name === 'Headlamp guide' ? 3 : .75;
      illuminated.set(original, lamp);
    }
    mesh.material = illuminated.get(original);
  });
}

// Share one road projection across traffic cars to avoid per-car scene lights.
export function trafficHeadlightProjection() {
  const width = 64;
  const length = 128;
  const pixels = new Uint8Array(width * length * 4);
  for (let row = 0; row < length; row++) {
    const distance = row / (length - 1);
    const fade = THREE.MathUtils.smoothstep(distance, 0, .13)
      * (1 - THREE.MathUtils.smoothstep(distance, .18, 1));
    const spread = .19 + .49 * distance;
    for (let column = 0; column < width; column++) {
      const x = 2 * column / (width - 1) - 1;
      const edge = 1 - THREE.MathUtils.smoothstep(Math.abs(x), .7, 1);
      const left = (x + .16) / spread;
      const right = (x - .16) / spread;
      const alpha = Math.round(76 * fade * edge * (Math.exp(-left * left) + Math.exp(-right * right)));
      pixels.set([255, 255, 255, alpha], 4 * (row * width + column));
    }
  }
  const texture = new THREE.DataTexture(pixels, width, length);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  const material = new THREE.MeshBasicMaterial({
    color: '#fff2d5',
    map: texture,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const projection = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 19), material);
  projection.name = 'Traffic headlight projection';
  projection.rotation.x = -Math.PI / 2;
  projection.position.set(0, .017, -11.3);
  return projection;
}
