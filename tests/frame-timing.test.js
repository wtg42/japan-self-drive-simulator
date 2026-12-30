import assert from 'node:assert/strict';
import test from 'node:test';
import {
  advanceDrive, createDrive, mouseDragTurn, road, stepDrive,
} from '../resources/js/driving.js';

import * as scene from '../resources/js/scene.js';

test('the glance eases toward either side and returns to center at any frame rate', () => {
  for (const direction of [-1, 1]) {
    for (const hz of [20, 30, 60, 144]) {
      const first = scene.easeCockpitGlance(0, direction, 1 / hz);
      assert.ok(first * direction > 0 && first * direction < 1);
      let glance = 0;
      for (let i = 0; i < hz / 4; i++) glance = scene.easeCockpitGlance(glance, direction, 1 / hz);
      assert.ok(glance * direction > .95 && glance * direction < 1);
      const returning = scene.easeCockpitGlance(glance, 0, 1 / hz);
      assert.ok(returning * direction > 0 && Math.abs(returning) < Math.abs(glance));
      const crossed = scene.easeCockpitGlance(glance, -direction, .25);
      assert.ok(crossed * direction < 0 && Math.abs(crossed) < 1);
      assert.equal(scene.easeCockpitGlance(returning, 0, 1), 0);
    }
  }
});

const frameRates = [1, 5, 10, 15, 20, 30, 60, 144];

function openRoad(speed = 0) {
  return Object.assign(createDrive(() => .5, 'rural'), {traffic: [], speed});
}

function run(car, seconds, input, hz) {
  for (let i = 0; i < seconds * hz; i++) advanceDrive(car, input, 1 / hz);
}

test('120 km/h covers 33.33 metres per real second at low and high frame rates', () => {
  // Start at the vehicle's governed speed so the throttle maintains a steady pace.
  const speed = 120 / 3.6;
  for (const hz of frameRates) {
    const car = openRoad(speed);
    const start = car.z;
    run(car, 1, {accelerate: true}, hz);
    assert.ok(Math.abs(start - car.z - speed) < 1e-8, `${hz} FPS distance`);
    assert.equal(car.speed, speed, `${hz} FPS speedometer`);
    assert.equal(car.crashed, false);
    assert.equal(car.collisions, 0);
  }
});

test('acceleration and braking retain the normal 60 FPS trajectory at low FPS', () => {
  const reference = openRoad();
  run(reference, 4, {accelerate: true}, 60);
  run(reference, 1, {brake: true}, 60);
  for (const hz of frameRates) {
    const car = openRoad();
    run(car, 4, {accelerate: true}, hz);
    run(car, 1, {brake: true}, hz);
    assert.ok(Math.abs(car.speed - reference.speed) < .01, `${hz} FPS final speed`);
    assert.ok(Math.abs(car.z - reference.z) < .05, `${hz} FPS travelled distance`);
  }
});

test('one-shot handbrake, steering speed and indicator inputs apply once per frame', () => {
  const car = openRoad();
  const input = {toggleHandbrake: true, toggleSteeringSpeed: true, ShiftRight: true};
  advanceDrive(car, input, .1);
  assert.equal(car.handbrake, true);
  assert.equal(car.lowSteeringSpeed, true);
  assert.equal(car.signal, 'left');
  assert.deepEqual(input, {toggleHandbrake: true, toggleSteeringSpeed: true, ShiftRight: true});
  advanceDrive(car, {}, .1);
  assert.equal(car.handbrake, true);
  assert.equal(car.lowSteeringSpeed, true);
  assert.equal(car.signal, 'left');
});

test('mouse steering integrates each substep using the updated steering angle', () => {
  const reference = openRoad();
  const referenceDrag = {turn: .75, rate: 0};
  for (let i = 0; i < 60; i++) {
    const mouseTurn = mouseDragTurn(referenceDrag, reference.steering, 1 / 60);
    stepDrive(reference, {mouseTurn}, 1 / 60);
  }
  const car = openRoad();
  const drag = {turn: .75, rate: 0};
  for (let i = 0; i < 10; i++) advanceDrive(car, {}, .1, drag);
  assert.ok(Math.abs(car.steering - reference.steering) < 1e-8);
  assert.ok(Math.abs(drag.rate - referenceDrag.rate) < 1e-8);
});

function atCurb(speed) {
  return Object.assign(createDrive(() => .5), {
    x: road.laneWidth - .781, z: -15, stage: 2, turn: 'right',
    traffic: [], heading: -Math.PI / 2, speed,
  });
}

test('a curb warning remains visible when later substeps have no event', () => {
  const car = atCurb(3);
  advanceDrive(car, {accelerate: true}, .5);
  assert.equal(car.crashed, false);
  assert.ok(car.event.includes('路緣'));
  advanceDrive(car, {accelerate: true}, .1);
  assert.equal(car.event, '');
});

test('a collision ends the frame at the same position as the normal simulation', () => {
  function blockedRoad() {
    const car = atCurb(6);
    car.traffic = [{x: car.x - 2.62, z: car.z, heading: 0, speed: 0}];
    return car;
  }
  const reference = blockedRoad();
  for (let i = 0; i < 60 && !reference.crashed; i++) stepDrive(reference, {}, 1 / 60);
  const car = blockedRoad();
  advanceDrive(car, {}, 1);
  assert.equal(car.crashed, true);
  assert.equal(car.collisions, 1);
  assert.ok(Math.abs(car.x - reference.x) < 1e-8);
  assert.ok(Math.abs(car.traffic[0].x - reference.traffic[0].x) < 1e-8);
});
