import {advanceLesson, initialWalkers} from './lesson-engine.js';
export {lineDistance, mergePending, lessonPoints, lessonScore} from './lesson-engine.js';
import { constants, simulation, road, simulate, trafficDriver, mouseDragTurn } from './drive-engine.js';
export { bindCockpitMouse, simulation, mouseDragTurn, startMouseDrag, moveMouseDrag, meterWidth, road } from './drive-engine.js';

const [carHalfLength, , steeringLock] = constants;
const laneCenter = road.laneWidth / 2;

export const parkedVehicles = [
  { x: -12.5, z: road.drivewayZ - 4.1, heading: Math.PI },
  { x: -9.95, z: road.drivewayZ + 4.1, heading: 0 },
];

// Leave room behind the following car on the existing neighbourhood road.
export const signalLine = -66;
// The gap between the two houses at z = -44 and -59.
export const branchZ = -51.5;
export const arrowLine = branchZ + 7;

export function lessonFromSearch(search) {
  const id = new URLSearchParams(search).get('lesson');
  return ['parking', 'signal', 'straight', 'right', 'green-right', 'rural', 'etc', 'uturn'].includes(id) ? id : 'parking';
}

export function speedAdvice(lesson, {stage, speed}) {
  const limit = lesson === 'signal' ? 40 : lesson === 'rural' ? 30
    : lesson === 'etc' && stage < 2 ? 20 : null;
  return limit === null ? null : {limit, exceeded: Math.abs(speed) > limit / 3.6};
}

function uturnTraffic() {
  const {laneWidth,stopLine,sideStopOffset,queueGap}=road.uturn;
  // Leave a small gap between the lead car's bumper and each stop line.
  const crossStart=2*laneWidth+sideStopOffset+carHalfLength+.2;
  const opposingStart=stopLine+carHalfLength+.2;
  const driver={cruise:6.4,yields:false,emergencyGap:0,deceleration:4};
  return [
    ...Array.from({length:3},(_,i)=>({
      x:crossStart+i*queueGap,z:laneWidth/2,heading:Math.PI/2,turnsLeft:true
    })),
    {x:laneWidth/2,z:-opposingStart,heading:Math.PI},
    {x:1.5*laneWidth,z:-opposingStart,heading:Math.PI},
    {x:1.5*laneWidth,z:-opposingStart-queueGap,heading:Math.PI},
  ].map(vehicle=>({...vehicle,speed:0,braking:true,driver}));
}

export function trafficTurnSignal(state, vehicle) {
  // Use the scripted manoeuvre while a car is waiting as well as while it turns.
  if (state.uturn && vehicle.turnsLeft) {
    return vehicle.x <= 28 && vehicle.heading < Math.PI - .02 ? 'left' : null;
  }
  if (Math.abs(vehicle.route) !== 2) return null;
  const approach = Math.sign(vehicle.route);
  const exitHeading = -approach * Math.PI / 2;
  return approach * vehicle.z <= 25 && Math.abs(vehicle.heading - exitHeading) > .02
    ? 'right' : null;
}

function advanceUturnLights(car,dt) {
  const light=car.light;
  if (!light.elapsed && car.z>road.uturn.pocketFull+8) return;
  light.elapsed+=dt;
  const time=light.elapsed%47;
  light.crossPhase=time<8 ? 'green' : time<11 ? 'yellow' : 'red';
  // Traffic from the east can turn left alongside our right arrow.
  light.crossArrow=time>=28 && time<34 ? 'left' : null;
  const through=time>=12.5 && time<23.5;
  light.phase=time>=23.5 && time<26.5 ? 'yellow' : 'red';
  light.opposingPhase=through ? 'green' : light.phase;
  light.arrow=through ? 'straight' : time>=28 && time<44 ? 'right' : null;
}

export function createDrive(random = Math.random, lesson = 'parking') {
  const greenRight = lesson === 'green-right';
  const arrows = lesson === 'right' || lesson === 'straight';
  const car = {
    x: road.startX, z: road.drivewayZ, heading: -Math.PI / 2, speed: 0, steering: 0, crashed: false,
    curbImpact: null, rebound: 0, blockedPedal: 0, handbrake: false, reverseBlocked: false,
    lowSteeringSpeed: false,
    throttleTime: 0, stage: 0, stopped: 0, lookedLeft: false, lookedRight: false, joining: false,
    turn: null, mergeTraffic: new Set(), farTraffic: new Set(),
    farGap: true, crossedCenter: false, collisions: 0, contacts: new Set(),
    leftDistance: 0, failed: new Set(), event: '',
    signal: null, blinkTime: 0, blinkOn: false, turnStarted: false, signalLever: 0,
    trafficBlinkTime: 0,
    wiping: false, wiperPhase: 0, wiperLever: 0, wiperPulse: 0,
    traffic: lesson === 'uturn' || lesson === 'etc' || lesson === 'rural' || greenRight || arrows || lesson === 'signal' ? [] : [
      { x: -laneCenter, z: 33, speed: 6.2, heading: 0 },
      { x: laneCenter, z: -31, speed: 6.6, heading: Math.PI },
      { x: -laneCenter, z: -44, speed: 6.2, heading: 0 },
    ].map(vehicle => ({ ...vehicle, driver: trafficDriver(vehicle.speed, random) })),
  };
  if (lesson === 'uturn') {
    car.uturn = true;
    car.junction = {checks:Array(6).fill(null), reasons:[]};
    car.light = {phase:'red',opposingPhase:'red',crossPhase:'red',crossArrow:null,arrow:null,line:road.uturn.stopLine,elapsed:0};
    car.x = -road.uturn.laneWidth/2;
    car.z = road.uturn.start;
    car.heading = 0;
    car.traffic = uturnTraffic();
  }
  if (lesson === 'etc') {
    car.etc = road.etc.center;
    car.junction = {checks:Array(4).fill(null), reasons:[]};
    car.x=0;
    car.z=road.etc.start;
    car.heading=0;
  }
  if (lesson === 'rural') {
    car.rural = true;
    car.junction = {checks:Array(7).fill(null), reasons:[], looking:0};
    // Left-hand traffic: from the right in the near lane, from the left in the far lane.
    const [first,second] = road.rural.stops;
    car.traffic = [[first,-1,38,6.4],[second,-1,38,6.4],[second,1,50,5.6]]
      .map(([line,side,start,cruise])=>({
        x:-side*start, z:line-3.4-side*1.15, heading:-side*Math.PI/2,
        route:side*3, speed:0, driver:{cruise,yields:false,emergencyGap:0,deceleration:4},
      }));
    car.x = -laneCenter;
    car.z = road.rural.start;
    car.heading = 0;
  }
  if (arrows || lesson === 'signal') {
    // The arrow exercises share the wider junction asset. Its nearest
    // painted stop-line edge is at z=8 and the through lane is centred at x=-3.
    const line = arrows ? 8 : signalLine;
    const approachDistance = lesson === 'right' ? 60 : arrows ? 22 : 90;
    car.x = arrows ? -3 : -laneCenter;
    car.z = line + carHalfLength + approachDistance;
    car.heading = 0;
    car.light = {line, phase:'red', elapsed:0};
    if (arrows) Object.assign(car.light, {route:lesson, branch:0, arrow:null});
  }
  if (lesson === 'signal') {
    car.light.phase='green';
    car.light.earlyAmber=random()<.5;
    car.traffic=[[-8,4],[12,5]].map(([offset,route])=>({
      x:car.x,z:car.z+offset,heading:0,route,speed:0,
      driver:{cruise:40/3.6,yields:false,emergencyGap:1,deceleration:route===5 ? 6.12 : 4},
    }));
  }
  if (greenRight) {
    car.x = -3;
    car.z = 11 + carHalfLength + 60;
    car.heading = 0;
    car.light = {line:11, branch:0, phase:'green', opposingPhase:'green', crossPhase:'red', pedestrianPhase:'green', elapsed:0, arrow:null};
    car.crossTraffic = [1,-1].flatMap(sign=>[1.5,4.5].map(lane=>({
      x:-sign*(16+lane), z:-sign*lane, route:sign*3, heading:-sign*Math.PI/2,
      speed:0, braking:true, driver:trafficDriver(5.8,random),
    })));
    car.junction = {multilane:true, checks:Array(8).fill(null), reasons:[], looking:0, recent:0, entered:false, unsafe:false};
    car.traffic = [[3,-13.7],[6,-30.2]].map(([x,z])=>({
      x,z,route:-1,queueSlot:x===3,speed:0,heading:Math.PI,driver:trafficDriver(5.8,random),
    }));
    car.pedestrians = initialWalkers();
    car.pedestrian = car.pedestrians[0];
  }
  if (lesson === 'right') {
    car.junction = {
      checks:Array(7).fill(null), reasons:[], looking:0, recent:0, entered:false, unsafe:false,
    };
    // Signed route IDs in the Wasm buffer: through (1), right (2), opposing (-).
    car.traffic = [
      [-3,10.7,1,0,5.8], [3,-10.7,-1,0,5.8], [0,-10.7,-2,0,4],
      [0,car.z+25+random()*6,2,5.4,5.4],
    ].map(([x,z,route,speed,cruise])=>({
      x,z,route,speed,heading:route<0 ? Math.PI : 0,driver:trafficDriver(cruise,random),
    }));
  }
  return car;
}

export function steeringMeter(car, drag, keyboardDirection) {
  const angle = car.steering / steeringLock;
  const input = drag ? Math.max(-1, Math.min(1, drag.turn)) : keyboardDirection;
  const direction = input > 0 ? '左' : '右';
  const keyboardRate = simulation.exports.keyboard_steering_rate(car.speed, car.lowSteeringSpeed);
  let label;
  if (drag) {
    const reached = Math.abs(angle - input) < 1e-9;
    const rate = Math.round(Math.abs(drag.rate ?? 0) * 2) / 2;
    const target = Math.round(Math.abs(input) * 100);
    if (!input) label = reached ? '正中保持' : `回中 ${rate}°/s`;
    else {
      const status = reached ? '保持' : `${rate}°/s`;
      label = `${direction} ${target}% · ${status}`;
    }
  } else if (!input) {
    const rate = Math.round(simulation.exports.centering_rate(car.speed, car.steering));
    label = !angle ? `${car.lowSteeringSpeed ? '低速' : '高速'} · ${keyboardRate}°/s`
      : !car.speed ? '保持' : `回正 ${rate || '<1'}°/s`;
  } else if (angle === Math.sign(input)) {
    label = `${direction} 已打滿`;
  } else {
    label = `${direction} ${keyboardRate}°/s`;
  }
  return {angle, input, label};
}

function approach(value, goal, amount) {
  return value + Math.sign(goal - value) * Math.min(Math.abs(goal - value), amount);
}

function updateStalks(car, input, dt) {
  if (input.signalCenter || input.ShiftRight || input.ControlRight) {
    const selected = input.ShiftRight ? 'left' : 'right';
    car.signal = input.signalCenter || selected === car.signal ? null : selected;
    car.turnStarted = false;
    car.blinkTime = 0;
  }
  const angle = car.signal === 'left' ? car.steering : -car.steering;
  if (car.signal && angle >= 90) car.turnStarted = true;
  if (car.turnStarted && angle <= 20) {
    car.signal = null;
    car.turnStarted = false;
  }
  car.blinkTime = (car.blinkTime + dt) % 0.8;
  car.blinkOn = Boolean(car.signal) && car.blinkTime < 0.4;
  const level = car.signal === 'left' ? 1 : car.signal === 'right' ? -1 : 0;
  car.signalLever = approach(car.signalLever, level, dt * 9);

  if (input.wiperOn || input.wiperOff) {
    car.wiping = Boolean(input.wiperOn && !input.wiperOff);
    car.wiperPulse = 0.22;
  }
  const pulse = car.wiperPulse > 0 ? (car.wiping ? 1 : -1) : 0;
  car.wiperLever = approach(car.wiperLever, pulse, dt * 9);
  car.wiperPulse = Math.max(0, car.wiperPulse - dt);
  if (car.wiping || car.wiperPhase > 0) {
    car.wiperPhase += dt / 1.4;
    if (car.wiperPhase >= 1) car.wiperPhase = car.wiping ? car.wiperPhase - 1 : 0;
  }
}

export function advanceDrive(car, input, elapsed, drag = null) {
  if (!Number.isFinite(elapsed) || elapsed < 0) return;
  // Consume the whole frame, keeping each physics step at most 1/60 second.
  const steps = Math.max(1, Math.ceil(elapsed * 60));
  const dt = elapsed / steps;
  const stepInput = {...input};
  let event = '';
  for (let i = 0; i < steps && !car.crashed && car.stage !== 3; i++) {
    if (drag) stepInput.mouseTurn = mouseDragTurn(drag, car.steering, dt);
    stepDrive(car, stepInput, dt);
    if (car.event) event = car.event;
    // Button presses apply once. Held pedals, steering and glances persist.
    if (i === 0) {
      for (const action of ['toggleHandbrake', 'toggleSteeringSpeed', 'ShiftRight',
        'ControlRight', 'signalCenter', 'wiperOn', 'wiperOff']) {
        delete stepInput[action];
      }
    }
  }
  car.event = event;
}

export function stepDrive(car, input, dt) {
  if (car.crashed || car.stage === 3) return;
  car.event = '';
  car.trafficBlinkTime = (car.trafficBlinkTime + dt) % .8;
  if (input.toggleHandbrake) car.handbrake = !car.handbrake;
  if (input.toggleSteeringSpeed) car.lowSteeringSpeed = !car.lowSteeringSpeed;
  const previous = car.collisions;
  if (car.uturn) advanceUturnLights(car,dt);
  const frame = simulate(car, car.junction || car.rural || car.light?.route ? [] : parkedVehicles, input, dt);
  if (!car.crashed) {
    updateStalks(car, input, dt);
    advanceLesson(car, input, dt, frame);
  }
  if (car.pedestrian && car.crashed && car.junction.pedestrianHit) return;
  if ((car.light || car.rural || car.etc || car.uturn) && car.curbImpact?.age === 0) {
    car.collisions++;
    car.event = '碰到路緣，本關安全項目 0 分。請鬆開踏板再調整方向。';
  } else if (car.collisions !== previous) {
    car.event = car.crashed
      ? '與道路車輛發生碰撞，本次練習失敗。'
      : '撞到停放車輛，請確認周圍後倒車或調整方向。';
  }
}
