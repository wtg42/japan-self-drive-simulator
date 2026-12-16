import './game.css';
import {
  simulation, createDrive, lessonScore, mouseDragTurn, startMouseDrag, moveMouseDrag, meterWidth,
  steeringMeter, stepDrive,
} from './driving.js';
import { createScene } from './scene.js';

const find = (id) => document.getElementById(id);
const start = find('start');
const overlay = find('overlay');
const notice = find('notice');
const dialog = find('help-dialog');
const objectives = [...find('objectives').children];
const titles = objectives.map(item => item.querySelector('h3').textContent);
const speed = find('speed');
const wheelAngle = find('wheel-angle');
const meter = find('steering-meter');
const steeringInput = find('steering-input');
const controls = {
  KeyW: 'accelerate', ArrowUp: 'accelerate',
  KeyS: 'brake', ArrowDown: 'brake',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  Space: 'handbrake',
  KeyQ: 'lookLeft', KeyE: 'lookRight',
};
const stalkKeys = new Set(['ShiftLeft', 'ControlLeft', 'ShiftRight', 'ControlRight']);
const stalkPresses = new Set();
const keys = new Set();
const pointers = new Map();
const viewport = find('viewport');
let drag = null;
let lastTarget = 0;
let car = simulation ? createDrive() : null;
let render;
let hub = {x:.5, y:.87};
meter.style.setProperty('--meter-width', `${meterWidth * 100}%`);
let mode = 'ready';
const renderInterval = 1000 / 30;
let nextRenderTime = 0;
let lastTime = 0;
let hideNotice = 0;
let lastSpeed = '';
let otherView;

// Keep the modal controls independent of the simulation input.
function clearControls() {
  car.keyCounter = false;
  car.lastKeySide = 0;
  keys.clear();
  stalkPresses.clear();
  pointers.clear();
  releaseWheel();
  viewport.classList.remove('hub-meter');
}

function mergePending() {
  if (!car.mergeTraffic.size || car.crashed || car.stage === 3) return false;
  if (car.stage === 1) return true;
  for (const vehicle of car.mergeTraffic) {
    if (vehicle.braking) return true;
  }
  return false;
}

function updateProgress() {
  const safety = find('safety');
  safety.classList.toggle('failed', car.collisions > 0);
  safety.querySelector('strong').textContent = car.collisions ? '全程無碰撞・未通過' : '全程無碰撞';
  find('collision-count').textContent = `碰撞 ${car.collisions} 次`;
  find('progress').value = car.stage;
  find('progress-label').textContent = `${car.stage} / 3`;
  objectives.forEach((item, index) => {
    const pending = index === 1 && mergePending();
    const failed = car.failed.has(index) && !pending;
    const passed = index < car.stage && !failed && !pending;
    item.classList.toggle('done', passed);
    item.classList.toggle('failed', failed);
    item.querySelector('h3').textContent = pending ? `${titles[index]}・確認車距中` : failed ? `${titles[index]}・未通過` : titles[index];
    if (index === car.stage) item.setAttribute('aria-current', 'step');
    else item.removeAttribute('aria-current');
    item.firstElementChild.textContent = failed ? '×' : passed ? '✓' : String(index + 1);
  });
}

function showOverlay(title, description, action, kicker = '練習 01') {
  find('overlay-title').textContent = title;
  find('overlay-description').textContent = description;
  find('overlay-kicker').lastChild.textContent = ` ${kicker}`;
  start.textContent = action;
  overlay.hidden = false;
}

function message(text) {
  if (notice.textContent !== text) notice.textContent = text;
  hideNotice = lastTime + 3200;
}

function reset(play = false) {
  if (!render) return;
  car = createDrive();
  updateProgress();
  clearControls();
  notice.textContent = '';
  mode = play ? 'driving' : 'ready';
  if (play) overlay.hidden = true;
  else showOverlay('停車場出發', '駛到停車場出口，在停止線前停穩。', '開始練習 →');
}

function pause() {
  if (mode !== 'driving') return;
  clearControls();
  notice.textContent = '';
  mode = 'paused';
  showOverlay('練習暫停', '準備好後繼續這段路線。', '繼續練習 →');
}

function begin() {
  if (!render) return;
  if (mode === 'complete' || mode === 'crashed') reset(true);
  mode = 'driving';
  overlay.hidden = true;
  viewport.classList.add('hub-meter');
  start.blur();
  if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
}

start.addEventListener('click', begin);
find('reset').addEventListener('click', () => reset());
find('help').addEventListener('click', () => {
  otherView = mode === 'driving';
  pause();
  dialog.showModal();
});
dialog.addEventListener('close', () => {
  if (otherView) begin();
});
window.addEventListener('keydown', (event) => {
  if (dialog.open || event.altKey || event.metaKey) return;
  if (mode === 'driving' && stalkKeys.has(event.code)) {
    event.preventDefault();
    if (!event.repeat) stalkPresses.add(event.code);
    return;
  }
  if (event.ctrlKey) return;
  const action = controls[event.code];
  if (action && mode === 'driving') {
    if (event.code === 'Space' && document.activeElement instanceof HTMLButtonElement) return;
    event.preventDefault();
    keys.add(event.code);
  } else if (!event.repeat && render) {
    if (event.code === 'KeyR') reset();
    if (event.code === 'Escape') {
      if (mode === 'paused') begin();
      else pause();
    }
  }
});
window.addEventListener('keyup', (event) => {
  if (!keys.delete(event.code)) return;
  // A release and re-press can happen between two simulation frames.
  const action = controls[event.code];
  if ((action === 'left' || action === 'right') && ![...keys].some(key => controls[key] === action)) {
    car.keyCounter = false;
  }
});
window.addEventListener('blur', pause);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});

function releaseWheel() {
  if (!drag) return;
  const { id } = drag;
  drag = null;
  if (viewport.hasPointerCapture(id)) viewport.releasePointerCapture(id);
}

new ResizeObserver(() => {
  if (!drag) return;
  moveMouseDrag(drag, drag.clientX, viewport.getBoundingClientRect(), hub);
}).observe(viewport);

viewport.addEventListener('pointerdown', (event) => {
  if (mode !== 'driving' || event.pointerType !== 'mouse' || event.button !== 0) return;
  event.preventDefault();
  viewport.setPointerCapture(event.pointerId);
  drag = startMouseDrag(event.clientX, viewport.getBoundingClientRect(), hub);
  drag.id = event.pointerId;
  viewport.classList.add('hub-meter');
});

viewport.addEventListener('pointermove', (event) => {
  if (mode === 'driving' && event.pointerType === 'mouse') viewport.classList.add('hub-meter');
  if (event.pointerId !== drag?.id) return;
  if (!(event.buttons & 1)) return releaseWheel();
  const rect = viewport.getBoundingClientRect();
  moveMouseDrag(drag, event.clientX, rect, hub);
});

for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  viewport.addEventListener(name, (event) => {
    if (event.pointerId === drag?.id) releaseWheel();
  });
}

for (const button of find('touch-controls').querySelectorAll('button')) {
  button.addEventListener('pointerdown', (event) => {
    if (mode !== 'driving') return;
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, button.dataset.control);
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    button.addEventListener(name, (event) => pointers.delete(event.pointerId));
  }
}

function frame(time) {
  const dt = Math.min((time - lastTime) / 1000, 0.05);
  lastTime = time;
  let glance = 0;
  let steeringKeys = 0;
  if (mode === 'driving') {
    const input = { mouseTurn: drag ? mouseDragTurn(drag, car.steering, dt) : undefined };
    for (const code of stalkPresses) input[code] = true;
    stalkPresses.clear();
    for (const key of keys) input[controls[key]] = true;
    for (const action of pointers.values()) input[action] = true;
    steeringKeys = Number(Boolean(input.left)) - Number(Boolean(input.right));
    if (steeringKeys && !drag) viewport.classList.remove('hub-meter');
    glance = Number(Boolean(input.lookLeft)) - Number(Boolean(input.lookRight));
    const stage = car.stage;
    const pending = mergePending();
    const failures = car.failed.size;
    const collisions = car.collisions;
    const lookedLeft = car.lookedLeft;
    const lookedRight = car.lookedRight;
    stepDrive(car, input, dt);
    if (car.event) message(car.event);
    else if (lookedLeft !== car.lookedLeft || lookedRight !== car.lookedRight) {
      if (car.lookedLeft && car.lookedRight) message('已確認左右。左轉看近側，右轉等雙向都有空檔。');
      else if (car.lookedLeft) message('已看左，接著看右。');
      else message('已看右，接著看左。');
    }
    if (pending !== mergePending() || car.stage !== stage || car.failed.size !== failures || car.collisions !== collisions) updateProgress();
    if (car.crashed) {
      clearControls();
      mode = 'crashed';
      notice.textContent = '';
      showOverlay('發生碰撞', '與道路車輛相撞，本次練習已結束。', '重新練習 →', '練習失敗');
    } else if (car.stage === 3) {
      clearControls();
      mode = 'complete';
      notice.textContent = '';
      const missed = titles.filter((_, index) => car.failed.has(index));
      if (car.collisions) missed.push(`全程無碰撞（碰撞 ${car.collisions} 次）`);
      const summary = missed.length
        ? `需再練習的項目為「${missed.join('」、「')}」。`
        : '已從停車場安全駛入雙向街道，並沿左側車道前進。';
      showOverlay(`${car.turn === 'right' ? '右' : '左'}轉練習完成`, summary, '再練習一次 →', `${lessonScore(car)} / 4 通過`);
    }
  }
  if (time > hideNotice && notice.textContent) notice.textContent = '';
  const reading = String(Math.round(Math.abs(car.speed) * 3.6)).padStart(2, '0');
  if (reading !== lastSpeed) {
    speed.textContent = reading;
    lastSpeed = reading;
  }
  const degrees = Math.round(car.steering);
  const direction = degrees > 0 ? '左' : '右';
  const angle = degrees ? `${direction} ${Math.abs(degrees)}°` : '正中 0°';
  const bar = steeringMeter(car, drag, mode === 'driving' ? steeringKeys : 0);
  if (wheelAngle.textContent !== angle) {
    wheelAngle.textContent = angle;
    meter.style.setProperty('--wheel-position', `${50 - 50 * bar.angle}%`);
  }
  if (steeringInput.textContent !== bar.label) {
    steeringInput.textContent = bar.label;
  }
  if (lastTarget !== bar.input) {
    lastTarget = bar.input;
    meter.style.setProperty('--turn-input', -bar.input);
  }
  // Keep input and physics responsive while limiting WebGL work to 30 FPS.
  if (time + 0.5 >= nextRenderTime) {
    const projected = render(car, glance);
    if (projected) {
      const x = Math.round(projected.x * 10000) / 10000;
      const y = Math.round(projected.y * 10000) / 10000;
      if (x !== hub.x || y !== hub.y) {
        hub = {x,y};
        meter.style.setProperty('--hub-x', `${x * 100}%`);
        meter.style.setProperty('--hub-y', `${y * 100}%`);
      }
    }
    nextRenderTime += renderInterval;
    if (nextRenderTime <= time) nextRenderTime = time + renderInterval;
  }
  requestAnimationFrame(frame);
}

try {
  if (!simulation) throw new Error('Wasm simulation unavailable');
  render = await createScene(find('scene'));
  start.disabled = false;
  start.textContent = '開始練習 →';
  requestAnimationFrame((time) => {
    lastTime = time;
    nextRenderTime = time;
    frame(time);
  });
} catch (error) {
  console.error(error);
  if (simulation) showOverlay('街景載入失敗', '請確認瀏覽器支援 WebGL 2，並重新載入。', '重新載入');
  else showOverlay('駕駛模擬載入失敗', '請確認瀏覽器支援 WebAssembly，並重新載入。', '重新載入');
  start.disabled = false;
  start.addEventListener('click', () => location.reload(), { once: true });
}
