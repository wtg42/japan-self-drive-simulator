import test from 'node:test';
import assert from 'node:assert/strict';
import {createDrive, lessonPoints, lessonScore, stepDrive, road, lineDistance} from '../resources/js/driving.js';
import {constants} from '../resources/js/drive-engine.js';

const start = () => createDrive(() => .5, 'signal');
const suddenAmber = 8.95;
const exerciseSpeed = 40 / 3.6;
function paceAtLimit(car, hz) {
  stepDrive(car, {accelerate: car.speed < exerciseSpeed}, 1 / hz);
}
function run(car,seconds,input={},hz=60) {
  for(let i=0;i<Math.round(seconds*hz);i++) {
    if (!car.light.route && input.accelerate) paceAtLimit(car, hz);
    else stepDrive(car,input,1/hz);
  }
}
function atLine() {
  const car=start();
  car.z = car.light.line + 1.8 + 1;
  car.traffic=[]; // Isolate the signal checks from following distance.
  car.light.elapsed=suddenAmber+3.2;
  car.light.phase='red';
  return car;
}

test('signal lesson is isolated from the parking exercise and restarts with a lead and following car on green',()=>{
  const car=start();
  assert.equal(car.light.phase,'green');
  assert.equal(car.x,-road.laneWidth/2);
  assert.equal(car.heading,0);
  assert.equal(car.traffic.length,2);
  assert.ok(car.traffic[0].z<car.z && car.traffic[1].z>car.z);
  assert.ok(car.traffic.every(v=>v.x===car.x));
  run(car,30);
  assert.equal(lessonScore(car),0);
  assert.equal(car.light.phase,'green');
  assert.equal(createDrive().light,undefined);
});

function reachYellow(car,hz=60) {
  assert.equal(lineDistance(car),90);
  while(car.light.phase==='green' && car.light.elapsed<12 && !car.crashed) {
    const before=car.z;
    if (car.light.elapsed + 1/hz + 1e-9 >= suddenAmber) stepDrive(car,{accelerate:true},1/hz);
    else paceAtLimit(car, hz);
    assert.ok(car.z<before);
  }
  assert.equal(car.light.phase,'yellow');
  assert.ok(Math.abs(car.speed*3.6-40)<.6);
  assert.ok(lineDistance(car)>10.8 && lineDistance(car)<11.6);
  assert.ok(car.traffic[0].z-1.8>car.light.line);
  assert.equal(car.light.committed,true);
}

function brakeNearLine(car, hz) {
  for (let i=0; i<12*hz && lineDistance(car)>14.4 && !car.crashed; i++) {
    paceAtLimit(car, hz);
  }
  assert.ok(lineDistance(car)>0 && lineDistance(car)<=14.4);
  assert.equal(car.light.phase,'green');
  run(car, 5, {brake: true}, hz);
}

test('braking before yellow stops safely and a green restart earns every point',()=>{
  for(const hz of [30,60,144]){
    const car=start();
    const gas={accelerate:true};
    brakeNearLine(car,hz);
    assert.equal(car.speed,0);
    assert.equal(car.traffic[1].speed,0);
    assert.ok(car.traffic[1].z-car.z>3.6);
    assert.equal(car.crashed,false);
    assert.ok(car.z>=car.light.line+1.8 && car.z<=car.light.line+3.8);
    assert.deepEqual(lessonPoints(car),[1,null,null,null]);
    assert.equal(car.light.phase,'red');
    run(car,6,{brake:true},hz);
    assert.equal(car.light.phase,'green');
    run(car,2.3,gas,hz);
    assert.deepEqual(lessonPoints(car),[1,1,null,null]);
    run(car,6,gas,hz);
    assert.equal(car.stage,3);
    assert.equal(lessonScore(car),4);
  }
});

test('red light violation loses stop and crossing points but still allows completion',()=>{
  const car=atLine();
  run(car,14,{accelerate:true});
  assert.equal(car.stage,3);
  assert.deepEqual(lessonPoints(car),[0,0,1,1]);
  assert.equal(lessonScore(start()),0);
});

test('moving before a full stop resets the timer and crossing early loses only the crossing point after stopping',()=>{
  const car=atLine();
  run(car,.7);
  run(car,.2,{accelerate:true});
  run(car,.6,{handbrake:true});
  assert.equal(car.stage,0);
  run(car,.6);
  assert.equal(car.stage,1);
  run(car,2,{accelerate:true});
  assert.deepEqual(lessonPoints(car),[1,0,null,null]);
});

test('a missed green cycles through yellow and red, and a driver can wait for the next green',()=>{
  const car=atLine();
  run(car,6);
  assert.equal(car.light.phase,'green');
  run(car,12);
  assert.equal(car.light.phase,'yellow');
  run(car,3);
  assert.equal(car.light.phase,'red');
  run(car,6);
  assert.equal(car.light.phase,'green');
  run(car,8,{accelerate:true});
  assert.equal(lessonScore(car),4);
});

test('yellow entry is not a green entry, reversing cannot re-score and lane departure costs one point',()=>{
  const car=atLine();
  run(car,18);
  run(car,2,{accelerate:true});
  assert.equal(car.stage,2);
  assert.ok(car.failed.has(1));
  run(car,1,{brake:true});
  run(car,1,{reverse:true});
  assert.equal(car.stage,2);
  car.x=0;
  run(car,.1);
  car.x=-road.laneWidth/2;
  run(car,10,{accelerate:true});
  assert.deepEqual(lessonPoints(car),[1,0,0,1]);
});

test('curb impact costs the safety point once without ending the signal lesson',()=>{
  const car = Object.assign(start(), {x:-road.laneWidth+.781, heading:Math.PI/2, speed:3});
  run(car,1,{accelerate:true});
  assert.equal(car.collisions,1);
  assert.equal(lessonPoints(car)[3],0);
  assert.equal(car.crashed,false);
});

test('signal lights face the driver at the approach and stop on wide and narrow screens',async()=>{
  const {signalCrossing,positionCockpit} = await import('../resources/js/scene.js');
  const {Group,PerspectiveCamera,Vector3} = await import('three');
  const {group,update} = signalCrossing();
  assert.equal(group.visible,false);
  const lamps = group.children.filter(part=>part.geometry?.type==='CircleGeometry');
  assert.equal(lamps.length,3);
  group.updateMatrixWorld();
  for(const car of [start(),atLine()]){
    assert.equal(group.position.z,car.light.line);
    for(const [index,phase] of ['green','yellow','red'].entries()){
      update({phase});
      assert.equal(group.visible,true);
      assert.deepEqual(lamps.map(lamp=>lamp.material.color.getHex()!==0x111b1d),lamps.map((_,i)=>i===index));
      for(const [width,height] of [[850,490],[340,240]]){
        const camera = new PerspectiveCamera(60,width/height,.08,410);
        positionCockpit(new Group(),camera,new Vector3(.327,1.28,-.23),car);
        camera.updateMatrixWorld();
        const pos=lamps[index].getWorldPosition(new Vector3()).project(camera);
        assert.ok(Math.abs(pos.x)<.6 && Math.abs(pos.y)<.65 && Math.abs(pos.z)<1);
      }
    }
  }
  update(null);
  assert.equal(group.visible,false);
});

function arrowStop(route) {
  const car=createDrive(Math.random,route);
  // Isolate signal timing from the approach and the queue.
  if(route==='right') {
    car.traffic=[];
    car.x=0;
  }
  car.z=car.light.line+2.8;
  run(car,5.2);
  return car;
}

test('red plus straight arrow authorizes only the straight route at the stop line',()=>{
  for(const route of ['straight','right']){
    const car=arrowStop(route);
    assert.equal(car.light.phase,'red');
    assert.equal(car.light.arrow,'straight');
    run(car,2,{accelerate:true});
    assert.equal(car.stage,2);
    assert.equal(lessonPoints(car)[route==='right'?5:1],route==='straight'?1:0);
    run(car,14,{handbrake:true});
    assert.equal(lessonPoints(car)[route==='right'?5:1],route==='straight'?1:0);
  }
});

test('the straight-arrow lesson starts in the through lane and finishes past the wide crossing',()=>{
  const car = createDrive(() => .5, 'straight');
  const right = createDrive(() => .5, 'right');
  assert.equal(car.x,-3);
  assert.equal(car.heading,0);
  assert.equal(car.light.line,right.light.line);
  assert.equal(car.light.line,8);
  assert.ok(Math.abs(lineDistance(car)-22)<1e-9);
  for (let i=0; i<600 && car.stage===0 && !car.crashed; i++) {
    const brakingDistance = car.speed ** 2 / (2 * 4.752);
    const brake = lineDistance(car) <= 1 + brakingDistance;
    stepDrive(car, {brake, accelerate:!brake && car.speed<5}, 1/60);
  }
  assert.equal(car.stage,1);
  for (let i=0; i<600 && car.light.arrow!=='straight'; i++) stepDrive(car, {}, 1/60);
  assert.equal(car.light.arrow,'straight');
  run(car,8,{accelerate:true});
  assert.equal(car.stage,3);
  assert.deepEqual(lessonPoints(car),[1,1,1,1]);
  const [halfLength] = constants;
  assert.ok(car.z+halfLength<=-6.7);
});

test('the adjacent turn lane is drivable but does not earn the straight lane point',()=>{
  const car=arrowStop('straight');
  car.x=0;
  assert.equal(car.light.arrow,'straight');
  run(car,8,{accelerate:true});
  assert.equal(car.stage,3);
  assert.equal(car.crashed,false);
  assert.equal(car.collisions,0);
  assert.deepEqual(lessonPoints(car),[1,1,0,1]);
});

test('taking either side street under a straight arrow loses the signal and route points',()=>{
  for(const side of [-1,1]){
    const car=arrowStop('straight');
    run(car,2,{accelerate:true});
    assert.equal(car.stage,2);
    Object.assign(car,{x:side*4.6,z:0,heading:-side*Math.PI/2,speed:2});
    stepDrive(car,{accelerate:true},1/60);
    assert.equal(car.crashed,false);
    assert.equal(car.stage,3);
    assert.deepEqual(lessonPoints(car),[1,0,0,1]);
  }
});

test('waiting for the right arrow permits a right turn but not a straight crossing',()=>{
  for(const route of ['straight','right']){
    const car=arrowStop(route);
    run(car,12);
    assert.equal(car.light.phase,'red');
    assert.equal(car.light.arrow,'right');
    run(car,2,{accelerate:true});
    assert.equal(lessonPoints(car)[route==='right'?5:1],route==='right'?1:0);
  }
});

test('stopping on straight green arrow and turning right after an early crossing cannot earn back the point',()=>{
  const car=arrowStop('right');
  run(car,2,{accelerate:true});
  run(car,12,{handbrake:true});
  assert.equal(car.light.arrow,'right');
  assert.equal(lessonPoints(car)[5],0);
});

test('taking the wrong exit ends the exercise without the route point',()=>{
  const car=arrowStop('right');
  run(car,12);
  run(car,9,{accelerate:true});
  assert.equal(car.stage,3);
  assert.equal(lessonPoints(car)[6],0);
});

test('a right turn across the oncoming lane can physically finish on the left of the side street',()=>{
  const car=arrowStop('right');
  run(car,12);
  const turningSpeed = 2.5;
  for (let i=0; i<600 && car.z>car.light.branch+3.5; i++) {
    stepDrive(car, {accelerate:car.speed<turningSpeed}, 1/60);
  }
  let straightening = false;
  for (let i=0; i<900 && car.stage!==3 && !car.crashed; i++) {
    if (car.heading<=-1) straightening = true;
    stepDrive(car, {
      accelerate:car.speed<turningSpeed,
      right:!straightening,
      left:straightening && car.steering<-6,
    }, 1/60);
  }
  assert.equal(car.stage,3);
  assert.ok(car.x>=8 && car.z<car.light.branch);
  assert.deepEqual(lessonPoints(car).slice(4),[1,1,1,1]);
});

test('the red main light and only the selected lower arrow illuminate together',async()=>{
  const {signalCrossing} = await import('../resources/js/scene.js');
  const {group,update}=signalCrossing(null,true);
  const car=arrowStop('straight');
  for (const arrow of ['straight','right',null]){
    update({...car.light,arrow});
    assert.equal(group.position.z,car.light.line);
    assert.equal(group.getObjectByName('red').material.color.getHex(),0xff3022);
    for(const name of ['straight','right']){
      const lamp=group.getObjectByName(name);
      assert.equal(lamp.visible,name===arrow);
      assert.ok(lamp.position.y<group.getObjectByName('red').position.y);
    }
  }
  update(atLine().light);
  assert.equal(group.getObjectByName('arrow-board').visible,false);
});

test('a close approach on yellow can proceed, but stopping beyond the line fails even after backing up',()=>{
  for(const stop of [false,true]) {
    const car=start();
    if(stop) car.traffic.pop(); // Test the stop-line score independently of a rear impact.
    reachYellow(car);
    run(car,.4,{accelerate:true});
    assert.equal(car.light.phase,'yellow');
    assert.ok(car.z>car.light.line+1.8);
    if(stop) {
      run(car,4,{brake:true});
      assert.equal(car.speed,0);
      assert.ok(car.z<car.light.line+1.8);
      assert.equal(lessonPoints(car)[1],0);
      run(car,.3,{reverse:true});
      assert.equal(lessonPoints(car)[1],0);
    } else {
      run(car,10,{accelerate:true});
      assert.equal(car.stage,3);
      assert.deepEqual(lessonPoints(car),[1,1,1,1]);
    }
  }
});

test('a sudden handbrake at yellow can cause an actual rear impact',()=>{
  const car=start();
  reachYellow(car);
  stepDrive(car,{toggleHandbrake:true},1/60);
  run(car,3);
  assert.equal(car.crashed,true);
  assert.equal(car.collisions,1);
  assert.ok(car.contacts.has(car.traffic[1]));
  assert.equal(lessonPoints(car)[3],0);
});

test('the follower leaves enough room for a normal brake after the crossing',()=>{
  for (const hz of [30,60,144]) {
    const car=start();
    reachYellow(car,hz);
    // Coasting leaves enough room to stop before the 18 m finish.
    run(car,2.25,{},hz);
    assert.ok(car.z+1.8<car.light.line-4.325);
    run(car,5,{brake:true},hz);
    assert.equal(car.crashed,false);
    assert.equal(car.speed,0);
    assert.equal(car.traffic[1].speed,0);
    assert.ok(car.traffic[1].z>car.z+3.6);
  }
});

test('the lead vehicle cannot loop back through a red light when the learner waits',()=>{
  const car=start();
  brakeNearLine(car,60);
  run(car,45,{brake:true});
  assert.ok(car.traffic[0].z<car.light.line);
  assert.equal(car.crashed,false);
});

test('stopping before the line cancels the yellow exception even if the driver restarts immediately',()=>{
  const car=atLine();
  car.light.elapsed=suddenAmber-1/60;
  car.light.phase='green';
  car.speed=2.4;
  car.z=car.light.line+1.8+1.15;
  run(car,.9,{brake:true});
  assert.equal(car.speed,0);
  assert.ok(car.z>car.light.line+1.8);
  run(car,1.2,{accelerate:true});
  assert.equal(car.light.phase,'yellow');
  assert.equal(lessonPoints(car)[1],0);
});

test('the lead car crosses first, then the student clears the zebra at 40 on yellow',()=>{
  for(const hz of [30,60,144]){
    const car=start();
    reachYellow(car,hz);
    run(car,.6,{accelerate:true},hz);
    assert.ok(car.traffic[0].z-1.8<car.light.line);
    assert.ok(lineDistance(car)>0);
    run(car,2.2,{accelerate:true},hz);
    assert.equal(car.light.phase,'yellow');
    assert.ok(car.z+1.8<car.light.line-4.325);
    assert.ok(Math.abs(car.speed*3.6-40)<.6);
    assert.equal(car.crashed,false);
    run(car,2,{accelerate:true},hz);
    assert.deepEqual(lessonPoints(car),[1,1,1,1]);
  }
});

test('a large gap prevents a scripted collision and normal following resumes on red',()=>{
  const car=start();
  reachYellow(car);
  const rear=car.traffic[1];
  rear.z+=22;
  run(car,3.2,{brake:true});
  assert.equal(car.light.phase,'red');
  assert.equal(car.light.followerExpectsPass,false);
  assert.equal(car.crashed,false);
});

test('at 40, braking at yellow or just after it crosses the line before the follower hits',()=>{
  for(const hz of [20,30,60,144]) for(const delay of [0,.15]){
    const car=start();
    reachYellow(car,hz);
    const rear=car.traffic[1];
    const gap=rear.z-car.z-3.6;
    assert.ok(gap>0 && gap<car.speed*.8);
    run(car,delay,{accelerate:true},hz);
    assert.ok(lineDistance(car)>0);
    let crossed=false;
    for(let i=0;i<5*hz && !car.crashed;i++) {
      stepDrive(car,{brake:true},1/hz);
      if(lineDistance(car)<0 && !car.crashed) crossed=true;
    }
    assert.ok(crossed);
    assert.equal(car.crashed,true);
    assert.equal(car.rearImpact,true);
    assert.equal(car.collisions,1);
    assert.ok(car.contacts.has(rear));
    assert.ok(Math.abs(rear.z-car.z-3.6)<.001);
    assert.equal(lessonPoints(car)[3],0);
  }
});

test('signal draws once per attempt, splitting early and sudden amber equally',()=>{
  for (const draw of [0,.49999,.5,.99999]) {
    let draws=0;
    const car=createDrive(()=>{draws++; return draw;},'signal');
    run(car,8.5,{accelerate:true});
    assert.equal(car.light.phase,draw<.5?'yellow':'green');
    assert.equal(draws,1);
  }
});

function earlyYellow(hz) {
  const car=createDrive(()=>.25,'signal');
  while (car.light.phase==='green' && car.light.elapsed<10 && !car.crashed) {
    paceAtLimit(car, hz);
  }
  assert.equal(car.light.phase,'yellow');
  assert.ok(lineDistance(car)>36 && lineDistance(car)<38);
  assert.ok(Math.abs(car.speed*3.6-40)<.6);
  assert.equal(car.light.committed,false);
  assert.equal(car.light.followerExpectsPass,false);
  return car;
}

test('early amber leader accelerates through yellow but following at 40 crosses on red',()=>{
  for(const hz of [20,30,60,144]){
    const car=earlyYellow(hz);
    const lead=car.traffic[0], speed=lead.speed;
    assert.ok(lead.z-1.8>car.light.line);
    run(car,2.8,{accelerate:true},hz);
    assert.ok(lead.speed>speed);
    assert.ok(lead.z-1.8<car.light.line);
    assert.equal(car.light.phase,'yellow');
    run(car,.3,{accelerate:true},hz);
    assert.equal(car.light.phase,'red');
    assert.ok(lineDistance(car)>0);
    run(car,.5,{accelerate:true},hz);
    assert.ok(lineDistance(car)<0);
    assert.equal(car.light.phase,'red');
    assert.deepEqual(lessonPoints(car).slice(0,2),[0,0]);
    assert.equal(car.crashed,false);
  }
});

test('early amber braking stops both cars safely, then requires a second stop within two metres',()=>{
  for(const hz of [20,30,60,144]){
    const car=earlyYellow(hz);
    const rear=car.traffic[1];
    run(car,4,{brake:true},hz);
    assert.equal(car.speed,0);
    assert.equal(rear.speed,0);
    assert.ok(rear.z>car.z+3.6);
    assert.ok(lineDistance(car)>20);
    assert.equal(lessonPoints(car)[0],null);
    for(let i=0;i<8*hz && lineDistance(car)>1+car.speed*car.speed/(2*4.752);i++){
      paceAtLimit(car, hz);
    }
    run(car,3,{brake:true},hz);
    assert.ok(lineDistance(car)>=0 && lineDistance(car)<=2,lineDistance(car));
    assert.equal(car.speed,0);
    assert.equal(lessonPoints(car)[0],1);
    assert.equal(car.light.phase,'green');
    run(car,7,{accelerate:true},hz);
    assert.equal(car.crashed,false);
    assert.equal(lessonScore(car),4);
  }
});

test('waiting far back for green cannot substitute for stopping at the line in early amber',()=>{
  const car=earlyYellow(60);
  run(car,10,{brake:true});
  assert.equal(car.light.phase,'green');
  run(car,7,{accelerate:true});
  assert.ok(lineDistance(car)<0);
  assert.deepEqual(lessonPoints(car).slice(0,2),[0,1]);
});
