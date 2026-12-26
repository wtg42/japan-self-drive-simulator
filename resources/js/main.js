import './game.css';
import {
  simulation, createDrive, lessonFromSearch, lessonPoints, lessonScore, lineDistance, mergePending, bindCockpitMouse, moveMouseDrag, meterWidth,
  steeringMeter, advanceDrive,
} from './driving.js';
import { createScene } from './scene.js';

const find = (id) => document.getElementById(id);
const start = find('start');
const overlay = find('overlay');
const notice = find('notice');
const dialog = find('help-dialog');
let objectives = [...find('objectives').children];
const template = objectives[0].cloneNode(true);
const lessonButtons = [...document.querySelectorAll('.lessons button')];
const signalHud = find('signal-hud');
const speedWarning = find('signal-speed-warning');
const nextLesson = find('next-lesson');
const parking = {
  id:'parking',
  heading:find('title').textContent, intro:find('title').nextElementSibling.textContent,
  title:find('lesson-title').textContent, description:find('overlay-description').textContent,
  items:objectives.map(item=>[item.querySelector('h3').textContent,item.querySelector('p').textContent]),
  tip:document.querySelector('.tip strong').textContent, advice:document.querySelector('.tip p').textContent,
};
const signal = {
  id:'signal',
  heading:'黃燈亮了，停還是走？',
  intro:'從停止線前 90 公尺起步，本關限速 40 km/h。留意前車、後照鏡和號誌，判斷能否平穩停車。若已來不及安全停車，確認前方安全後維持車速通過，避免急煞遭追撞。',
  title:'紅綠燈・直行', description:'跟車接近路口，依車速與剩餘距離判斷。能安全停車就提早按住 Space 平穩煞車。若轉黃時已來不及安全停車，確認前方安全後維持車速，儘快通過路口。',
  items:[
    ['停車位置','若能安全停車，請在白線前 2 公尺內停穩 1 秒。停得太遠時，慢慢靠近再停穩。'],
    ['判讀號誌','黃燈時能安全停就停。來不及安全停車時，確認前方安全再通過，勿越線停車。'],
    ['靠左直行','通過斑馬線，從停止線起沿左側車道直行 18 公尺。'],
  ],
  tip:'判斷停車距離', advice:'前車能通過，不代表你也來得及。看清號誌和白線距離，留意後車，決定平穩煞車或維持車速通過。',
};
const arrowStraight = {
  id:'straight', heading:'箭頭號誌・直行', title:'箭頭號誌・直行',
  intro:'前方路口的左側是直行道，右側是右轉專用道。沿直行道接近路口，停穩後觀察主燈與箭頭。',
  description:'留在左側直行道，車頭在白線前 2 公尺內停穩 1 秒。直行箭頭亮起時沿原車道通過路口。',
  items:[
    ['在線前停穩','在左側直行道的白線前 2 公尺內停穩 1 秒。'],
    ['判讀箭頭號誌','第一次越線時，號誌必須允許直行。'],
    ['保持直行車道','越線後沿原直行道行駛至少 18 公尺，直到車尾通過斑馬線。'],
  ],
  tip:'兩排號誌', advice:'留意上排圓燈與下排箭頭。判定以車頭首次越線為準，錯過時可等下一輪。',
};
const rightTurn = {
  id:'right', title:'變換車道與箭頭右轉', heading:'從直行道切入右轉道',
  intro:'前方 60 公尺是十字路口。注意右後方來車，選擇安全空檔切入右轉道，判讀箭頭後右轉。',
  description:'從左側直行道出發。右 Ctrl 打右燈，按住 E 查看右後方，再找空檔切入。',
  items:[
    ['直行道起步','沿起始車道向前行駛。'],
    ['預告右移','越過分道線前開啟右方向燈。'],
    ['查看右後方','切入前按住 E，查看後視鏡及盲區。'],
    ['安全切入右轉道','留足前後車距，避免迫使後車急煞。'],
    ['停穩等候','在白線前 2 公尺內或停止的前車後方停穩一秒。'],
    ['判讀右轉箭頭','在右轉道等待右箭頭亮起再越線。'],
    ['右轉後靠左','轉入支路左側，將車身轉正。'],
  ],
  tip:'右後方確認', advice:'在切入前 5 秒內按住 E 至少 0.35 秒。右側有車接近時，先讓它通過再確認。',
};
const greenRight = {
  id:'green-right', title:'圓形綠燈右轉', heading:'綠燈右轉，先讓誰？',
  intro:'從路口前 60 公尺的直行道起步，切入右轉專用道。這裡是時差式路口，右轉前確認兩條對向車道及右側斑馬線。',
  description:'打右轉燈，按住 E 查看右後方，再切入右轉道。轉向燈若已自動取消，進路口前記得再打一次。',
  items:[
    ...rightTurn.items.slice(0,3),
    ['切入右轉道','越過停止線前，將車身移入右轉專用道。'],
    ['打燈、依號誌進入並淨空路口','從右轉道打燈進入，換燈後避免阻擋橫向來車。'],
    ['禮讓對向車','兩條對向車道都要確認，留意被前車擋住的來車。'],
    ['禮讓行人','有人正在或準備過街時，在斑馬線前停車禮讓。'],
    ['右轉後選定車道','在任一同向車道內轉正，避免跨線。'],
  ],
  tip:'時差式號誌', advice:'本關對向先轉紅，我方仍亮圓形綠燈。這段時間仍可能有車正在通過。別只看眼前的空位，確認下一輛車的距離和斑馬線兩端。紅燈時在線前等候。若已在路口內等右轉，確認安全後儘速駛離。',
};
const rural = {
  id:'rural', title:'鄉間小路', heading:'沒有速限牌，該開多快？',
  intro:'靠左直行，限速 30 km/h。兩處路口各停穩 3 秒，再用 Q、E 查看左右，禮讓橫向來車。',
  description:'在白線前 2 公尺內停穩 3 秒，再分別按住 Q、E 看兩側。第一處有單向來車，第二處雙向來車會錯開通過。',
  items:[
    ['第一處・地面「止まれ」','靠左，在第一條白線前 2 公尺內停穩 3 秒。'],
    ['第一處・查看左右','停滿 3 秒後保持靜止，分別按住 Q、E 看左右。'],
    ['第一處・禮讓來車','等右方來車完全通過，再越過白線。'],
    ['第二處・路旁「止まれ」','看見紅色倒三角標誌，在第二條白線前 2 公尺內停穩 3 秒。'],
    ['第二處・再次查看左右','停滿 3 秒後保持靜止，再用 Q、E 確認兩側。'],
    ['第二處・禮讓雙向來車','右側平房會遮住部分來車。保守等待，再確認兩側淨空後通過。'],
    ['全程遵守速限','從起點到終點，時速不超過 30 公里。'],
  ],
  tip:'再看一次遠側車道', advice:'第一輛車通過後，另一側可能還有來車。停滿 3 秒是本關的練習要求，起步前仍要確認安全。',
};
const etc = {
  id:'etc', title:'高速入口・ETC', heading:'過了 ETC，往名護還是那霸？',
  intro:'沖繩自動車道 E58 模擬入口。進 ETC 前降至 20 km/h 以下，出站直行後有 150 公尺可加速、選道，進入任一匝道即結算。',
  description:'從收費站前約 75 公尺起步。找紫色「ETC専用」，提早對準車道，減速徐行，確認欄杆開啟再通過。出站後先直行，再看綠色指示牌，自由選擇往名護或那霸。',
  items:[
    ['辨認 ETC 專用道','依上方看板選道，在分隔島前完成對正。'],
    ['進站前減速','車頭進入分隔島區時，時速不超過 20 公里。'],
    ['低速通過收費站','確認欄杆開啟，車尾離開分隔島前維持 20 km/h 以下。'],
    ['出站保持直行','出站後先沿原車道直行，待提示選道再移動。'],
  ],
  tip:'沖繩自動車道 E58', advice:'出站後建議維持 40 km/h 以下，留意匝道指示。往名護是北上（日文「下り」），往那霸是南下（日文「上り」）。本關為模擬配置，實際交流道請依現場標示行駛。',
};
const uturn = {
  id:'uturn', title:'U 型迴轉', heading:'看號誌、等車流，再迴轉',
  intro:'切入靠中央的右轉專用道。在停止線前等右轉箭頭，確認來車已清空路口再迴轉。',
  description:'打右方向燈並切入右轉專用道。等右轉箭頭亮起後，先禮讓右方依左轉箭頭通行的車輛，確認安全再低速迴轉。',
  items:[
    ['右方向燈','開始迴轉前打右方向燈。'],
    ['低速迴轉','開始迴轉時不超過 15 km/h。'],
    ['禮讓車流','等右方左轉車和對向直行車離開迴轉範圍。'],
    ['迴轉後轉正','在反方向任一同向車道內轉正，讓車尾通過斑馬線。'],
    ['從右轉專用道開始','確認右後方安全，切入靠中央的右轉專用道再迴轉。'],
    ['等右轉箭頭','右轉箭頭亮起後才越過停止線。'],
  ],
  tip:'右轉箭頭亮起，仍須確認來車',advice:'右方車輛可能同時依左轉箭頭通行。先禮讓左轉車，確認路口與斑馬線淨空後再迴轉。',
};
const lessons = [parking, signal, arrowStraight, rightTurn, greenRight, rural, etc, uturn];
const usesJunctionScene = item => item === arrowStraight || item === rightTurn || item === greenRight;
const numbers = ['01','02','03 A','03 B','04','05','06','07'];
let lesson = lessons.find(item => item.id === lessonFromSearch(location.search));
const phases = {red:'紅燈',green:'綠燈',yellow:'黃燈'};

function updateSignalHud() {
  const light = car.light;
  const over40 = mode === 'driving' && Math.abs(car.speed)*3.6 > 40;
  const hideSpeedWarning = !(over40 && (lesson === signal || (lesson === etc && car.stage >= 2)));
  if (speedWarning.hidden !== hideSpeedWarning) speedWarning.hidden = hideSpeedWarning;
  if (car.etc) {
    signalHud.hidden = mode !== 'driving';
    if (signalHud.hidden) return;
    const fast = car.stage<2 && Math.abs(car.speed)*3.6>20;
    const status = car.stage===0 ? '進站前降至 20 km/h 以下'
      : car.stage===1 ? (car.junction.entered ? '感應成功 · 徐行通過' : '徐行 · 注意欄杆') : car.junction.checks[3]===null ? '出站直行'
      : '距分岔 · 兩側皆可';
    signalHud.dataset.phase = fast ? 'overspeed' : 'passed';
    signalHud.children[1].textContent = '';
    const text = car.stage===1 ? (fast ? '超過 20 km/h · 請減速' : status)
      : status+' · '+Math.max(0,lineDistance(car)).toFixed(0)+' m';
    if (signalHud.lastElementChild.textContent!==text) signalHud.lastElementChild.textContent=text;
    return;
  }
  if (car.rural) {
    signalHud.hidden = mode !== 'driving';
    if (signalHud.hidden) return;
    const distance = lineDistance(car);
    const fast = Math.abs(car.speed)*3.6>30;
    const target = car.stage===2 ? '終點' : '停止線';
    const status = car.stopped===3
      ? (car.lookedLeft && car.lookedRight ? '已查看左右 · 留意來車'
        : [!car.lookedLeft && 'Q 看左', !car.lookedRight && 'E 看右'].filter(Boolean).join(' · '))
      : car.stopped>0 ? `停穩 ${Math.floor(car.stopped*10)/10} / 3 秒`
      : `${target} ${Math.max(0,distance).toFixed(1)} m`;
    signalHud.dataset.phase = fast ? 'overspeed' : 'passed';
    signalHud.children[1].textContent = '';
    const text = `${fast ? '超速' : '限速'} 30 km/h · ${status}`;
    if (signalHud.lastElementChild.textContent !== text) signalHud.lastElementChild.textContent = text;
    return;
  }
  if (car.uturn) {
    signalHud.hidden = mode !== 'driving';
    if (signalHud.hidden) return;
    const crossed = car.junction.checks[5]!==null;
    const straightening = Math.cos(car.heading)<-.78 && car.steering < -90;
    const rightArrow = light.arrow==='right';
    const straightArrow = light.arrow==='straight';
    const status = car.stage===2 ? (straightening ? '開始回正方向盤' : '轉正後讓車尾通過斑馬線')
      : light.crossArrow==='left' ? '禮讓右方左轉車，淨空後再迴轉'
      : crossed ? '觀察兩條對向車道，淨空後再迴轉'
      : rightArrow ? '確認路口淨空再迴轉' : '停止線前等右轉箭頭';
    const distance = crossed ? '' : ` · ${Math.max(0,lineDistance(car)).toFixed(1)} m`;
    signalHud.dataset.phase = car.stage===2 ? 'passed' : light.phase;
    signalHud.children[1].textContent = car.stage===0 ? (rightArrow ? '→' : straightArrow ? '↑' : '') : '';
    const label = rightArrow ? '紅燈＋右轉箭頭' : straightArrow ? '直行箭頭' : phases[light.phase];
    const text = car.stage===2 ? status : `${label} · ${status}${distance}`;
    if (signalHud.lastElementChild.textContent!==text) signalHud.lastElementChild.textContent=text;
    return;
  }
  const hidden = !light || mode !== 'driving';
  if (signalHud.hidden !== hidden) signalHud.hidden = hidden;
  if (hidden) return;
  const distance = Math.max(0,lineDistance(car));
  const right = light.route === 'right';
  const route = light.route ? (right ? '任務右轉' : '任務直行') : '';
  const arrow = light.arrow === 'straight' ? '↑' : light.arrow === 'right' ? '→' : '';
  const glyph = car.stage < 2 ? arrow : '';
  if (signalHud.children[1].textContent !== glyph) signalHud.children[1].textContent = glyph;
  const detail = car.pedestrian && light.phase!=='green'
    ? (car.stage===0 ? (light.phase==='red' ? '停止線前等候' : '可安全停車時請停車') : '注意橫向來車，安全駛離')
    : car.junction && !car.junction.entered && car.junction.recent > 0 ? '已查看右後方'
    : car.pedestrian && car.stage===0 ? `${car.junction.checks[3]===1 ? '確認右轉燈' : '切入右轉道'} · ${distance.toFixed(1)} m`
    : car.pedestrian && car.stage===1 ? '禮讓對向車'
    : car.pedestrian ? (car.junction.checks[6]===null ? '確認右側斑馬線' : '選定同向車道')
    : car.stage === 2 && right ? '右轉 · 支路靠左'
    : car.stage === 2 ? `直行 ${Math.floor(car.leftDistance)} / 18 m`
    : car.stage === 1 && route ? route
    : car.stage === 1 ? (light.phase === 'green' ? '確認後直行' : '請等綠燈')
    : car.stopped ? '保持停車' : `距白線 ${distance.toFixed(1)} m`;
  const passed = car.stage === 2 && !car.pedestrian;
  const walk = light.pedestrianPhase;
  const pedestrianLabel = walk ? ' · 行人'+({green:'綠燈',flashing:'綠燈閃爍',red:'紅燈'})[walk] : '';
  const opposingLabel = light.opposingPhase && light.phase==='green' && light.opposingPhase!=='green'
    ? ' · 對向'+phases[light.opposingPhase] : '';
  const label = passed ? detail : `${phases[light.phase]}${opposingLabel}${pedestrianLabel} · ${detail}`;
  const phase = passed ? 'passed' : light.phase;
  if (signalHud.dataset.phase !== phase) signalHud.dataset.phase = phase;

  if (signalHud.lastElementChild.textContent !== label) signalHud.lastElementChild.textContent = label;
}
const speed = find('speed');
const wheelAngle = find('wheel-angle');
const meter = find('steering-meter');
const steeringInput = find('steering-input');
const controls = {
  KeyW: 'accelerate', ArrowUp: 'accelerate',
  KeyS: 'reverse', ArrowDown: 'reverse',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  Space: 'brake',
  KeyQ: 'lookLeft', KeyE: 'lookRight',
};
const handbrakeLamp = find('handbrake-lamp');
const handbrakeButton = find('handbrake-toggle');
let toggleHandbrake = false;
let toggleSteeringSpeed = false;
const stalkKeys = new Set(['ShiftRight', 'ControlRight']);
const stalkPresses = new Set();
const keys = new Set();
const pointers = new Map();
const viewport = find('viewport');
let lastTarget = 0;
let car = simulation ? createDrive(Math.random, lesson.id) : null;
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
  toggleHandbrake = false;
  toggleSteeringSpeed = false;
  keys.clear();
  stalkPresses.clear();
  pointers.clear();
  mouse.release();
  viewport.classList.remove('hub-meter');
}

function updateProgress() {
  const points = lessonPoints(car);
  const score = lessonScore(car);
  const missed = points.filter(p=>p===0).length;
  const untested = points.filter(p=>p===null).length;
  find('progress').max = points.length;
  find('progress').setAttribute('aria-label', car.junction ? '通過項目' : '本關得分');
  find('score-caption').textContent = car.junction ? `未過 ${missed} · 未測 ${untested}` : '每項 1 分';
  find('progress').value = score;
  find('progress-label').textContent = car.junction ? `通過 ${score} / ${points.length}` : `${score} / 4 分`;
  find('collision-count').textContent = `碰撞 ${car.collisions} 次`;
  [...objectives, find('safety')].forEach((item, index) => {
    const point = points[index];
    const pending = index === 1 && mergePending(car);
    const safety = index === objectives.length;
    item.classList.toggle('done', point === 1);
    item.classList.toggle('failed', point === 0);
    item.querySelector('.points').textContent = point !== null ? `${point} 分`
      : pending ? '判定中' : safety ? '待結算' : '待評';
    if (car.junction) {
      item.querySelector('.points').textContent = point===null ? '未測' : point ? '通過' : '未通過';
      if (!safety) item.querySelector('p').textContent = car.junction.reasons[index] || lesson.items[index][1];
    }
    if (safety) return;
    const failed = point === 0;
    const passed = point === 1;
    const active = car.junction ? points.indexOf(null) : car.stage;
    if (index === active && !car.crashed) item.setAttribute('aria-current', 'step');
    else item.removeAttribute('aria-current');
    item.firstElementChild.textContent = failed ? '×' : passed ? '✓' : String(index + 1);
  });
}

function showOverlay(title, description, action, kicker = `練習 ${numbers[lessons.indexOf(lesson)]}`) {
  const next = lessons[lessons.indexOf(lesson)+1];
  nextLesson.hidden = mode !== 'complete' || !next;
  if (next) nextLesson.textContent = `下一關・${next.title} →`;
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
  car = createDrive(Math.random, lesson.id);
  updateProgress();
  clearControls();
  notice.textContent = '';
  mode = play ? 'driving' : 'ready';
  lastTime = performance.now();
  if (play) overlay.hidden = true;
  else showOverlay(lesson.title, lesson.description, '開始練習 →');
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
  lastTime = performance.now();
  overlay.hidden = true;
  viewport.classList.add('hub-meter');
  start.blur();
  if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
}

function selectLesson(selected) {
  if (!render || !selected || lesson === selected) return;
  const url = new URL(location.href);
  url.searchParams.set('lesson', selected.id);
  if (lesson===uturn || selected===uturn || lesson===etc || selected===etc || lesson===rural || selected===rural || usesJunctionScene(lesson) || usesJunctionScene(selected)) {
    location.assign(url);
    return;
  }
  lesson = selected;
  history.replaceState(null, '', url);
  displayLesson();
  reset();
}

function displayLesson() {
  document.title = lesson.title + ' | Japan Drive';
  const isSignal = lesson !== parking;
  lessonButtons.forEach(button => button.setAttribute('aria-pressed', String(button.id === lesson.id)));
  find('title').textContent = lesson.heading;
  find('title').nextElementSibling.textContent = lesson.intro;
  find('lesson-title').textContent = lesson.title;
  find('safety').querySelector('strong').textContent = isSignal ? '全程無碰撞（含路緣）' : '全程無碰撞';
  document.querySelector('.scene-chip').lastChild.textContent = lesson===uturn ? '號誌路口・U 型迴轉' : lesson===etc ? '高速入口・ETC 卡已插入' : lesson===rural ? '田間道路・靠左直行' : lesson===arrowStraight ? '十字路口・直行' : usesJunctionScene(lesson) ? '十字路口・右轉' : isSignal ? '住宅街・紅綠燈' : '住宅街・停車場出口';
  document.querySelector('.tip strong').textContent = lesson.tip;
  document.querySelector('.tip p').textContent = lesson.advice;
  find('objectives').replaceChildren(...lesson.items.map(()=>template.cloneNode(true)));
  objectives = [...find('objectives').children];
  find('objectives').classList.toggle('checklist',Boolean(car.junction));
  objectives.forEach((item,i) => {
    item.querySelector('h3').textContent = lesson.items[i][0];
    item.querySelector('p').textContent = lesson.items[i][1];
  });
}

lessonButtons.forEach(button => button.addEventListener('click', () => selectLesson(lessons.find(item => item.id === button.id))));
nextLesson.addEventListener('click', () => selectLesson(lessons[lessons.indexOf(lesson)+1]));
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
  if (mode === 'driving' && event.code === 'ShiftLeft') {
    event.preventDefault();
    if (!event.repeat) toggleSteeringSpeed = !toggleSteeringSpeed;
    return;
  }
  if (mode === 'driving' && stalkKeys.has(event.code)) {
    event.preventDefault();
    if (!event.repeat) stalkPresses.add(event.code);
    return;
  }
  if (mode === 'driving' && event.code === 'KeyP' && !event.ctrlKey) {
    event.preventDefault();
    if (!event.repeat) toggleHandbrake = !toggleHandbrake;
    return;
  }
  if (event.ctrlKey && event.code !== 'Space') return;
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
window.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', pause);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});

const mouse = bindCockpitMouse(viewport, () => hub,
  (x,y) => mode === 'driving' ? render.pickControl(x,y) : null,
  key => stalkPresses.add(key));

new ResizeObserver(() => {
  const drag = mouse.wheel;
  if (drag) moveMouseDrag(drag, drag.clientX, viewport.getBoundingClientRect(), hub);
}).observe(viewport);

for (const button of find('touch-controls').querySelectorAll('button')) {
  button.addEventListener('pointerdown', (event) => {
    if (mode !== 'driving') return;
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    if (button===handbrakeButton) toggleHandbrake = !toggleHandbrake;
    else if (button.dataset.control==='ControlRight') stalkPresses.add('ControlRight');
    else pointers.set(event.pointerId, button.dataset.control);
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    button.addEventListener(name, (event) => pointers.delete(event.pointerId));
  }
}

function frame(time) {
  const dt = Math.max(0, (time - lastTime) / 1000);
  lastTime = time;
  const drag = mouse.wheel;
  let glance = 0;
  let steeringKeys = 0;
  if (mode === 'driving') {
    const input = { toggleHandbrake, toggleSteeringSpeed };
    toggleHandbrake = false;
    toggleSteeringSpeed = false;
    for (const code of stalkPresses) input[code] = true;
    stalkPresses.clear();
    for (const key of keys) input[controls[key]] = true;
    for (const action of pointers.values()) input[action] = true;
    steeringKeys = Number(Boolean(input.left)) - Number(Boolean(input.right));
    if (steeringKeys && !drag) viewport.classList.remove('hub-meter');
    glance = Number(Boolean(input.lookLeft)) - Number(Boolean(input.lookRight));
    const stage = car.stage;
    const pending = mergePending(car);
    const checks = car.junction?.checks.join();
    const failures = car.failed.size;
    const collisions = car.collisions;
    const lookedLeft = car.lookedLeft;
    const lookedRight = car.lookedRight;
    advanceDrive(car, input, dt, drag);
    if (car.event) message(car.event);
    else if (input.toggleSteeringSpeed) message(car.lowSteeringSpeed ? '鍵盤轉向已切換為低速' : '鍵盤轉向已切換為高速');
    else if (!car.rural && (lookedLeft !== car.lookedLeft || lookedRight !== car.lookedRight)) {
      if (car.lookedLeft && car.lookedRight) message('已確認左右。左轉看近側，右轉等雙向都有空檔。');
      else if (car.lookedLeft) message('已看左，接著看右。');
      else message('已看右，接著看左。');
    }
    if (checks !== car.junction?.checks.join() || pending !== mergePending(car) || car.stage !== stage || car.failed.size !== failures || car.collisions !== collisions) updateProgress();
    if (car.junction && (car.crashed || car.stage===3)) {
      clearControls();
      mode = car.crashed ? 'crashed' : 'complete';
      notice.textContent = '';
      updateProgress();
      const points = lessonPoints(car);
      const missed = [...lesson.items.map(([title])=>title),'全程無碰撞'].filter((_,i)=>points[i]===0);
      const untested = points.filter(p=>p===null).length;
      const route = car.etc && points[0]===1 ? (car.x<0 ? '已進入名護方向匝道。' : '已進入那霸方向匝道。') : '';
      const summary = route + (missed.length ? `未通過「${missed.join('」、「')}」。` : '全部項目通過。');
      if (car.etc && points[0]===0) {
        showOverlay('誤入一般車道',car.junction.reasons[0],'再練習一次 →','選道未通過');
      } else if (car.junction.blocked) {
        showOverlay('阻擋橫向來車，未通過', car.junction.reasons[4], '再練習一次 →','路口未淨空');
      } else showOverlay(car.junction.pedestrianHit ? '與行人碰撞' : car.crashed ? '碰撞，練習結束'
        : car.uturn && points.every(point=>point===1) ? 'U 型迴轉通過' : '練習結果', summary, '再練習一次 →',
        `通過 ${lessonScore(car)} 項 · 未通過 ${missed.length} 項 · 未測 ${untested} 項`);
    } else if (car.crashed) {
      clearControls();
      mode = 'crashed';
      notice.textContent = '';
      showOverlay(car.rearImpact ? '遭後車追撞' : '發生碰撞', car.rearImpact ? (car.light?.followerExpectsPass ? '後車誤以為你會通過黃燈，反應太晚而追撞。' : '後車未能及時停下。下次留意後照鏡和煞車距離。') : '與道路車輛相撞，本次練習已結束。', '重新練習 →', `練習失敗 · ${lessonScore(car)} / 4 分`);
    } else if (car.stage === 3) {
      clearControls();
      mode = 'complete';
      notice.textContent = '';
      const missed = lesson.items.map(([title]) => title).filter((_, index) => car.failed.has(index));
      if (car.collisions) missed.push(`全程無碰撞（碰撞 ${car.collisions} 次）`);
      const summary = missed.length
        ? `需再練習的項目為「${missed.join('」、「')}」。`
        : car.light?.route ? '已正確判讀箭頭號誌，沿指定方向靠左通過路口。'
        : car.light ? '已依號誌通過斑馬線並靠左直行。' : '已從停車場安全駛入雙向街道，並沿左側車道前進。';
      showOverlay(car.light ? '紅綠燈練習完成' : `${car.turn === 'right' ? '右' : '左'}轉練習完成`, summary, '再練習一次 →', `${lessonScore(car)} / 4 分`);
    }
  }
  if (handbrakeLamp.hidden === car.handbrake) {
    handbrakeLamp.hidden = !car.handbrake;
    handbrakeButton.setAttribute('aria-pressed', String(car.handbrake));
  }
  updateSignalHud();
  if (time > hideNotice && notice.textContent) notice.textContent = '';
  const reading = String(Math.round(Math.abs(car.speed) * 3.6)).padStart(2, '0');
  if (reading !== lastSpeed) {
    speed.textContent = reading;
    lastSpeed = reading;
  }
  const degrees = Math.round(car.steering);
  const direction = degrees > 0 ? '左' : '右';
  const angle = degrees ? `${direction} ${Math.abs(degrees)}°` : '正中 0°';
  const bar = steeringMeter(car, mouse.wheel, mode === 'driving' ? steeringKeys : 0);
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
  displayLesson();
  showOverlay(lesson.title, lesson.description, '載入街景…');
  updateProgress();
  render = await createScene(find('scene'), usesJunctionScene(lesson), lesson === greenRight, lesson === rural, lesson === etc, lesson === uturn);
  lessonButtons.forEach(button => { button.disabled = false; });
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
