import test from 'node:test';
import assert from 'node:assert/strict';
import {createDrive, lessonFromSearch, lessonPoints, lineDistance, stepDrive} from '../resources/js/driving.js';
import {signalCrossing, warmupViews} from '../resources/js/scene.js';

const start = () => createDrive(()=>.5,'green-right');
const gas = {accelerate:true};

test('the green-turn warmup draws both the waiting pedestrians and released cross traffic',()=>{
  const initial=start();
  const views=warmupViews(initial,'green-right');
  assert.ok(views.some(([state,glances])=>
    state.pedestrians.every(p=>p.visible) && glances.some(glance=>glance<0 && glance>-1)));
  assert.ok(views.some(([state])=>state.light.pedestrianPhase==='red' &&
    state.light.crossPhase==='green' && state.crossTraffic.some(v=>v.speed>0)));
  assert.equal(lineDistance(initial),60);
  assert.equal(initial.light.elapsed,0);
  assert.equal(initial.pedestrians.filter(p=>p.visible).length,1);
});

function run(car,frames,input={}) {
  for (let i=0;i<frames;i++) stepDrive(car,input,1/60);
}

function pace(car,speed,input={}) {
  run(car,1,{...input,accelerate:car.speed<speed});
}

function steer(car,frames,direction,low,speed) {
  pace(car,speed,{[direction]:true,toggleSteeringSpeed:car.lowSteeringSpeed!==low});
  for(let i=1;i<frames;i++) pace(car,speed,{[direction]:true});
}

function approach() {
  const car=start();
  const mergeSpeed=5;
  for(let i=0;i<300 && lineDistance(car)>51;i++) pace(car,mergeSpeed);
  pace(car,mergeSpeed,{ControlRight:true});
  for(let i=0;i<49;i++) pace(car,mergeSpeed,{lookRight:true});
  steer(car,66,'right',true,mergeSpeed);
  steer(car,73,'left',false,mergeSpeed);
  steer(car,40,'right',false,mergeSpeed);
  for(let i=0;i<1000 && lineDistance(car)>3.14;i++) pace(car,7.35);
  run(car,105,{handbrake:true});
  assert.ok(lineDistance(car)>=0 && lineDistance(car)<=2);
  assert.deepEqual(lessonPoints(car),[1,1,1,1,null,null,null,null,null]);
  return car;
}

test('direct selection starts 60 m back in a through lane on circular green without an arrow',()=>{
  assert.equal(lessonFromSearch('?lesson=green-right'),'green-right');
  const car=start();
  assert.equal(lineDistance(car),60);
  assert.equal(car.x,-3);
  assert.equal(car.light.phase,'green');
  const signal=signalCrossing(null,true,true);
  signal.update(car.light);
  assert.equal(signal.group.getObjectByName('arrow-board').visible,false);
  assert.deepEqual(car.traffic.map(v=>v.x),[3,6]);
  run(car,1800);
  assert.equal(car.light.elapsed,0);
  assert.deepEqual(lessonPoints(car),Array(9).fill(null));
});

test('a late unsignalled merge cannot earn a safe lane change by turning inside the intersection',()=>{
  const car=start();
  car.z=12;
  run(car,1);
  assert.deepEqual(lessonPoints(car).slice(1,5),[0,0,0,0]);
});

test('entering to wait is allowed, obstructing approaching traffic fails even before impact',()=>{
  const car=approach();
  car.z=3;
  run(car,1,{ControlRight:car.signal!=='right'});
  assert.deepEqual(lessonPoints(car).slice(4),[1,null,null,null,null]);
  car.x=1; car.z=0; car.heading=-Math.PI/2;
  run(car,1);
  assert.equal(car.crashed,false);
  assert.equal(lessonPoints(car)[5],0);
  run(car,900);
  assert.equal(lessonPoints(car)[5],0);
});

test('the front bumper must yield to both waiting and crossing pedestrians',()=>{
  for(const frames of [0,600]) {
    const car=approach();
    car.traffic=[];
    run(car,frames);
    car.signal=null;
    car.x=7; car.z=-1.5; car.heading=-Math.PI/2;
    run(car,1);
    assert.deepEqual(lessonPoints(car).slice(4),[0,1,null,null,null]);
    car.x=7.5;
    run(car,1);
    assert.equal(lessonPoints(car)[6],0);
    assert.equal(car.crashed,false);
  }
});

test('pedestrian contact ends the attempt and freezes the result',()=>{
  const car=approach();
  run(car,570);
  car.x=10.43; car.z=car.pedestrian.z; car.heading=-Math.PI/2;
  run(car,1);
  assert.ok(car.crashed);
  assert.equal(car.collisions,1);
  assert.equal(lessonPoints(car).at(-1),0);
  run(car,30);
  assert.equal(car.collisions,1);
});

test('going straight cannot earn right turn or untested yield items',()=>{
  const car=start();
  car.z=-8;
  run(car,1);
  assert.equal(car.stage,3);
  assert.deepEqual(lessonPoints(car).slice(4),[0,null,null,0,1]);
});

test('a second approaching car in the outer lane prevents using the short gap after the first',()=>{
  const car=approach();
  run(car,240);
  assert.ok(car.traffic[0].z>7.8 && car.traffic[1].z<0);
  car.z=0; car.x=1; car.heading=-Math.PI/2;
  run(car,1);
  assert.equal(lessonPoints(car)[5],0);
  assert.equal(car.crashed,false);
});

test('both outbound lanes are drivable and valid, neither opposing lane passes',()=>{
  for (const z of [-1.5,-4.5,1.5,4.5]) {
    const car=approach();
    run(car,1300);
    car.x=7; car.z=z; car.heading=-Math.PI/2;
    run(car,240,gas);
    assert.equal(car.stage,3);
    assert.equal(lessonPoints(car)[7],Number(z<0));
    assert.equal(car.collisions,0);
  }
});

test('a driver can clear the traffic check but still fail to yield at the crosswalk',()=>{
  const car=approach();
  while(car.traffic[1].z<7.8 && car.light.elapsed<20) run(car,1);
  assert.ok(Math.abs(car.pedestrian.z)<6);
  turn(car,-4.5);
  assert.ok(Math.abs(car.pedestrian.z)<5);
  assert.equal(car.stage,3);
  assert.deepEqual(lessonPoints(car).slice(5),[1,0,1,1]);
});

function turn(car,outboundLane) {
  const turnSpeed=5;
  // Shift the turn point for the chosen lane while keeping the same steering inputs.
  const turnStart=outboundLane+9.25;
  pace(car,turnSpeed,{ControlRight:car.signal!=='right'});
  for(let i=0;i<650 && car.z>turnStart;i++) pace(car,turnSpeed);
  steer(car,129,'right',true,turnSpeed);
  steer(car,230,'left',false,turnSpeed);
}

test('a complete keyboard turn after yielding passes all checks in either lane without an arrow',()=>{
  for(const z of [-1.5,-4.5]) {
    const car=approach();
    run(car,1200);
    turn(car,z);
    assert.equal(car.stage,3);
    assert.ok(Math.abs(car.z-z)<.72);
    assert.deepEqual(lessonPoints(car),Array(9).fill(1));
  }
});

test('launching straight after the last car can lead to an actual pedestrian collision',()=>{
  const car=approach();
  while(car.traffic[1].z<7.8 && car.light.elapsed<20) run(car,1);
  turn(car,-1.5);
  assert.ok(car.junction.pedestrianHit);
  assert.equal(lessonPoints(car)[5],1);
  assert.equal(lessonPoints(car)[6],0);
});

test('five vehicles and four walkers repeat without accumulating objects or overlapping lanes',()=>{
  const car=approach();
  let peak=0, crossings=0, entries=0;
  for(let i=0;i<64*60*5;i++){
    const before=car.traffic.map(v=>v.z);
    const walking=car.pedestrians.map(p=>Math.abs(p.z)<6);
    run(car,1);
    assert.ok(car.traffic.length<=5);
    assert.equal(car.pedestrians.length,4);
    for(const a of car.traffic) for(const b of car.traffic) {
      if(a!==b && a.x===b.x) assert.ok(Math.abs(a.z-b.z)>3.6);
    }
    if(car.light.elapsed%64>=24) {
      assert.equal(car.traffic.filter(v=>v.speed===0 && v.z<=-12.8 && v.z>-14).length,1);
    }
    crossings+=car.traffic.filter((v,k)=>before[k]<0 && v.z>=0).length;
    const walkers=car.pedestrians.filter(p=>Math.abs(p.z)<6);
    entries+=car.pedestrians.filter((p,k)=>!walking[k] && Math.abs(p.z)<6).length;
    peak=Math.max(peak,walkers.length);
    for(const a of walkers) for(const b of walkers) {
      if(a!==b) assert.ok(Math.hypot(a.x-b.x,a.z-b.z)>.53);
    }
  }
  assert.equal(crossings,20);
  assert.equal(entries,20);
  assert.equal(peak,4);
  assert.equal(car.crashed,false);
});

test('short empty space between cars is unsafe even when the crosswalk has cleared',()=>{
  const car=approach();
  while(car.light.elapsed<22.7) run(car,1);
  assert.ok(car.traffic.every(v=>Math.abs(v.z)>7.8));
  assert.ok(car.pedestrians.every(p=>!p.yieldRequired));
  // An approaching driver who fails to stop still makes this gap unsafe.
  car.traffic[4].z=-18;
  car.traffic[4].speed=5.8;
  car.x=1; car.z=0; car.heading=-Math.PI/2;
  run(car,1);
  assert.equal(lessonPoints(car)[5],0);
});

test('a later walker still requires yielding and can collide after the first has left',()=>{
  const car=approach();
  while(car.light.elapsed<20.1) run(car,1);
  assert.equal(car.pedestrian.yieldRequired,false);
  const last=car.pedestrians.find(p=>p.yieldRequired);
  assert.ok(last);
  car.x=last.x; car.z=last.z; car.heading=-Math.PI/2;
  run(car,1);
  assert.equal(lessonPoints(car)[6],0);
  assert.ok(car.junction.pedestrianHit);
});

test('only one continuous opening per cycle earns every check for each keyboard route',()=>{
  for(const z of [-1.5,-4.5]) {
    const car=approach();
    let openings=0, passing=false;
    for(let i=0;i<256;i++) {
      const attempt=structuredClone(car);
      turn(attempt,z);
      const passed=attempt.stage===3 && lessonPoints(attempt).every(x=>x===1);
      if(passed && !passing) openings++;
      passing=passed;
      run(car,30);
    }
    assert.equal(openings,2);
  }
});

test('visible pedestrians approach the curb without jumping across the road at the loop seam',()=>{
  const car=approach();
  for(let i=0;i<64*60;i++) {
    const previous=car.pedestrians.map(p=>({...p}));
    run(car,1);
    for(const [k,p] of car.pedestrians.entries()) {
      if(!p.visible) continue;
      if(previous[k].visible) assert.ok(Math.hypot(previous[k].x-p.x,previous[k].z-p.z)<.03);
      for(const other of car.pedestrians.slice(k+1)) {
        if(other.visible) assert.ok(Math.hypot(p.x-other.x,p.z-other.z)>.5,car.light.elapsed.toFixed(2));
      }
    }
  }
});

function waitForRed(car) {
  for(let i=0;i<45*60 && car.light.phase!=='red';i++) run(car,1);
  assert.equal(car.light.phase,'red');
  assert.equal(car.light.pedestrianPhase,'red');
}

test('missing the green window shows yellow then all red and never starts a crossing on red',()=>{
  const car=approach();
  const phases=new Set();
  const walkers=new Set();
  for(let i=0;i<45*60;i++) {
    phases.add(car.light.phase);
    walkers.add(car.light.pedestrianPhase);
    if(car.light.phase==='red') break;
    run(car,1);
  }
  assert.deepEqual([...phases],['green','yellow','red']);
  assert.deepEqual([...walkers],['green','flashing','red']);
  const crossing=signalCrossing(null,true,true);
  crossing.update(car.light);
  assert.equal(crossing.group.getObjectByName('pedestrian-red').visible,true);
  assert.equal(crossing.group.getObjectByName('pedestrian-green').visible,false);
  for(let i=0;i<2200 && car.light.phase==='red';i++){
    assert.ok(car.pedestrians.every(p=>Math.abs(p.z)>6));
    assert.ok(car.traffic.every(v=>Math.abs(v.z)>7.8));
    run(car,1);
  }
  assert.equal(car.light.phase,'green');
  assert.equal(car.light.pedestrianPhase,'green');
  assert.equal(car.stage,0);
  assert.equal(car.failed.size,0);
});

test('entering from behind the line on red fails even with a right indicator',()=>{
  const car=approach();
  waitForRed(car);
  car.z=12.7;
  run(car,1,{ControlRight:true});
  assert.equal(lessonPoints(car)[4],0);
  assert.match(car.junction.reasons[4],/紅燈/);
});

test('a driver already waiting in the intersection may finish the turn during red',()=>{
  const car=approach();
  car.z=3;
  run(car,1,{ControlRight:true});
  waitForRed(car);
  car.x=3; car.z=-1.5; car.heading=-Math.PI/2;
  run(car,1);
  car.x=13;
  run(car,1);
  assert.equal(car.stage,3);
  assert.deepEqual(lessonPoints(car),Array(9).fill(1));
});

test('equal 32 second phases include yellow and an all-red clearance before either release',()=>{
  const car=approach();
  for(const [time,phase,cross] of [[27,'yellow','red'],[30,'red','red'],[32,'red','green'],
      [59,'red','yellow'],[62,'red','red'],[64,'green','red']]){
    while(car.light.elapsed<time+.05) run(car,1);
    assert.equal(car.light.phase,phase);
    assert.equal(car.light.crossPhase,cross);
    if(time===32) assert.ok(car.crossTraffic.some(v=>v.speed>0));
    assert.equal(car.failed.size,0);
  }
});

test('holding up crossing vehicles fails the lesson without fabricating a collision',()=>{
  const car=approach();
  car.z=2;
  run(car,1,{ControlRight:true});
  waitForRed(car);
  assert.equal(car.stage,1);
  run(car,600);
  assert.equal(car.stage,3);
  assert.equal(car.collisions,0);
  assert.equal(car.junction.blocked,true);
  assert.equal(lessonPoints(car)[4],0);
  assert.match(car.junction.reasons[4],/橫向/);
});

test('a driver who can stop on yellow must wait, but a close approach can clear',()=>{
  for(const speed of [0,6]) {
    const car=approach();
    while(car.light.elapsed<26.95) run(car,1);
    car.speed=speed;
    run(car,1,{ControlRight:true});
    run(car,120,gas);
    assert.equal(lessonPoints(car)[4],Number(speed>0));
  }
});

test('only the wide green turn has a dashed guide between the zebra crossings',()=>{
  const name='right-turn-guide';
  const guide=signalCrossing(null,true,true).group.getObjectByName(name);
  assert.ok(guide && guide.count>=6);
  assert.equal(signalCrossing(null,true).group.getObjectByName(name),undefined);
});

test('keyboard steering can clear the junction from a stopped waiting position on red',()=>{
  const car=approach();
  Object.assign(car,{x:0,z:3,heading:0,steering:0});
  run(car,1,{ControlRight:true});
  waitForRed(car);
  const turnSpeed = 5;
  pace(car,turnSpeed,{right:true,toggleSteeringSpeed:!car.lowSteeringSpeed});
  for(let i=0;i<250 && car.heading>-1.15;i++) pace(car,turnSpeed,{right:true});
  assert.ok(car.heading<=-1.15);
  // Unwind with the faster setting and release near centre.
  pace(car,turnSpeed,{left:true,toggleSteeringSpeed:car.lowSteeringSpeed});
  for(let i=0;i<300 && car.stage!==3;i++) pace(car,turnSpeed,{left:car.steering < -6});
  assert.equal(car.stage,3);
  assert.equal(car.light.crossPhase,'green');
  assert.deepEqual(lessonPoints(car),Array(9).fill(1));
});

test('the visible cross-street signal only releases traffic after the all-red interval',()=>{
  const car=approach();
  const crossing=signalCrossing(null,true,true);
  waitForRed(car);
  crossing.update(car.light);
  const lens=crossing.group.getObjectByName('cross-green');
  assert.ok(lens);
  assert.equal(lens.visible,false);
  run(car,130);
  crossing.update(car.light);
  assert.equal(lens.visible,true);
  assert.equal(crossing.group.getObjectByName('pedestrian-red').visible,true);
});

test('staggered circular signals stop the last approaching car and keep the player green',()=>{
  const car=approach();
  const front=signalCrossing(null,true,true);
  const opposite=signalCrossing(null,true,true,true);
  for(const [time,phase] of [[20.9,'green'],[21,'yellow'],[24,'red'],[26.9,'red']]){
    while(car.light.elapsed<time) run(car,1);
    assert.equal(car.light.opposingPhase,phase);
    assert.equal(car.light.phase,'green');
    assert.equal(car.light.arrow,null);
    if(time>=21) {
      assert.equal(car.light.pedestrianPhase,'red');
      assert.ok(car.pedestrians.every(p=>!p.yieldRequired && Math.abs(p.z)>6));
    }
    front.update(car.light);
    opposite.update(car.light);
    assert.equal(front.group.getObjectByName('green').material.color.getHex(),0x00ffad);
    assert.equal(opposite.group.getObjectByName('green').material.color.getHex()===0x00ffad,phase==='green');
  }
  assert.ok(car.traffic[3].z>7.8);
  assert.equal(car.traffic[4].speed,0);
  assert.ok(car.traffic[4].z<=-12.8);
  assert.equal(opposite.group.getObjectByName('right-turn-guide'),undefined);
  for(const head of [front,opposite]) assert.ok(head.group.getObjectByName('staggered-sign'));
  car.x=1; car.z=0; car.heading=-Math.PI/2;
  run(car,1);
  assert.equal(lessonPoints(car)[5],1);
});
