import { constants, simulation, road, simulate, trafficDriver } from './drive-engine.js';
export { simulation, mouseDragTurn, startMouseDrag, moveMouseDrag, meterWidth, road } from './drive-engine.js';

const [carHalfLength, carHalfWidth, steeringLock, steeringRate, , keyCounterRate] = constants;
const laneCenter = road.laneWidth / 2;

export const parkedVehicles = [
  { x: -12.5, z: road.drivewayZ - 4.1, heading: Math.PI },
  { x: -9.95, z: road.drivewayZ + 4.1, heading: 0 },
];

export function createDrive(random = Math.random) {
  return {
    x: road.startX, z: road.drivewayZ, heading: -Math.PI / 2, speed: 0, steering: 0, crashed: false,
    curbImpact: null, rebound: 0, blockedPedal: 0,
    lastKeySide: 0, keyCounter: false,
    throttleTime: 0, stage: 0, stopped: 0, lookedLeft: false, lookedRight: false, joining: false,
    turn: null, mergeTraffic: new Set(), farTraffic: new Set(),
    farGap: true, crossedCenter: false, collisions: 0, contacts: new Set(),
    leftDistance: 0, failed: new Set(), event: '',
    signal: null, blinkTime: 0, blinkOn: false, turnStarted: false, signalLever: 0,
    wiping: false, wiperPhase: 0, wiperLever: 0, wiperPulse: 0,
    traffic: [
      { x: -laneCenter, z: 33, speed: 6.2, heading: 0 },
      { x: laneCenter, z: -31, speed: 6.6, heading: Math.PI },
      { x: -laneCenter, z: -44, speed: 6.2, heading: 0 },
    ].map(vehicle => ({ ...vehicle, driver: trafficDriver(vehicle.speed, random) })),
  };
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

export function lessonScore(car) {
  return 4 - car.failed.size - Number(car.collisions > 0);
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
  const {forwardX, forwardZ} = simulate(car, parkedVehicles, input, dt);
  if (!side && car.steering === 0) car.lastKeySide = 0;
  if (car.steering === side * steeringLock || car.crashed) car.keyCounter = false;
  if (!car.crashed) advanceLesson(car, input, dt, forwardX, forwardZ);
  if (car.collisions !== previous) {
    car.event = car.crashed
      ? '與道路車輛發生碰撞，本次練習失敗。'
      : '撞到停放車輛，請確認周圍後倒車或調整方向。';
  }
}

function advanceLesson(car, input, dt, forwardX, forwardZ) {
  updateStalks(car, input, dt);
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
