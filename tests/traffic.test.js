import test from 'node:test';
import assert from 'node:assert/strict';
import { createDrive, road, stepDrive } from '../resources/js/driving.js';

function encounter({yielding = false, trigger = .95, grip = .5, far = false, gap = 12, x = -2} = {}) {
  const rolls = [yielding ? .1 : .9, trigger, grip];
  let i = 0;
  const car = createDrive(() => rolls[i++ % 3]);
  Object.assign(car, {x, stage:1, joining:true});
  const vehicle = car.traffic[far ? 1 : 0];
  car.traffic = [vehicle];
  vehicle.z = road.drivewayZ + (far ? -1 : 1) * (gap + 2.58);
  return {car, vehicle};
}

function run(car, seconds, hz = 60) {
  for (let i = 0; i < seconds * hz; i++) stepDrive(car, {}, 1 / hz);
}

test('a driver can wait for the parking exit or continue with priority', () => {
  for (const far of [false, true]) {
    const polite = encounter({yielding:true, x:-5, far});
    const through = encounter({x:-5, far});
    const initial = through.vehicle.speed;
    run(polite.car, .5);
    run(through.car, .5);
    assert.ok(polite.vehicle.speed > 0 && polite.vehicle.speed < initial);
    assert.equal(through.vehicle.speed, initial);
    run(polite.car, 3.5);
    run(through.car, 3.5);
    assert.equal(polite.vehicle.speed, 0);
    assert.ok((polite.vehicle.z - road.drivewayZ) * (far ? -1 : 1) > 5);
    assert.ok((through.vehicle.z - road.drivewayZ) * (far ? -1 : 1) < 0);
    polite.car.x = -9;
    run(polite.car, .5);
    assert.ok(polite.vehicle.speed > 0 && polite.vehicle.speed < initial);
    run(polite.car, 6);
    assert.equal(polite.vehicle.speed, initial);
  }
});

test('drivers take emergency action at their own distance, even with priority', () => {
  for (const yielding of [false,true]) {
    const {car,vehicle} = encounter({yielding, gap:4.5});
    const speed = vehicle.speed;
    run(car, 1/60);
    assert.equal(vehicle.action, 'emergency');
    assert.ok(vehicle.speed > 0 && vehicle.speed < speed);
    run(car, 2);
    assert.equal(vehicle.speed, 0);
    assert.equal(car.crashed, false);
    assert.ok(vehicle.z > car.z + 2.58);
  }
  const late = encounter({trigger:.1,gap:4.5});
  run(late.car,.5);
  assert.equal(late.vehicle.speed,6.2);
  run(late.car,.15);
  assert.equal(late.vehicle.action,'emergency');
  run(late.car,1);
  assert.equal(late.car.crashed,true);
});

test('stopping distance depends on brake strength and is stable across frame rates', () => {
  function distance(grip,hz) {
    const {car,vehicle} = encounter({gap:4.6,grip});
    const z = vehicle.z;
    run(car,2,hz);
    assert.equal(car.crashed,false);
    assert.equal(vehicle.speed,0);
    return z-vehicle.z;
  }
  const weak = distance(.05,30);
  const strong = distance(.95,30);
  assert.ok(weak > strong && strong > 1);
  assert.ok(Math.abs(weak-distance(.05,144)) < .01);
});

test('opposite-lane traffic passes safely and a following car brakes behind a queue', () => {
  const {car,vehicle} = encounter({x:1.2,gap:3,yielding:true});
  Object.assign(car, {stage:2, heading:Math.PI});
  run(car,1);
  assert.equal(vehicle.speed,6.2);
  assert.equal(car.crashed,false);
  const queue = encounter({gap:4.5});
  const follower = {...queue.vehicle,z:queue.vehicle.z + 10};
  queue.car.traffic.push(follower);
  run(queue.car,5);
  assert.ok(follower.z - queue.vehicle.z >= 3.6);
  assert.ok(follower.speed < .2);
  assert.equal(queue.car.crashed,false);
});

test('a stopped yielding driver provides a gap, a rolling driver does not', () => {
  for (const seconds of [.25,4]) {
    const {car} = encounter({yielding:true,x:-5,gap:10});
    run(car,seconds);
    Object.assign(car, {joining:false,lookedLeft:true,lookedRight:true,x:-4.1});
    run(car,1/60);
    assert.equal(car.failed.has(1),seconds < 1);
  }
});

test('a fully stopped yielding driver remains safe when the player crosses the center', () => {
  const {car,vehicle} = encounter({x:-5,far:true,yielding:true,gap:10});
  run(car,4);
  assert.equal(vehicle.speed,0);
  Object.assign(car,{x:-1.7,speed:3});
  run(car,1/60);
  assert.equal(car.crossedCenter,true);
  assert.equal(car.farGap,true);
});

test('a yielding driver will move again if the player stays behind the line', () => {
  const {car,vehicle} = encounter({x:-5,yielding:true});
  run(car,10);
  assert.ok(vehicle.speed > 0);
  assert.equal(car.crashed,false);
});

test('an emergency stop without contact clears only the gap penalty on either turn', () => {
  for (const far of [false,true]) {
    for (const checked of [false,true]) {
      const {car, vehicle} = encounter({far,gap:4.5,x:-4.1});
      Object.assign(car,{joining:false,lookedLeft:checked,lookedRight:true});
      run(car,1/60);
      car.x = far ? -.4 : -2;
      run(car,1.6);
      assert.equal(vehicle.speed,0);
      assert.equal(vehicle.braking,true);
      assert.equal(car.crashed,false);
      Object.assign(car,{x:far?1.2:-1.2,heading:far?Math.PI:0,speed:2});
      run(car,1/60);
      assert.equal(car.stage,2);
      assert.equal(car.failed.has(1),!checked);
    }
  }
});

test('a driver still braking as the turn finishes can stop safely just after alignment', () => {
  for (const far of [false,true]) {
    const {car,vehicle} = encounter({far,gap:5.8,x:-4.1});
    Object.assign(car,{joining:false,lookedLeft:true,lookedRight:true});
    run(car,1/60);
    Object.assign(car,{x:far?1.2:-1.2,heading:far?Math.PI:0,speed:.5});
    run(car,1/60);
    assert.equal(car.stage,2);
    assert.equal(vehicle.braking,true);
    run(car,2);
    assert.equal(vehicle.speed,0);
    assert.equal(car.crashed,false);
    assert.equal(car.failed.has(1),false);
  }
});
