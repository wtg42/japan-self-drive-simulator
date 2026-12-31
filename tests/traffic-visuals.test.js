import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Box3, Group, PerspectiveCamera, Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import * as carModel from '../resources/js/car-model.js';
import * as driving from '../resources/js/driving.js';
import * as scene from '../resources/js/scene.js';

async function readCarAsset() {
  const data=await readFile(new URL('../public/assets/kei-car.glb',import.meta.url));
  return new GLTFLoader().parseAsync(
    data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'');
}

test('the car export is 25 cm shorter and the cockpit camera follows its scaled eye mount',async()=>{
  const {scene:asset}=await readCarAsset();
  const {z:length}=new Box3().setFromObject(asset,true).getSize(new Vector3());
  assert.ok(Math.abs(length-3.392)<.002,`Exported length: ${length} m`);
  const model=asset.getObjectByName('CarDimensions');
  assert.equal(model.scale.x,1);
  assert.equal(model.scale.y,1);
  const eye=model.getObjectByName('DriverEye');
  const camera=new PerspectiveCamera();
  scene.positionCockpit(model,camera,eye.position,{x:2,z:4,heading:1.1});
  assert.ok(camera.position.distanceTo(eye.getWorldPosition(new Vector3()))<1e-8);
});

test('turning traffic signals on approach and clears its signal after turning',()=>{
  const right=driving.createDrive(()=>.5,'right');
  const opposite=right.traffic.find(car=>car.route===-2);
  const queued=right.traffic.find(car=>car.route===2);
  assert.equal(driving.trafficTurnSignal(right,opposite),'right');
  assert.equal(driving.trafficTurnSignal(right,queued),null);
  queued.z=22;
  assert.equal(driving.trafficTurnSignal(right,queued),'right');
  for(const car of right.traffic.filter(car=>Math.abs(car.route)===2)){
    car.heading=-Math.sign(car.route)*Math.PI/2;
    assert.equal(driving.trafficTurnSignal(right,car),null);
  }
  assert.equal(driving.trafficTurnSignal(right,right.traffic[0]),null);

  const uturn=driving.createDrive(()=>.5,'uturn');
  const left=uturn.traffic[0];
  assert.equal(driving.trafficTurnSignal(uturn,left),'left');
  left.heading=2.1;
  assert.equal(driving.trafficTurnSignal(uturn,left),'left');
  left.heading=Math.PI;
  assert.equal(driving.trafficTurnSignal(uturn,left),null);
  assert.equal(driving.trafficTurnSignal(uturn,uturn.traffic[3]),null);
});

test('indicator cadence is independent of the player controls and freezes on completion',()=>{
  const state=driving.createDrive(()=>.5,'right');
  driving.advanceDrive(state,{},.3);
  const elapsed=state.trafficBlinkTime;
  assert.ok(elapsed>.29);
  driving.stepDrive(state,{ControlRight:true},1/60);
  assert.ok(state.trafficBlinkTime>elapsed);
  const stopped=state.trafficBlinkTime;
  state.stage=3;
  driving.stepDrive(state,{},1/60);
  assert.equal(state.trafficBlinkTime,stopped);
});

test('traffic cars share a seated right-hand driver and light one pair of lenses independently',()=>{
  const template=new Group();
  const makeDetails=scene.trafficDetails(template);
  const moving=new Group(), other=new Group();
  const update=makeDetails(moving);
  makeDetails(other);
  const driver=moving.getObjectByName('Traffic driver');
  assert.ok(driver.geometry.boundingBox.getCenter(new Vector3()).x>0);
  assert.equal(other.getObjectByName('Traffic driver').geometry,driver.geometry);
  assert.equal(template.getObjectByName('Traffic driver'),undefined);
  const lamp=(car,side)=>car.getObjectByName(`Traffic indicator ${side}`);
  const off=lamp(moving,'right').material.color.getHex();
  update('right',true);
  assert.notEqual(lamp(moving,'right').material.color.getHex(),off);
  assert.equal(lamp(moving,'left').material.color.getHex(),off);
  assert.equal(lamp(other,'right').material.color.getHex(),off);
  update('right',false);
  assert.equal(lamp(moving,'right').material.color.getHex(),off);
});

test('the larger AI driver fits below the roof and reaches the wheel with shorter, bent arms',async()=>{
  const model=await carModel.loadCarModel({loadAsync:readCarAsset});
  const wheel=model.getObjectByName('SteeringWheel');
  const create=carModel.trafficDetails(model);
  const traffic=model.clone();
  create(traffic);
  const driver=traffic.getObjectByName('Traffic driver');
  const top=driver.geometry.boundingBox.max.y;
  assert.ok(top>1.49 && top<1.51,`Head height: ${top} m`);
  for(const side of [-1,1]){
    const {shoulder,elbow,wrist,grip}=carModel.driverArmPose(model,side);
    const upper=shoulder.clone().sub(elbow);
    const forearm=wrist.clone().sub(elbow);
    assert.ok(Math.abs(upper.length()-.28)<.001);
    assert.ok(Math.abs(forearm.length()-.23)<.001);
    const bend=upper.angleTo(forearm)*180/Math.PI;
    assert.ok(bend>105 && bend<135,`Elbow bend: ${bend} degrees`);
    assert.ok(elbow.y<shoulder.y && elbow.y<wrist.y);
    const onWheel=wheel.worldToLocal(model.localToWorld(grip.clone()));
    const radius=Math.hypot(onWheel.x,onWheel.z);
    assert.ok(radius>.155 && radius<.192);
    assert.equal(Math.sign(onWheel.x),side);
    assert.ok(wrist.z>grip.z);
  }
});
