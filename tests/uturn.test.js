import test from 'node:test';
import assert from 'node:assert/strict';
import {createDrive,stepDrive,lessonFromSearch,lessonPoints,road} from '../resources/js/driving.js';
import {uturnSignals} from '../resources/js/scene.js';

const start = () => createDrive(()=>.5,'uturn');
const tick = (car,input={}) => stepDrive(car,input,1/60);
const {laneWidth,pocketFull,pocketStart,stopLine} = road.uturn;
const pocket = -laneWidth/2;
const returnLane = 1.5*laneWidth;

function waitForTraffic(car) {
  car.z=stopLine+2;
  for (let i=0;i<33.5*60;i++) tick(car);
  assert.equal(car.light.phase,'red');
  assert.equal(car.light.arrow,'right');
}

test('side traffic turns on green and its left arrow overlaps our right arrow',()=>{
  assert.equal(lessonFromSearch('?lesson=uturn'),'uturn');
  const car=start();
  const turning=car.traffic.slice(0,3);
  const opposing=car.traffic.slice(3);
  assert.equal(car.x,pocket);
  assert.ok(car.z>pocketStart);
  assert.deepEqual([car.light.phase,car.light.crossPhase],['red','red']);
  assert.equal(turning.length,3);
  assert.equal(opposing.length,3);
  car.z=stopLine+2;
  for(let i=0;i<6*60;i++) tick(car);
  assert.deepEqual([car.light.phase,car.light.crossPhase],['red','green']);
  assert.ok(turning.every(car=>Math.abs(car.x-returnLane)<.01 && car.z>11 && Math.cos(car.heading)<-.99));
  assert.ok(opposing.every(car=>car.speed===0 && car.braking));
  for(let i=0;i<3*60;i++) tick(car);
  assert.deepEqual([car.light.phase,car.light.crossPhase],['red','yellow']);
  for(let i=0;i<3*60;i++) tick(car);
  assert.deepEqual([car.light.phase,car.light.crossPhase],['red','red']);
  for(let i=0;i<6*60;i++) tick(car);
  assert.deepEqual([car.light.phase,car.light.opposingPhase,car.light.crossPhase],['red','green','red']);
  assert.ok(opposing.every(car=>car.z>10));
  assert.equal(car.light.arrow,'straight');
  for(let i=0;i<11*60;i++) tick(car);
  assert.deepEqual([car.light.phase,car.light.opposingPhase,car.light.crossPhase,car.light.arrow],
    ['red','red','red','right']);
  assert.equal(car.light.crossArrow,'left');
  assert.ok(turning.every(car=>car.speed>0));
  assert.ok(opposing.every(car=>car.z>=10 || car.z < -stopLine));
});
test('a right arrow does not waive yielding to traffic using the side left arrow',()=>{
  const car=start();
  car.z=stopLine+2;
  for(let i=0;i<29*60;i++) tick(car);
  assert.equal(car.light.arrow,'right');
  assert.equal(car.light.crossArrow,'left');
  Object.assign(car,{z:1,heading:-.22,speed:2,signal:'right'});
  tick(car,{accelerate:true});
  assert.equal(lessonPoints(car)[5],1);
  assert.equal(lessonPoints(car)[2],0);
  assert.equal(car.crashed,false);
});
test('crossing while the right arrow is dark fails during red and the straight arrow',()=>{
  const car=start();
  Object.assign(car,{z:stopLine+1.7,speed:0});
  tick(car);
  assert.equal(lessonPoints(car)[5],0);
  waitForTraffic(car);
  assert.equal(lessonPoints(car)[5],0);

  const onStraight=start();
  onStraight.z=stopLine+2;
  for(let i=0;i<18*60;i++) tick(onStraight);
  assert.equal(onStraight.light.phase,'red');
  assert.equal(onStraight.light.arrow,'straight');
  onStraight.z=stopLine+1.7;
  tick(onStraight);
  assert.equal(lessonPoints(onStraight)[5],0);
});
test('entering while left-turning traffic is approaching fails yielding before contact',()=>{
  const car=start();
  Object.assign(car,{z:1,heading:-.22,speed:2,signal:'right'});
  tick(car,{accelerate:true});
  assert.deepEqual(lessonPoints(car),[1,1,0,null,1,0,null]);
  assert.equal(car.crashed,false);
});
test('after taking the protected right arrow and yielding, a U-turn earns all points',()=>{
  const car=start();
  waitForTraffic(car);
  Object.assign(car,{z:1,heading:-.22,speed:2,signal:'right'});
  tick(car,{accelerate:true});
  assert.deepEqual(lessonPoints(car),[1,1,1,null,1,1,null]);
  Object.assign(car,{x:returnLane,z:9,heading:-Math.PI,speed:2});
  tick(car,{accelerate:true});
  assert.equal(car.stage,3);
  assert.deepEqual(lessonPoints(car),[1,1,1,1,1,1,1]);
});

test('steering through a full right arc stays on the road and completes the lesson',()=>{
  const car=start();
  waitForTraffic(car);
  Object.assign(car,{speed:2,signal:'right'});
  for(let i=0;i<480 && car.z>1.2;i++) tick(car,{accelerate:car.speed<2});
  assert.ok(car.z<=1.2 && car.z>1);
  assert.equal(lessonPoints(car)[5],1);
  const steering = -Math.atan(2.16/laneWidth)*180/Math.PI*15;
  Object.assign(car,{speed:2,steering});
  for(let i=0;i<720 && car.stage!==3;i++){
    const mouseTurn=car.heading > -Math.PI+.015 ? steering/540 : 0;
    tick(car,{mouseTurn,accelerate:car.speed<2});
  }
  assert.equal(car.stage,3);
  assert.deepEqual(lessonPoints(car),[1,1,1,1,1,1,1]);
});

test('keyboard steering and countersteering can complete the entire U-turn',()=>{
  const car=start();
  waitForTraffic(car);
  Object.assign(car,{speed:2,signal:'right'});
  for(let i=0;i<480 && car.z>1.8;i++) tick(car,{accelerate:car.speed<2});
  assert.ok(car.z<=1.8 && car.z>1.6);
  let straightening=false;
  for(let i=0;i<720 && car.stage!==3;i++){
    if(car.heading<=-2.6) straightening=true;
    tick(car,{right:!straightening,left:straightening && car.steering<-5,accelerate:car.speed<2});
  }
  assert.equal(car.stage,3);
  assert.deepEqual(lessonPoints(car),[1,1,1,1,1,1,1]);
});

test('all four rendered signal heads follow their own direction without conflicting greens',()=>{
  const {group,update}=uturnSignals();
  const lens=(side,phase)=>group.getObjectByName(`uturn-signal-${side}`)
    .getObjectByName(phase).material.color.getHex();
  const straight=group.getObjectByName('straight-arrow');
  const right=group.getObjectByName('right-arrow');
  const left=group.getObjectByName('uturn-signal-east').getObjectByName('left-arrow');
  update({phase:'red',opposingPhase:'red',crossPhase:'green',arrow:null});
  for (const side of ['south','north']) assert.equal(lens(side,'red'),0xff3022);
  for (const side of ['east','west']) assert.equal(lens(side,'green'),0x00ffad);
  assert.equal(straight.visible,false);
  assert.equal(right.visible,false);
  assert.equal(left.visible,false);
  update({phase:'red',opposingPhase:'green',crossPhase:'red',arrow:'straight'});
  assert.equal(lens('south','red'),0xff3022);
  assert.equal(lens('south','green'),0x111b1d);
  assert.equal(lens('north','green'),0x00ffad);
  for (const side of ['east','west']) assert.equal(lens(side,'red'),0xff3022);
  assert.equal(straight.visible,true);
  assert.equal(right.visible,false);
  update({phase:'red',opposingPhase:'red',crossPhase:'red',arrow:'right',crossArrow:'left'});
  assert.equal(straight.visible,false);
  assert.equal(right.visible,true);
  assert.equal(left.visible,true);
  for (const side of ['south','north','east','west']) assert.equal(lens(side,'red'),0xff3022);
});

test('steering into the pocket upstream does not start the U-turn, and turning from a through lane loses the pocket point',()=>{
  const car=start();
  Object.assign(car,{x:-1.5*laneWidth,z:pocketFull-2,heading:-.22,speed:2,signal:'right'});
  tick(car);
  assert.equal(car.stage,0);
  assert.equal(lessonPoints(car)[4],null);

  car.z=1;
  tick(car);
  assert.equal(car.stage,2);
  assert.equal(lessonPoints(car)[4],0);
});

test('the widened approach supports the outer through lane and narrows through the taper',()=>{
  const car=start();
  Object.assign(car,{x:-2.5*laneWidth,z:pocketFull-5,heading:Math.PI,speed:3});
  for(let i=0;i<60;i++) tick(car,{accelerate:true});
  assert.equal(car.curbImpact,null);
  assert.ok(car.z>pocketFull-5);
  for(let i=0;i<240 && !car.curbImpact;i++) tick(car,{accelerate:true});
  assert.ok(car.curbImpact);
  assert.ok(car.z>=pocketFull && car.z<pocketStart);
});

test('the U-turn passes in either return lane after the rear clears the zebra crossing',()=>{
  const farEdge=stopLine-1.3;
  for (const x of [laneWidth/2,returnLane]) {
    const car=start();
    Object.assign(car,{traffic:[],stage:2,x,z:farEdge+1.5,heading:-Math.PI,speed:2});
    tick(car);
    assert.equal(car.stage,2);
    assert.equal(lessonPoints(car)[3],null);

    Object.assign(car,{z:farEdge+2,speed:0});
    tick(car);
    assert.equal(car.stage,3);
    assert.equal(lessonPoints(car)[3],1);
    assert.equal(lessonPoints(car).at(-1),1);
  }
});

test('the U-turn finishes across the return lane divider and fails on the wrong side',()=>{
  const car=start();
  Object.assign(car,{traffic:[],stage:2,x:laneWidth,z:9,heading:-Math.PI,speed:2});
  tick(car);
  assert.equal(car.stage,3);
  assert.equal(lessonPoints(car)[3],1);

  const wrong=start();
  Object.assign(wrong,{traffic:[],stage:2,x:pocket,z:9,heading:-Math.PI,speed:2});
  tick(wrong);
  assert.equal(wrong.stage,3);
  assert.equal(lessonPoints(wrong)[3],0);
});
