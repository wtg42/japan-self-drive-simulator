import * as THREE from 'three';

export function nightLampHaloMaterial() {
  const size = 32;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const radius = Math.hypot(2 * x / (size - 1) - 1, 2 * y / (size - 1) - 1);
      const falloff = 1 - THREE.MathUtils.smoothstep(radius, 0, 1);
      pixels.set([255, 255, 255, Math.round(65 * falloff * falloff)], 4 * (y * size + x));
    }
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return new THREE.SpriteMaterial({
    map, color: '#ffeac8', transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

export function addHeadlightMist(car) {
  const width = 32;
  const length = 64;
  const pixels = new Uint8Array(width * length * 4);
  for (let row = 0; row < length; row++) {
    const distance = row / (length - 1);
    const taper = THREE.MathUtils.smoothstep(distance, .04, .24)
      * (1 - THREE.MathUtils.smoothstep(distance, .38, 1));
    for (let column = 0; column < width; column++) {
      const side = Math.abs(2 * column / (width - 1) - 1);
      const spread = .20 + .70 * distance;
      const falloff = 1 - THREE.MathUtils.smoothstep(side, 0, spread);
      pixels.set([255, 255, 255, Math.round(8 * taper * falloff)], 4 * (row * width + column));
    }
  }
  const map = new THREE.DataTexture(pixels, width, length);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const material = new THREE.MeshBasicMaterial({
    map, color: '#e3dbce', transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true,
  });
  const geometry = new THREE.PlaneGeometry(6.8, 16);
  for (const [height, tilt] of [[.33, .016], [.51, -.015], [.70, -.038]]) {
    const layer = new THREE.Mesh(geometry, material);
    layer.rotation.x = -Math.PI / 2 + tilt;
    layer.position.set(0, height, -9.82);
    car.add(layer);
  }
}
