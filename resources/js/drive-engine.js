import road from '../../assets/lesson_layout.json' with { type: 'json' };

export { road };

async function loadSimulation() {
  const url = new URL('../../target/drive.wasm', import.meta.url);
  let bytes;
  if (url.protocol === 'file:') {
    // Node unit tests use the same binary as Vite.
    const fs = 'node:fs/promises';
    bytes = await (await import(/* @vite-ignore */ fs)).readFile(url);
  } else {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`drive.wasm HTTP ${response.status}`);
    bytes = await response.arrayBuffer();
  }
  const {instance} = await WebAssembly.instantiate(bytes);
  instance.exports.configure(road.laneWidth, road.drivewayZ, road.drivewayWidth,
    road.lotLeft, road.lotRight, road.lotDepth, road.stopX, road.roadStartZ, road.roadEndZ);
  const {entry,exit,center,halfWidth,straightEnd,fork}=road.etc;
  instance.exports.configure_toll(entry,exit,center,halfWidth,straightEnd,fork);
  const {laneWidth,crossHalfWidth,pocketStart,pocketFull,stopLine,sideStopOffset,queueGap}=road.uturn;
  instance.exports.configure_uturn(laneWidth,crossHalfWidth,pocketStart,pocketFull,stopLine,sideStopOffset,queueGap);
  return instance;
}

export const simulation = await loadSimulation().catch(error => {
  if (typeof document === 'undefined') throw error;
  console.error(error);
  return null;
});
const engine = simulation?.exports;
export const constants = engine
  ? Array.from(new Float64Array(engine.memory.buffer, engine.constants(), 6)) : [];
const actions = [null, 'cruise', 'emergency', 'yield', 'follow'];

// This is a scratch view, never retained by a lesson. prepare() can grow Wasm memory.
const vehicleSize = 15;
let view;
function memory() {
  if (view?.buffer !== engine.memory.buffer) view = new Float64Array(engine.memory.buffer);
  return view;
}

// Fraction of the viewport shared by the visible track and the control range.
export const meterWidth = .62;

export function startMouseDrag(x, rect, hub) {
  const drag = {rate:0};
  moveMouseDrag(drag, x, rect, hub);
  return drag;
}

export function moveMouseDrag(drag, x, rect, hub) {
  if (!rect.width) return;
  const center = rect.left + rect.width * hub.x;
  const offset = (center - x) / (rect.width * meterWidth / 2);
  drag.clientX = x;
  drag.turn = Math.max(-1, Math.min(1, offset));
}

export function mouseDragTurn(drag, steering, dt) {
  const offset = engine.mouse(drag.turn, steering, dt, drag.rate ?? 0) / 8;
  const data = memory();
  drag.rate = data[offset + 1];
  return data[offset];
}

export function trafficDriver(cruise, random = Math.random) {
  const p = engine.driver(random(), random(), random()) / 8;
  const data = memory();
  return { cruise, yields: Boolean(data[p]), emergencyGap: data[p+1], deceleration: data[p+2] };
}

export function simulate(car, parked, input, dt) {
  const traffic = car.crossTraffic ? car.traffic.concat(car.crossTraffic) : car.traffic;
  const count = parked.length + traffic.length;
  const base = engine.prepare(count) / 8;
  const data = memory();
  // Vehicle in src/drive_wasm.rs. Put parked cars first for collision priority.
  for (let i = 0, p = base; i < count; i++, p += vehicleSize) {
    const moving = i >= parked.length;
    const v = moving ? traffic[i - parked.length] : parked[i];
    const driver = moving ? (v.driver ??= trafficDriver(v.speed)) : null;
    data[p] = v.x;
    data[p+1] = v.z;
    data[p+2] = v.heading;
    data[p+10] = Number(car.contacts.has(v));
    if (!moving) continue;
    data[p+14] = v.route ?? 0;
    data[p+3] = v.speed;
    data[p+4] = v.route===4 && car.light?.earlyAmber && car.light.phase==='yellow' ? 48/3.6 : driver.cruise;
    data[p+5] = Number(driver.yields);
    data[p+6] = driver.emergencyGap;
    data[p+7] = driver.deceleration;
    data[p+8] = v.wait ?? 0;
    data[p+9] = Number(Boolean(v.passedWait));
    data[p+11] = data[p+12] = data[p+13] = 0;
  }

  if (!input.reverse) car.reverseBlocked = false;
  else if (car.speed>0) car.reverseBlocked = true;
  const pedal = car.handbrake || input.handbrake ? 3 : input.brake ? 4
    : input.accelerate ? 1 : input.reverse && !car.reverseBlocked ? 2 : 0;
  // Holding the same pedal against an edge should cause only one impact.
  if (car.blockedPedal !== pedal) car.blockedPedal = 0;
  const activePedal = car.blockedPedal || car.rebound ? 0 : pedal;
  const turn = Number(Boolean(input.left)) - Number(Boolean(input.right));
  // Multilane phases: hold, through, cross. The last two have a variant
  // that holds opposing traffic at its own stop line during a staggered signal.
  let phase = car.uturn ? 11 : car.etc ? 10 : car.rural ? 9 : 0; // Dedicated straight road with no parking apron.
  if (car.junction?.multilane) {
    const stopOpposing = car.light.opposingPhase && car.light.opposingPhase!=='green';
    phase = car.light.elapsed===0 ? 4 : (car.light.crossPhase==='green' ? 6 : 5) + (stopOpposing ? 2 : 0);
  } else if (car.junction && !car.rural && !car.etc && !car.uturn) {
    phase = car.light.arrow==='straight' ? 2 : car.light.arrow==='right' ? 3 : 1;
  }
  const uturnFlow = car.uturn
    ? (car.light.opposingPhase==='green' ? 1
      : car.light.crossPhase==='green' || car.light.crossArrow==='left' ? 2 : 0) : 0;
  const result = engine.step(parked.length, car.x, car.z, car.heading, car.speed,
    car.steering, car.throttleTime, car.stage, activePedal, turn, car.lowSteeringSpeed, input.mouseTurn ?? NaN, dt, car.rebound, car.light?.branch ?? NaN, phase,
    Boolean(car.light?.followerExpectsPass), Boolean(car.light && !car.light.route && !car.junction),uturnFlow) / 8;

  for (let i = 0, p = base; i < count; i++, p += vehicleSize) {
    const moving = i >= parked.length;
    const v = moving ? traffic[i - parked.length] : parked[i];
    if (!data[p+10]) car.contacts.delete(v);
    if (!moving || !data[p+11]) continue;
    v.x = data[p];
    v.heading = data[p+2];
    v.z = data[p+1];
    v.speed = data[p+3];
    v.wait = data[p+8];
    v.passedWait = Boolean(data[p+9]);
    v.action = actions[data[p+11]];
    v.braking = Boolean(data[p+12]);
    if (data[p+13]) v.driver = trafficDriver(v.driver.cruise);
  }

  const backingUp = car.speed < 0 || activePedal === 2;
  car.x = data[result];
  car.z = data[result+1];
  car.heading = data[result+2];
  car.speed = data[result+3];
  car.steering = data[result+4];
  car.throttleTime = data[result+5];
  const hit = data[result+8];
  if (hit >= 0) {
    car.crashed = hit >= parked.length;
    const obstacle = car.crashed ? traffic[hit-parked.length] : parked[hit];
    if (!backingUp && obstacle?.route===5 && obstacle.z>car.z) car.rearImpact=true;
    if (!car.contacts.has(obstacle)) {
      car.contacts.add(obstacle);
      car.collisions++;
    }
  }
  car.rebound = data[result+10];
  const impactSpeed = data[result+9];
  if (impactSpeed) {
    car.curbImpact = {speed:impactSpeed, age:0};
    car.blockedPedal = impactSpeed > 0 ? 1 : 2;
    car.event = '碰到路緣，請鬆開踏板並調整方向。';
  } else if (car.curbImpact) {
    car.curbImpact.age += dt;
    if (car.curbImpact.age >= .36 || car.crashed) car.curbImpact = null;
  }
  return {forwardX:data[result+6], forwardZ:data[result+7], traffic, parked:parked.length};
}

export function bindCockpitMouse(view, getHub, pick, press) {
  const threshold = 10;
  let grip = null;
  function release() {
    view.style.cursor = '';
    if (!grip) return;
    const {id} = grip;
    grip = null;
    if (view.hasPointerCapture(id)) view.releasePointerCapture(id);
  }
  function hit(event, rect) {
    return pick((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
  }
  view.addEventListener('pointerdown', event => {
    if (grip || event.pointerType !== 'mouse' || event.button !== 0) return;
    const rect = view.getBoundingClientRect();
    const part = hit(event, rect);
    if (!part) return;
    event.preventDefault();
    view.setPointerCapture(event.pointerId);
    grip = {id:event.pointerId, part, x:event.clientX, y:event.clientY, wheel:null};
    if (part === 'wheel') {
      grip.wheel = startMouseDrag(event.clientX, rect, getHub());
      view.classList.add('hub-meter');
    }
    view.style.cursor = 'grabbing';
  });
  view.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse') return;
    const rect = view.getBoundingClientRect();
    if (!grip) {
      view.style.cursor = hit(event, rect) ? 'grab' : '';
      return;
    }
    if (event.pointerId !== grip.id) return;
    if (!(event.buttons & 1)) return release();
    if (grip.wheel) return moveMouseDrag(grip.wheel, event.clientX, rect, getHub());
    const dy = event.clientY - grip.y;
    if (Math.abs(event.clientX-grip.x) >= threshold) grip.moved = true;
    if (grip.fired || Math.abs(dy) < threshold) return;
    grip.fired = true;
    if (grip.part === 'signal') press(dy < 0 ? 'ShiftRight' : 'ControlRight');
    else press(dy < 0 ? 'wiperOn' : 'wiperOff');
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    view.addEventListener(name, event => {
      if (event.pointerId !== grip?.id) return;
      if (name === 'pointerup' && event.button === 0 && grip.part === 'signal'
          && !grip.fired && !grip.moved && Math.abs(event.clientX-grip.x) < threshold
          && Math.abs(event.clientY-grip.y) < threshold) {
        press('signalCenter');
      }
      release();
    });
  }
  return {release, get wheel() { return grip?.wheel ?? null; }};
}
