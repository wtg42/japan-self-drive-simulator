import assert from 'node:assert/strict';
import test from 'node:test';
import {createDrive, lessonPoints, lineDistance, road, simulation, steeringMeter, stepDrive} from '../resources/js/driving.js';
import {simulate} from '../resources/js/drive-engine.js';

const hz = 60;
const dt = 1 / hz;
const fromKmh = kmh => kmh / 3.6;

function configureRoad(end = road.roadEndZ) {
  const {configure, configure_toll, configure_uturn} = simulation.exports;
  configure(road.laneWidth, road.drivewayZ, road.drivewayWidth,
    road.lotLeft, road.lotRight, road.lotDepth, road.stopX, road.roadStartZ, end);
  const {entry, exit, center, halfWidth, straightEnd, fork} = road.etc;
  configure_toll(entry, exit, center, halfWidth, straightEnd, fork);
  const {laneWidth, crossHalfWidth, pocketStart, pocketFull, stopLine, sideStopOffset, queueGap} = road.uturn;
  configure_uturn(laneWidth, crossHalfWidth, pocketStart, pocketFull, stopLine, sideStopOffset, queueGap);
}

test('the lesson car follows the Alto acceleration reference and holds its 120 km/h limit', () => {
  // Extend the straight road only in the test harness. The car and accelerator
  // are the same ones used in the signal lesson, without traffic or scoring.
  configureRoad(-2_000);
  try {
    const car = createDrive(() => .5, 'signal');
    car.traffic = [];
    const gas = {accelerate: true};
    const limit = fromKmh(120);
    // Stock Suzuki Alto L HA36S CVT, owner video timings on a closed course.
    // https://minkara.carview.co.jp/userid/929835/blog/44842959/
    const milestones = [[60, 6.08], [80, 9.30], [100, 14.10], [120, 22.59]];
    let frames = 0;
    for (const [kmh, seconds] of milestones) {
      while (car.speed < fromKmh(kmh) && frames < 25 * hz) {
        const previous = car.speed;
        simulate(car, [], gas, dt);
        assert.ok(car.speed > previous && car.speed <= limit);
        frames++;
      }
      assert.ok(car.speed >= fromKmh(kmh), `reached ${kmh} km/h`);
      assert.ok(Math.abs(frames / hz - seconds) < .25,
        `${kmh} km/h at ${frames / hz} s, reference ${seconds} s`);
    }

    const cruiseStart = car.z;
    for (let i = 0; i < hz; i++) simulate(car, [], gas, dt);
    assert.equal(car.speed, limit, 'full throttle holds the vehicle ceiling');
    assert.ok(Math.abs(cruiseStart - car.z - limit) < 1e-8, 'one second covers 33.33 m');

    const brakeStart = car.z;
    for (let i = 0; i < 9 * hz && car.speed > 0; i++) simulate(car, [], {brake: true}, dt);
    assert.equal(car.speed, 0);
    const brakingDistance = brakeStart - car.z;
    assert.ok(brakingDistance > 115 && brakingDistance < 119);
    assert.equal(car.curbImpact, null);
    assert.equal(car.crashed, false);
  } finally {
    configureRoad();
  }
});

test('the lesson car limits lateral acceleration at 120 km/h', () => {
  const car = createDrive(() => .5, 'signal');
  Object.assign(car, {traffic: [], speed: fromKmh(120), steering: -540});
  simulate(car, [], {accelerate: true, right: true}, dt);
  const lateralAcceleration = Math.abs(car.heading) * car.speed / dt;
  assert.ok(car.heading < 0, 'right input steers right');
  assert.ok(lateralAcceleration <= 8 + 1e-9);
  assert.equal(car.curbImpact, null);
});

test('A and D slow with road speed in both keyboard steering modes', () => {
  for (const [lowSteeringSpeed, base] of [[false, 360], [true, 180]]) {
    for (const [kmh, factor] of [[0, 1], [39, 1], [41, .5], [79, .5], [81, .25], [120, .25]]) {
      for (const [key, sign, label] of [['left', 1, '左'], ['right', -1, '右']]) {
        const car = createDrive(() => .5, 'signal');
        Object.assign(car, {traffic: [], speed: fromKmh(kmh), lowSteeringSpeed});
        simulate(car, [], {[key]: true}, dt);
        const expected = base * factor;
        assert.equal(car.steering, sign * expected * dt, `${key} at ${kmh} km/h, base ${base}`);
        assert.equal(steeringMeter(car, null, sign).label, `${label} ${expected}°/s`);
      }
    }
  }
});

test('the U-turn approach can exceed the old car cap without changing the speed check', () => {
  const approach = createDrive(() => .5, 'uturn');
  for (let i = 0; i < 4 * hz; i++) stepDrive(approach, {accelerate: true}, dt);
  assert.ok(lineDistance(approach) > 0, 'still approaching the stop line');
  assert.ok(approach.speed > fromKmh(35), 'the pedal is no longer capped at 26.46 km/h');
  assert.equal(approach.collisions, 0);

  for (const [kmh, expected] of [[15, 1], [15.1, 0]]) {
    const car = createDrive(() => .5, 'uturn');
    Object.assign(car, {
      z: road.uturn.stopLine - 1,
      heading: -.22,
      speed: fromKmh(kmh),
      signal: 'right',
    });
    stepDrive(car, {}, 0);
    assert.equal(lessonPoints(car)[1], expected, `U-turn entry at ${kmh} km/h`);
  }
});
