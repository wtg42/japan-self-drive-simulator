import { constants, simulation, road, simulate, trafficDriver } from './drive-engine.js';
export { bindCockpitMouse, simulation, mouseDragTurn, startMouseDrag, moveMouseDrag, meterWidth, road } from './drive-engine.js';

const [carHalfLength, carHalfWidth, steeringLock, steeringRate, , keyCounterRate] = constants;
const laneCenter = road.laneWidth / 2;

export const parkedVehicles = [
  { x: -12.5, z: road.drivewayZ - 4.1, heading: Math.PI },
  { x: -9.95, z: road.drivewayZ + 4.1, heading: 0 },
];

export const signalLine = -30;
// The gap between the two houses at z = -44 and -59.
export const branchZ = -51.5;
export const arrowLine = branchZ + 7;

export function lessonFromSearch(search) {
  const id = new URLSearchParams(search).get('lesson');
  return ['parking', 'signal', 'straight', 'right', 'green-right'].includes(id) ? id : 'parking';
}

export function createDrive(random = Math.random, lesson = 'parking') {
  const greenRight = lesson === 'green-right';
  const arrows = lesson === 'right' || lesson === 'straight';
  const car = {
    x: road.startX, z: road.drivewayZ, heading: -Math.PI / 2, speed: 0, steering: 0, crashed: false,
    curbImpact: null, rebound: 0, blockedPedal: 0,
    lastKeySide: 0, keyCounter: false,
    throttleTime: 0, stage: 0, stopped: 0, lookedLeft: false, lookedRight: false, joining: false,
    turn: null, mergeTraffic: new Set(), farTraffic: new Set(),
    farGap: true, crossedCenter: false, collisions: 0, contacts: new Set(),
    leftDistance: 0, failed: new Set(), event: '',
    signal: null, blinkTime: 0, blinkOn: false, turnStarted: false, signalLever: 0,
    wiping: false, wiperPhase: 0, wiperLever: 0, wiperPulse: 0,
    traffic: greenRight || arrows || lesson === 'signal' ? [] : [
      { x: -laneCenter, z: 33, speed: 6.2, heading: 0 },
      { x: laneCenter, z: -31, speed: 6.6, heading: Math.PI },
      { x: -laneCenter, z: -44, speed: 6.2, heading: 0 },
    ].map(vehicle => ({ ...vehicle, driver: trafficDriver(vehicle.speed, random) })),
  };
  if (arrows || lesson === 'signal') {
    const line = arrows ? arrowLine : signalLine;
    car.x = -laneCenter;
    car.z = line + carHalfLength + 22;
    car.heading = 0;
    car.light = {line, phase:'red', elapsed:0};
    if (arrows) Object.assign(car.light, {route:lesson, branch:branchZ, arrow:null});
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
    car.pedestrians = crossingRoutes.map(({x,direction},index)=>({
      x, direction, z:-direction*6.6, visible:index===0, yieldRequired:index===0,
    }));
    car.pedestrian = car.pedestrians[0];
  }
  if (lesson === 'right') {
    car.x = -3;
    car.light.line = 8;
    car.light.branch = 0;
    car.z = car.light.line + carHalfLength + 60;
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
    label = !angle ? '無輸入' : !car.speed ? '保持' : `回正 ${rate || '<1'}°/s`;
  } else if (angle === Math.sign(input)) {
    label = `${direction} 已打滿`;
  } else if (car.keyCounter) {
    label = `${direction} 反打 ${keyCounterRate}°/s`;
  } else {
    label = `${direction} ${steeringRate}°/s`;
  }
  return {angle, input, label};
}

function approach(value, goal, amount) {
  return value + Math.sign(goal - value) * Math.min(Math.abs(goal - value), amount);
}

function failObjective(car, reason) {
  if (car.failed.has(car.stage)) return;
  car.failed.add(car.stage);
  car.event = `未通過・${reason}`;
}

// Remember the actual vehicles so one stopping cannot excuse another still moving.
function recordApproaches(car, far) {
  const approaching = far ? car.farTraffic : car.mergeTraffic;
  for (const vehicle of car.traffic) {
    if ((vehicle.x > 0) !== far || vehicle.speed === 0) continue;
    const upstream = (vehicle.z - road.drivewayZ) * (far ? -1 : 1);
    if (upstream >= -5 && upstream <= 14) approaching.add(vehicle);
  }
  car.farGap = car.farTraffic.size === 0;
}

function resolveStops(car) {
  for (const vehicle of car.farTraffic) {
    if (vehicle.speed === 0) car.farTraffic.delete(vehicle);
  }
  car.farGap = car.farTraffic.size === 0;
  if (!car.mergeTraffic.size) return;
  for (const vehicle of car.mergeTraffic) {
    if (vehicle.speed === 0) car.mergeTraffic.delete(vehicle);
  }
  if (!car.mergeTraffic.size) {
    car.failed.delete(1);
    car.event = '來車已停穩，車距判定通過。';
  }
}

export function mergePending(car) {
  if (!car.mergeTraffic.size || car.crashed || car.stage === 3) return false;
  if (car.stage === 1) return true;
  for (const vehicle of car.mergeTraffic) {
    if (vehicle.braking) return true;
  }
  return false;
}

// null means the outcome is still open. A completed item can earn at most one point.
export function lessonPoints(car) {
  if (car.junction) {
    const safety = car.collisions || car.crashed ? 0 : car.stage === 3 ? 1 : null;
    return [...car.junction.checks,safety];
  }
  const points = [0, 1, 2].map(index => {
    if (index === 1 && mergePending(car)) return null;
    if (car.failed.has(index)) return 0;
    if (index < car.stage) return 1;
    return car.crashed ? 0 : null;
  });
  points.push(car.collisions || car.crashed ? 0 : car.stage === 3 ? 1 : null);
  return points;
}

export function lessonScore(car) {
  return lessonPoints(car).filter(point => point === 1).length;
}

function updateStalks(car, input, dt) {
  if (input.ShiftRight || input.ControlRight) {
    const selected = input.ShiftRight ? 'left' : 'right';
    car.signal = selected === car.signal ? null : selected;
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

  if (input.ShiftLeft || input.ControlLeft) {
    car.wiping = Boolean(input.ShiftLeft);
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

export function stepDrive(car, input, dt) {
  if (car.crashed || car.stage === 3) return;
  car.event = '';
  const previous = car.collisions;
  // Remember the last side during the brief gap between two key presses.
  const side = Number(Boolean(input.left)) - Number(Boolean(input.right));
  if (input.mouseTurn !== undefined) {
    car.lastKeySide = 0;
    car.keyCounter = false;
  } else if (!side) {
    car.keyCounter = false;
  } else if (side !== car.lastKeySide) {
    car.keyCounter = car.lastKeySide === -side;
    car.lastKeySide = side;
  }
  const {forwardX, forwardZ} = simulate(car, car.junction ? [] : parkedVehicles, input, dt);
  if (!side && car.steering === 0) car.lastKeySide = 0;
  if (car.steering === side * steeringLock || car.crashed) car.keyCounter = false;
  if (!car.crashed) {
    updateStalks(car, input, dt);
    if (car.pedestrian) advanceGreenTurn(car, input, dt, forwardX, forwardZ);
    else if (car.junction) advanceJunction(car, input, dt, forwardX, forwardZ);
    else if (car.light) advanceSignal(car, dt, forwardZ);
    else advanceLesson(car, input, dt, forwardX, forwardZ);
  }
  if (car.pedestrian && car.crashed && car.junction.pedestrianHit) return;
  if (car.light && car.curbImpact?.age === 0) {
    car.collisions++;
    car.event = '碰到路緣，本關安全項目 0 分。請鬆開踏板再調整方向。';
  } else if (car.collisions !== previous) {
    car.event = car.crashed
      ? '與道路車輛發生碰撞，本次練習失敗。'
      : '撞到停放車輛，請確認周圍後倒車或調整方向。';
  }
}

function advanceLesson(car, input, dt, forwardX, forwardZ) {
  const noseX = car.x - Math.sin(car.heading) * carHalfLength;
  if (car.stage === 0) {
    if (Math.max(noseX, car.x + carHalfWidth) > road.stopX + 0.06) {
      failObjective(car, '未在停止線前停穩，請確認左右來車。');
      car.stage = 1;
      return;
    }
    const atLine = noseX > road.stopX - 1.1 && forwardX > 0.87
      && Math.abs(car.z - road.drivewayZ) < road.drivewayWidth / 2 - 0.6;
    car.stopped = atLine && car.speed === 0 ? car.stopped + dt : 0;
    if (car.stopped >= 1) {
      car.stage = 1;
      car.event = '已停穩。請看左、看右，確認安全後可左轉或右轉。';
    }
    return;
  }

  if (car.stage === 1 && !car.joining) {
    if (car.speed === 0) {
      car.lookedLeft ||= Boolean(input.lookLeft);
      car.lookedRight ||= Boolean(input.lookRight);
    }
    if (Math.max(noseX, car.x + carHalfWidth) >= -road.laneWidth + 0.08) {
      if (!(car.lookedLeft && car.lookedRight)) {
        failObjective(car, '駛入道路前未確認左右來車。');
      } else {
        recordApproaches(car, false);
        if (car.mergeTraffic.size) {
          car.failed.add(1);
          car.event = '來車仍在移動，請留意車距。';
        }
      }
      // Save the gap at entry, before we know which turn the driver will take.
      recordApproaches(car, true);
      car.joining = true;
    }
  }

  // A vehicle can approach while the driver waits across the near lane.
  if (car.stage === 1 && !car.crossedCenter && noseX >= 0) {
    car.crossedCenter = true;
    recordApproaches(car, true);
  }

  if (car.joining && (car.mergeTraffic.size || car.farTraffic.size)) resolveStops(car);

  // Turning right reverses both the travel direction and the left lane.
  const right = car.stage === 1 ? forwardZ > 0 : car.turn === 'right';
  const sign = right ? 1 : -1;
  const lateral = sign * car.x;
  const inLane = lateral >= carHalfWidth - .10 && lateral <= road.laneWidth - carHalfWidth + .08;
  const aligned = sign * forwardZ > .94;
  if (car.stage === 1 && inLane && aligned && car.speed > 0) {
    car.turn = right ? 'right' : 'left';
    if (right && !car.farGap && car.lookedLeft && car.lookedRight) {
      for (const vehicle of car.farTraffic) car.mergeTraffic.add(vehicle);
      car.failed.add(1);
      car.event = '右轉時遠側來車仍在移動，請留意車距。';
    }
    car.farTraffic.clear();
    car.stage = 2;
    if (!car.failed.has(1)) car.event = `已${right ? '右' : '左'}轉，請沿左側車道繼續前進。`;
  } else if (car.stage === 2) {
    if (inLane && aligned && car.speed > 0) {
      car.leftDistance += sign * forwardZ * car.speed * dt;
      if (car.leftDistance >= 18) car.stage = 3;
    } else if (lateral <= carHalfWidth - .10) {
      failObjective(car, '偏離左側車道，請回到左側繼續行駛。');
    }
  }
}


export function lineDistance(car) {
  // Measure the leading corner, including when the driver approaches at an angle.
  return car.z - car.light.line - carHalfLength * Math.abs(Math.cos(car.heading))
    - carHalfWidth * Math.abs(Math.sin(car.heading));
}

function updateLights(light, dt) {
  light.elapsed += dt;
  const time = light.elapsed + 1e-9 - 4;
  if (!light.route) {
    const cycle = time % 21;
    light.phase = time < 0 ? 'red' : cycle < 12 ? 'green' : cycle < 15 ? 'yellow' : 'red';
    return;
  }
  // Both arrows have a yellow transition and an all-red clearance interval.
  const cycle = time % 27;
  light.arrow = time < 0 ? null : cycle < 8 ? 'straight' : cycle >= 12 && cycle < 20 ? 'right' : null;
  light.phase = (cycle >= 8 && cycle < 11) || (cycle >= 20 && cycle < 23) ? 'yellow' : 'red';
}

function gradeExit(car, inLane, straight) {
  const light = car.light;
  if (light.route && car.x >= 4) {
    failObjective(car, '未依指定方向行駛。');
    if (light.entryArrow !== 'right') car.failed.add(1);
    car.stage = 3;
    return;
  }
  if (!inLane) failObjective(car, '偏離左側車道，請靠左繼續直行。');
  if (inLane && straight && car.speed > 0) {
    car.leftDistance = Math.max(car.leftDistance, light.line + carHalfLength - car.z);
    if (car.leftDistance >= 18) car.stage = 3;
  }
}

function advanceSignal(car, dt, forwardZ) {
  const light = car.light;
  const distance = lineDistance(car);
  const inLane = Math.abs(car.x + laneCenter) <= laneCenter - carHalfWidth + .08;
  const straight = forwardZ < -.94;
  // The first red waits for the learner. Further cycles continue without input.
  if (car.stage > 0) updateLights(light, dt);
  if (car.stage === 0) {
    const stopped = distance >= 0 && distance <= 2 && inLane && straight && car.speed === 0;
    car.stopped = stopped ? car.stopped + dt : 0;
    if (car.stopped >= 1 - 1e-9) {
      car.stage = 1;
      car.event = light.route ? '已停穩，請判讀下排箭頭。' : '已停穩，請等綠燈再直行。';
    } else if (distance < 0) {
      failObjective(car, '未在停止線前停穩。');
      car.stage = 1;
    }
  }
  if (car.stage === 1 && distance < 0) {
    light.entryArrow = light.arrow;
    const allowed = light.route ? light.entryArrow === light.route : light.phase === 'green';
    if (!allowed) {
      failObjective(car, light.route ? '越線時號誌未開放指定方向。' : '未等綠燈就越線，請靠左繼續直行。');
    } else {
      car.event = '通過停止線，請沿左側車道直行。';
    }
    car.stage = 2;
  }
  if (car.stage === 2) gradeExit(car, inLane, straight);
}


// Record each observation at the decision point, never retroactively.
function assess(car, index, passed, reason) {
  const {checks,reasons} = car.junction;
  if (checks[index] !== null) return;
  checks[index] = Number(passed);
  if (!passed) {
    reasons[index] = reason;
    car.failed.add(index);
    car.event = reason;
  }
}

function checkLaneChange(car, input, dt, forwardX, forwardZ, distance, inPocket, follower) {
  const j = car.junction;
  const aligned = forwardZ < -.94;
  const edge = car.x + Math.abs(forwardZ)*carHalfWidth + Math.abs(forwardX)*carHalfLength;
  if (!j.entered) {
    j.looking = input.lookRight && !input.lookLeft ? j.looking + dt : 0;
    j.recent = j.looking >= .35 ? 5 : Math.max(0,j.recent-dt);
    if (distance <= 59) assess(car,0,Math.abs(car.x+3)<=.72 && aligned,'起步時未沿直行車道前進。');
    if (edge >= -1.5 || distance < 0) {
      j.entered = true;
      assess(car,0,false,'起步後太早偏離直行車道。');
      assess(car,1,car.signal==='right','切入前未開啟右方向燈。');
      assess(car,2,j.recent>0,'切入前未按住 E 確認右後方。');
    }
  }
  if (j.entered && j.checks[3] === null) {
    if (follower) {
      const gap = follower.z-car.z;
      const closing = Math.max(0,follower.speed-car.speed);
      j.unsafe ||= gap>=0 ? gap<6+closing*1.2 : -gap<5;
    }
    if (inPocket || distance<0) {
      assess(car,3,inPocket && !j.unsafe && distance>0,
        j.unsafe ? '切入時與右側車輛的間距不足。' : '越線前未完成變換車道。');
    }
  }
}

function advanceJunction(car, input, dt, forwardX, forwardZ) {
  const j = car.junction;
  const distance = lineDistance(car);
  const inPocket = Math.abs(car.x) <= .72;
  const aligned = forwardZ < -.94;
  const follower = car.traffic.find(v=>v.route===2);
  if (car.stage > 0) updateLights(car.light, dt);
  if (car.stage === 0) {
    checkLaneChange(car,input,dt,forwardX,forwardZ,distance,inPocket,follower);
    // If the faster car got ahead, allow a complete stop at the back of its queue.
    const queued = follower && follower.speed===0 && Math.abs(follower.z-10.15)<.1
      && car.z-follower.z>=2*carHalfLength && car.z-follower.z<=2*carHalfLength+3;
    const stopped = car.speed===0 && inPocket && aligned && distance>=0 && (distance<=2 || queued);
    car.stopped = stopped ? car.stopped+dt : 0;
    if (car.stopped>=1-1e-9 || distance<0) {
      assess(car,4,distance>=0,'越線前未在右轉道白線或車隊後停穩一秒。');
      car.stage=1;
      if (distance>=0) car.event='已停穩，請判讀箭頭，留意前車。';
    }
  }
  if (car.stage===1 && distance<0) {
    car.light.entryArrow = car.light.arrow;
    assess(car,5,inPocket && car.light.arrow==='right',
      !inPocket ? '從錯誤車道越線。' : '首次越線時右轉箭頭尚未亮起。');
    car.stage=2;
  }
  if (car.stage===2) {
    if (car.x>5 && car.z>-.7) assess(car,6,false,'右轉時進入支路對向車道。');
    if (car.z < -5 || car.x < -5 || car.x >= 10) {
      // A right arrow never authorizes a straight or left exit.
      if (car.x < 10 && j.checks[5] === 1) {
        j.checks[5]=0;
        j.reasons[5]='右轉箭頭亮起時只能右轉。';
        car.failed.add(5);
      }
      const correct = car.x>=10 && forwardX>.94 && Math.abs(car.z+1.5)<=.8;
      assess(car,6,correct,car.x<10 ? '未依指定方向右轉。' : '右轉後未在左側車道轉正。');
      car.stage=3;
    }
  }
}

// The moving vehicles use the same 5.8 m/s cruise speed in Wasm. Wrap
// beyond the junction so each returns to the same lane after one cycle.
const halfCycle = 32;
const cycleSeconds = halfCycle*2;
function vehiclePhase(t) {
  return t<27 ? 'green' : t<30 ? 'yellow' : 'red';
}
const crossingX = 10.43;
const crossingRoutes = [
  {x:crossingX,     direction:-1, start:5.4, speed:.88},
  {x:crossingX+.67, direction: 1, start:6.4, speed:1.17},
  {x:crossingX-.67, direction:-1, start:8.5, speed:1.25},
  {x:crossingX,     direction:-1, start:10.5, speed:1.26},
];

function advanceCrossing(car,dt) {
  car.light.elapsed += dt;
  const elapsed = car.light.elapsed;
  const time = (elapsed+1e-9) % cycleSeconds;
  const light = car.light;
  const phase = vehiclePhase(time);
  if (phase==='yellow' && light.phase==='green') {
    // Estimate whether stopping was possible at the onset of amber.
    const speed = Math.max(0,car.speed);
    car.junction.committed = speed>0 && lineDistance(car)<speed*.7+speed**2/(2*4);
  }
  if (phase==='green' && light.phase==='red') {
    for (const v of car.crossTraffic) {
      v.x=-Math.sign(v.route)*(16+Math.abs(v.z));
      v.speed=0;
      v.braking=true;
    }
  }
  light.phase = phase;
  light.crossPhase = vehiclePhase((time+halfCycle)%cycleSeconds);
  light.opposingPhase = time<21 ? 'green' : time<24 ? 'yellow' : 'red';
  light.pedestrianPhase = time<17 ? 'green' : time<21 ? 'flashing' : 'red';
  // A second wave with short, tempting gaps. Enter from the distant end
  // of the road, not at the stop line. Reuse each vehicle on later rounds.
  if (elapsed>=6 && !car.junction.secondWave) {
    car.junction.secondWave=true;
    for (const [x,arrival] of [[3,18.9],[6,21],[3,24.5]]) {
      const speed=5.8;
      car.traffic.push({x,z:(elapsed-arrival)*speed,queueSlot:arrival===24.5,route:-1,speed,heading:Math.PI,
        driver:trafficDriver(speed,()=>.5)});
    }
  }
  for (const v of car.traffic) {
    if (v.z<=94) continue;
    // The car held on red leads the next wave. Recycle the previous leader
    // into the tail slot so the two never arrive together on the next green.
    if (v.queueSlot) v.z=(time-cycleSeconds-24.5)*v.driver.cruise;
    else v.z-=cycleSeconds*v.driver.cruise;
  }
  car.pedestrians.forEach((person,i)=>{
    const {start,speed,direction,x}=crossingRoutes[i];
    const returning = i===0 && time>cycleSeconds-6;
    const progress=((returning ? time-cycleSeconds : time)-start)*speed;
    person.z=direction*(Math.max(0,Math.min(13.2,progress))-6.6);
    person.yieldRequired=!returning && (i===0 || time>=start-1) && progress<12.9;
    // Approach and leave along the sidewalks instead of appearing on the stripes.
    const untilWait = i===0 ? (returning ? cycleSeconds-time : 0) : start-1-time;
    person.sidewalk = 1.35*(untilWait>0 ? -untilWait : Math.max(0,progress-13.2)/speed);
    person.visible = Math.abs(person.sidewalk)<7;
    person.x = x + Math.abs(person.sidewalk);
  });
}

function advanceGreenTurn(car, input, dt, forwardX, forwardZ) {
  const distance = lineDistance(car);
  if (car.light.elapsed > 0 || distance <= 8) advanceCrossing(car,dt);
  if (car.stage===0) {
    const inPocket = Math.abs(car.x)<=.72;
    checkLaneChange(car,input,dt,forwardX,forwardZ,distance,inPocket);
    if (distance>=0) return;
    const permitted = car.light.phase==='green' || (car.light.phase==='yellow' && car.junction.committed);
    assess(car,4,permitted && inPocket && car.signal==='right',
      !permitted ? (car.light.phase==='red' ? '紅燈時越過停止線。' : '黃燈亮起時仍能安全停車。')
      : !inPocket ? '未從右轉專用道進入路口。' : '進入路口前未開啟右方向燈。');
    car.stage=1;
  }
  const extent = Math.abs(forwardX)*carHalfLength + Math.abs(forwardZ)*carHalfWidth;
  const depth = Math.abs(forwardZ)*carHalfLength + Math.abs(forwardX)*carHalfWidth;
  for (const v of car.crossTraffic) {
    const gap = (car.x-v.x)*Math.sign(v.route)-extent-carHalfLength;
    if (v.speed>0 && gap>=0 && gap<3 && Math.abs(car.z-v.z)<depth+carHalfWidth) {
      v.speed=0;
      v.braking=true;
      car.speed=0;
      car.junction.blocked=true;
      car.junction.checks[4]=0;
      car.junction.reasons[4]='未及時淨空路口，迫使橫向來車停下。';
      car.failed.add(4);
      car.stage=3;
      return;
    }
  }
  const edge = car.x + extent;
  if (car.stage===1 && edge>=3-carHalfWidth) {
    const blocked = car.traffic.some(v=>v.z-carHalfLength<6 && v.z+carHalfLength+v.speed*3>=-6);
    assess(car,5,!blocked,'切過對向車道時，直行來車太近。');
    car.stage=2;
  }
  if (car.stage===2 && edge>=crossingX-2.35/2) {
    assess(car,6,!car.pedestrians.some(p=>p.yieldRequired),'行人準備或正在過街，請在斑馬線前停車禮讓。');
  }
  const contact = car.pedestrians.some(person=>{
    if (!person.visible) return false;
    const dx = person.x-car.x, dz = person.z-car.z;
    return Math.abs(dx*forwardX+dz*forwardZ)<=carHalfLength+.22 &&
      Math.abs(dx*forwardZ-dz*forwardX)<=carHalfWidth+.22;
  });
  if (contact) {
    car.crashed = true;
    car.speed = 0;
    car.collisions++;
    car.junction.pedestrianHit = true;
    car.event = '與行人碰撞，練習結束。';
    return;
  }
  if (car.x>8 && car.z>-.7) assess(car,7,false,'右轉時進入支路對向車道。');
  if (car.z < -7.5 || car.x < -8 || car.x >= 13) {
    const aligned = forwardX>.94 && [-1.5,-4.5].some(z=>Math.abs(car.z-z)<=.72);
    assess(car,7,car.x>=13 && aligned,
      car.x<13 ? '未依指定方向右轉。' : '右轉後請在任一同向車道內轉正。');
    car.stage=3;
  }
}
