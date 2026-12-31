import { loadCarModel, trafficDetails, trafficModel } from './car-model.js';
export { trafficDetails, trafficModel } from './car-model.js';
import { windshieldRain, wiperSweepAngle } from './windshield-rain.js';
import { heavyRain } from './heavy-rain.js';
import { addHeadlightMist } from './night-atmosphere.js';
import { addLowBeams, illuminateHeadlamps, lightNightStreet, nightPorchPosition, trafficHeadlightProjection } from './uturn-night.js';
import { placeScenery } from './scenery.js';
import { captureStreet, fasciaVents, finishRoadMarkings, instrumentPanel, lightStalkMarkings, loadDaylight, loadSurfaces, rearView, roadPaintTexture, springScene } from './spring.js';
import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { constants } from './drive-engine.js';
import { createDrive, lineDistance, road, stepDrive, trafficTurnSignal, parkedVehicles, signalLine, arrowLine, branchZ } from './driving.js';

function surfaceLabel(text, { width = 256, height = 128, color = '#fff8e3', font = 82 } = {}) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const context = canvas.getContext('2d');
  context.font = `bold ${font}px sans-serif`;
  context.fillStyle = color;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, width / 2, height / 2, width * 0.94);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
}

// Opposite corners of the zebra crossing, facing pedestrians approaching from each side.
function pedestrianSignals(group, shell, metal) {
  const lamps = [];
  for (const side of [1,-1]) {
    const post = new THREE.Group();
    post.position.set(10.43+side*1.45,0,-11-side*6.7);
    if (side<0) post.rotation.y=Math.PI;
    group.add(post);
    function panel(geometry,material,y,z) {
      const model=new THREE.Mesh(geometry,material);
      model.position.set(0,y,z);
      post.add(model);
      return model;
    }
    panel(new THREE.CylinderGeometry(.055,.073,3.15,12),metal,1.58,0);
    panel(new RoundedBoxGeometry(.42,.82,.22,2,.045),shell,2.7,.08);
    for (const stop of [true,false]) {
      const shape=new THREE.Shape();
      const points=stop
        ? [[-2,0],[-2,-6],[-4,-6],[-4,1],[-3,2],[3,2],[4,1],[4,-6],[2,-6],[2,0],[2,-12],[.5,-12],[0,-5],[-.5,-12],[-2,-12]]
        : [[-2,2],[1,2],[4,-1],[7,0],[7,-2],[4,-3],[1,-2],[1,-4],[6,-11],[4,-12],[0,-7],[-5,-12],[-7,-11],[-2,-4],[-2,0],[-5,-1],[-6,-4],[-8,-4],[-7,0]];
      shape.moveTo(...points[0]);
      for(const [x,y] of points.slice(1)) shape.lineTo(x,y);
      shape.closePath();
      const head=new THREE.Shape();
      head.absarc(0,5,2.35,0,2*Math.PI);
      const geometry=new THREE.ShapeGeometry([shape,head]);
      geometry.scale(.015,.015,1);
      const lamp=panel(geometry,new THREE.MeshBasicMaterial({
        color:stop ? 0xff3426 : 0x00ffad,toneMapped:false,side:THREE.DoubleSide,
      }),stop ? 2.93 : 2.54,.194);
      lamp.name=stop ? 'pedestrian-red' : 'pedestrian-green';
      lamps.push({lamp,stop});
    }
  }
  return light=>{
    const phase=light.pedestrianPhase;
    for(const {lamp,stop} of lamps) {
      lamp.visible=stop ? phase==='red' : phase==='green' || (phase==='flashing' && light.elapsed%1<.5);
    }
  };
}

function signalArrowGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(-.05,-.2);
  for (const [x,y] of [[.05,-.2],[.05,.02],[.14,-.06],[.21,.015],[0,.22],[-.21,.015],[-.14,-.06],[-.05,.02]]) shape.lineTo(x,y);
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

// Local z = 0 is the same stop line used by the lesson's front-bumper check.
export function signalCrossing(asphalt, wide=false, multilane=false, opposing=false) {
  const group = new THREE.Group();
  group.position.z = signalLine;
  const metal = new THREE.MeshStandardMaterial({color:0x778284, roughness:.67});
  const shell = new THREE.MeshStandardMaterial({color:0x243137, roughness:.74});
  const paint = new THREE.MeshStandardMaterial({name:"Road paint",color:0xf9f5e5});
  function part(geometry, material, x, y, z) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x,y,z);
    group.add(mesh);
    return mesh;
  }
  if (multilane && !opposing) {
    // Trace the right edge of the pocket up to the exit centre line.
    const path = new THREE.CubicBezierCurve3(
      new THREE.Vector3(1.5,.024,-4.1), new THREE.Vector3(1.5,.024,-9.5),
      new THREE.Vector3(3.3,.024,-11), new THREE.Vector3(8.85,.024,-11));
    const guide = new THREE.InstancedMesh(new THREE.BoxGeometry(.14,.008,.85),paint,8);
    guide.name='right-turn-guide';
    const dash = new THREE.Object3D();
    for(let i=0;i<guide.count;i++){
      const t=(i+.5)/guide.count;
      path.getPointAt(t,dash.position);
      const tangent=path.getTangentAt(t);
      dash.rotation.y=Math.atan2(tangent.x,tangent.z);
      dash.updateMatrix();
      guide.setMatrixAt(i,dash.matrix);
    }
    group.add(guide);
  }
  const updatePedestrians = multilane ? pedestrianSignals(group,shell,metal) : null;
  const pole = multilane ? -7.86 : wide ? -4.86 : -road.laneWidth - .22;
  const center = wide ? -.45 : -road.laneWidth/2;
  if (!wide) {
    part(new THREE.BoxGeometry(road.laneWidth-.22,.012,.26),paint,center,.022,-.13);
    const stripes = new THREE.InstancedMesh(new THREE.BoxGeometry(.37,.012,2.65),paint,6);
    for (let i=0;i<6;i++) stripes.setMatrixAt(i,new THREE.Matrix4().makeTranslation((i-2.5)*.76,.024,-3));
    group.add(stripes);
  }
  // Mount beyond the crossing to keep the lamps visible through the windshield at the line.
  const z = multilane ? -22 : wide ? -16 : -11;
  part(new THREE.CylinderGeometry(.074,.098,4.4,16),metal,pole,2.2,z);
  part(new THREE.CylinderGeometry(.13,.14,.46,16),shell,pole,.26,z);
  part(new THREE.CylinderGeometry(.052,.052,center-pole+.7,12),metal,(pole+center+.7)/2,3.78,z).rotation.z=Math.PI/2;
  part(new RoundedBoxGeometry(1.65,.64,.22,3,.1),shell,center,3.78,z+.16);
  if (multilane) {
    const plaque = part(new RoundedBoxGeometry(1.48,.48,.06,2,.035),
      new THREE.MeshBasicMaterial({color:0xfffdf4}),center,3.2,z+.16);
    plaque.name='staggered-sign';
    if (typeof document!=='undefined') {
      part(new THREE.PlaneGeometry(1.4,.45),surfaceLabel('時差式',
        {width:384,height:128,font:106,color:'#19232a'}),center,3.2,z+.195);
      if (opposing) {
        part(new THREE.BoxGeometry(1.3,.4,.06),plaque.material,pole,2.65,z+.12);
        part(new THREE.PlaneGeometry(1.25,.38),surfaceLabel('右折禁止',
          {width:400,height:128,font:94,color:'#be2525'}),pole,2.65,z+.155);
      }
    }
  }
  const colors = {green:0x00ffad, yellow:0xffc126, red:0xff3022};
  const crossLenses=[];
  if (multilane) {
    // West-facing head, opposite approach supplied by the mirrored crossing.
    part(new THREE.CylinderGeometry(.07,.09,4.4,12),metal,13.5,2.2,-17.7);
    part(new THREE.CylinderGeometry(.055,.055,4.4,12),metal,13.5,3.78,-15.5).rotation.x=Math.PI/2;
    part(new RoundedBoxGeometry(.22,.64,1.65,3,.1),shell,13.35,3.78,-14);
    Object.entries(colors).forEach(([phase,color],i)=>{
      const lamp=part(new THREE.CircleGeometry(.20,24),
        new THREE.MeshBasicMaterial({color,toneMapped:false}),13.23,3.78,-14+(i-1)*.52);
      lamp.rotation.y=-Math.PI/2;
      lamp.name='cross-'+phase;
      crossLenses.push({phase,lamp});
    });
  }
  const lenses = Object.keys(colors).map((phase,i)=>{
    const x = center+(i-1)*.52;
    const hood = part(new THREE.CylinderGeometry(.225,.236,.22,24,1,true),
      shell,x,3.78,z+.35);
    hood.rotation.x = Math.PI/2;
    const lens = new THREE.MeshBasicMaterial({toneMapped:false});
    part(new THREE.CircleGeometry(.20,32),lens,x,3.78,z+.325).name = phase;
    return {phase,lens};
  });
  const board = new THREE.Group();
  board.name = 'arrow-board';
  group.add(board);
  board.add(part(new RoundedBoxGeometry(1.54,.71,.22,3,.085),shell,center,3.07,z+.16));
  const glyph = signalArrowGeometry();
  const led = new THREE.MeshBasicMaterial({color:colors.green,toneMapped:false});
  const arrows = ['straight','right'].map((name,i)=>{
    const x = center + (i-.5)*.69;
    const socket = part(new THREE.CircleGeometry(.29,32),new THREE.MeshBasicMaterial({color:0x091114}),x,3.07,z+.28);
    const arrow = part(glyph,led,x,3.07,z+.29);
    arrow.rotation.z = -i*Math.PI/2;
    arrow.name = name;
    board.add(socket,arrow);
    return arrow;
  });
  const branch = new THREE.Group();
  group.add(branch);
  const offset = branchZ-arrowLine;
  const pavement = new THREE.BoxGeometry(10,.08,2*road.laneWidth);
  const uv = pavement.attributes.uv;
  for(let i=0;i<uv.count;i++) uv.setXY(i,uv.getX(i)*2.5,uv.getY(i)*1.2);
  const surface = part(pavement,asphalt ?? new THREE.MeshStandardMaterial({color:0x686971}),6.98,.034,offset);
  surface.receiveShadow = true;
  branch.add(surface);
  for(const side of [-1,1]) {
    branch.add(part(new THREE.BoxGeometry(9.6,.012,.09),paint,7.2,.079,offset+side*(road.laneWidth-.13)));
  }
  for(const x of [4.2,8.8]) branch.add(part(new THREE.BoxGeometry(2.1,.012,.09),paint,x,.079,offset));
  branch.add(part(new THREE.BoxGeometry(.23,.012,2.14),paint,3.1,.079,offset+1.2));
  function update(light) {
    group.visible = Boolean(light);
    if (!light) return;
    updatePedestrians?.(light);
    for(const {phase,lamp} of crossLenses) lamp.visible=phase===light.crossPhase;
    group.position.z = light.line ?? signalLine;
    board.visible = Boolean(light.route);
    branch.visible = board.visible && !wide;
    for (const arrow of arrows) arrow.visible = light.arrow === arrow.name;
    const activePhase = opposing ? light.opposingPhase ?? light.phase : light.phase;
    for (const {phase,lens} of lenses) lens.color.setHex(phase===activePhase ? colors[phase] : 0x111b1d);
  }
  update(null);
  return {group,update};
}

export function uturnSignals() {
  const group = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({color:0x778284,roughness:.67});
  const shell = new THREE.MeshStandardMaterial({color:0x243137,roughness:.74});
  const colors = {green:0x00ffad,yellow:0xffc126,red:0xff3022};
  const {laneWidth,crossHalfWidth}=road.uturn;
  const signals = [
    ['south',0,-2*laneWidth-.8,-laneWidth,7.4,'phase'],
    ['north',Math.PI,-2*laneWidth-.8,-laneWidth,7.4,'opposingPhase'],
    ['east',Math.PI/2,-crossHalfWidth-.8,-crossHalfWidth/2,3*laneWidth+4.4,'crossPhase'],
    ['west',-Math.PI/2,-crossHalfWidth-.8,-crossHalfWidth/2,2*laneWidth+4.4,'crossPhase'],
  ].map(([name,heading,pole,center,distance,phaseKey])=>{
    const head=new THREE.Group();
    head.name=`uturn-signal-${name}`;
    head.rotation.y=heading;
    group.add(head);
    function part(geometry,material,x,y,z) {
      const mesh=new THREE.Mesh(geometry,material);
      mesh.position.set(x,y,z-distance);
      head.add(mesh);
      return mesh;
    }
    part(new THREE.CylinderGeometry(.076,.11,4.8,16),metal,pole,2.4,0);
    part(new THREE.CylinderGeometry(.13,.15,.46,16),shell,pole,.23,0);
    part(new THREE.CylinderGeometry(.051,.058,center-pole+.65,16),metal,(pole+center+.65)/2,4.44,0).rotation.z=Math.PI/2;
    part(new RoundedBoxGeometry(1.65,.64,.22,3,.1),shell,center,4.44,.16);
    const lamps=Object.entries(colors).map(([phase,color],i)=>{
      const x=center+(i-1)*.52;
      part(new THREE.CylinderGeometry(.225,.236,.22,24,1,true),shell,x,4.44,.35).rotation.x=Math.PI/2;
      const lens=part(new THREE.CircleGeometry(.2,24),new THREE.MeshBasicMaterial({toneMapped:false}),x,4.44,.325);
      lens.name=phase;
      return {lens,phase,color};
    });
    const arrows=[];
    const arrowKey = name==='east' ? 'crossArrow' : 'arrow';
    if (name==='south' || name==='east') {
      const glyph=signalArrowGeometry();
      glyph.scale(1.25,1.25,1);
      const dark=new THREE.MeshBasicMaterial({color:0x091114});
      const illuminated=new THREE.MeshBasicMaterial({color:colors.green,toneMapped:false});
      const directions=name==='south' ? ['straight','right'] : ['left'];
      for (const [i,direction] of directions.entries()) {
        const x=center+(i-(directions.length-1)/2)*.77;
        part(new RoundedBoxGeometry(.72,.67,.22,3,.085),shell,x,3.71,.16);
        part(new THREE.CircleGeometry(.28,24),dark,x,3.71,.28);
        const arrow=part(glyph,illuminated,x,3.71,.29);
        if (direction==='right') arrow.rotation.z=-Math.PI/2;
        if (direction==='left') arrow.rotation.z=Math.PI/2;
        arrow.name=`${direction}-arrow`;
        arrows.push({direction,arrow});
      }
    }
    return {lamps,phaseKey,arrowKey,arrows};
  });
  function update(light) {
    for (const {lamps,phaseKey,arrowKey,arrows} of signals) {
      const active=light?.[phaseKey] ?? 'red';
      for (const {lens,phase,color} of lamps) lens.material.color.setHex(phase===active ? color : 0x111b1d);
      for (const {direction,arrow} of arrows) arrow.visible=light?.[arrowKey]===direction;
    }
  }
  update(null);
  return {group,update};
}

function ruralSignage(scene) {
  const [marking, sign] = road.rural.stops;
  // Text follows the driver's line of sight, with 止 farthest from the car.
  [...'止まれ'].forEach((letter,i) => {
    const glyph = new THREE.Mesh(new THREE.PlaneGeometry(1.24,1.94),
      surfaceLabel(letter,{width:192,height:192,font:163}));
    glyph.rotation.x = -Math.PI/2;
    glyph.position.set(-road.laneWidth/2,.018,marking+1.75+i*2);
    scene.add(glyph);
  });
  const label = new THREE.Mesh(new THREE.PlaneGeometry(.61,.24),
    surfaceLabel('止まれ',{font:76}));
  label.position.set(-road.laneWidth-.47,2.57,sign+.018);
  scene.add(label);
}

function addSignage(scene) {
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.27), surfaceLabel('止まれ', { font: 64 }));
  sign.rotation.y = -Math.PI / 2;
  sign.position.set(road.stopX - 0.565, 2.46, road.drivewayZ + road.drivewayWidth / 2 + 0.18);
  scene.add(sign);

  const roadText = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.19), surfaceLabel('止まれ'));
  roadText.rotation.x = -Math.PI / 2;
  roadText.rotateZ(-Math.PI / 2);
  roadText.position.set(road.stopX - 1.4, 0.031, road.drivewayZ);
  scene.add(roadText);

  const x = road.lotLeft + 0.6;
  const z = road.drivewayZ + road.lotDepth / 2 - 0.37;
  const post = new THREE.Mesh(
    new THREE.CylinderGeometry(0.046, 0.046, 2.6, 10),
    new THREE.MeshStandardMaterial({ color: '#71827a' }),
  );
  post.position.set(x, 1.3, z);
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(0.85, 0.70, 0.08),
    new THREE.MeshStandardMaterial({ color: '#426484' }),
  );
  board.position.set(x, 2.29, z);
  scene.add(post, board);
  const boardText = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.64), surfaceLabel('P'));
  boardText.position.set(x, 2.29, z - 0.045);
  boardText.rotation.y = Math.PI;
  scene.add(boardText);
}

function otherCar(model, color) {
  const clone = model.clone();
  clone.traverse((object) => {
    if (!object.isMesh || !object.material.name.includes('paint')) return;
    object.material = object.material.clone();
    object.material.color.set(color);
  });
  const shadow = contactShadow();
  shadow.position.y = 0.017;
  clone.add(shadow);
  return clone;
}

function addHorizon(scene) {
  const peaks = [
    [-110, -151, 48, 67, '#9aa9a5'], [-68, -178, 54, 59, '#9eafac'],
    [85, -173, 69, 52, '#99a9a7'], [38, -172, 37, 31, '#a8b8b1'],
  ];
  for (const [x, z, radius, height, color] of peaks) {
    const mountain = new THREE.Mesh(
      new THREE.ConeGeometry(radius, height, 8),
      new THREE.MeshStandardMaterial({ color, flatShading: true }),
    );
    mountain.position.set(x, height / 2 - 6, z);
    scene.add(mountain);
  }

  const profile = [new THREE.Vector2(0, 45), new THREE.Vector2(11, 44.5), new THREE.Vector2(31, 12), new THREE.Vector2(55, 0)];
  const geometry = new THREE.LatheGeometry(profile, 21);
  const mountain = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: '#7f939a', flatShading: true }));
  mountain.position.set(-16, -4, -149);
  const snow = new THREE.Mesh(
    new THREE.LatheGeometry([new THREE.Vector2(0,45.2), new THREE.Vector2(11.2,44.65), new THREE.Vector2(20,30.8)], 21),
    new THREE.MeshStandardMaterial({ color: '#ececdf', flatShading: true, side: THREE.DoubleSide }),
  );
  mountain.add(snow);
  scene.add(mountain);
}

function contactShadow() {
  const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(32, 32, 14, 32, 32, 31);
  gradient.addColorStop(0, 'rgba(12,16,24,.86)');
  gradient.addColorStop(1, 'rgba(21,27,26,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 5.1),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  return shadow;
}

function setupCabin(car, lowBeamsOn) {
  const signalStalk = car.getObjectByName('SignalStalk');
  const wiperStalk = car.getObjectByName('WiperStalk');
  const blades = ['LeftWiper', 'RightWiper'].map(name => car.getObjectByName(name));
  const windshieldNormal = new THREE.Vector3(0, -blades[0].userData.glassSlope, 1).normalize();
  fasciaVents(car);
  if (lowBeamsOn) {
    lightStalkMarkings(signalStalk);
    lightStalkMarkings(wiperStalk);
  }
  const updatePanel = instrumentPanel(car, lowBeamsOn);
  const updateGlass = windshieldRain(car, blades);
  return (state, rainTime) => {
    signalStalk.rotation.z = state.signalLever * 0.23;
    wiperStalk.rotation.z = -state.wiperLever * 0.23;
    const sweep = -wiperSweepAngle(state.wiperPhase);
    for (const blade of blades) blade.quaternion.setFromAxisAngle(windshieldNormal, sweep);
    updateGlass(rainTime, state.wiperPhase);
    updatePanel(state.speed, state.signal, state.blinkOn);
  };
}

// Advance and fork signs share textures and geometry.
function forkSigns(scene) {
  const {fork,signOffsets}=road.etc;
  for (const [side,name,roman] of [[-1,'名護','Nago'],[1,'那覇','Naha']]) {
    const canvas=Object.assign(document.createElement('canvas'),{width:1024,height:480});
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#006746';
    ctx.fillRect(0,0,1024,480);
    ctx.strokeStyle=ctx.fillStyle='#ffffff';
    ctx.lineWidth=12;
    ctx.strokeRect(14,14,996,452);
    ctx.textAlign='center';
    ctx.font='bold 190px sans-serif';
    ctx.fillText(name,512-side*150,243);
    ctx.font='bold 105px sans-serif';
    ctx.fillText(roman,512-side*150,378);
    ctx.translate(512+side*300,240);
    ctx.scale(side,1);
    ctx.beginPath();
    ctx.moveTo(-108,120);
    ctx.lineTo(104,-92);
    ctx.moveTo(-64,-92);
    ctx.lineTo(104,-92);
    ctx.lineTo(104,76);
    ctx.lineWidth=45;
    ctx.stroke();
    const map=new THREE.CanvasTexture(canvas);
    map.colorSpace=THREE.SRGBColorSpace;
    const sign=new THREE.Mesh(new THREE.PlaneGeometry(5.6,2.625),
      new THREE.MeshBasicMaterial({map,toneMapped:false}));
    for (const offset of signOffsets) {
      const board=sign.clone();
      board.position.set(side*2.84,5.45,fork+offset+.17);
      scene.add(board);
    }
  }
}

// Both boards and the moving arm follow the same lane selection on each reset.
function tollEquipment(scene) {
  forkSigns(scene);
  const {entry, center, bar} = road.etc;
  function panel(text, color, width, height) {
    const group = new THREE.Group();
    const back = new THREE.Mesh(new THREE.BoxGeometry(width,height,.16),
      new THREE.MeshBasicMaterial({color,toneMapped:false}));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(width*.96,height*.86),
      surfaceLabel(text,{width:512,height:160,font:120}));
    face.position.z=.09;
    group.add(back,face);
    scene.add(group);
    return group;
  }
  const dedicated=panel('ETC専用', '#702da4',4.4,1.46);
  const general=panel('一般', '#067351',4.4,1.46);
  const speed=panel('20 km/h 以下','#532786',3.8,.72);
  const status=panel('通行可','#007c58',1.15,.55);
  const arm = new THREE.Group();
  const red=new THREE.MeshBasicMaterial({color:'#e53226'});
  const white=new THREE.MeshBasicMaterial({color:'#fff9e7'});
  const segment=new THREE.BoxGeometry(.38,.16,.12);
  for(let i=0;i<9;i++){
    const stripe=new THREE.Mesh(segment,i%2 ? white : red);
    stripe.position.x=-(i+.5)*.38;
    arm.add(stripe);
  }
  scene.add(arm);
  return state=>{
    const lane=state.etc;
    dedicated.position.set(lane,4.58,entry-.6);
    general.position.set(-lane,4.58,entry-.6);
    speed.position.set(lane,3.44,entry-.6);
    arm.position.set(lane+center-.62,1.02,bar);
    status.position.set(lane+center,2.62,bar+1.3);
    status.visible=state.junction.entered;
    arm.rotation.z=status.visible ? -1.48*THREE.MathUtils.smoothstep(entry-state.z,4,9) : 0;
  };
}

export async function createScene(container, lesson, nightProfile = null) {
  const multilane = lesson === 'green-right';
  const wide = multilane || lesson === 'straight' || lesson === 'right';
  const rural = lesson === 'rural';
  const etc = lesson === 'etc';
  const uturn = lesson === 'uturn';
  const standalone=rural || etc || uturn;
  const scene = new THREE.Scene();
  // Keep the side view consistent, limiting vertical zoom on narrow screens.
  const halfWidth = Math.tan(THREE.MathUtils.degToRad(47));
  const camera = new THREE.PerspectiveCamera(64, 1, 0.08, 410);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(1.6, window.devicePixelRatio));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.13;
  container.append(renderer.domElement);

  const loader = new GLTFLoader();
  const streetAsset = uturn ? 'uturn' : etc ? 'etc' : rural ? 'rural' : multilane ? 'multilane' : wide ? 'junction' : 'neighborhood';
  const roadPaint = roadPaintTexture();
  const [street, car, materials, sky, pedestrian] = await Promise.all([
    loader.loadAsync(`/assets/${streetAsset}.glb?v=${uturn ? "uturn-corner-house-2" : rural ? "rural-corner-1" : etc ? "etc-weathered-booth-1" : "shared-2"}`).then(async map => {
      map.nightPorch = nightPorchPosition(map.scene, nightProfile);
      finishRoadMarkings(map.scene, roadPaint, streetAsset);
      await placeScenery(map.scene,loader);
      return map;
    }),
    loadCarModel(loader),
    loadSurfaces(),
    !nightProfile && renderer.extensions.has('EXT_color_buffer_float') ? loadDaylight() : null,
    multilane ? loader.loadAsync('/assets/pedestrian.glb') : null,
  ]);
  scene.add(street.scene, car);
  springScene(scene, renderer, street.scene, car, materials, sky, standalone, Boolean(nightProfile));
  if (nightProfile) lightNightStreet(scene, street.scene, nightProfile, road.uturn, street.nightPorch);
  if (rural) ruralSignage(scene);
  else if (!wide && !standalone) addSignage(scene);
  if (!standalone) addHorizon(scene);
  // Keep the daylight HDR environment on the car. The local cubemap can
  // produce black paint on some WebGL renderers when it overrides that map.
  if (nightProfile) captureStreet(scene, renderer, car, wide || standalone ? 0 : road.lotRight, road.drivewayZ);
  let asphalt;
  street.scene.traverse(mesh => {
    if (mesh.material?.name?.startsWith('Asphalt')) asphalt = mesh.material;
  });
  const toll = etc ? tollEquipment(scene) : null;
  const crossing = uturn ? uturnSignals() : standalone ? null : signalCrossing(asphalt,wide,multilane);
  if (crossing) {
    scene.add(crossing.group);
    finishRoadMarkings(crossing.group, roadPaint);
  }
  const opposite = wide ? signalCrossing(asphalt,true,multilane,true) : null;
  if (opposite) {
    const pivot = new THREE.Group();
    pivot.rotation.y = Math.PI;
    pivot.add(opposite.group);
    scene.add(pivot);
    finishRoadMarkings(pivot, roadPaint);
  }
  const colors = etc ? [] : ['#596b77', '#a3ac99', '#8c4e43'];
  if (wide) colors.push('#d7a04b');
  if (multilane) colors.push('#e3ded2','#717d8b','#913f34','#f1eee6','#2f5057');
  if (uturn) colors.push('#d7a04b','#e3ded2','#2f5057');
  const template = etc ? null : trafficModel(car);
  const traffic = colors.map((color) => otherCar(template, color));
  const updateIndicators = traffic.length ? traffic.map(trafficDetails(template)) : [];
  if (nightProfile) {
    illuminateHeadlamps([car, ...traffic]);
    const projection = trafficHeadlightProjection();
    for (const model of traffic) model.add(projection.clone());
    addLowBeams(car, uturn ? 360 : undefined);
  }
  const brakeLights = traffic.map(model => {
    const lamps = [];
    model.traverse(part => {
      if (!part.isMesh || !part.material.name.startsWith('Red lamp')) return;
      const lamp = part.material.clone();
      lamp.emissive.setHex(0xff1100);
      lamp.emissiveIntensity = 0;
      part.material = lamp;
      lamps.push(lamp);
    });
    return lamps;
  });
  if (traffic.length) scene.add(...traffic);
  for (const [index, { x, z, heading }] of (wide || standalone ? [] : parkedVehicles).entries()) {
    const parked = otherCar(template, ['#adb5bb', '#845240'][index]);
    parked.position.set(x, 0.018, z);
    parked.rotation.y = heading;
    parked.traverse(part => {
      if (part.isMesh && !part.material.transparent) part.castShadow = true;
    });
    scene.add(parked);
  }
  const shadow = contactShadow();
  car.add(shadow);
  shadow.position.y = 0.017;

  // The reflection capture ran before the parked cars were in place.
  renderer.shadowMap.needsUpdate = true;
  const updateMirror = rearView(scene,renderer,car,wide || rural || uturn,rural || uturn);
  if (uturn && nightProfile) addHeadlightMist(car);

  function resize() {
    const { clientWidth: width, clientHeight: height } = container;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    const verticalFov = 2 * Math.atan(halfWidth / camera.aspect);
    camera.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(verticalFov), 60, 72);
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(container);
  resize();

  const updateCabin = setupCabin(car, Boolean(nightProfile));
  // Each copy needs its own skeleton and mixer. Geometry and clips are shared.
  const walkers = pedestrian ? [null, '#35a7a0', '#ca4854', '#527cc9'].map(color=>{
    const model = cloneSkeleton(pedestrian.scene);
    const coat = new Map();
    if (color) model.traverse(part=>{
      if (!part.isMesh || !part.material.name.startsWith('Amber')) return;
      if (!coat.has(part.material)) {
        const fabric = part.material.clone();
        fabric.color.set(color);
        coat.set(part.material,fabric);
      }
      part.material = coat.get(part.material);
    });
    const shade = contactShadow();
    shade.scale.set(.25,.23,1);
    shade.position.y = -.01;
    shade.material.opacity = .55;
    model.add(shade);
    scene.add(model);
    return pedestrianAnimator({scene:model, animations:pedestrian.animations});
  }) : [];
  const wheel = car.getObjectByName('SteeringWheel');
  const seat = car.getObjectByName('DriverEye')?.position ?? new THREE.Vector3(0.327, 1.35, 0.31);
  const normalFog = scene.fog;
  const rainFog = new THREE.FogExp2(nightProfile ? '#24344a' : '#8999ab', .021);
  const rainStreaks = heavyRain(Boolean(nightProfile));
  const skyUniform = scene.getObjectByName('Sunny sky')?.material.uniforms.overcast;
  const sun = scene.children.find(light => light.isDirectionalLight);
  const clearSun = sun?.intensity;
  const dryAsphalt = asphalt?.color.clone();
  const dryRoughness = asphalt?.roughness;
  car.add(rainStreaks);

  function render(state, glance = 0, rainTime = null) {
    const raining = rainTime !== null;
    if (rainStreaks.visible !== raining) {
      rainStreaks.visible = raining;
      scene.fog = raining ? rainFog : normalFog;
      if (skyUniform) skyUniform.value = Number(raining);
      if (sun) sun.intensity = raining ? clearSun * .46 : clearSun;
      if (dryAsphalt) {
        asphalt.color.copy(dryAsphalt).multiplyScalar(raining ? .67 : 1);
        asphalt.roughness = raining ? .67 : dryRoughness;
      }
    }
    if (raining) {
      rainStreaks.material.uniforms.time.value = rainTime;
      rainStreaks.material.uniforms.speed.value = Math.abs(state.speed);
    }
    toll?.(state);
    updateCabin(state, rainTime);
    walkers.forEach((update,i)=>update(state.pedestrians[i],state.light.elapsed));
    wheel.rotation.y = THREE.MathUtils.degToRad(state.steering);
    positionCockpit(car, camera, seat, state, glance);
    crossing?.update(state.light);
    opposite?.update(state.light);
    const vehicles = multilane ? state.traffic.concat(state.crossTraffic) : state.traffic;
    traffic.forEach((model,i) => {
      const v=vehicles[i];
      model.visible=Boolean(v && Math.abs(v.z)<(uturn ? 70 : 115) && Math.abs(v.x)<(uturn ? 48 : rural ? 51 : 79));
    });
    for (const [index, vehicle] of vehicles.entries()) {
      traffic[index].position.set(vehicle.x, 0.018, vehicle.z);
      traffic[index].rotation.y = vehicle.heading;
      const blink = (state.trafficBlinkTime + index * .17) % .8 < .4;
      updateIndicators[index](trafficTurnSignal(state, vehicle), blink);
      for (const lamp of brakeLights[index]) lamp.emissiveIntensity = vehicle.braking ? 2.2 : nightProfile ? .65 : 0;
    }
    updateMirror(state);
    renderer.render(scene, camera);
    // Keep the last forward-facing reference while the driver looks sideways.
    return glance ? null : wheelCenter(camera, wheel);
  }
  if (nightProfile) {
    // Compile both lighting configurations before play. The mirrors hide the
    // player car and its headlights during their render passes.
    await renderer.compileAsync(scene, camera);
    car.visible = false;
    try {
      await renderer.compileAsync(scene, camera);
    } finally {
      car.visible = true;
    }
  }
  const start = createDrive(() => .5, lesson);
  renderer.domElement.style.visibility = 'hidden';
  try {
    // Draw the actual view and mirror passes while the loading overlay is up.
    for (const [state, glances] of warmupViews(start, lesson)) {
      for (const glance of glances) {
        await new Promise(requestAnimationFrame);
        render(state, glance);
      }
    }
    await new Promise(requestAnimationFrame);
    render(start, 0, .5);
    render(start);
  } finally {
    renderer.domElement.style.visibility = '';
  }
  render.pickControl = cockpitPicker(camera, wheel, car.getObjectByName('WiperStalk'), car.getObjectByName('SignalStalk'));
  return render;
}

export function warmupViews(start, lesson) {
  const [carHalfLength] = constants;
  const margin = carHalfLength + .15;
  const survey = [0, 1, -1];

  if (lesson === 'parking') return [[{...start, x: road.stopX - margin}, survey]];
  if (lesson === 'rural') {
    return road.rural.stops.map(z => [{...start, z: z + margin}, survey]);
  }
  if (lesson === 'etc') {
    return [
      [{...start, z: road.etc.entry + margin}, survey],
      [{...start, z: road.etc.bar - 2, junction: {...start.junction, entered: true}}, [0]],
      [{...start, z: road.etc.straightEnd - 20}, [0]],
    ];
  }

  const atStop = {...start, z: start.light.line + margin, light: {...start.light}};
  if (lesson === 'green-right') {
    const waiting = createDrive(() => .5, lesson);
    waiting.x = 0;
    // The staggered signal starts its clock just before the stop line.
    waiting.z = waiting.light.line + carHalfLength + 7.9;
    const junctionViews = [[6.6, [0, -.72]], [11, [0]], [33, [0]]].map(([elapsed, glances]) => {
      while (waiting.light.elapsed < elapsed) stepDrive(waiting, {}, 1 / 60);
      return [structuredClone(waiting), glances];
    });
    return [[atStop, survey], ...junctionViews];
  }
  if (lesson === 'uturn') {
    Object.assign(atStop.light, {arrow: 'right', crossArrow: 'left'});
    // Recreate the measured braking view. The mirror sees different traffic
    // during the cross green than it does after the right arrow comes on.
    const approach = createDrive(() => .5, 'uturn');
    const dt = 1 / 60;
    for (let frame = 0; frame < 1200 && lineDistance(approach) > .67; frame++) {
      const target = Math.min(7, Math.sqrt((lineDistance(approach) - .3) * 5));
      stepDrive(approach, {brake: approach.speed > target + .1, accelerate: approach.speed < target}, dt);
    }
    return [[atStop, survey], [approach, [0]]];
  }
  if (lesson === 'straight' || lesson === 'right') atStop.light.arrow = lesson;
  return [[atStop, survey]];
}

export function wheelCenter(camera, wheel) {
  const p = wheel.getWorldPosition(new THREE.Vector3()).project(camera);
  return { x: (1 + p.x) / 2, y: (1 - p.y) / 2 };
}

export function easeCockpitGlance(current, target, dt) {
  const angle = THREE.MathUtils.damp(current, target, 14, dt);
  // Reach exact center so the mouse can refresh its steering-wheel reference.
  return Math.abs(angle - target) < .002 ? target : angle;
}

export function positionCockpit(car, camera, seat, state, glance = 0) {
  const impact = state.curbImpact;
  let pitch = 0;
  let lift = 0;
  if (impact) {
    const strength = Math.min(1, .25 + Math.abs(impact.speed) / 8);
    const wave = strength * Math.exp(-11 * impact.age) * Math.cos(32 * impact.age);
    pitch = -Math.sign(impact.speed) * .024 * wave;
    lift = .014 * wave;
  }
  car.position.set(state.x, .018 + lift, state.z);
  car.rotation.set(pitch, state.heading, 0, 'YXZ');
  // Leave a small relative motion between the driver's head and the dashboard.
  camera.position.copy(seat);
  camera.position.z += .17 * Math.min(0, glance);
  camera.position.multiply(car.scale).applyQuaternion(car.quaternion).add(car.position);
  camera.position.y -= lift * .35;
  camera.quaternion.copy(car.quaternion);
  camera.rotateX(-pitch * .35);
  camera.rotateY(glance * 1.22);
  camera.rotateX(-.10);
}

// Test in model-local metres so the hit areas follow the moving cockpit and stalks.
export function cockpitPicker(camera, wheel, wiper, signal) {
  const caster = new THREE.Raycaster();
  const ray = new THREE.Ray(), inverse = new THREE.Matrix4(), point = new THREE.Vector3();
  const disk = new THREE.Plane(new THREE.Vector3(0,1,0),0);
  const grip = side => new THREE.Box3().setFromCenterAndSize(
    new THREE.Vector3(side*.244,.021,-.004), new THREE.Vector3(.112,.05,.044));
  const left = grip(-1), right = grip(1);
  function local(part) {
    return ray.copy(caster.ray).applyMatrix4(inverse.copy(part.matrixWorld).invert());
  }
  return (x,y) => {
    caster.setFromCamera({x:2*x-1,y:1-2*y}, camera);
    // The rim covers the inside ends of the stalks.
    if (local(wheel).intersectPlane(disk,point) && point.lengthSq() <= .192 ** 2) return 'wheel';
    if (local(wiper).intersectsBox(left)) return 'wiper';
    if (local(signal).intersectsBox(right)) return 'signal';
    return null;
  };
}

// Quaternius Hoodie Character (CC0), prepared by assets/build_pedestrian.py.
// Read the planted foot's backward travel in each half of the source clip.
export function walkClock(steps) {
  const distances = steps.map(samples => {
    let previous = 0;
    return samples.map(position => {
      previous = Math.max(previous, samples[0] - position);
      return previous;
    });
  });
  const stride = distances[0].at(-1) + distances[1].at(-1);
  const halfStride = stride / 2;
  return {
    stride,
    phase(distance) {
      const cycle = ((distance % stride) + stride) % stride;
      const half = cycle >= halfStride ? 1 : 0;
      const path = distances[half];
      const target = (cycle / halfStride - half) * path.at(-1);
      if (target <= 0) return half * .5;
      const end = path.findIndex(value => value >= target);
      if (end < 1) return (half + 1) * .5;
      const fraction = (target - path[end-1]) / (path[end] - path[end-1]);
      return (half + (end-1+fraction)/(path.length-1)) * .5;
    },
  };
}

const pedestrianGaits = new WeakMap();

function samplePedestrianGait(walker, mixer, idle, walk) {
  const feet = ['FootL','FootR'].map(name => walker.getObjectByName(name));
  if (!feet.every(Boolean)) return null;
  const clip = walk.getClip();
  if (pedestrianGaits.has(clip)) return pedestrianGaits.get(clip);

  idle.setEffectiveWeight(0);
  walk.setEffectiveWeight(1);
  const position = new THREE.Vector3();
  const samples = feet.map((foot, half) => {
    const positions = [];
    // The heel lift starts near the end of each half-cycle. Use the stance
    // samples first and extrapolate briefly through the push-off.
    for (let frame=0; frame<=14; frame++) {
      walk.time = (half*.5 + frame/32)*clip.duration;
      mixer.update(0);
      positions.push(walker.worldToLocal(foot.getWorldPosition(position)).z*.94);
    }
    const pushOff = (positions[11]-positions[14])/3;
    positions.push(positions[14]-pushOff,positions[14]-2*pushOff);
    return positions;
  });
  const clock = walkClock(samples);
  pedestrianGaits.set(clip,clock);
  return clock;
}

export function pedestrianAnimator({scene: walker, animations}) {
  walker.scale.setScalar(.94);
  const mixer = new THREE.AnimationMixer(walker);
  const idle = mixer.clipAction(THREE.AnimationClip.findByName(animations, 'Idle')).play();
  const walk = mixer.clipAction(THREE.AnimationClip.findByName(animations, 'Walk')).play();
  const gait = samplePedestrianGait(walker, mixer, idle, walk);

  return ({x,z,direction=-1,visible=true,sidewalk=0}, elapsed) => {
    walker.visible = visible;
    if (!visible) return;
    walker.rotation.y = sidewalk ? Math.sign(sidewalk)*Math.PI/2 : direction===1 ? 0 : Math.PI;
    // Share the simulation clock and position, including when paused or restarted.
    const distance = sidewalk ? Math.abs(sidewalk) : 6.6 + direction*z;
    const weight = THREE.MathUtils.smoothstep(sidewalk ? distance : 6.6 - Math.abs(z), 0, gait ? .38 : .22);
    if (gait && sidewalk > 0) {
      const crossingYaw = direction === 1 ? 0 : Math.PI;
      const angle = crossingYaw - walker.rotation.y;
      const turning = 1-THREE.MathUtils.smoothstep(distance,0,.52);
      walker.rotation.y += Math.atan2(Math.sin(angle),Math.cos(angle))*turning;
    }
    const curb = THREE.MathUtils.smoothstep(Math.abs(z), 5.9, 6.3);
    walker.position.set(x, .04 + .06*curb, z);
    idle.time = elapsed % idle.getClip().duration;
    idle.setEffectiveWeight(1-weight);
    const phase = gait ? gait.phase(distance) : distance / 1.6 % 1;
    walk.time = phase * walk.getClip().duration;
    walk.setEffectiveWeight(weight);
    mixer.update(0);
  };
}
