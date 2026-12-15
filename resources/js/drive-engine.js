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
const vehicleSize = 14;
let view;
function memory() {
  if (view?.buffer !== engine.memory.buffer) view = new Float64Array(engine.memory.buffer);
  return view;
}

// Keep raw offsets so even a small retreat beyond full lock cancels the boost.
export function updateDragTarget(drag, turn) {
  const side = Math.sign(turn);
  if (side && drag.lastSide && side !== drag.lastSide) {
    drag.counter = true;
  } else if (Math.abs(turn) < Math.abs(drag.previousTurn ?? 0)) {
    drag.counter = false;
  }
  if (side) drag.lastSide = side;
  drag.previousTurn = drag.turn = turn;
}

export function mouseDragTurn(drag, steering, dt) {
  if (drag.previousTurn !== drag.turn) updateDragTarget(drag, drag.turn);
  const next = engine.mouse(drag.turn, steering, dt, Boolean(drag.counter));
  if (Math.abs(next - Math.max(-1, Math.min(1, drag.turn))) < 1e-9) {
    drag.counter = false;
    if (!drag.turn) drag.lastSide = 0;
  }
  return next;
}

export function mouseRate(turn, counter = false) {
  return engine.mouse_rate(turn, counter);
}

export function trafficDriver(cruise, random = Math.random) {
  const p = engine.driver(random(), random(), random()) / 8;
  const data = memory();
  return { cruise, yields: Boolean(data[p]), emergencyGap: data[p+1], deceleration: data[p+2] };
}

export function simulate(car, parked, input, dt) {
  const count = parked.length + car.traffic.length;
  const base = engine.prepare(count) / 8;
  const data = memory();
  // Vehicle in src/drive_wasm.rs. Put parked cars first for collision priority.
  for (let i = 0, p = base; i < count; i++, p += vehicleSize) {
    const moving = i >= parked.length;
    const v = moving ? car.traffic[i - parked.length] : parked[i];
    const driver = moving ? (v.driver ??= trafficDriver(v.speed)) : null;
    data[p] = v.x;
    data[p+1] = v.z;
    data[p+2] = v.heading;
    data[p+10] = Number(car.contacts.has(v));
    if (!moving) continue;
    data[p+3] = v.speed;
    data[p+4] = driver.cruise;
    data[p+5] = Number(driver.yields);
    data[p+6] = driver.emergencyGap;
    data[p+7] = driver.deceleration;
    data[p+8] = v.wait ?? 0;
    data[p+9] = Number(Boolean(v.passedWait));
    data[p+11] = data[p+12] = data[p+13] = 0;
  }

  const pedal = input.handbrake ? 3 : input.brake ? 2 : input.accelerate ? 1 : 0;
  const turn = Number(Boolean(input.left)) - Number(Boolean(input.right));
  const result = engine.step(parked.length, car.x, car.z, car.heading, car.speed,
    car.steering, car.throttleTime, car.stage, pedal, turn, car.keyCounter, input.mouseTurn ?? NaN, dt) / 8;

  for (let i = 0, p = base; i < count; i++, p += vehicleSize) {
    const moving = i >= parked.length;
    const v = moving ? car.traffic[i - parked.length] : parked[i];
    if (!data[p+10]) car.contacts.delete(v);
    if (!moving || !data[p+11]) continue;
    v.z = data[p+1];
    v.speed = data[p+3];
    v.wait = data[p+8];
    v.passedWait = Boolean(data[p+9]);
    v.action = actions[data[p+11]];
    v.braking = Boolean(data[p+12]);
    if (data[p+13]) v.driver = trafficDriver(v.driver.cruise);
  }

  car.x = data[result];
  car.z = data[result+1];
  car.heading = data[result+2];
  car.speed = data[result+3];
  car.steering = data[result+4];
  car.throttleTime = data[result+5];
  const hit = data[result+8];
  if (hit >= 0) {
    car.crashed = hit >= parked.length;
    const obstacle = car.crashed ? car.traffic[hit-parked.length] : parked[hit];
    if (!car.contacts.has(obstacle)) {
      car.contacts.add(obstacle);
      car.collisions++;
    }
  }
  if (data[result+9]) car.event = '接近路緣，請倒車或調整方向。';
  return {forwardX:data[result+6], forwardZ:data[result+7]};
}
