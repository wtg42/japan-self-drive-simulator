import assert from 'node:assert/strict';
import test from 'node:test';
import {mouseDragTurn} from '../resources/js/driving.js';

test('larger gaps accelerate faster toward the same target, in either direction', () => {
  for (const sign of [1,-1]) {
    let previous = 0;
    for (const gap of [5,30,90,270,540]) {
      const drag = {turn:0};
      mouseDragTurn(drag,-sign*gap,1/60);
      assert.ok(sign*drag.rate > previous);
      previous = sign*drag.rate;
    }
  }
});

test('equal gaps give identical motion across the center and at either side', () => {
  for (const sign of [1,-1]) {
    const paths = [0,135,270].map(start => ({angle:start*sign,drag:{turn:(start-270)*sign/540}}));
    for (let i=0;i<180;i++) {
      for (const p of paths) p.angle = mouseDragTurn(p.drag,p.angle,1/60)*540;
      for (const p of paths) assert.ok(Math.abs(p.drag.rate-paths[0].drag.rate)<1e-7);
    }
    for (const p of paths) assert.equal(p.angle,p.drag.turn*540);
  }
});

test('a stationary target slows the wheel continuously after peak speed', () => {
  const drag = {turn:1};
  let angle = 0, peak = 0;
  for (let i=0;i<240;i++) {
    const rate = drag.rate ?? 0;
    angle = mouseDragTurn(drag,angle,1/60)*540;
    if (rate < peak && rate > 0) assert.ok(drag.rate < rate);
    peak = Math.max(peak,drag.rate);
    if (angle>535) assert.ok(drag.rate<36);
  }
  assert.ok(peak>300 && peak<=364.5);
  assert.equal(angle,540);
  assert.equal(drag.rate,0);
});

test('full reversal reaches the cap and gives consistent motion at different frame rates', () => {
  const samples = [30,60,144].map(hz => {
    let angle = 540;
    const drag = {turn:-1};
    const path = [];
    for (let i=1;i<=6*hz;i++) {
      angle = mouseDragTurn(drag,angle,1/hz)*540;
      assert.ok(drag.rate>=-364.5 && drag.rate<=0 && angle>=-540);
      if (i===hz) assert.equal(drag.rate,-364.5);
      if (i%hz===0) path.push(angle);
    }
    assert.equal(angle,-540);
    return path;
  });
  for (const path of samples) path.forEach((a,i)=>assert.ok(Math.abs(a-samples[0][i])<.01));
});

test('small corrections never overshoot even when redirecting a fast wheel', () => {
  for (const hz of [30,60,144]) {
    const drag = {turn:.1,rate:364.5};
    let angle = 49;
    for (let i=0;i<hz;i++) {
      const next = mouseDragTurn(drag,angle,1/hz)*540;
      assert.ok(next>=angle && next<=54);
      assert.ok(next-angle<=364.5*Math.sqrt((54-angle)/540)/hz+1e-8);
      angle = next;
    }
    assert.equal(angle,54);
    assert.equal(drag.rate,0);
  }
});

test('the centered meter spans twice the reference width and its endpoints give full lock', async () => {
  const { startMouseDrag, moveMouseDrag, meterWidth } = await import('../resources/js/drive-engine.js');
  assert.equal(meterWidth,.62);
  for (const width of [360, 856, 1248]) {
    const rect = {left:17,width};
    const hub = {x:.5,y:.89};
    const center = rect.left + width/2;
    const drag = startMouseDrag(center,rect,hub,0);
    for (const sign of [-1,1]) {
      moveMouseDrag(drag,center-sign*width*.155,rect,hub,20);
      assert.ok(Math.abs(drag.turn-sign*.5)<1e-9);
      moveMouseDrag(drag,center-sign*width*.31,rect,hub,40);
      assert.ok(Math.abs(drag.turn-sign)<1e-9);
      moveMouseDrag(drag,center-sign*width*.49,rect,hub,60);
      assert.equal(drag.turn,sign);
    }
  }
});

test('center-relative drags ignore pointer timing without a jump on press', async () => {
  const { startMouseDrag, moveMouseDrag } = await import('../resources/js/drive-engine.js');
  const rect = {left:10,width:1000};
  const hub = {x:.5,y:.9};
  const quick = startMouseDrag(479,rect,hub,0);
  const slow = startMouseDrag(479,rect,hub,0);
  assert.ok(Math.abs(quick.turn-.1)<1e-9);
  assert.equal(quick.rate,0);
  moveMouseDrag(quick,355,rect,hub,30);
  moveMouseDrag(slow,355,rect,hub,300);
  assert.equal(quick.turn,slow.turn);
  assert.equal(mouseDragTurn(quick,0,1/60), mouseDragTurn(slow,0,1/60));
});
