import test from 'node:test';
import assert from 'node:assert/strict';
import {AnimationClip, Group, NumberKeyframeTrack} from 'three';
import * as scene from '../resources/js/scene.js';

function pedestrian() {
  const model = new Group(), foot = new Group();
  foot.name = 'foot';
  model.add(foot);
  const clip = (name, values) => new AnimationClip(name, 1, [
    new NumberKeyframeTrack('foot.rotation[x]', [0,.5,1], values),
  ]);
  const update = scene.pedestrianAnimator({
    scene:model, animations:[clip('Idle',[0,0,0]),clip('Walk',[0,1,0])],
  });
  return {model, foot, update};
}

test('the imported character faces the far sidewalk, stands at both ends and resets',()=>{
  const {model,foot,update}=pedestrian();
  for(const z of [6.6,1,-6.6,6.6]) {
    update({x:10.43,z},12);
    assert.equal(model.position.x,10.43);
    assert.equal(model.position.z,z);
    assert.ok(Math.cos(model.rotation.y)<-.99);
    if(Math.abs(z)===6.6) assert.equal(foot.rotation.x,0);
  }
});

test('steps follow crossing distance, independent of rendering speed and pauses',()=>{
  const {foot,update}=pedestrian();
  update({x:10.43,z:5.8},7);
  const pose=foot.rotation.x;
  assert.ok(pose>.5);
  update({x:10.43,z:5.8},7);
  assert.equal(foot.rotation.x,pose);
  update({x:10.43,z:5.1},8);
  assert.ok(foot.rotation.x<.3);
  update({x:10.43,z:5.8},7);
  assert.equal(foot.rotation.x,pose);
});

test('walkers crossing in opposite directions have independent positions and step phases',()=>{
  const a=pedestrian(), b=pedestrian();
  a.update({x:9.76,z:5.8,direction:-1,visible:true},9);
  b.update({x:11.1,z:-5.8,direction:1,visible:true},9);
  assert.equal(b.model.rotation.y,0);
  assert.equal(a.model.rotation.y,Math.PI);
  assert.equal(b.foot.rotation.x,a.foot.rotation.x);
  b.update({x:11.1,z:6.6,direction:1,visible:false},20);
  assert.equal(b.model.visible,false);
  assert.equal(a.model.visible,true);
});

test('gait clock advances through planted poses by distance and loops at the full stride',()=>{
  const gait=scene.walkClock([[.44,.38,.23,.15],[.43,.36,.29,.13]]);
  const quarter=gait.phase(gait.stride/4);
  assert.ok(quarter>.25 && quarter<.5);
  assert.equal(gait.phase(0),0);
  assert.equal(gait.phase(gait.stride),0);
  assert.equal(gait.phase(gait.stride/2),.5);
  assert.ok(gait.phase(gait.stride-.001)>.95);
});
