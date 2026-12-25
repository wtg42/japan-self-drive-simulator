import test from 'node:test';
import assert from 'node:assert/strict';
import {createDrive,stepDrive,lessonFromSearch,lessonPoints} from '../resources/js/driving.js';

const start = () => createDrive(()=>.5,'uturn');
const tick = (car,input={}) => stepDrive(car,input,1/60);
test('U-turn starts on the left and right-side traffic turns left into the return lane',()=>{
  assert.equal(lessonFromSearch('?lesson=uturn'),'uturn');
  const car=start(), traffic=car.traffic[0];
  assert.ok(car.x<0 && traffic.x>0);
  car.z=12;
  for(let i=0;i<270;i++) tick(car);
  assert.ok(traffic.x>3 && traffic.x<4 && traffic.z>11);
  assert.ok(Math.cos(traffic.heading)<-.99);
});
test('entering while the left-turning car is approaching fails yielding before contact',()=>{
  const car=start();
  Object.assign(car,{z:1,heading:-.22,speed:2,signal:'right'});
  tick(car,{accelerate:true});
  assert.deepEqual(lessonPoints(car),[1,1,0,null,null]);
  assert.equal(car.crashed,false);
});
test('after yielding a right U-turn can earn all points without a mandatory stop',()=>{
  const car=start();
  car.z=12;
  for(let i=0;i<300;i++) tick(car);
  Object.assign(car,{z:1,heading:-.22,speed:2,signal:'right'});
  tick(car,{accelerate:true});
  assert.deepEqual(lessonPoints(car),[1,1,1,null,null]);
  Object.assign(car,{x:3.6,z:9,heading:-Math.PI,speed:2});
  tick(car,{accelerate:true});
  assert.equal(car.stage,3);
  assert.deepEqual(lessonPoints(car),[1,1,1,1,1]);
});

test('steering through a full right arc stays on the road and completes the lesson',()=>{
  const car=start();
  car.z=12;
  for(let i=0;i<360;i++) tick(car);
  const steering = -Math.atan(2.16/3.6)*180/Math.PI*15;
  Object.assign(car,{z:1.2,speed:2,steering,signal:'right'});
  for(let i=0;i<720 && car.stage!==3;i++){
    const mouseTurn=car.heading > -Math.PI+.015 ? steering/540 : 0;
    tick(car,{mouseTurn,accelerate:car.speed<2});
  }
  assert.equal(car.stage,3);
  assert.deepEqual(lessonPoints(car),[1,1,1,1,1]);
});
