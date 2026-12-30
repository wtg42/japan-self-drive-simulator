import test from 'node:test';
import assert from 'node:assert/strict';
import {createDrive,stepDrive,lessonFromSearch,lessonPoints,road} from '../resources/js/driving.js';

const start = (random=.9) => createDrive(()=>random,'etc');
function approach() {
  const car=start();
  car.x=car.etc;
  car.z=road.etc.entry+2;
  return car;
}
function cruise(car,kmh,seconds,hz=60) {
  for(let i=0;i<seconds*hz && car.stage<3;i++){
    car.speed=kmh/3.6;
    stepDrive(car,{},1/hz);
  }
}

test('ETC always starts with the dedicated lane on the right, regardless of the random draw',()=>{
  assert.equal(lessonFromSearch('?lesson=etc'),'etc');
  for(const random of [.1,.9]){
    const car=start(random);
    assert.equal(car.etc,road.etc.center);
    assert.equal(car.x,0);
    assert.ok(car.z-road.etc.entry>60);
    assert.deepEqual(lessonPoints(car),Array(5).fill(null));
  }
});
test('the right ETC lane accepts a continuous 20 km/h passage',()=>{
  for(const hz of [20,30,60,144]){
    const car=approach();
    cruise(car,20,2,hz);
    assert.equal(car.stage,1);
    assert.deepEqual(lessonPoints(car),[1,1,null,null,null]);
    cruise(car,20,8,hz);
    assert.equal(car.stage,2);
    assert.deepEqual(lessonPoints(car),[1,1,1,1,null]);
    follow(car,1,hz);
    assert.equal(car.stage,3);
    assert.deepEqual(lessonPoints(car),[1,1,1,1,1]);
  }
});
test('ETC grades the 20 km/h entry boundary and allows 55 km/h after the collection lane', () => {
  for (const [kmh, expected] of [[20, 1], [20.01, 0]]) {
    const car = approach();
    Object.assign(car, {z:road.etc.entry+1, speed:kmh/3.6});
    stepDrive(car, {}, 0);
    assert.equal(car.stage, 1);
    assert.equal(lessonPoints(car)[1], expected);
  }

  const car = approach();
  cruise(car,20,2);
  cruise(car,20,8);
  assert.equal(car.stage,2);
  cruise(car,55,1);
  assert.deepEqual(lessonPoints(car).slice(0,4),[1,1,1,1]);
  assert.equal(car.collisions,0);
});

test('一般 ends the exercise before the booth with a failed lane choice',()=>{
  const car=approach();
  car.x*=-1;
  cruise(car,15,2);
  assert.equal(car.stage,3);
  assert.ok(car.z>road.etc.bar);
  assert.deepEqual(lessonPoints(car),[0,null,null,null,1]);
});
test('entering too fast and accelerating inside are separately graded',()=>{
  const car=approach();
  cruise(car,25,.2);
  cruise(car,15,12);
  follow(car,1);
  assert.deepEqual(lessonPoints(car),[1,0,0,1,1]);
  const late=approach();
  cruise(late,15,1);
  cruise(late,24,2);
  cruise(late,15,12);
  follow(late,1);
  assert.deepEqual(lessonPoints(late),[1,1,0,1,1]);
});
test('concrete island blocks a straight run from spawn',()=>{
  const car=start();
  for(let i=0;i<1200 && !car.collisions;i++) stepDrive(car,{accelerate:true},1/60);
  assert.equal(car.collisions,1);
  assert.ok(car.z>road.etc.entry);
  assert.equal(lessonPoints(car)[4],0);
});

test('only a successful ETC entry triggers the reader before the barrier',()=>{
  const car=approach();
  cruise(car,18,.4);
  assert.ok(!car.junction.entered);
  cruise(car,18,1.8);
  assert.ok(car.junction.entered && car.z>road.etc.bar+3);
  const retry=start();
  assert.ok(!retry.junction.entered);
});
test('drifting across the exit loses the last driving point',()=>{
  const car=approach();
  cruise(car,18,5.4);
  assert.equal(car.stage,2);
  car.x=0;
  cruise(car,18,5);
  follow(car,1);
  assert.deepEqual(lessonPoints(car),[1,1,1,0,1]);
});

// Exercise the actual keyboard steering on the approach, lane change and ramp.
function follow(car,side,hz=60){
  const {straightEnd,center,entry}=road.etc;
  for(let i=0;i<hz*55 && car.stage<3;i++){
    const x=car.z>straightEnd ? car.etc : side*center;
    const steer=20*(car.x-x)-285*car.heading-car.steering;
    const target=car.z>entry+18 || car.z<straightEnd-40 ? 10 : 4.7;
    stepDrive(car,{left:steer>5,right:steer< -5,accelerate:car.speed<target,
      brake:car.speed>target+.3},1/hz);
  }
}

test('either branch finishes immediately after a 150 m acceleration section from the right ETC lane',()=>{
  for(const route of [-1,1]) for(const hz of [20,30,60,144]){
    const car=start();
    assert.equal(car.destination,undefined);
    assert.equal(road.etc.straightEnd-road.etc.fork,150);
    assert.equal(car.etc,road.etc.center);
    follow(car,route,hz);
    assert.equal(car.stage,3);
    assert.equal(Math.sign(car.x),route);
    assert.ok(car.speed>9);
    assert.ok(car.z>road.etc.fork);
    assert.deepEqual(lessonPoints(car),[1,1,1,1,1]);
  }
});

test('the front bumper crossing the fork ends the run on that frame',()=>{
  const car=approach();
  cruise(car,18,10);
  car.z=road.etc.fork+1.85;
  stepDrive(car,{},1/60);
  assert.equal(car.stage,3);
  assert.deepEqual(lessonPoints(car),[1,1,1,1,1]);
  const end=car.z;
  stepDrive(car,{accelerate:true},1/60);
  assert.equal(car.z,end);
});

test('the fork divider stops a centered car without completing the run',()=>{
  const car=approach();
  cruise(car,18,10);
  car.x=0;
  for(let i=0;i<1200 && !car.collisions;i++) stepDrive(car,{accelerate:true},1/60);
  assert.equal(car.collisions,1);
  assert.ok(car.z>road.etc.fork);
  assert.equal(car.stage,2);
  assert.deepEqual(lessonPoints(car),[1,1,1,1,0]);
});

test('once committed to a toll lane the player cannot reverse out to switch lanes',()=>{
  const car=approach();
  cruise(car,12,.5);
  for(let i=0;i<60;i++) stepDrive(car,{brake:true},1/60);
  const stopped=car.z;
  for(let i=0;i<180;i++) stepDrive(car,{reverse:true},1/60);
  assert.equal(car.z,stopped);
});
