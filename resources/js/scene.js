import { captureStreet, fasciaVents, instrumentPanel, loadDaylight, loadSurfaces, rearView, springScene } from './spring.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { road, parkedVehicles } from './driving.js';

function surfaceLabel(text, { width = 256, height = 128, color = '#fff8e3', font = 82 } = {}) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const context = canvas.getContext('2d');
  context.font = `bold ${font}px sans-serif`;
  context.fillStyle = color;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, width / 2, height / 2, width * 0.94);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
}

function addSignage(scene) {
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.27), surfaceLabel('止まれ', { font: 64 }));
  sign.rotation.y = -Math.PI / 2;
  sign.position.set(road.stopX - 0.565, 2.46, road.drivewayZ + road.drivewayWidth / 2 + 0.18);
  scene.add(sign);

  const roadText = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.19), surfaceLabel('止まれ'));
  roadText.rotation.x = -Math.PI / 2;
  roadText.rotateZ(-Math.PI / 2);
  roadText.position.set(road.stopX - 1.4, 0.031, road.drivewayZ);
  scene.add(roadText);

  const x = road.lotLeft + 0.6;
  const z = road.drivewayZ + road.lotDepth / 2 - 0.37;
  const post = new THREE.Mesh(
    new THREE.CylinderGeometry(0.046, 0.046, 2.6, 10),
    new THREE.MeshStandardMaterial({ color: '#71827a' }),
  );
  post.position.set(x, 1.3, z);
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(0.85, 0.70, 0.08),
    new THREE.MeshStandardMaterial({ color: '#426484' }),
  );
  board.position.set(x, 2.29, z);
  scene.add(post, board);
  const boardText = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.64), surfaceLabel('P'));
  boardText.position.set(x, 2.29, z - 0.045);
  boardText.rotation.y = Math.PI;
  scene.add(boardText);
}

function otherCar(model, color) {
  const clone = model.clone();
  clone.traverse((object) => {
    if (!object.isMesh || !object.material.name.includes('paint')) return;
    object.material = object.material.clone();
    object.material.color.set(color);
  });
  const shadow = contactShadow();
  shadow.position.y = 0.017;
  clone.add(shadow);
  return clone;
}

function addHorizon(scene) {
  const peaks = [
    [-110, -151, 48, 67, '#9aa9a5'], [-68, -178, 54, 59, '#9eafac'],
    [85, -173, 69, 52, '#99a9a7'], [38, -172, 37, 31, '#a8b8b1'],
  ];
  for (const [x, z, radius, height, color] of peaks) {
    const mountain = new THREE.Mesh(
      new THREE.ConeGeometry(radius, height, 8),
      new THREE.MeshStandardMaterial({ color, flatShading: true }),
    );
    mountain.position.set(x, height / 2 - 6, z);
    scene.add(mountain);
  }

  const profile = [new THREE.Vector2(0, 45), new THREE.Vector2(11, 44.5), new THREE.Vector2(31, 12), new THREE.Vector2(55, 0)];
  const geometry = new THREE.LatheGeometry(profile, 21);
  const mountain = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: '#7f939a', flatShading: true }));
  mountain.position.set(-16, -4, -149);
  const snow = new THREE.Mesh(
    new THREE.LatheGeometry([new THREE.Vector2(0,45.2), new THREE.Vector2(11.2,44.65), new THREE.Vector2(20,30.8)], 21),
    new THREE.MeshStandardMaterial({ color: '#ececdf', flatShading: true, side: THREE.DoubleSide }),
  );
  mountain.add(snow);
  scene.add(mountain);
}

function contactShadow() {
  const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(32, 32, 14, 32, 32, 31);
  gradient.addColorStop(0, 'rgba(12,16,24,.86)');
  gradient.addColorStop(1, 'rgba(21,27,26,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 5.1),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  return shadow;
}

function setupCabin(car) {
  const signalStalk = car.getObjectByName('SignalStalk');
  const wiperStalk = car.getObjectByName('WiperStalk');
  const blades = ['LeftWiper', 'RightWiper'].map(name => car.getObjectByName(name));
  const windshieldNormal = new THREE.Vector3(0, -blades[0].userData.glassSlope, 1).normalize();
  fasciaVents(car);
  const updatePanel = instrumentPanel(car);
  return (state) => {
    signalStalk.rotation.z = state.signalLever * 0.23;
    wiperStalk.rotation.z = -state.wiperLever * 0.23;
    const sweep = -0.79 * (1 - Math.cos(state.wiperPhase * Math.PI * 2));
    for (const blade of blades) blade.quaternion.setFromAxisAngle(windshieldNormal, sweep);
    updatePanel(state.speed, state.signal, state.blinkOn);
  };
}

export async function createScene(container) {
  const scene = new THREE.Scene();
  // Keep the side view consistent, limiting vertical zoom on narrow screens.
  const halfWidth = Math.tan(THREE.MathUtils.degToRad(47));
  const camera = new THREE.PerspectiveCamera(64, 1, 0.08, 410);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(1.6, window.devicePixelRatio));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.13;
  container.append(renderer.domElement);

  const loader = new GLTFLoader();
  const [street, vehicle, materials, sky] = await Promise.all([
    loader.loadAsync('/assets/neighborhood.glb'),
    loader.loadAsync('/assets/kei-car.glb'),
    loadSurfaces(),
    renderer.extensions.has('EXT_color_buffer_float') ? loadDaylight() : null,
  ]);
  const car = vehicle.scene;
  scene.add(street.scene, car);
  springScene(scene, renderer, street.scene, car, materials, sky);
  addSignage(scene);
  addHorizon(scene);
  captureStreet(scene, renderer, car, road.lotRight, road.drivewayZ);
  const traffic = ['#596b77', '#a3ac99', '#8c4e43'].map((color) => otherCar(car, color));
  const brakeLights = traffic.map(model => {
    const lamps = [];
    model.traverse(part => {
      if (!part.isMesh || !part.material.name.startsWith('Red lamp')) return;
      const lamp = part.material.clone();
      lamp.emissive.setHex(0xff1100);
      lamp.emissiveIntensity = 0;
      part.material = lamp;
      lamps.push(lamp);
    });
    return lamps;
  });
  scene.add(...traffic);
  for (const [index, { x, z, heading }] of parkedVehicles.entries()) {
    const parked = otherCar(car, ['#adb5bb', '#845240'][index]);
    parked.position.set(x, 0.018, z);
    parked.rotation.y = heading;
    parked.traverse(part => {
      if (part.isMesh && !part.material.transparent) part.castShadow = true;
    });
    scene.add(parked);
  }
  const shadow = contactShadow();
  car.add(shadow);
  shadow.position.y = 0.017;

  // The reflection capture ran before the parked cars were in place.
  renderer.shadowMap.needsUpdate = true;
  const updateMirror = rearView(scene,renderer,car);

  function resize() {
    const { clientWidth: width, clientHeight: height } = container;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    const verticalFov = 2 * Math.atan(halfWidth / camera.aspect);
    camera.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(verticalFov), 60, 72);
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(container);
  resize();

  const updateCabin = setupCabin(car);
  const wheel = car.getObjectByName('SteeringWheel');
  const seat = car.getObjectByName('DriverEye')?.position ?? new THREE.Vector3(0.327, 1.35, 0.31);
  function render(state, glance = 0) {
    updateCabin(state);
    wheel.rotation.y = THREE.MathUtils.degToRad(state.steering);
    positionCockpit(car, camera, seat, state, glance);
    for (const [index, vehicle] of state.traffic.entries()) {
      traffic[index].position.set(vehicle.x, 0.018, vehicle.z);
      traffic[index].rotation.y = vehicle.heading;
      for (const lamp of brakeLights[index]) lamp.emissiveIntensity = vehicle.braking ? 2.2 : 0;
    }
    updateMirror(state);
    renderer.render(scene, camera);
    // Keep the last forward-facing reference while the driver looks sideways.
    return glance ? null : wheelCenter(camera, wheel);
  }
  return render;
}

export function wheelCenter(camera, wheel) {
  const p = wheel.getWorldPosition(new THREE.Vector3()).project(camera);
  return { x: (1 + p.x) / 2, y: (1 - p.y) / 2 };
}

export function positionCockpit(car, camera, seat, state, glance = 0) {
  const impact = state.curbImpact;
  let pitch = 0;
  let lift = 0;
  if (impact) {
    const strength = Math.min(1, .25 + Math.abs(impact.speed) / 8);
    const wave = strength * Math.exp(-11 * impact.age) * Math.cos(32 * impact.age);
    pitch = -Math.sign(impact.speed) * .024 * wave;
    lift = .014 * wave;
  }
  car.position.set(state.x, .018 + lift, state.z);
  car.rotation.set(pitch, state.heading, 0, 'YXZ');
  // Leave a small relative motion between the driver's head and the dashboard.
  camera.position.copy(seat);
  if (glance < 0) camera.position.z -= .17;
  camera.position.applyQuaternion(car.quaternion).add(car.position);
  camera.position.y -= lift * .35;
  camera.quaternion.copy(car.quaternion);
  camera.rotateX(-pitch * .35);
  camera.rotateY(glance * 1.22);
  camera.rotateX(-.10);
}
