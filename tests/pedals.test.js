import test from 'node:test';
import assert from 'node:assert/strict';
import {createDrive,stepDrive} from '../resources/js/driving.js';

function carAt(speed) {
  return Object.assign(createDrive(),{traffic:[],speed});
}

test('service brake decelerates gently in both directions and holds zero',()=>{
  for(const sign of [-1,1]) for(const hz of [30,60,144]) {
    const car=carAt(sign*4);
    for(let i=0;i<hz/2;i++) stepDrive(car,{brake:true},1/hz);
    assert.ok(Math.abs(car.speed-sign*1.624)<1e-8);
    for(let i=0;i<3*hz;i++) stepDrive(car,{brake:true},1/hz);
    assert.equal(car.speed,0);
  }
});

test('one parking brake press holds through release and throttle until a second press',()=>{
  const car=carAt(2);
  stepDrive(car,{toggleHandbrake:true},1/60);
  for(let i=0;i<120;i++) stepDrive(car,{accelerate:true},1/60);
  assert.equal(car.handbrake,true);
  assert.equal(car.speed,0);
  stepDrive(car,{toggleHandbrake:true,accelerate:true},1/60);
  assert.equal(car.handbrake,false);
  assert.ok(car.speed>0);
  assert.equal(createDrive().handbrake,false);
});

test('a delayed follower avoids a smooth stop but cannot avoid sudden locking at the same gap',()=>{
  const speed = 20 / 3.6;
  const bumperGap = 5.5;
  for(const hz of [30,60,144]) for(const abrupt of [false,true]) {
    const car=createDrive(()=>.5,'signal');
    car.speed = speed;
    const rear = car.traffic[1];
    rear.z = car.z + 3.6 + bumperGap;
    rear.speed = speed;
    car.traffic=[rear];
    for(let i=0;i<3*hz;i++){
      stepDrive(car,abrupt ? {toggleHandbrake:i===0} : {brake:true},1/hz);
      if(i===Math.floor(.6*hz)) assert.equal(rear.braking,false);
    }
    assert.equal(car.crashed,abrupt);
    assert.equal(car.collisions,Number(abrupt));
    assert.ok(rear.z-car.z>=3.6-1e-8);
    if(!abrupt) assert.equal(rear.speed,0);
  }
});

test('reverse while rolling only coasts, and needs a fresh press after stopping',()=>{
  const moving=carAt(1), coast=carAt(1);
  for(let i=0;i<120;i++) {
    stepDrive(moving,{reverse:true},1/60);
    stepDrive(coast,{},1/60);
    assert.equal(moving.speed,coast.speed);
  }
  assert.equal(moving.speed,0);
  stepDrive(moving,{},1/60);
  stepDrive(moving,{reverse:true},1/60);
  assert.ok(moving.speed<0);
});
