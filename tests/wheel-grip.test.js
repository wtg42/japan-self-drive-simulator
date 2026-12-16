import test from 'node:test';
import assert from 'node:assert/strict';
import {Group, PerspectiveCamera, Vector3} from 'three';
import * as scene from '../resources/js/scene.js';
import * as driving from '../resources/js/driving.js';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} vs ${expected}`);
const rect = {left:100,width:900};
const hub = {x:.45,y:.87};
const center = rect.left + rect.width * hub.x;

test('projected hub tracks the actual wheel at wide and narrow sizes regardless of spin', () => {
  const body = new Group(), wheel = new Group();
  body.add(wheel);
  wheel.position.set(.35,1.02,-.677);
  for (const [width,height] of [[850,490],[340,240]]) {
    const camera = new PerspectiveCamera(64,width/height,.08,410);
    scene.positionCockpit(body,camera,new Vector3(.327,1.28,-.23),driving.createDrive());
    camera.updateMatrixWorld();
    for (const spin of [0,1.4,-2.1]) {
      wheel.rotation.set(1.201,spin,0);
      body.updateMatrixWorld();
      const p = scene.wheelCenter(camera,wheel);
      const pos = body.localToWorld(wheel.position.clone()).project(camera);
      close(p.x,(pos.x+1)/2);
      close(p.y,(1-pos.y)/2);
      assert.ok(p.x>.5 && p.y>.75 && p.y<1);
    }
  }
});

test('pressing either side immediately targets that side regardless of press origin', () => {
  for (const sign of [1,-1]) {
    const drag = driving.startMouseDrag(center-sign*120,rect,hub,0);
    assert.equal(Math.sign(drag.turn),sign);
    assert.equal(drag.rate,0);
    driving.moveMouseDrag(drag,center-sign*60,rect,hub,50);
    assert.equal(Math.sign(drag.turn),sign);
    driving.moveMouseDrag(drag,center,rect,hub,100);
    close(drag.turn,0);
    driving.moveMouseDrag(drag,center+sign*30,rect,hub,150);
    assert.equal(Math.sign(drag.turn),-sign);
  }
});

test('crossing the center reverses smoothly and release keeps the usual centering rules', () => {
  const car = driving.createDrive();
  const drag = driving.startMouseDrag(center-120,rect,hub,0);
  const hold = () => {
    const goal = drag.turn*540;
    for (let i=0;i<240;i++) {
      const before = car.steering;
      driving.stepDrive(car,{mouseTurn:driving.mouseDragTurn(drag,before,1/60)},1/60);
      assert.ok(Math.abs(car.steering-goal) <= Math.abs(before-goal)+1e-9);
      assert.ok(Math.abs(car.steering-before) <= 364.5*Math.sqrt(Math.abs(before-goal)/540)/60+1e-9);
    }
    close(car.steering,drag.turn*540);
  };
  hold();
  assert.ok(car.steering>0);
  driving.moveMouseDrag(drag,center+120,rect,hub,100);
  hold();
  const held = car.steering;
  assert.ok(held<0);
  driving.stepDrive(car,{},1/60);
  close(car.steering,held);
  car.speed=1;
  driving.stepDrive(car,{},1/60);
  const slow = car.steering-held;
  assert.ok(slow>0 && slow<3);
  car.speed=5;
  const before = car.steering;
  driving.stepDrive(car,{},1/60);
  assert.ok(car.steering-before > slow && car.steering-before <= 3);
});

test('repeating a horizontal position never accumulates turns and re-pressing gives the same target', () => {
  const drag = driving.startMouseDrag(center,rect,hub,0);
  for (let i=1;i<=20;i++) driving.moveMouseDrag(drag,center+60,rect,hub,i*10);
  const next = driving.startMouseDrag(center+60,rect,hub,300);
  close(drag.turn,next.turn);
  assert.ok(next.turn<0);
});

test('resizing and moving the viewport preserves the wheel center as zero', () => {
  const drag = driving.startMouseDrag(center-30,rect,hub,0);
  driving.moveMouseDrag(drag,40+360*hub.x,{left:40,width:360},hub,50);
  close(drag.turn,0);
});
