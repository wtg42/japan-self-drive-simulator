import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, PerspectiveCamera, Vector3 } from 'three';
import * as spring from '../resources/js/spring.js';

test('mirror looks behind the car before and after joining the street', () => {
  const camera = new PerspectiveCamera();
  for (const [heading,x,z] of [[-Math.PI/2,-1,0],[0,0,1],[Math.PI/2,1,0]]) {
    spring.positionRearCamera(camera, {x:-8, z:6, heading});
    const direction = camera.getWorldDirection(new Vector3());
    assert.ok(direction.dot(new Vector3(x,0,z)) > .98);
    assert.ok(Math.abs(camera.position.x + 8 - 1.55*x) < .001);
    assert.ok(Math.abs(camera.position.z - 6 - 1.55*z) < .001);
  }
});

test('each main frame refreshes every enabled mirror', () => {
  for (const sideView of [false,true]) {
    const car = new Group(), scene = new Group();
    scene.add(car);
    const renders = [];
    let target = null;
    const renderer = {
      setRenderTarget(value) { target = value; },
      render() {
        assert.equal(car.visible,false);
        renders.push(target);
      },
    };
    const update = spring.rearView(scene,renderer,car,sideView);
    for (let frame=0; frame<4; frame++) {
      update({x:0,z:-frame,heading:0});
      assert.equal(renders.length,(frame+1)*(sideView?2:1));
      assert.equal(target,null);
      assert.equal(car.visible,true);
    }
    if (sideView) assert.notEqual(renders[0],renders[1]);
  }
});

test('both exterior mirrors render independent outward views on every rural frame', () => {
  const car = new Group(), scene = new Group(), views = [];
  let target;
  const renderer = {
    setRenderTarget(value) { target = value; },
    render(_scene,camera) {
      views.push({target,x:camera.position.x,direction:camera.getWorldDirection(new Vector3())});
    },
  };
  const update = spring.rearView(scene,renderer,car,true,true);
  for (let frame=0; frame<2; frame++) update({x:0,z:-frame,heading:0});
  assert.equal(views.length,6);
  const [,right,left] = views;
  assert.ok(right.x>0 && left.x<0);
  assert.ok(right.direction.x>0 && left.direction.x<0);
  assert.ok(right.direction.z>.9 && left.direction.z>.9);
  assert.equal(new Set(views.map(view=>view.target)).size,3);
  assert.deepEqual(car.children.slice(1).map(mirror=>mirror.position.x),[.849,-.849]);
});
