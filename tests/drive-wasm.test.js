import test from 'node:test';
import assert from 'node:assert/strict';
import * as drive from '../resources/js/driving.js';

test('the active WebAssembly engine reproduces the 180°/s turn and braking trajectory', () => {
  const car = drive.createDrive(() => .8);
  for (const [frames,input] of [[140,{accelerate:true}],[42,{accelerate:true,left:true}],[18,{brake:true}]]) {
    for (let i = 0; i < frames; i++) drive.stepDrive(car, input, 1/60);
  }
  for (const [key, expected] of Object.entries({
    x:-8.657779965906927, z:7.892330765048088, speed:.65875, heading:-1.4623309533729676, steering:90.92115454476799,
  })) assert.ok(Math.abs(car[key] - expected) < 1e-9, key);
  assert.ok(Math.abs(car.traffic[0].z - 12.33333333333359) < 1e-9);
  assert.ok(drive.simulation instanceof WebAssembly.Instance);
});

test('different lessons can share the engine without leaking traffic or brake state', () => {
  const a = drive.createDrive(() => .99);
  const b = drive.createDrive(() => .1);
  b.traffic = [];
  Object.assign(a, {x:-2, stage:1, joining:true});
  a.traffic[0].z = a.z + 7;
  for (let i = 0; i < 120; i++) {
    drive.stepDrive(a, {}, 1/60);
    drive.stepDrive(b, {accelerate:true}, 1/60);
  }
  assert.equal(a.traffic[0].action, 'emergency');
  assert.equal(a.traffic[0].speed, 0);
  assert.equal(a.crashed, false);
  assert.equal(b.traffic.length, 0);
  assert.ok(b.speed > 2);
  assert.equal(b.collisions, 0);
});

test('WebAssembly assigns driver profiles from the supplied random samples', () => {
  const car = drive.createDrive(() => .5);
  assert.deepEqual(car.traffic[0].driver, {
    cruise:6.2, yields:false, emergencyGap:2.75, deceleration:6.5,
  });
  assert.equal(typeof drive.simulation.exports.driver, 'function');
});
