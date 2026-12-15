import test from 'node:test';
import assert from 'node:assert/strict';
import * as driving from '../resources/js/driving.js';

test('steering bar distinguishes drag input from actual angle and speed limit', () => {
  const car = driving.createDrive();
  car.steering = -270;
  const drag = {turn:.5};
  const reading = driving.steeringMeter(car,drag,0);
  assert.equal(reading.input,.5);
  assert.equal(reading.angle,-.5);
  assert.match(reading.label,/左 50% · 108°\/s/);
  car.steering = 270;
  assert.match(driving.steeringMeter(car,drag,0).label,/左 50% · 保持/);
  drag.turn = 0;
  assert.match(driving.steeringMeter(car,drag,0).label,/回中 81°\/s/);
  drag.turn = -3;
  const full = driving.steeringMeter(car,drag,0);
  assert.equal(full.input,-1);
  assert.match(full.label,/243°\/s/);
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
  assert.match(driving.steeringMeter(car,null,0).label,/回正 150°\/s/);
});

test('meter follows countersteering until the first pullback, including between frames', () => {
  const car = driving.createDrive();
  const drag = {turn:1};
  car.steering = driving.mouseDragTurn(drag, 0, .05) * 540;
  drag.turn = -1;
  car.steering = driving.mouseDragTurn(drag, car.steering, .05) * 540;
  assert.match(driving.steeringMeter(car, drag, 0).label, /反打.*486°\/s/);
  driving.updateDragTarget(drag, -.9);
  driving.updateDragTarget(drag, -1);
  assert.match(driving.steeringMeter(car, drag, 0).label, /243°\/s/);
});

test('even a sub-percent retreat beyond the displayed lock cancels the doubled rate', () => {
  const drag = {turn:.5};
  let angle = driving.mouseDragTurn(drag, 0, .05) * 540;
  driving.updateDragTarget(drag, -1.2);
  angle = driving.mouseDragTurn(drag, angle, .05) * 540;
  driving.updateDragTarget(drag, -1.19999);
  driving.updateDragTarget(drag, -1.2);
  const next = driving.mouseDragTurn(drag, angle, .05) * 540;
  assert.ok(Math.abs(angle - next - 243 * .05) < 1e-9);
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
