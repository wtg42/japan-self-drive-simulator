import test from 'node:test';
import assert from 'node:assert/strict';
import {createDrive, stepDrive, road, lineDistance, lessonFromSearch, lessonPoints, lessonScore} from '../resources/js/driving.js';

const start=()=>createDrive(()=>.5,'rural');
function run(car,seconds,input={},hz=60) {
  for(let i=0;i<Math.round(seconds*hz);i++) stepDrive(car,input,1/hz);
}
test('rural road starts on the left with three waiting cross-traffic vehicles and no lights',()=>{
  assert.equal(lessonFromSearch('?lesson=rural'),'rural');
  const car=start();
  assert.ok(car.x<0 && car.heading===0 && car.z>road.rural.stops[0]);
  assert.equal(car.light,undefined);
  assert.equal(car.traffic.length,3);
  assert.deepEqual(car.traffic.map(v=>v.route),[-3,-3,3]);
  assert.ok(car.traffic.every(v=>v.speed===0));
  run(car,5);
  assert.equal(lessonScore(car),0);
});
test('both rural stops require a continuous three seconds before the stripe',()=>{
  for(const hz of [20,30,60,144]) {
    const car=start();
    car.traffic=[]; // Isolate the two stop timers.
    for(const [i,line] of road.rural.stops.entries()){
      car.z=line+2.8;
      run(car,2.9,{},hz);
      assert.equal(car.stage,i);
      run(car,.1,{accelerate:true},hz);
      run(car,.5,{brake:true},hz);
      assert.ok(car.stopped<.51);
      run(car,2.4,{brake:true},hz);
      assert.equal(car.stage,i);
      run(car,.2,{},hz);
      assert.equal(lessonPoints(car)[3*i],1);
      run(car,.4,{lookLeft:true},hz);
      run(car,.4,{lookRight:true},hz);
      car.z=line+1.7;
      stepDrive(car,{},1/hz);
      assert.equal(car.stage,i+1);
    }
    // Hold a cruising speed below the posted limit after clearing both stops.
    for(let i=0;i<15*hz && car.stage<3;i++) {
      stepDrive(car,{accelerate:car.speed<7.7},1/hz);
    }
    assert.equal(car.stage,3);
    assert.equal(lessonScore(car),8);
  }
});
test('stopping too far back or beyond the line does not earn the stop point',()=>{
  const car=start(), line=road.rural.stops[0];
  for(const offset of [4,1]){
    car.z=line+offset;
    run(car,4);
    assert.equal(car.stopped,0);
  }
  assert.equal(lessonPoints(car)[0],0);
  car.z=line+2.8;
  run(car,4);
  assert.equal(lessonPoints(car)[0],0);
  assert.equal(lessonPoints(car)[3],null);
});
test('30 km/h is allowed but excess speed costs one point even after slowing',()=>{
  const car=start();
  car.speed=30/3.6;
  stepDrive(car,{},1/60);
  assert.equal(lessonPoints(car)[6],null);
  run(car,.2,{accelerate:true});
  assert.ok(car.speed>30/3.6);
  run(car,4,{brake:true});
  assert.deepEqual(lessonPoints(car),[null,null,null,null,null,null,0,null]);
});
test('running both stops at speed finishes with only the safety point',()=>{
  const car=start();
  run(car,24,{accelerate:true});
  assert.equal(car.stage,3);
  assert.deepEqual(lessonPoints(car),[0,0,0,0,0,0,0,1]);
  assert.equal(car.crashed,false);
});
test('rural curb stays solid at the parking exit coordinates',()=>{
  const car=start();
  Object.assign(car,{x:-road.laneWidth+.79,z:road.drivewayZ,heading:Math.PI/2,speed:3});
  run(car,.3,{accelerate:true});
  assert.equal(car.collisions,1);
  assert.equal(lessonPoints(car)[7],0);
});

test('looking early, pressing both keys or tapping once does not check both sides',()=>{
  const car=start();
  car.z=road.rural.stops[0]+2.8;
  run(car,1,{lookLeft:true});
  run(car,1,{lookRight:true});
  run(car,1.1);
  run(car,.5,{lookRight:true,lookLeft:true});
  run(car,.05,{lookLeft:true});
  run(car,.4,{lookRight:true});
  assert.equal(car.lookedLeft,false);
  assert.equal(car.lookedRight,true);
  run(car,6);
  run(car,2,{accelerate:true});
  assert.deepEqual(lessonPoints(car).slice(0,3),[1,0,1]);
  assert.ok(!car.lookedLeft && !car.lookedRight);
});

test('second crossing has a misleading gap after the first car',()=>{
  const car=start();
  car.stage=1;
  car.z=road.rural.stops[1]+2.8;
  run(car,3.1);
  run(car,.4,{lookRight:true});
  run(car,.4,{lookLeft:true});
  run(car,3.1);
  const [,near,far]=car.traffic;
  assert.ok(near.x < -4 && far.x < -4 && far.speed>0);
  run(car,1.8,{accelerate:true});
  assert.deepEqual(lessonPoints(car).slice(3,6),[1,1,0]);
});

test('pulling into an approaching car produces a real collision and ends the run',()=>{
  const car=start();
  car.z=road.rural.stops[0]+2.8;
  run(car,3);
  run(car,.4,{lookLeft:true});
  run(car,.4,{lookRight:true});
  run(car,5,{accelerate:true});
  assert.ok(car.crashed && car.contacts.has(car.traffic[0]));
  assert.equal(car.collisions,1);
  assert.deepEqual(lessonPoints(car).slice(0,3),[1,1,0]);
  assert.equal(lessonPoints(car)[7],0);
});

test('a complete drive requires separate observations at each stop and yielding to both waves',()=>{
  for (const hz of [20,30,60,144]) {
    const car=start();
    let wait=0;
    for(let i=0;i<hz*60 && car.stage<3;i++) {
      const gap=lineDistance(car);
      const ready=car.stage<2 && lessonPoints(car)[car.stage*3]===1;
      wait=ready ? wait+1/hz : 0;
      const brake=car.stage<2 && (ready ? wait<7 : gap<=1+car.speed**2/(2*4.752));
      stepDrive(car,{brake,accelerate:!brake && car.speed<7.7,
        lookLeft:wait>0 && wait<.6,lookRight:wait>.6 && wait<1.2},1/hz);
    }
    assert.equal(car.stage,3);
    assert.deepEqual(lessonPoints(car),[1,1,1,1,1,1,1,1]);
    assert.equal(lessonScore(car),8);
  }
});
