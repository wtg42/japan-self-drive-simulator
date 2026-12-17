import test from 'node:test';
import assert from 'node:assert/strict';
import {createDrive, lessonPoints, lessonScore, stepDrive, road} from '../resources/js/driving.js';

const start = () => createDrive(Math.random, 'signal');
function run(car,seconds,input={},hz=60) {
  for(let i=0;i<Math.round(seconds*hz);i++) stepDrive(car,input,1/hz);
}
function atLine() {
  const car=start();
  car.z = car.light.line + 1.8 + 1;
  return car;
}

test('signal lesson is isolated from the parking exercise and restarts on red',()=>{
  const car=start();
  assert.equal(car.light.phase,'red');
  assert.equal(car.x,-road.laneWidth/2);
  assert.equal(car.heading,0);
  assert.equal(car.traffic.length,0);
  run(car,30);
  assert.equal(lessonScore(car),0);
  assert.equal(car.light.phase,'red');
  assert.equal(createDrive().light,undefined);
});

test('a full red stop earns one point, then a green crossing and straight drive earn the rest',()=>{
  for(const hz of [30,60,144]){
    const car=start();
    const gas={accelerate:true};
    while(car.z-car.light.line>4 && car.stage===0 && car.speed>=0) {
      const before=car.z;
      stepDrive(car,gas,1/hz);
      assert.ok(car.z<before);
    }
    run(car,1.6,{handbrake:true},hz);
    assert.deepEqual(lessonPoints(car),[1,null,null,null]);
    assert.equal(car.light.phase,'red');
    run(car,4,{},hz);
    assert.equal(car.light.phase,'green');
    run(car,2,gas,hz);
    assert.deepEqual(lessonPoints(car),[1,1,null,null]);
    run(car,6,gas,hz);
    assert.equal(car.stage,3);
    assert.equal(lessonScore(car),4);
  }
});

test('red light violation loses stop and crossing points but still allows completion',()=>{
  const car=start();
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
  run(car,5.1);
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
  run(car,17.1);
  run(car,2,{accelerate:true});
  assert.equal(car.stage,2);
  assert.ok(car.failed.has(1));
  run(car,2,{brake:true});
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
  run(car,152/60,{accelerate:true});
  run(car,122/60,{accelerate:true,right:true});
  run(car,200/60,{accelerate:true,left:true});
  assert.equal(car.stage,3);
  assert.ok(car.x>=8 && car.z<car.light.branch);
  assert.deepEqual(lessonPoints(car).slice(4),[1,1,1,1]);
});

test('the red main light and only the selected lower arrow illuminate together',async()=>{
  const {signalCrossing} = await import('../resources/js/scene.js');
  const {group,update}=signalCrossing();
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
