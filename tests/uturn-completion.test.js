import assert from 'node:assert/strict';
import test from 'node:test';
import {createDrive, stepDrive, road, lessonPoints, lineDistance} from '../resources/js/driving.js';

const {laneWidth, stopLine, crossHalfWidth} = road.uturn;
const crossingEnd = stopLine - 1.3;

function returningCar(pose) {
  return Object.assign(createDrive(() => .5, 'uturn'), {
    traffic: [], stage: 2, x: laneWidth, z: crossingEnd + 3,
    heading: -Math.PI, speed: 0, ...pose,
  });
}

test('a completed U-turn finishes across the return lane divider', () => {
  for (const x of [laneWidth - .4, laneWidth, laneWidth + .4]) {
    const car = returningCar({x});
    stepDrive(car, {}, 1 / 60);
    assert.equal(car.stage, 3);
    assert.equal(lessonPoints(car)[3], 1);
    assert.equal(lessonPoints(car).at(-1), 1);
  }
});

test('the car can finish while correcting its return heading after clearing the crossing', () => {
  for (const heading of [-Math.PI + .4, -Math.PI - .4]) {
    const car = returningCar({heading});
    stepDrive(car, {}, 1 / 60);
    assert.equal(car.stage, 3);
    assert.equal(lessonPoints(car)[3], 1);
  }
});

test('the rear must clear the crossing and the car must face the return direction', () => {
  const crossing = returningCar({z: crossingEnd + 1.5});
  stepDrive(crossing, {}, 1 / 60);
  assert.equal(crossing.stage, 2);
  assert.equal(lessonPoints(crossing)[3], null);

  const sideways = returningCar({heading: -Math.PI / 2});
  stepDrive(sideways, {}, 1 / 60);
  assert.equal(sideways.stage, 2);
  assert.equal(lessonPoints(sideways)[3], null);
});

test('a U-turn begun just beyond the stop line scores and finishes without reaching the junction centre', () => {
  const car = createDrive(() => .5, 'uturn');
  const dt = 1 / 60;

  for (let i = 0; i < 1200 && lineDistance(car) > .6; i++) {
    const target = Math.min(7, Math.sqrt((lineDistance(car) - .3) * 5));
    stepDrive(car, {brake: car.speed > target + .1, accelerate: car.speed < target}, dt);
  }
  for (let i = 0; i < 120 && car.speed > 0; i++) stepDrive(car, {brake: true}, dt);
  assert.equal(car.speed, 0);
  assert.ok(lineDistance(car) > 0 && lineDistance(car) < .6);

  // Wait until the right arrow is active and the last left-turning car has cleared.
  for (let i = 0; i < 3000 && car.light.elapsed < 33.5; i++) stepDrive(car, {}, dt);
  assert.equal(car.light.arrow, 'right');
  assert.ok(car.traffic.slice(0, 3).every(vehicle => vehicle.z > 10));
  for (let i = 0; i < 300 && car.z > stopLine + .2; i++) {
    stepDrive(car, {accelerate: car.speed < 2, ControlRight: i === 0}, dt);
  }
  assert.ok(car.z <= stopLine + .2);
  assert.equal(car.stage, 0);
  assert.deepEqual(lessonPoints(car), [null, null, null, null, 1, 1, null]);

  const turn = -Math.atan(2.16 / laneWidth) * 180 / Math.PI * 15 / 540;
  let closestToCentre = car.z;
  for (let i = 0; i < 840 && car.stage !== 3 && !car.crashed; i++) {
    const mouseTurn = car.heading > -Math.PI + .015 ? turn : 0;
    stepDrive(car, {mouseTurn, accelerate: car.speed < 2}, dt);
    closestToCentre = Math.min(closestToCentre, car.z);
  }
  assert.ok(closestToCentre > crossHalfWidth + .6);
  assert.equal(car.stage, 3);
  assert.deepEqual(lessonPoints(car), [1, 1, 1, 1, 1, 1, 1]);
});
