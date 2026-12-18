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

test('only the wheel disk and exposed stalk grips are interactive, including after rotation', () => {
  const camera = new PerspectiveCamera(64,1.73,.08,410);
  const wheel = new Group(), left = new Group(), right = new Group();
  wheel.position.z = -.5;
  wheel.rotation.set(1.201,1.5,0);
  left.position.z = right.position.z = -.569;
  left.rotation.z = -.23;
  for (const part of [wheel,left,right]) part.updateMatrixWorld();
  const pick = scene.cockpitPicker(camera,wheel,left,right);
  function at(part,x,y,z) {
    const p = part.localToWorld(new Vector3(x,y,z)).project(camera);
    return pick((1+p.x)/2,(1-p.y)/2);
  }
  assert.equal(pick(.5,.5),'wheel');
  assert.equal(at(wheel,.18,0,0),'wheel');
  assert.equal(at(left,-.26,.021,-.004),'wiper');
  assert.equal(at(right,.26,.021,-.004),'signal');
  assert.equal(at(right,.09,.021,-.004),'wheel');
  assert.equal(pick(.04,.1),null);
  assert.equal(pick(.96,.9),null);
});

test('left button locks the initial control until release or cancellation', () => {
  const view = new EventTarget();
  view.getBoundingClientRect = () => ({...rect,top:0,height:500});
  view.classList = {add(){}};
  view.style = {};
  let captured = false;
  view.setPointerCapture = () => captured = true;
  view.hasPointerCapture = () => captured;
  view.releasePointerCapture = () => captured = false;
  const presses = [];
  const mouse = driving.bindCockpitMouse(view,()=>hub,
    (x,y)=>y<.2 ? null : x<.3 ? 'wiper' : x>.7 ? 'signal' : 'wheel',key=>presses.push(key));
  function send(type,x,y,button=0) {
    view.dispatchEvent(Object.assign(new Event(type),{clientX:x,clientY:y,button,buttons:1,pointerId:1,pointerType:'mouse'}));
  }
  send('pointerdown',center,30);
  send('pointermove',center,300);
  send('pointerdown',center,300,2);
  assert.equal(captured,false);
  send('pointerdown',center,300);
  send('pointermove',900,200);
  assert.ok(mouse.wheel.turn<0);
  assert.deepEqual(presses,[]);
  send('pointercancel',900,200);
  assert.equal(mouse.wheel,null);
  for (const [x,dy,key] of [[200,-20,'ShiftLeft'],[200,20,'ControlLeft'],[900,-20,'ShiftRight'],[900,20,'ControlRight']]) {
    send('pointerdown',x,300);
    send('pointermove',center,302);
    assert.equal(presses.includes(key),false);
    send('pointermove',center,300+dy);
    send('pointermove',1100-x,300-dy);
    assert.equal(mouse.wheel,null);
    assert.equal(presses.at(-1),key);
    send('pointerup',center,300);
    assert.equal(captured,false);
  }
  assert.equal(presses.length,4);
  for (const end of ['pointercancel','lostpointercapture']) {
    send('pointerdown',900,300);
    send(end,900,300);
    send('pointerup',900,300);
  }
  for (const x of [200,center]) {
    send('pointerdown',x,300);
    send('pointerup',x,300);
  }
  send('pointerdown',900,300);
  send('pointermove',center,300);
  send('pointerup',900,300);
  assert.equal(presses.length,4);
  send('pointerdown',900,300);
  send('pointermove',902,301);
  assert.equal(presses.length,4);
  send('pointerup',902,301);
  assert.deepEqual(presses.slice(4),['signalCenter']);
});

test('centering the signal stalk cancels either blinker and stays neutral on another click',()=>{
  for (const key of ['ShiftRight','ControlRight']) {
    const car=driving.createDrive();
    car.steering=key==='ShiftRight'?120:-120;
    const step=input=>driving.stepDrive(car,input,1/30);
    step({[key]:true});
    step({});
    step({});
    step({});
    assert.ok(car.blinkOn && car.turnStarted && Math.abs(car.signalLever)===1);
    step({signalCenter:true});
    assert.equal(car.signal,null);
    assert.equal(car.blinkOn,false);
    assert.equal(car.turnStarted,false);
    step({});
    step({});
    step({});
    assert.equal(car.signalLever,0);
    step({signalCenter:true});
    assert.equal(car.signal,null);
    assert.equal(car.wiping,false);
  }
});

test('only the driver keeps the detailed dash, stalks and wheel switches',()=>{
  const model = new Group();
  for (const name of ['Body','CockpitDetail','WiperStalk','SignalStalk','SteeringWheel']) {
    const part = new Group();
    part.name = name;
    model.add(part);
  }
  for (const name of ['Rim','Keys']) {
    const part = new Group();
    part.name = name;
    part.userData.driverOnly = name==='Keys';
    model.getObjectByName('SteeringWheel').add(part);
  }
  const traffic = scene.trafficModel(model);
  for (const name of ['Body','Rim']) assert.ok(traffic.getObjectByName(name));
  for (const name of ['CockpitDetail','WiperStalk','SignalStalk','Keys']) {
    assert.ok(model.getObjectByName(name));
    assert.equal(traffic.getObjectByName(name),undefined);
  }
});
