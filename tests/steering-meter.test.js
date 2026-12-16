import test from 'node:test';
import assert from 'node:assert/strict';
import * as driving from '../resources/js/driving.js';

test('steering bar distinguishes target from actual angle and shows current speed', () => {
  const car = driving.createDrive();
  car.steering = -270;
  const drag = {turn:.5,rate:32};
  const reading = driving.steeringMeter(car,drag,0);
  assert.equal(reading.input,.5);
  assert.equal(reading.angle,-.5);
  assert.match(reading.label,/左 50% · 32°\/s/);
  car.steering = 270;
  assert.match(driving.steeringMeter(car,drag,0).label,/左 50% · 保持/);
  drag.turn = 0;
  drag.rate = -24;
  assert.match(driving.steeringMeter(car,drag,0).label,/回中 24°\/s/);
  drag.turn = -3;
  drag.rate = -364.5;
  const full = driving.steeringMeter(car,drag,0);
  assert.equal(full.input,-1);
  assert.match(full.label,/364\.5°\/s/);
});

test('both keyboard directions show fixed input, release distinguishes hold from return', () => {
  const car = driving.createDrive();
  for (const direction of [1,-1]) {
    const value = driving.steeringMeter(car,null,direction);
    assert.equal(value.input,direction);
    assert.match(value.label,/180°\/s/);
  }
  car.steering = 90;
  assert.equal(driving.steeringMeter(car,null,0).input,0);
  assert.match(driving.steeringMeter(car,null,0).label,/保持/);
  car.speed = 2;
  for (const [speed,steering] of [[2,90],[-2,-90],[1,30],[5,540]]) {
    Object.assign(car,{speed,steering});
    const label = driving.steeringMeter(car,null,0).label;
    car.speed += Math.sign(speed)*1.3/60;
    driving.stepDrive(car,{},1/60);
    const rate = Math.round(Math.abs(steering-car.steering)*60);
    assert.equal(label,`回正 ${rate}°/s`);
    if (steering===540) assert.equal(rate,180);
  }
});

test('meter shows actual speed on reversal without a mouse boost label', () => {
  const car = driving.createDrive();
  const drag = {turn:1};
  car.steering = driving.mouseDragTurn(drag, 0, .05) * 540;
  drag.turn = -1;
  car.steering = driving.mouseDragTurn(drag, car.steering, .05) * 540;
  assert.equal(driving.steeringMeter(car, drag, 0).label, '右 100% · 90°/s');
});

test('raw offsets beyond full lock cannot exceed the normal limit', () => {
  const drag = {turn:.5};
  let angle = driving.mouseDragTurn(drag, 0, .05) * 540;
  drag.turn = -1.2;
  for (let i=0; i<10; i++) angle = driving.mouseDragTurn(drag, angle, .05) * 540;
  const capped = {turn:-1,rate:drag.rate};
  const next = driving.mouseDragTurn(drag, angle, .05) * 540;
  assert.equal(next,driving.mouseDragTurn(capped,angle,.05)*540);
  assert.ok(angle-next <= 364.5*.05);
});

test('keyboard countersteering shows the doubled rate and clears on release', () => {
  const car = driving.createDrive();
  driving.stepDrive(car, {right:true}, 1/60);
  driving.stepDrive(car, {left:true}, 1/60);
  assert.match(driving.steeringMeter(car,null,1).label, /左 反打 360°\/s/);
  driving.stepDrive(car, {}, 1/60);
  assert.equal(driving.steeringMeter(car,null,0).label,'保持');
  driving.stepDrive(car, {left:true}, 1/60);
  assert.equal(driving.steeringMeter(car,null,1).label,'左 180°/s');
});
