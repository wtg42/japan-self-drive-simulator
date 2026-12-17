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

test('a shortened opposing green holds approaching cars at the 11 m stop line but lets committed traffic clear',()=>{
  const car=drive.createDrive(()=>.5,'green-right');
  const [inside,approaching]=car.traffic;
  inside.z=-11;
  inside.speed=approaching.speed=5.8;
  car.light.elapsed=23;
  for(const phase of ['yellow','red','red']) {
    for(let frame=0;frame<120;frame++) {
      car.light.opposingPhase=phase;
      car.light.crossPhase=frame>60 && phase==='red' ? 'green' : 'red';
      drive.stepDrive(car,{},1/60);
      assert.ok(approaching.z<=-12.8);
    }
  }
  assert.ok(inside.z>7.8);
  assert.equal(approaching.speed,0);
  assert.ok(approaching.braking);
  car.light.opposingPhase='green';
  car.light.crossPhase='red';
  drive.stepDrive(car,{},1/60);
  assert.ok(approaching.speed>0);
});
