import assert from 'node:assert/strict';
import test from 'node:test';

import { createDrive, lessonPoints, lessonScore, mouseDragTurn, road, stepDrive } from '../resources/js/driving.js';
import { constants } from '../resources/js/drive-engine.js';

function drive(car, input, frames) {
  for (let i = 0; i < frames; i++) stepDrive(car, input, 1 / 60);
}

function atExit() {
  return { ...createDrive(), x: road.stopX - 2, z: road.drivewayZ };
}

function approachParkingStop(car, {overrun = false} = {}) {
  const [halfLength] = constants;
  const target = road.stopX - halfLength + (overrun ? .15 : -.3);
  for (let i = 0; i < 360 && car.x < target; i++) {
    const stoppingDistance = car.speed ** 2 / (2 * 4.752);
    const brake = !overrun && car.speed > .2 && target - car.x <= stoppingDistance + .05;
    stepDrive(car, {brake, accelerate: !brake && car.speed < 3.65}, 1 / 60);
  }
  assert.ok(car.x >= target);
  drive(car, {handbrake: true}, 95);
  assert.equal(car.stage, 1);
}

function turnOutOfParking(car, right = false) {
  const laneCenter = (right ? 1 : -1) * road.laneWidth / 2;
  const heading = right ? -Math.PI : 0;
  // Aim for the centre of the new lane with a constant turning radius.
  const radius = laneCenter - car.x;
  const wheelAngle = Math.atan(2.16 / radius) * 180 / Math.PI * 15;
  const mouseTurn = (right ? -1 : 1) * wheelAngle / 540;
  for (let i = 0; i < 350 && (right ? car.heading > heading : car.heading < heading); i++) {
    stepDrive(car, {mouseTurn, accelerate: car.speed < 2.1}, 1 / 60);
    assert.equal(car.crashed, false);
    assert.equal(car.curbImpact, null);
  }
  assert.ok(Math.abs(car.heading - heading) < .02);
  for (let i = 0; i < 30 && car.stage === 1; i++) {
    stepDrive(car, {mouseTurn: 0, accelerate: true}, 1 / 60);
  }
  assert.equal(car.stage, 2);
  assert.equal(car.turn, right ? 'right' : 'left');
  for (let frame = 0; frame < 400 && car.stage !== 3; frame++) {
    stepDrive(car, {mouseTurn: 0, accelerate: car.speed < 7.35}, 1 / 60);
  }
  assert.equal(car.stage, 3);
}

function expectSelfCentering(car) {
  assert.notEqual(car.steering, 0);
  for (let i = 0; i < 300 && car.steering !== 0; i++) {
    const before = Math.abs(car.steering);
    stepDrive(car, {accelerate: true}, 1 / 60);
    assert.ok(Math.abs(car.steering) < before);
  }
  assert.equal(car.steering, 0);
}

test('launching without a complete stop marks the stop failed and keeps moving', () => {
  const car = { ...atExit(), x: road.stopX - 1.78, speed: 3 };
  drive(car, { accelerate: true }, 1);
  assert.ok(car.event.includes('停止線'));
  assert.equal(car.stage, 1);
  assert.ok(car.failed.has(0));
  assert.ok(car.speed > 3);
  assert.ok(car.x > road.stopX - 1.78);
});

test('starting to roll again breaks the uninterrupted stop', () => {
  const car = atExit();
  drive(car, {}, 59);
  assert.equal(car.stage, 0);
  drive(car, { accelerate: true }, 5);
  assert.equal(car.stopped, 0);
  drive(car, { handbrake: true }, 63);
  assert.equal(car.stage, 1);
});

test('both traffic directions must be checked before entering the street', () => {
  const car = { ...atExit(), stage: 1 };
  drive(car, { lookLeft: true }, 1);
  car.x = -3.1;
  drive(car, { accelerate: true }, 1);
  assert.match(car.event, /右/);
  assert.equal(car.stage, 1);
  assert.ok(car.x > -3.1);
  assert.ok(car.failed.has(1));
  assert.equal(car.joining, true);
});

test('a car approaching in the near lane marks the merge failed without stopping', () => {
  const car = { ...atExit(), stage: 1, x: -3.1, lookedLeft: true, lookedRight: true };
  car.traffic[0].z = road.drivewayZ + 6;
  drive(car, { accelerate: true }, 1);
  assert.match(car.event, /來車/);
  assert.equal(car.stage, 1);
  assert.ok(car.speed > 0);
  assert.ok(car.failed.has(1));
});

test('with a clear gap, aligning and driving on the left lane completes the lesson', () => {
  const car = { ...atExit(), stage: 1, x: -road.laneWidth / 2, z: road.drivewayZ - 4,
    heading: 0, lookedLeft: true, lookedRight: true };
  drive(car, { accelerate: true }, 1);
  assert.equal(car.stage, 2);
  drive(car, { accelerate: true }, 360);
  assert.equal(car.stage, 3);
});

test('oncoming collision ends the attempt immediately and freezes both vehicles', () => {
  const car = { ...atExit(), stage: 2, x: road.laneWidth / 2, z: -15, leftDistance: 6, speed: 4, heading: 0 };
  car.traffic.find(vehicle => vehicle.heading === Math.PI).z = -18.65;
  drive(car, { accelerate: true }, 1);
  assert.match(car.event, /碰撞/);
  assert.equal(car.stage, 2);
  assert.equal(car.leftDistance, 6);
  assert.equal(car.z, -15);
  assert.equal(car.speed, 0);
  assert.equal(car.crashed, true);
  const frozen = structuredClone(car);
  drive(car, { brake: true, left: true }, 160);
  assert.deepEqual(car, frozen);
  assert.equal(createDrive().crashed, false);
});

test('the lesson is playable from the parking bay through the left turn', () => {
  const car = createDrive(() => .5);
  approachParkingStop(car);
  drive(car, { lookLeft: true }, 10);
  drive(car, { lookRight: true }, 10);
  turnOutOfParking(car);
  assert.deepEqual(lessonPoints(car), [1, 1, 1, 1]);
});

test('skipping the stop and checks still allows finishing and a clean replay', () => {
  const car = createDrive(() => .5);
  approachParkingStop(car, {overrun: true});
  turnOutOfParking(car);
  assert.deepEqual([...car.failed], [0, 1]);
  assert.equal(createDrive().failed.size, 0);
});

test('stationary steering holds its angle and stops at either lock', () => {
  const car = createDrive();
  drive(car, { left: true }, 45);
  assert.equal(car.steering, 270);
  drive(car, {}, 180);
  assert.equal(car.steering, 270);
  drive(car, { left: true }, 45);
  assert.equal(car.steering, 540);
  drive(car, { right: true }, 360);
  assert.equal(car.steering, -540);
  assert.equal(car.heading, -Math.PI / 2);
  assert.equal(car.x, road.startX);
  assert.equal(car.z, road.drivewayZ);
});

test('centering holds at rest, varies with speed and angle up to 180 degrees per second and never overshoots', () => {
  function returned(speed, angle = 270) {
    const car = { ...createDrive(), stage: 2, speed, steering: angle };
    stepDrive(car, {}, 1 / 60);
    return Number(((angle - car.steering) * 60).toFixed(9));
  }
  assert.equal(returned(0.01), 0);
  const coast = 1.3 / 60;
  for (const sign of [-1, 1]) {
    const rates = [.1, 1, 2, 3, 5].map(v => returned(sign * (v + coast)));
    assert.ok(rates[0] > 0);
    for (let i=1; i<rates.length; i++) assert.ok(rates[i] > rates[i-1]);
    const angles = [1, 5, 30, 90, 270, 540].map(a => sign * returned(7, sign*a));
    for (let i=1; i<angles.length; i++) assert.ok(angles[i] > angles[i-1]);
    assert.equal(angles.at(-1), 180);
    assert.equal(returned(sign*(5+coast),540),180);
    assert.equal(returned(7, sign*.01), sign*.6);
  }
  assert.equal(returned(2), -returned(-2,-270));
});

test('a held steering angle changes heading in opposite directions in forward and reverse', () => {
  const forward = { ...createDrive(), steering: 180 };
  const reverse = { ...createDrive(), steering: 180 };
  drive(forward, { accelerate: true }, 10);
  drive(reverse, { reverse: true }, 10);
  assert.ok(forward.heading > -Math.PI / 2);
  assert.ok(reverse.heading < -Math.PI / 2);
});

test('mouse angle input respects both locks and holds on release at rest', () => {
  const car = createDrive();
  drive(car, { mouseTurn: 0.25 }, 60);
  assert.equal(car.steering, 135);
  drive(car, { mouseTurn: -2 }, 1);
  assert.equal(car.steering, -540);
  drive(car, { mouseTurn: 0 }, 1);
  assert.equal(car.steering, 0);
  drive(car, { mouseTurn: 2 }, 1);
  assert.equal(car.steering, 540);
  drive(car, {}, 60);
  assert.equal(car.steering, 540);
  drive(car, {}, 17 * 60);
  assert.equal(car.steering, 540);
  assert.equal(car.heading, -Math.PI / 2);
});

test('moving mouse steering changes heading and returns smoothly after release', () => {
  const car = createDrive();
  drive(car, { accelerate: true, mouseTurn: 0.5 }, 15);
  assert.ok(car.heading > -Math.PI / 2);
  drive(car, {}, 1);
  assert.ok(car.steering > 0 && car.steering < 270);
  drive(car, {}, 60);
  const stoppedAngle = car.steering;
  assert.ok(stoppedAngle > 230 && stoppedAngle < 270);
  drive(car, {}, 480);
  assert.equal(car.steering, stoppedAngle);
  expectSelfCentering(car);
});

test('a short throttle tap stays gentle while a held pedal gives a brisk launch', () => {
  const car = createDrive(() => .5);
  drive(car, {accelerate: true}, 6);
  assert.ok(car.speed > 0 && car.speed < .25);
  drive(car, {accelerate: true}, 54);
  assert.ok(car.speed > 1.8 && car.speed < 3);

  const held = structuredClone(car);
  drive(car, {}, 1);
  const coast = car.speed;
  held.speed = coast;
  drive(car, {accelerate: true}, 6);
  drive(held, {accelerate: true}, 6);
  assert.ok(car.speed > coast);
  assert.ok(held.speed - coast > 1.25 * (car.speed - coast));
});

test('joining the street does not interrupt the same car’s acceleration curve', () => {
  const car = {
    ...createDrive(() => .5), traffic: [], stage: 1, heading: 0,
    x: -road.laneWidth / 2, z: -10, speed: 3, throttleTime: 1,
    lookedLeft: true, lookedRight: true,
  };
  const before = car.speed;
  drive(car, {accelerate: true}, 1);
  assert.equal(car.stage, 2);
  const initialGain = car.speed - before;
  const afterJoining = car.speed;
  drive(car, {accelerate: true}, 1);
  const gain = car.speed - afterJoining;
  assert.ok(gain > .95 * initialGain && gain <= initialGain);
});

test('right stalk selects one blinking indicator, repeats cancel it and steering unwind cancels it', () => {
  const car = createDrive();
  drive(car, { ShiftRight: true }, 1);
  assert.equal(car.signal, 'left');
  assert.ok(car.blinkOn);
  drive(car, {}, 24);
  assert.equal(car.blinkOn, false);
  drive(car, { ControlRight: true }, 1);
  assert.equal(car.signal, 'right');
  drive(car, { ControlRight: true }, 1);
  assert.equal(car.signal, null);
  drive(car, { ShiftRight: true, mouseTurn: 0.5 }, 1);
  drive(car, { mouseTurn: 0 }, 1);
  assert.equal(car.signal, null);
});

test('mouse stalk actions start and stop the wipers independently of keyboard input', () => {
  const car = createDrive();
  drive(car, { ShiftLeft: true }, 1);
  assert.equal(car.wiping, false);
  drive(car, { wiperOn: true, ControlRight: true }, 1);
  drive(car, {}, 15);
  assert.ok(car.wiping && car.wiperPhase > 0);
  drive(car, { ControlLeft: true, toggleSteeringSpeed: true }, 1);
  assert.equal(car.wiping, true);
  drive(car, { wiperOff: true }, 1);
  assert.equal(car.wiping, false);
  assert.ok(car.wiperPhase > 0);
  drive(car, {}, 90);
  assert.equal(car.wiperPhase, 0);
  assert.equal(car.signal, 'right');
});

function dragFrames(car, drag, count, hz = 60) {
  for (let i = 0; i < count; i++) {
    const mouseTurn = mouseDragTurn(drag, car.steering, 1 / hz);
    stepDrive(car, { mouseTurn }, 1 / hz);
  }
}

test('full mouse drags ramp up and never exceed 364.5 degrees per second', () => {
  for (const hz of [30, 60, 144]) {
    const car = createDrive();
    const drag = { turn: 10 };
    for (let i = 0; i < hz; i++) {
      const before = car.steering;
      dragFrames(car, drag, 1, hz);
      assert.ok(car.steering > before && car.steering - before <= 364.5 / hz + 1e-9);
      if (i === 0) assert.ok(drag.rate > 0 && drag.rate <= 1800 / hz);
    }
    assert.ok(car.steering > 260 && car.steering < 300);
    dragFrames(car, drag, 4 * hz, hz);
    assert.equal(car.steering, 540);
  }
});

test('drag reversal follows the new speed limit and release discards the pending target', () => {
  const car = createDrive();
  const drag = { turn: -1 };
  dragFrames(car, drag, 30);
  const angle = car.steering;
  assert.ok(angle < 0 && angle > -540);
  drag.turn = 1;
  dragFrames(car, drag, 1);
  assert.ok(Math.abs(car.steering - angle - 1800 / 2 / 60 ** 2) < 1e-9);
  const held = car.steering;
  drive(car, {}, 20);
  assert.equal(car.steering, held);
  expectSelfCentering(car);
  dragFrames(car, { turn: .05 }, 60);
  assert.ok(Math.abs(car.steering - 27) < 1e-8);
});

test('drag distance selects a bounded target and speed in either direction', () => {
  for (const hz of [30, 60, 144]) {
    for (const sign of [-1, 1]) {
      for (const fraction of [.1,.25,.5,.75,.875,1]) {
        const car = createDrive();
        const drag = { turn: sign * fraction };
        for (let i=0;i<hz/2;i++) {
          const before = sign*car.steering;
          dragFrames(car,drag,1,hz);
          const limit = 364.5*Math.sqrt(fraction-before/540);
          assert.ok(sign*car.steering > before && sign*drag.rate <= limit+1e-8);
        }
        dragFrames(car, drag, 4 * hz, hz);
        assert.equal(car.steering, sign * fraction * 540);
        dragFrames(car, drag, hz, hz);
        assert.equal(car.steering, sign * fraction * 540);
      }
    }
  }
});

test('pulling back while held targets a smaller angle and finally zero even at rest', () => {
  const car = createDrive();
  const drag = {turn:.5};
  dragFrames(car, drag, 162);
  assert.ok(Math.abs(car.steering - 270) < 1e-8);
  drag.turn = .1;
  dragFrames(car, drag, 60);
  assert.ok(car.steering > 54 && car.steering < 135);
  dragFrames(car, drag, 120);
  assert.equal(car.steering, 54);
  drag.turn = 0;
  dragFrames(car, drag, 30);
  assert.ok(car.steering > 0 && car.steering < 27);
  dragFrames(car, drag, 45);
  assert.equal(car.steering, 0);
});

test('crossing center uses the same speed curve without a countersteering boost', () => {
  for (const sign of [-1,1]) {
    const car = createDrive();
    const drag = {turn:sign};
    dragFrames(car, drag, 60);
    drag.turn = -sign;
    const reference = {turn:-sign};
    let angle = car.steering;
    for (let i=0;i<80;i++) {
      angle = mouseDragTurn(reference,angle,1/60)*540;
      dragFrames(car,drag,1);
      assert.ok(Math.abs(car.steering-angle)<1e-8);
    }
    assert.ok(sign*car.steering<0);
    drag.turn = -.25 * sign;
    dragFrames(car, drag, 150);
    assert.equal(car.steering, -sign * 135);
  }
});

test('release resets accumulated mouse speed even when the wheel has not reached the target', () => {
  const car = createDrive();
  const drag = {turn:1};
  dragFrames(car, drag, 30);
  drag.turn = -1;
  dragFrames(car, drag, 2);
  const angle = car.steering;
  drive(car, {}, 10);
  dragFrames(car, {turn:-1}, 1);
  assert.ok(Math.abs(angle - car.steering - 1800 / 2 / 60 ** 2) < 1e-8);
});

test('indicator cancellation follows actual steering, not the mouse target', () => {
  const car = createDrive();
  drive(car, { ShiftRight: true }, 1);
  const drag = { turn: 1 };
  dragFrames(car, drag, 3);
  assert.equal(car.turnStarted, false);
  for (let i=0;i<60 && car.steering<90;i++) {
    assert.equal(car.turnStarted,false);
    dragFrames(car,drag,1);
  }
  assert.ok(car.steering>=90);
  assert.equal(car.turnStarted, true);
  drive(car, {accelerate:true}, 150);
  assert.equal(car.signal, null);
});

test('a right turn across both lanes can finish the same exercise', () => {
  const car = createDrive(() => .5);
  approachParkingStop(car);
  drive(car, { lookLeft: true }, 10);
  drive(car, { lookRight: true }, 10);
  drive(car, {}, 30); // Let the near-lane car pass before turning.
  turnOutOfParking(car, true);
  assert.deepEqual(lessonPoints(car), [1, 1, 1, 1]);
});

test('right turns require a gap in the far lane and stay on the new left', () => {
  const car = { ...atExit(), stage: 1, lookedLeft: true, lookedRight: true, x: -4.1 };
  car.traffic[1].z = road.drivewayZ - 10;
  drive(car, { accelerate: true }, 1);
  car.traffic = [];
  Object.assign(car, {x: 1.2, heading: -Math.PI, speed: 2});
  drive(car, { accelerate: true }, 1);
  assert.equal(car.stage, 2);
  assert.ok(car.failed.has(1));
  car.x = -1.2;
  drive(car, { accelerate: true }, 1);
  assert.ok(car.failed.has(2));
  assert.equal(car.leftDistance, 0);
});

test('parked car impacts block motion, count once per contact and allow backing out', () => {
  const car = {...createDrive(), x:-12.5, z:road.drivewayZ, heading:0, speed:3};
  drive(car, {accelerate:true}, 15);
  assert.equal(car.speed, 0);
  assert.ok(car.z >= road.drivewayZ - .5);
  assert.equal(car.collisions, 1);
  drive(car, {accelerate:true}, 90);
  assert.equal(car.collisions, 1);
  assert.equal(car.crashed, false);
  const atImpact = car.z;
  drive(car, {reverse:true}, 40);
  assert.ok(car.z > atImpact);
  drive(car, {accelerate:true}, 180);
  assert.equal(car.collisions, 2);
  assert.equal(createDrive().collisions, 0);
});

test('cross traffic stops at the player, ends the attempt without clipping', () => {
  const car = {...atExit(), x:-2, stage:1, joining:true};
  // A late brake must still produce a collision at the original contact frame.
  const driver = {cruise:6, yields:false, emergencyGap:.55, deceleration:6};
  car.traffic = [12,17].map(z=>({x:-1.2,z,heading:0,speed:6,driver}));
  drive(car, {}, 15);
  assert.match(car.event, /碰撞/);
  drive(car, {}, 120);
  const [first, second] = car.traffic;
  assert.ok(first.z >= car.z + 2.58);
  assert.ok(second.z - first.z >= 3.6);
  assert.equal(car.collisions, 1);
  drive(car, {brake:true}, 140);
  assert.equal(car.crashed, true);
  assert.equal(car.x, -2);
  assert.ok(first.z >= road.drivewayZ + 2.58);
  assert.equal(car.collisions, 1);
});

test('hitting a queued road vehicle prevents completion', () => {
  const car = {...createDrive(), stage:2, heading:0, speed:4, x:-1.2, z:4, leftDistance:5};
  car.traffic = [{x:-1.2,z:0,heading:0,speed:0}];
  drive(car, {accelerate:true}, 15);
  assert.equal(car.speed,0);
  assert.ok(car.z >= 3.6);
  assert.equal(car.collisions,1);
  assert.ok(car.leftDistance >= 5);
  car.traffic = [];
  drive(car, {accelerate:true}, 420);
  assert.equal(car.stage,2);
  assert.equal(car.crashed,true);
  assert.equal(car.collisions,1);
});

test('a sustained traffic collision counts once even at the longest game frame', () => {
  const car = {...atExit(), x:-2, stage:1, joining:true};
  car.traffic = [{x:-1.2, z:10.8, heading:0, speed:6}];
  for (let i = 0; i < 30; i++) stepDrive(car, {}, .05);
  assert.equal(car.collisions, 1);
  assert.ok(car.traffic[0].z >= 10.58);
});

test('safety is one independent result alongside the three driving objectives', () => {
  const car = {...createDrive(), stage:3};
  assert.equal(lessonScore(car), 4);
  car.collisions = 2;
  assert.equal(lessonScore(car), 3);
  car.failed.add(1);
  assert.equal(lessonScore(car), 2);
});

test('a late far-lane approach matters at the crossing, not for a left turn', () => {
  for (const right of [true, false]) {
    const car = {...atExit(), stage:1, lookedLeft:true, lookedRight:true, x:-4.1};
    car.traffic = [{x:1.2, z:road.drivewayZ-20, speed:6, heading:Math.PI}];
    drive(car, {accelerate:true}, 1);
    car.traffic[0].z = road.drivewayZ-9;
    if (right) {
      car.x = -1.75;
      drive(car, {accelerate:true}, 1);
    }
    car.traffic = [];
    Object.assign(car, {x:right?1.2:-1.2, heading:right?-Math.PI:0, speed:2});
    drive(car, {accelerate:true}, 1);
    assert.equal(car.stage, 2);
    assert.equal(car.failed.has(1), right);
  }
});

test('keyboard and mouse share dynamic centering and hold at rest', () => {
  for (const speed of [0,1,2,-2,5,7]) {
    const angles = [];
    for (const useMouse of [true,false]) {
      const car = {...createDrive(), stage:2};
      if (useMouse) drive(car, {mouseTurn:1/3}, 1);
      else drive(car, {left:true}, 30);
      assert.equal(car.steering, 180);
      car.speed = speed;
      stepDrive(car, {}, 1 / 60);
      angles.push(car.steering);
      if (speed === 0) assert.equal(car.steering,180);
      else assert.ok(car.steering > 177 && car.steering < 180);
    }
    assert.equal(angles[0],angles[1]);
  }
});

test('at rest each keyboard steering rate stays fixed in either direction and through reversals', () => {
  for (const hz of [30,60,144]) {
    for (const sign of [1,-1]) {
      const first = sign > 0 ? {left:true} : {right:true};
      const reverse = sign > 0 ? {right:true} : {left:true};
      for (const rate of [360,180]) {
        const car = createDrive();
        if (rate === 180) stepDrive(car, {toggleSteeringSpeed:true}, 1/hz);
        const hold = (input, seconds) => {
          for (let i = 0; i < hz * seconds; i++) stepDrive(car, input, 1/hz);
        };
        hold(first, .5);
        assert.equal(car.steering, sign * rate / 2);
        hold(reverse, 1);
        assert.equal(car.steering, -sign * rate / 2);
        hold(reverse, 3);
        assert.equal(car.steering, -sign * 540);
      }
    }
  }
});

test('a speed toggle applies immediately and persists through a neutral gap and a mouse gesture', () => {
  const car = createDrive();
  drive(car, {left:true}, 30);
  assert.equal(car.steering, 180);
  drive(car, {left:true,toggleSteeringSpeed:true}, 1);
  assert.equal(car.steering, 183);
  drive(car, {left:true}, 3);
  assert.equal(car.steering, 192);
  drive(car, {right:true}, 1);
  assert.equal(car.steering, 189);
  drive(car, {}, 2);
  assert.equal(car.steering, 189);
  drive(car, {mouseTurn:.5}, 1);
  drive(car, {left:true}, 1);
  assert.equal(car.steering, 273);
  drive(car, {right:true,toggleSteeringSpeed:true}, 1);
  assert.equal(car.steering, 267);
  drive(car, {left:true,right:true}, 1);
  assert.equal(car.steering, 267);
});

test('once the moving car self-centers, the other key starts at the selected speed', () => {
  const car = createDrive();
  drive(car, {left:true}, 5);
  expectSelfCentering(car);
  drive(car, {right:true}, 1);
  assert.equal(car.steering, -6);
});

test('automatic centering slows to a stop while maintaining low speed across frame rates', () => {
  const times = [30, 60, 144].map(hz => {
    const cruisingSpeed = 3.65;
    const car = {...createDrive(), steering:90, speed:cruisingSpeed};
    let rate = 180;
    let frames = 0;
    while (car.steering > 0 && frames < 2*hz) {
      const before = car.steering;
      stepDrive(car, {accelerate:car.speed<cruisingSpeed}, 1/hz);
      const next = (before-car.steering)*hz;
      assert.ok(Math.abs(car.speed-cruisingSpeed)<.08);
      assert.ok(next > 0 && next < rate);
      rate = next;
      frames++;
    }
    assert.equal(car.steering,0);
    return frames/hz;
  });
  assert.ok(Math.max(...times)-Math.min(...times) <= 1/30);
});

test('points accrue only after each objective is passed, with safety awarded at the finish', () => {
  const car = {...atExit(), traffic:[]};
  assert.equal(lessonScore(car), 0);
  drive(car, {}, 60);
  assert.equal(lessonScore(car), 1);
  drive(car, {}, 60);
  assert.equal(lessonScore(car), 1);
  Object.assign(car, {x:-road.laneWidth/2, z:road.drivewayZ-4, heading:0, lookedLeft:true, lookedRight:true});
  drive(car, {accelerate:true}, 1);
  assert.equal(lessonScore(car), 2);
  drive(car, {accelerate:true}, 360);
  assert.equal(lessonScore(car), 4);
  assert.equal(lessonScore(createDrive()), 0);
});

test('skipped objectives and repeated collisions never cost earned points or award progress', () => {
  const car = {...createDrive(), stage:1, failed:new Set([0])};
  assert.equal(lessonScore(car), 0);
  car.stage = 2;
  assert.equal(lessonScore(car), 1);
  car.collisions = 3;
  car.failed.add(2);
  assert.equal(lessonScore(car), 1);
  car.stage = 3;
  assert.equal(lessonScore(car), 1);
});

test('a crash ends scoring without granting safety or unfinished objectives', () => {
  const car = {...createDrive(), crashed:true, stage:1, collisions:1};
  assert.equal(lessonScore(car), 1);
  assert.deepEqual(lessonPoints(car), [1,0,0,0]);
});

test('pending gap and safety stay unscored until resolved', () => {
  const car = {...createDrive(), stage:2, x:-road.laneWidth/2, heading:0, joining:true, turn:'left', lookedLeft:true, lookedRight:true};
  const vehicle = {braking:true, speed:1};
  car.mergeTraffic.add(vehicle);
  car.failed.add(1);
  assert.deepEqual(lessonPoints(car), [1,null,null,null]);
  assert.equal(lessonScore(car), 1);
  vehicle.braking = false;
  assert.deepEqual(lessonPoints(car), [1,0,null,null]);
  vehicle.speed = 0;
  stepDrive(car, {}, 1/60);
  assert.equal(lessonScore(car), 2);
  assert.deepEqual(lessonPoints(car), [1,1,null,null]);
});
