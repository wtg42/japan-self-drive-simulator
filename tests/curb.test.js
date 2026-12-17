import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, PerspectiveCamera, Vector3 } from 'three';
import { createDrive, road, stepDrive } from '../resources/js/driving.js';
import * as scene from '../resources/js/scene.js';

const edge = road.laneWidth - .78;
function approach(speed, side = 1) {
  return Object.assign(createDrive(), {
    x: side * (edge - .001), z: -15, stage: 2, turn: side > 0 ? 'right' : 'left', traffic: [],
    heading: -side * Math.sign(speed) * Math.PI / 2, speed,
  });
}

test('curb contact rebounds inward once, settles and allows driving away', () => {
  for (const speed of [3,-1.5]) for (const side of [1,-1]) {
    const car = approach(speed,side);
    const pedal = speed > 0 ? {accelerate:true} : {reverse:true};
    let bumps = 0;
    for (let frame=0; frame<120; frame++) {
      stepDrive(car,pedal,1/60);
      if (car.event.includes('路緣')) bumps++;
      assert.ok(side * car.x < edge);
      if (frame === 4) assert.ok(side * car.x < edge - .01);
    }
    assert.equal(bumps,1);
    assert.equal(car.speed,0);
    assert.equal(car.collisions,0);
    assert.equal(car.crashed,false);
    assert.equal(car.failed.size,0);
    assert.equal(car.curbImpact,null);
    const stopped = car.x;
    stepDrive(car,speed > 0 ? {reverse:true} : {accelerate:true},1/60);
    assert.ok(side * (car.x-stopped)<0);
  }
});

test('rebound is speed-sensitive, capped, and stable at different frame rates', () => {
  function distance(speed,hz) {
    const car = approach(speed);
    for(let i=0;i<hz;i++) stepDrive(car,{},1/hz);
    return edge - car.x;
  }
  const slow = distance(.6,60);
  const fast = distance(7,60);
  assert.ok(slow > .01 && slow < fast && fast < .18);
  for (const hz of [30,144]) assert.ok(Math.abs(distance(7,hz)-fast)<.002);
});

test('a rebound cannot pass through a road vehicle behind the player', () => {
  const car = approach(6);
  car.traffic = [{x:car.x - 2.62, z:car.z, heading:0, speed:0}];
  for(let i=0;i<30;i++) stepDrive(car,{},1/60);
  assert.equal(car.crashed,true);
  assert.equal(car.collisions,1);
  assert.ok(car.x-car.traffic[0].x >= 2.58);
});

test('body and driver view respond briefly without losing the side glance', () => {
  const car = approach(4);
  const model = new Group();
  const camera = new PerspectiveCamera();
  const seat = new Vector3(.327,1.35,.31);
  const render = () => scene.positionCockpit(model,camera,seat,car,-1);
  render();
  const rest = camera.quaternion.clone();
  stepDrive(car,{},1/30);
  render();
  assert.ok(Math.abs(model.rotation.x) > .001);
  assert.ok(camera.quaternion.angleTo(rest) > .001 && camera.quaternion.angleTo(rest) < .04);
  for(let i=0;i<18;i++) stepDrive(car,{},1/30);
  render();
  assert.equal(model.rotation.x,0);
  assert.ok(camera.quaternion.angleTo(rest) < 1e-7);
});

test('curb recoil does not erase an independent wrong-lane violation', () => {
  const car = approach(3,1);
  car.turn = 'left';
  stepDrive(car,{},1/60);
  assert.ok(car.curbImpact);
  assert.deepEqual([...car.failed],[2]);
  assert.equal(car.collisions,0);
});

test('releasing and pressing the pedal again permits a new curb impact', () => {
  const car = approach(3);
  stepDrive(car,{accelerate:true},1/60);
  for(let i=0;i<30;i++) stepDrive(car,{},1/60);
  assert.equal(car.curbImpact,null);
  for(let i=0;i<90 && !car.curbImpact;i++) stepDrive(car,{accelerate:true},1/60);
  assert.ok(car.curbImpact);
  assert.equal(car.collisions,0);
});
