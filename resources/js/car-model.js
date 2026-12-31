import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export async function loadCarModel(loader) {
  const {scene} = await loader.loadAsync('/assets/kei-car.glb?v=length-339-1');
  return scene.getObjectByName('CarDimensions') ?? scene;
}

function driverEye(model) {
  return model.getObjectByName('DriverEye')?.position ?? new THREE.Vector3(.327, 1.28, -.23);
}

const driverBodyScale = 1.232;

function driverBodyPoint(eye, x, y, z) {
  // Scale from the seated hip and keep the larger torso close to the wheel.
  return new THREE.Vector3(x,y+.38,z-.12).multiplyScalar(driverBodyScale)
    .add(eye).add(new THREE.Vector3(0,-.38,.095));
}

export function driverArmPose(model, side) {
  const eye = driverEye(model);
  const wheel = model.getObjectByName('SteeringWheel');
  const grip = new THREE.Vector3(side*.169, .012, -.028);
  if (wheel) grip.applyQuaternion(wheel.quaternion).add(wheel.position);
  else grip.set(eye.x+side*.169, eye.y-.23, eye.z-.447);
  const shoulder = driverBodyPoint(eye,side*.132,-.182,.06);
  const wrist = grip.clone().add(new THREE.Vector3(0,-.022,.04));

  // Find the elbow below the reach line while keeping the two segment lengths.
  const reach = wrist.clone().sub(shoulder);
  const distance = reach.length();
  const axis = reach.normalize();
  const down = new THREE.Vector3(side*.28,-1,0);
  down.addScaledVector(axis,-down.dot(axis)).normalize();
  const upper = .28, forearm = .23;
  const forward = (upper**2-forearm**2+distance**2)/(2*distance);
  const bend = Math.sqrt(Math.max(0,upper**2-forward**2));
  const elbow = shoulder.clone().addScaledVector(axis,forward).addScaledVector(down,bend);
  return {shoulder,elbow,wrist,grip};
}

// Build the traffic template once. Keep the silhouette, omit driver-only detail.
export function trafficModel(model) {
  const template = model.clone();
  for (const name of ['CockpitDetail','WiperStalk','SignalStalk']) {
    template.getObjectByName(name)?.removeFromParent();
  }
  const wheel = template.getObjectByName('SteeringWheel');
  for (const part of [...(wheel?.children ?? [])]) {
    if (part.userData.driverOnly) part.removeFromParent();
  }
  return template;
}

export function trafficDetails(model) {
  const eye = driverEye(model);
  const pieces = [];
  function add(geometry, shade) {
    const color = new THREE.Color(shade);
    const colors = new Float32Array(3 * geometry.attributes.position.count);
    for (let i = 0; i < colors.length; i+=3) color.toArray(colors, i);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    pieces.push(geometry);
  }
  function ellipsoid(center, radii, shade, angle = Math.PI) {
    const geometry = new THREE.SphereGeometry(1, 12, 8, 0, Math.PI*2, 0, angle);
    add(geometry.scale(...radii).translate(...center), shade);
  }
  function body(offset, radii, shade, angle) {
    const center = driverBodyPoint(eye,...offset).toArray();
    ellipsoid(center,radii.map(radius=>radius*driverBodyScale),shade,angle);
  }
  const skin = '#b58a71', shirt = '#425e72';
  body([0,-.235,.11], [.166,.19,.094], shirt);
  body([0,-.109,.105], [.044,.062,.041], skin);
  body([0,.004,.072], [.075,.098,.087], skin);
  body([0,.023,.077], [.077,.087,.087], '#342a25', 1.58);
  body([0,-.018,-.009], [.016,.023,.017], skin);
  const up = new THREE.Vector3(0,1,0);
  function limb(from, to, radius, end, shade) {
    const axis = to.clone().sub(from);
    const length = axis.length();
    const rotation = new THREE.Quaternion().setFromUnitVectors(up,axis.normalize());
    const {x,y,z} = from.clone().lerp(to,.5);
    add(new THREE.CylinderGeometry(end,radius,length,8).applyQuaternion(rotation).translate(x,y,z),shade);
  }
  for (const side of [-1,1]) {
    const {shoulder,elbow,wrist,grip} = driverArmPose(model,side);
    limb(shoulder,elbow,.047,.032,shirt);
    ellipsoid(elbow.toArray(), [.031,.031,.031], shirt);
    limb(elbow,wrist,.029,.018,shirt);
    const handRotation = new THREE.Quaternion().setFromUnitVectors(up,grip.clone().sub(wrist).normalize());
    add(new THREE.SphereGeometry(1, 10, 6).scale(.025,.038,.02).applyQuaternion(handRotation)
      .translate(grip.x,grip.y,grip.z),skin);
  }
  // A single low-poly opaque mesh is shared by every moving car.
  const driverGeometry = mergeGeometries(pieces);
  driverGeometry.computeBoundingBox();
  const driverMaterial = new THREE.MeshStandardMaterial({vertexColors:true,roughness:.88});
  const lenses = [-1,1].map(side => mergeGeometries([
    new THREE.BoxGeometry(.024,.065,.008).translate(side*.666,.774,-1.802),
    new THREE.BoxGeometry(.081,.027,.012).translate(side*.675,.719,1.77),
  ]));
  return car => {
    const driver = new THREE.Mesh(driverGeometry,driverMaterial);
    driver.name = 'Traffic driver';
    car.add(driver);
    const lamps = lenses.map((geometry,i) => {
      const lamp = new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({toneMapped:false}));
      lamp.name = `Traffic indicator ${i===0 ? 'left' : 'right'}`;
      car.add(lamp);
      return lamp.material;
    });
    const update = (side, blink) => {
      lamps[0].color.setHex(blink && side==='left' ? 0xffab28 : 0x75451f);
      lamps[1].color.setHex(blink && side==='right' ? 0xffab28 : 0x75451f);
    };
    update(null,false);
    return update;
  };
}
