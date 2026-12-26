// Marshal the per-lesson snapshot to src/lesson.rs. Never retain a Wasm view
// across frames: either vehicle buffer may grow when a new wave arrives.
import {simulation, trafficDriver, road} from './drive-engine.js';
const engine = simulation?.exports;
const phases = ['red','green','yellow','flashing'];
const arrows = [null,'straight','right'];
const turns = [null,'left','right'];
// Event order follows the Rust Event enum. Lesson slots 0–20 carry the
// progress snapshot, 21–36 checks and reasons, 37–42 event and crossing
// flags, 43–66 walkers, 67–78 the three vehicles in the second wave, 79 the follower prediction, 80 early amber.
const messages = [
  '',
  '未通過・未在停止線前停穩，請確認左右來車。',
  '已停穩。請看左、看右，確認安全後可左轉或右轉。',
  '未通過・駛入道路前未確認左右來車。',
  '來車仍在移動，請留意車距。',
  '右轉時遠側來車仍在移動，請留意車距。',
  '已右轉，請沿左側車道繼續前進。',
  '已左轉，請沿左側車道繼續前進。',
  '未通過・偏離左側車道，請回到左側繼續行駛。',
  '來車已停穩，車距判定通過。',
  '未通過・未依指定方向行駛。',
  '未通過・偏離左側車道，請靠左繼續直行。',
  '已停穩，請判讀下排箭頭。',
  '已停穩，請等綠燈再直行。',
  '未通過・未在停止線前停穩。',
  '未通過・越線時號誌未開放指定方向。',
  '未通過・未等綠燈就越線，請靠左繼續直行。',
  '通過停止線，請沿左側車道直行。',
  '起步時未沿直行車道前進。',
  '起步後太早偏離直行車道。',
  '切入前未開啟右方向燈。',
  '切入前未按住 E 確認右後方。',
  '切入時與右側車輛的間距不足。',
  '越線前未完成變換車道。',
  '越線前未在右轉道白線或車隊後停穩一秒。',
  '已停穩，請判讀箭頭，留意前車。',
  '從錯誤車道越線。',
  '首次越線時右轉箭頭尚未亮起。',
  '右轉時進入支路對向車道。',
  '右轉箭頭亮起時只能右轉。',
  '未依指定方向右轉。',
  '右轉後未在左側車道轉正。',
  '紅燈時越過停止線。',
  '黃燈亮起時仍能安全停車。',
  '未從右轉專用道進入路口。',
  '進入路口前未開啟右方向燈。',
  '未及時淨空路口，迫使橫向來車停下。',
  '切過對向車道時，直行來車太近。',
  '行人準備或正在過街，請在斑馬線前停車禮讓。',
  '右轉後請在任一同向車道內轉正。',
  '與行人碰撞，練習結束。',
  '未通過・黃燈煞停時車頭已越過停止線。',
  '未通過・黃燈亮起時仍可安全停車。',
  '已超過 30 km/h，請減速。速限項目不計分。',
  '未在線前停滿 3 秒，請繼續練習。',
  '已停滿 3 秒。請保持停車，用 Q、E 查看左右。',
  '未在停滿 3 秒後分別查看左右。',
  '橫向來車還沒通過就越過停止線。',
  '進入了一般車道。請停車洽詢站務人員，切勿倒車。',
  '進入 ETC 車道前未降至 20 km/h 以下。',
  '在收費車道內超過 20 km/h。',
  '離開收費站後請保持原車道直行。',
  'ETC 感應成功，確認欄杆開啟再通過。',
  '前方 150 公尺分岔，兩側匝道皆可通行。',
  '開始迴轉前請打右方向燈。',
  '開始迴轉時請先降到 15 km/h 以下。',
  '右方或對向來車尚未離開迴轉範圍。',
  '請完成右迴轉，駛入反方向任一同向車道並轉正。',
  '請從靠中央的右轉專用道開始迴轉。',
  '右轉箭頭尚未亮起就越過停止線。',
];

function targetLine(car) {
  if (car.etc) {
    const {entry,exit,straightEnd,fork}=road.etc;
    if (car.stage<2) return car.stage===0 ? entry : exit;
    if (car.junction.checks[3]===null) return straightEnd;
    return fork;
  }
  if (car.rural) return road.rural.stops[car.stage] ?? road.rural.finish;
  return car.light?.line ?? 0;
}

export function lineDistance(car) {
  return engine.line_distance(car.z,targetLine(car),car.heading);
}

export function mergePending(car) {
  let braking = false;
  for (const v of car.mergeTraffic) if (v.braking) braking = true;
  return Boolean(engine.merge_pending(car.stage,car.crashed,car.mergeTraffic.size>0,braking));
}

function failures(car) {
  let mask = 0;
  for (const i of car.failed) mask |= 1<<i;
  return mask;
}

function score(car) {
  const checks = car.junction?.checks;
  let passed = 0, failed = 0;
  if (checks) {
    for (let i=0;i<checks.length;i++) {
      if (checks[i]===1) passed |= 1<<i;
      if (checks[i]===0) failed |= 1<<i;
    }
  } else failed = failures(car);
  return engine.lesson_points(car.stage,car.crashed,car.collisions>0,mergePending(car),
    checks?.length ?? 3,passed,failed);
}

export function lessonPoints(car) {
  const bits = score(car);
  return Array.from({length:(car.junction?.checks.length ?? 3)+1},(_,i)=>
    bits & (1<<i) ? 1 : bits & (1<<(10+i)) ? 0 : null);
}

export function lessonScore(car) {
  return score(car) >>> 20;
}

function readWalkers(list, data, offset) {
  for (const p of list) {
    p.x=data[offset++]; p.z=data[offset++]; p.direction=data[offset++];
    p.sidewalk=data[offset++]; p.visible=Boolean(data[offset++]); p.yieldRequired=Boolean(data[offset++]);
  }
  return list;
}

export function initialWalkers() {
  const offset = engine.initial_walkers();
  return readWalkers(Array.from({length:4},()=>({})),new Float64Array(engine.memory.buffer,offset,24),0);
}

function trackedCars(car, traffic) {
  // Remember individual drivers until the gap decision is final, even if
  // they have left the visible traffic list.
  if (car.mergeTraffic.size || car.farTraffic.size) {
    return [...new Set([...traffic,...car.mergeTraffic,...car.farTraffic])];
  }
  return traffic;
}

function syncCrossing(car,s) {
  const {light,junction:j}=car;
  light.opposingPhase=phases[s[38]];
  light.crossPhase=phases[s[39]];
  light.pedestrianPhase=phases[s[40]];
  j.blocked=Boolean(s[41]);
  j.pedestrianHit=Boolean(s[42]);
  if (j.blocked || j.pedestrianHit) car.speed=0;
  if (j.pedestrianHit) {
    car.crashed=true;
    car.collisions++;
  }
  readWalkers(car.pedestrians,s,43);
  if (!j.secondWave && s[18]) {
    for (let i=67;i<79;i+=4) {
      const speed=s[i+2];
      car.traffic.push({x:s[i],z:s[i+1],speed,queueSlot:Boolean(s[i+3]),route:-1,
        heading:Math.PI,driver:trafficDriver(speed,()=>.5)});
    }
  }
  j.secondWave=Boolean(s[18]);
  j.committed=Boolean(s[17]);
}

// stepDrive calls this synchronously after simulate(), sharing the player's
// final pose and road layout with Rust without copying either a second time.
export function advanceLesson(car,input,dt,frame) {
  const {junction:j,light}=car;
  const id = car.uturn ? 7 : car.etc ? 6 : car.rural ? 5 : car.pedestrian ? 4 : j ? 3 : light?.route ? 2 : light ? 1 : 0;
  const vehicles = trackedCars(car,frame.traffic);
  const ptr = engine.lesson_traffic(vehicles.length,frame.parked);
  const state = engine.lesson_state();
  const data = new Float64Array(engine.memory.buffer,ptr,vehicles.length*9);
  const s = new Float64Array(engine.memory.buffer,state,81);
  s[80]=Number(Boolean(light?.earlyAmber));
  s[79]=Number(Boolean(light?.followerExpectsPass));
  if (car.uturn) {
    s[39]=phases.indexOf(light.crossArrow==='left' ? 'green' : light.crossPhase);
  }
  for (let i=0,p=0;i<vehicles.length;i++,p+=9) {
    const v=vehicles[i];
    if (i>=frame.traffic.length) {
      data[p]=v.x; data[p+1]=v.z; data[p+2]=v.speed;
    }
    data[p+5]=Number(Boolean(v.queueSlot));
    data[p+6]=Number(car.mergeTraffic.has(v));
    data[p+7]=Number(car.farTraffic.has(v));
  }
  s.set([car.stage,car.stopped,car.leftDistance,car.lookedLeft,car.lookedRight,car.joining,
    car.crossedCenter,turns.indexOf(car.turn),car.farGap,light?.elapsed??0,phases.indexOf(light?.phase),
    arrows.indexOf(light?.arrow??null),light?.yellowEntry ? 2 : arrows.indexOf(light?.entryArrow??null),
    j?.looking??0,j?.recent??0,j?.entered??false,j?.unsafe??false,j?.committed??light?.committed??false,
    j?.secondWave??false,targetLine(car),failures(car)]);
  if (j) for (let i=0;i<j.checks.length;i++) s[21+i]=j.checks[i]??-1;
  engine.advance_lesson(id,dt,!!input.lookLeft,!!input.lookRight,car.signal==='right',car.etc??0);
  car.stage=s[0]; car.stopped=s[1]; car.leftDistance=s[2];
  if (s[37]) car.event=messages[s[37]];
  if (!light) {
    car.lookedLeft=Boolean(s[3]); car.lookedRight=Boolean(s[4]); car.joining=Boolean(s[5]);
    car.crossedCenter=Boolean(s[6]); car.turn=turns[s[7]]; car.farGap=Boolean(s[8]);
    car.mergeTraffic.clear(); car.farTraffic.clear();
    for (let i=0,p=0;i<vehicles.length;i++,p+=9) {
      if (data[p+6]) car.mergeTraffic.add(vehicles[i]);
      if (data[p+7]) car.farTraffic.add(vehicles[i]);
    }
  } else {
    light.elapsed=s[9]; light.phase=phases[s[10]];
    if (id===1) {
      light.committed=Boolean(s[17]);
      light.followerExpectsPass=Boolean(s[79]);
      light.yellowEntry=s[12]===2;
    }
    if (light.route) {
      light.arrow=arrows[s[11]];
      if (car.stage>=2) light.entryArrow=arrows[s[12]];
    }
  }
  if (!j) {
    for (let i=0;i<3;i++) {
      if (s[20] & (1<<i)) car.failed.add(i);
      else car.failed.delete(i);
    }
    return;
  }
  j.looking=s[13]; j.recent=s[14]; j.entered=Boolean(s[15]); j.unsafe=Boolean(s[16]);
  for (let i=0;i<j.checks.length;i++) {
    j.checks[i]=s[21+i]<0 ? null : s[21+i];
    if (s[29+i]) {
      j.reasons[i]=messages[s[29+i]];
      car.failed.add(i);
    }
  }
  if (car.pedestrian && light.elapsed>0) {
    for (let i=0,p=0;i<vehicles.length;i++,p+=9) {
      const v=vehicles[i];
      v.x=data[p]; v.z=data[p+1]; v.speed=data[p+2]; v.braking=Boolean(data[p+8]);
    }
    syncCrossing(car,s);
  }
}
