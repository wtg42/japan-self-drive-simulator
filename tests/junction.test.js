import test from 'node:test';
import assert from 'node:assert/strict';
import {createDrive, lessonPoints, lessonScore, lineDistance, stepDrive} from '../resources/js/driving.js';

const start = () => createDrive(()=>.5,'right');
const gas = {accelerate:true};
function run(car,n,input={},hz=60) {
  for(let i=0;i<n;i++) stepDrive(car,input,1/hz);
}

test('right turn starts 60 m back in the through lane with a closing vehicle to the right',()=>{
  const car=start();
  assert.equal(lineDistance(car),60);
  assert.equal(car.x,-3);
  assert.deepEqual(lessonPoints(car),Array(8).fill(null));
  assert.equal(lessonScore(car),0);
  const rear=car.traffic.find(t=>t.x===0 && t.z>car.z);
  const initial=rear.z;
  run(car,60,gas);
  assert.ok(rear.z<initial && rear.z-car.z<initial-69.8);
  assert.equal(car.collisions,0);
});

test('the right stalk and a sustained right glance must precede crossing the divider',()=>{
  const car=start();
  run(car,120,gas);
  run(car,1,{ControlRight:true});
  run(car,1,{lookRight:true});
  assert.notEqual(lessonPoints(car)[2],1);
  run(car,25,{lookRight:true});
  car.x=-.3;
  run(car,1,gas);
  assert.deepEqual(lessonPoints(car).slice(0,4),[1,1,1,1]);
  const late=start();
  run(late,120,gas);
  late.x=-.3;
  run(late,1,gas);
  run(late,1,{ControlRight:true});
  run(late,30,{lookRight:true});
  assert.deepEqual(lessonPoints(late).slice(0,4),[1,0,0,1]);
});

test('cutting in too close fails the gap check even if the AI avoids contact',()=>{
  const car=start();
  run(car,100,gas);
  const rear=car.traffic.find(t=>t.z>car.z);
  rear.z=car.z+5;
  car.x=-.5;
  run(car,1,gas);
  assert.equal(lessonPoints(car)[3],0);
  assert.equal(car.crashed,false);
});

test('both through cars move on the up arrow, the opposite turner waits until right',()=>{
  const car=start();
  car.z=10.8;
  car.x=0;
  run(car,7*60);
  assert.equal(car.light.arrow,'straight');
  assert.ok(car.traffic.some(t=>t.x===-3 && t.speed>0));
  assert.ok(car.traffic.some(t=>t.x===3 && t.speed>0));
  assert.ok(car.traffic.some(t=>t.x===0 && t.z<0 && t.speed===0));
  run(car,15*60);
  assert.equal(car.light.arrow,'right');
  assert.ok(car.traffic.some(t=>t.x < -4 && t.z>0));
});

test('the through lane cannot earn a right-turn entry even on a right arrow',()=>{
  const car=start();
  car.traffic=[];
  car.z=10.8;
  run(car,18*60);
  run(car,120,gas);
  assert.equal(lessonPoints(car)[5],0);
});

test('merging onto an occupied lane ends the attempt and freezes the result',()=>{
  const car=start();
  const rear=car.traffic.find(t=>t.z>car.z);
  rear.z=car.z+3.65;
  car.x=0;
  run(car,4);
  assert.ok(car.crashed);
  const score=lessonScore(car);
  run(car,100,gas);
  assert.equal(lessonScore(car),score);
  assert.equal(lessonPoints(car)[7],0);
});

test('right mirror shows both distant and close traffic in the adjacent lane',async()=>{
  const {PerspectiveCamera,Vector3} = await import('three');
  const {positionRightMirror} = await import('../resources/js/spring.js');
  const camera = new PerspectiveCamera(32,2,.08,140);
  const car=start();
  positionRightMirror(camera,car);
  camera.updateMatrixWorld();
  for(const gap of [2,8,28]){
    const projected=new Vector3(0,1.1,car.z+gap).project(camera);
    assert.ok(Math.abs(projected.x)<1 && Math.abs(projected.y)<1 && Math.abs(projected.z)<1);
  }
});

function driveKeyboardRightTurn(turnAt, unwindAt) {
  const car=start();
  function travelUntil(done, input, limit=1200) {
    for(let i=0;i<limit && !car.crashed && !done();i++) run(car,1,input());
    assert.ok(done());
    assert.equal(car.crashed,false);
  }
  const holdSpeed = target => ({accelerate:car.speed<target,brake:car.speed>target+.15});
  function steerFor(frames, direction, toggle=false) {
    for(let i=0;i<frames;i++) {
      run(car,1,{...holdSpeed(4),[direction]:true,toggleSteeringSpeed:toggle && i===0});
    }
  }

  travelUntil(()=>car.speed>=4,()=>gas);
  run(car,1,{...holdSpeed(4),ControlRight:true});
  for(let i=0;i<49;i++) run(car,1,{...holdSpeed(4),lookRight:true});
  steerFor(60,'right',true);
  steerFor(62,'left',true);
  steerFor(26,'right');
  travelUntil(()=>lineDistance(car)<=1+car.speed**2/(2*4.752),()=>{
    const desiredHeading=Math.max(-.25,Math.min(.25,car.x*.4));
    const desiredSteering=(desiredHeading-car.heading)*540;
    return {...holdSpeed(6),right:car.steering>desiredSteering+8,left:car.steering<desiredSteering-8};
  });
  travelUntil(()=>car.light.arrow==='right',()=>({brake:true}),2400);
  assert.equal(car.speed,0);
  assert.ok(lineDistance(car)>=0 && lineDistance(car)<=2);
  assert.deepEqual(lessonPoints(car),[1,1,1,1,1,null,null,null]);
  travelUntil(()=>car.z<=turnAt,()=>holdSpeed(3));
  travelUntil(()=>car.heading<unwindAt,()=>({...holdSpeed(3),right:true}));
  travelUntil(()=>Math.abs(car.steering)<=6,()=>({...holdSpeed(3),left:true}));
  travelUntil(()=>car.stage===3,()=>holdSpeed(3));
  return car;
}

test('the full keyboard route passes every check from 60 m out with real AI traffic',()=>{
  assert.deepEqual(lessonPoints(driveKeyboardRightTurn(4.1,-.9)),Array(8).fill(1));
});

test('turning a little earlier still passes when the car straightens in the correct exit lane',()=>{
  const car=driveKeyboardRightTurn(5.2,-.78);
  assert.deepEqual(lessonPoints(car),Array(8).fill(1));
});

test('turning into the opposing exit lane still fails the right-turn check',()=>{
  const car=driveKeyboardRightTurn(5.6,-1.02);
  assert.deepEqual(lessonPoints(car),[1,1,1,1,1,1,0,1]);
  assert.match(car.junction.reasons[6],/對向車道/);
});

test('a driver who lets the rear car pass can stop behind it and wait for the turn',()=>{
  const car=start();
  run(car,22*60);
  const leader=car.traffic.find(v=>v.route===2);
  assert.equal(leader.speed,0);
  assert.ok(leader.z>car.light.line+1.8);
  car.x=0;
  car.z=leader.z+5.5;
  run(car,70);
  assert.equal(lessonPoints(car)[4],1);
  run(car,20*60);
  assert.equal(car.light.arrow,'right');
  assert.ok(leader.x>1);
  assert.equal(car.collisions,0);
});

test('a collision distinguishes untested items from actual failures',()=>{
  const car=start();
  car.crashed=true;
  car.collisions=1;
  assert.deepEqual(lessonPoints(car),[null,null,null,null,null,null,null,0]);
});

test('a stale glance is not credited as a blind spot check',()=>{
  const car=start();
  run(car,30,{lookRight:true});
  run(car,301,gas);
  car.x=-.4;
  run(car,1,gas);
  assert.equal(lessonPoints(car)[2],0);
});

test('looking both ways at once does not count as a visible right glance',()=>{
  const car=start();
  run(car,120,gas);
  run(car,30,{lookRight:true,lookLeft:true});
  car.x=-.5;
  run(car,1,gas);
  assert.equal(lessonPoints(car)[2],0);
});

test('driving straight under a right arrow loses the arrow and intended exit checks',()=>{
  const car=start();
  car.traffic=[];
  car.z=10.8;
  car.x=0;
  run(car,18*60);
  run(car,8*60,gas);
  assert.equal(car.stage,3);
  assert.deepEqual(lessonPoints(car).slice(5,7),[0,0]);
});

test('crossing from a stopped start without driving along the through lane cannot pass the start',()=>{
  const car=start();
  car.x=0;
  car.z=10.8;
  run(car,65);
  assert.equal(lessonPoints(car)[0],0);
});
