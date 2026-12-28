import * as THREE from 'three';

export function lightUturnStreet(scene, street, { laneWidth, pocketFull, pocketStart }) {
  scene.background = new THREE.Color('#142034');
  scene.fog = new THREE.FogExp2(scene.background, .016);
  scene.add(new THREE.HemisphereLight('#a3bdf3', '#726780', .85));

  const pole = new THREE.MeshStandardMaterial({ color: '#414956', roughness: .74 });
  const lens = new THREE.MeshBasicMaterial({ color: '#ffe6bb', toneMapped: false });
  const post = new THREE.CylinderGeometry(.06, .105, 6, 9);
  const arm = new THREE.BoxGeometry(1.65, .11, .13);
  const housing = new THREE.BoxGeometry(.67, .17, .29);
  const diffuser = new THREE.BoxGeometry(.56, .035, .23);

  for (const z of [-26, -6.5, 7, 26, 46, 63]) {
    const side = z === -6.5 || z === 26 || z === 63 ? 1 : -1;
    const pocket = side < 0 && z > 0
      ? laneWidth * THREE.MathUtils.clamp((pocketStart - z) / (pocketStart - pocketFull), 0, 1)
      : 0;
    const x = side * (2 * laneWidth + pocket + .78);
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

    const light = new THREE.SpotLight('#ffddb0', 310, 24, 1.04, .72);
    light.position.set(x - side * 1.53, 5.79, z);
    light.target.position.set(side * 1.8, 0, z);
    scene.add(light, light.target);
  }

  street.traverse(mesh => {
    const material = mesh.material;
    if (!material?.name.startsWith('Window') || !material.emissive) return;
    material.emissive.set('#ffbb71');
    material.emissiveMap = material.map;
    material.emissiveIntensity = .76;
  });
}

export function addLowBeams(car) {
  for (const x of [-.53, .53]) {
    const beam = new THREE.SpotLight('#fff3db', 520, 48, .37, .68);
    beam.position.set(x, .84, -1.82);
    beam.target.position.set(x, .12, -24);
    car.add(beam, beam.target);
  }
}

export function illuminateHeadlamps(car) {
  car.traverse(mesh => {
    const material = mesh.material;
    if (material?.name === 'Headlamp guide') {
      material.emissive.set('#fff3db');
      material.emissiveIntensity = 3;
    } else if (material?.name === 'Headlamp lenses') {
      material.emissive.set('#fff3db');
      material.emissiveIntensity = .75;
    }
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
