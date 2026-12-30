import * as THREE from 'three';

export function wiperSweepAngle(phase) {
  return .79 * (1 - Math.cos(phase * Math.PI * 2));
}

export function sweptWindshieldRange(previous, phase, elapsed) {
  if (elapsed >= 1.4 && (phase !== previous || phase > 0)) return [0, wiperSweepAngle(.5)];
  if (phase === previous) return null;
  const wrapped = phase < previous;
  const highPoint = wrapped ? previous <= .5 || phase >= .5 : previous <= .5 && phase >= .5;
  const from = wiperSweepAngle(previous);
  const to = wiperSweepAngle(phase);
  return [wrapped ? 0 : Math.min(from,to), highPoint ? wiperSweepAngle(.5) : Math.max(from,to)];
}

export function bladeCoversDrop(angle, distance, range) {
  return distance >= .088 && distance <= .506 && angle >= range[0] - .045 && angle <= range[1] + .045;
}

export function windshieldRain(car, blades) {
  const glass = car.getObjectByName('Windscreen');
  const geometry = glass.geometry.clone();
  geometry.computeBoundingBox();
  const {min,max} = geometry.boundingBox;
  const spanX = max.x-min.x, spanY = max.y-min.y;
  const positions = geometry.attributes.position;
  const uv = new THREE.BufferAttribute(new Float32Array(positions.count * 2), 2);
  for (let i = 0; i < positions.count; i++) {
    uv.setXY(i, (positions.getX(i)-min.x)/spanX, (positions.getY(i)-min.y)/spanY);
  }
  geometry.setAttribute('uv', uv);

  const canvas = Object.assign(document.createElement('canvas'), {width:384,height:192});
  const ctx = canvas.getContext('2d');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = false;
  map.minFilter = THREE.LinearFilter;
  const film = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    map, transparent:true, depthWrite:false, side:glass.material.side, toneMapped:false,
  }));
  film.position.copy(glass.position);
  film.position.z += .003;
  film.renderOrder = glass.renderOrder + 1;
  film.visible = false;
  car.add(film);

  const slope = blades[0].userData.glassSlope;
  const planeScale = Math.hypot(1, slope);
  const drops = Array.from({length:174}, () => {
    const u = Math.random(), v = Math.random();
    const x = glass.position.x + min.x + u*spanX;
    const y = glass.position.y + min.y + v*spanY;
    return {
      x:u*canvas.width, y:(1-v)*canvas.height, size:.42 + Math.random()*1.3,
      appear:Math.random() * .55, cleared:-Infinity,
      bladeCoordinates:blades.map(blade => {
        const across = x-blade.position.x;
        const up = (y-blade.position.y)*planeScale;
        return [Math.atan2(up,-across), Math.hypot(across,up)];
      }),
    };
  });
  let lastTime = null;
  let lastPhase = 0;
  return (time, phase) => {
    film.visible = time !== null;
    if (time === null) {
      lastTime = null;
      return;
    }
    if (lastTime === time && phase === lastPhase) return;
    if (lastTime === null || time < lastTime) {
      for (const drop of drops) drop.cleared = -Infinity;
      lastPhase = phase;
      lastTime = time;
    }
    const range = sweptWindshieldRange(lastPhase, phase, time-lastTime);
    lastTime = time;
    lastPhase = phase;
    ctx.clearRect(0,0,canvas.width,canvas.height);
    for (const drop of drops) {
      if (range && drop.bladeCoordinates.some(([angle,distance]) => bladeCoversDrop(angle,distance,range))) {
        drop.cleared = time;
      }
      const wetness = THREE.MathUtils.smoothstep(time-Math.max(drop.appear,drop.cleared), .06, 1.1);
      if (wetness === 0) continue;
      ctx.fillStyle = `rgba(139,161,181,${.20 * wetness})`;
      ctx.strokeStyle = `rgba(22,42,58,${.55 * wetness})`;
      ctx.beginPath();
      ctx.ellipse(drop.x,drop.y,drop.size,drop.size*1.55,-.25,0,Math.PI*2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = `rgba(237,247,255,${.69 * wetness})`;
      ctx.beginPath();
      ctx.ellipse(drop.x,drop.y,drop.size,drop.size*1.55,-.25,.4,2.4);
      ctx.stroke();
    }
    map.needsUpdate = true;
  };
}
