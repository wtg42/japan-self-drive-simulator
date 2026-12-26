import test from 'node:test';
import assert from 'node:assert/strict';
import * as drive from '../resources/js/driving.js';

test('the active WebAssembly engine steers at 180°/s and slows when braking', () => {
  const car = drive.createDrive(() => .8);
  car.speed = 3.65;
  const before = {x: car.x, z: car.z, heading: car.heading};
  drive.stepDrive(car, {toggleSteeringSpeed:true}, 0);
  for (let i = 0; i < 30; i++) drive.stepDrive(car, {accelerate:true,left:true}, 1/60);
  assert.equal(car.steering, 90);
  assert.ok(car.x > before.x && car.z < before.z && car.heading > before.heading);
  const speed = car.speed;
  for (let i = 0; i < 18; i++) drive.stepDrive(car, {brake:true}, 1/60);
  assert.ok(Math.abs(car.speed - (speed - 4.752 * .3)) < 1e-9);
  assert.ok(car.steering > 0 && car.steering < 90);
  assert.equal(car.collisions, 0);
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

test('Wasm keeps five concurrent lesson clocks, scores and crosswalks independent',()=>{
  const engine = drive.simulation.exports;
  assert.equal(typeof engine.advance_lesson,'function');
  assert.equal(typeof engine.lesson_points,'function');
  const cars=['parking','signal','straight','right','green-right'].map(id=>drive.createDrive(()=>.5,id));
  for(const car of cars.slice(1)) {
    car.z=car.light.line+2.8;
    if(car.junction) car.x=0;
    if(!car.pedestrian) car.stage=1;
  }
  for (let i=0;i<24*60;i++) for (const car of cars) drive.stepDrive(car,{},1/60);
  assert.deepEqual(cars.map(c=>c.light?.phase),[undefined,'green','yellow','yellow','green']);
  assert.equal(cars[4].light.opposingPhase,'red');
  assert.equal(cars[4].pedestrians.filter(p=>p.yieldRequired).length,0);
  assert.deepEqual(cars.map(c=>drive.lessonPoints(c).length),[4,4,4,8,9]);
  assert.equal(cars[0].stage,0);
  assert.equal(cars[1].failed.size,0);
  assert.equal(cars[4].traffic.length,5);
});

test('restarting the staggered junction restores all four curb positions before the approach',()=>{
  const active=drive.createDrive(()=>.5,'green-right');
  active.z=active.light.line+4;
  for(let frame=0;frame<720;frame++) drive.stepDrive(active,{},1/60);
  const fresh=drive.createDrive(()=>.5,'green-right');
  drive.stepDrive(fresh,{},1/60);
  assert.equal(fresh.light.elapsed,0);
  assert.equal(fresh.pedestrian,fresh.pedestrians[0]);
  for (const [i,x] of [10.43,11.1,9.76,10.43].entries()) {
    const p=fresh.pedestrians[i];
    assert.ok(Math.abs(p.x-x)<1e-9);
    assert.equal(p.z,i===1 ? -6.6 : 6.6);
    assert.equal(p.visible,i===0);
    assert.equal(p.yieldRequired,i===0);
  }
});
