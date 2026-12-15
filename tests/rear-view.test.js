import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Vector3 } from 'three';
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
