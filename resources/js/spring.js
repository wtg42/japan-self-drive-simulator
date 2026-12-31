import { sunnySky } from './sunny-sky.js';
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { road } from './driving.js';

// Local Poly Haven CC0 assets, https://polyhaven.com/license
// Set the repeat width in metres, independently of render resolution.
const surfaces = {
  Asphalt: { asset: 'asphalt_04', width: 4.04, normal: .80, tint: '#a8a6a3' },
  Masonry: { asset: 'concrete_block_wall_02', width: 2, normal: .85, tint: '#ffffff', gain: 5.3 },
  Stucco: { asset: 'plastered_wall_04', width: 3.2, normal: .85, gain: 2.95 },
  Leather: { asset: 'leather_white', width: .48, normal: 1.2, tint: '#56647b' },
};

export async function loadSurfaces(loader = new THREE.TextureLoader()) {
  const result = {};
  await Promise.all(Object.entries(surfaces).map(async ([kind, {asset}]) => {
    const textures = await Promise.allSettled(['diff','nor_gl','rough'].map(channel =>
      loader.loadAsync(`/assets/${asset}_${channel}_1k.jpg`)));
    if (textures.some(texture => texture.status === 'rejected')) {
      for (const texture of textures) texture.value?.dispose();
      console.warn(`Using generated fallback for ${asset}`);
      return;
    }
    const [map, normalMap, roughnessMap] = textures.map(({value}) => {
      value.wrapS = value.wrapT = THREE.RepeatWrapping;
      value.anisotropy = 4;
      return value;
    });
    map.colorSpace = THREE.SRGBColorSpace;
    result[kind] = { map, normalMap, roughnessMap };
  }));
  return result;
}

export async function loadDaylight() {
  try {
    const sky = await new HDRLoader().loadAsync('/assets/kloofendal_48d_partly_cloudy_puresky_1k.hdr');
    sky.mapping = THREE.EquirectangularReflectionMapping;
    return sky;
  } catch {
    console.warn('Using generated sky');
    return null;
  }
}

function generator(seed) {
  return () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
}

function texture(size, paint) {
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
  const random = generator(107);
  paint(canvas.getContext('2d'), size, random);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  return map;
}

function sprays(pink) {
  const colors = pink ? ['#bc6581','#e592a5','#ffbcc4','#ffdbdc','#fff1ea']
    : ['#203921','#415830','#60783a','#90a150','#b5bb77'];
  return texture(1024, (ctx, size, rand) => {
    ctx.scale(size/256,size/256);
    for (let i = 0; i < 46; i++) {
      const a = rand()*Math.PI*2, r = Math.sqrt(rand())*95;
      const x = 128 + Math.cos(a)*r, y = 128 + Math.sin(a)*r;
      const light = rand()*1.8 + (256-y)/89;
      for (let j = 0; j < 56; j++) {
        const dx = (rand()-.5)*39, dy = (rand()-.5)*39;
        ctx.fillStyle = colors[THREE.MathUtils.clamp(Math.floor(light + rand() - dy/18), 0, 4)];
        const angle = rand()*Math.PI;
        if (pink) {
          const r = 1.5+rand()*1.45;
          for (let petal=0;petal<5;petal++) {
            const t = angle+petal*Math.PI*2/5;
            ctx.beginPath();
            ctx.ellipse(x+dx+Math.cos(t)*r,y+dy+Math.sin(t)*r,r,r*.63,t,0,Math.PI*2);
            ctx.fill();
          }
          ctx.fillStyle = '#c87578';
          ctx.beginPath();
          ctx.arc(x+dx,y+dy,r*.42,0,Math.PI*2);
          ctx.fill();
        } else {
          ctx.save();
          ctx.translate(x+dx,y+dy);
          ctx.rotate(angle);
          const r = 3+rand()*4;
          ctx.beginPath();
          ctx.moveTo(-r,0);
          ctx.quadraticCurveTo(0,-r,r,0);
          ctx.quadraticCurveTo(0,r*.82,-r,0);
          ctx.fill();
          ctx.strokeStyle = '#e0e7ad50';
          ctx.lineWidth = .44;
          ctx.beginPath();
          ctx.moveTo(-r*.82,0);
          ctx.quadraticCurveTo(0,-r*.19,r*.81,0);
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  });
}

// Scatter a few small drifts along the curb, leaving the centre of the exit clear.
function fallenPetals(scene) {
  const random = generator(342);
  const petals = new THREE.InstancedMesh(
    new THREE.CircleGeometry(1,6),
    new THREE.MeshBasicMaterial({color:0xffb8be}), 480,
  );
  const petal = new THREE.Object3D();
  for (let i=0; i<petals.count; i++) {
    const side = i%5 ? -1 : 1;
    const edge = random()**2;
    petal.position.set(road.lotRight+.1+random()*(road.stopX-road.lotRight-.55),.012,
      road.drivewayZ+side*(road.drivewayWidth/2-.08-edge*1.25));
    petal.rotation.set(-Math.PI/2,0,random()*Math.PI);
    petal.scale.set(.009+random()*.015,.008+random()*.006,1);
    petal.updateMatrix();
    petals.setMatrixAt(i,petal.matrix);
  }
  scene.add(petals);
}

// A sparse outer canopy writes only to the cached sunlight shadow map.
// The gaps between leaf clusters let small pools of light reach the apron.
function addCanopyShade(scene) {
  const map = texture(512,(ctx, size, random) => {
    ctx.fillStyle = '#fff';
    for (let i=0; i<260; i++) {
      const angle = random()*Math.PI*2;
      const r = Math.sqrt(random())*217;
      const x = size/2+Math.cos(angle)*r;
      const y = size/2+Math.sin(angle)*r;
      for (let j=0; j<20; j++) {
        ctx.beginPath();
        ctx.ellipse(x+random()*54-27,y+random()*54-27,3+random()*7,2+random()*3,
          random()*Math.PI,0,Math.PI*2);
        ctx.fill();
      }
    }
  });
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(9,7),
    new THREE.MeshBasicMaterial({map, alphaTest:.45, side:THREE.DoubleSide,
      colorWrite:false, depthWrite:false}));
  shade.rotation.x = -Math.PI/2;
  shade.position.set(road.startX+2.35,4.4,road.drivewayZ-5.34);
  shade.castShadow = true;
  scene.add(shade);
}

function finish(kind) {
  return texture(['Asphalt','Grass','Bark','Tile','Window'].includes(kind) ? 1024 : 256, (ctx, n, rand) => {
    const pixels = ctx.createImageData(n,n);
    const grain = { Asphalt: 84, Leather: 44, Headliner: 21, Grass: 92, Hedge: 135, Stucco: 36 }[kind] ?? 45;
    for (let y=0; y<n; y++) {
      for (let x=0; x<n; x++) {
        let v = 247 - grain*rand();
        if (kind === 'Tile') v *= (.83+.16*Math.cos(x*Math.PI/8)) * (y%32<4 ? .54 : 1);
        if (kind === 'Masonry' && (y%32<2 || (x+32*Math.floor(y/32))%64<2)) v *= .64;
        if (kind === 'Window') {
          const u=x/n, h=y/n;
          const curtain=0.5+0.5*Math.cos(u*120+Math.sin(u*19));
          v=88+86*h+(u<.24 || u>.76 ? 30*curtain : 0)+12*Math.sin(8*h+2*u);
        }
        if (kind === 'Bark') {
          const ridge = Math.sin(x*.33 + 1.7*Math.sin(y*.019+x*.017));
          v = 176+ridge*42+24*Math.sin(x*.11+y*.038)-21*rand();
        }
        if (kind === 'Grass') {
          v += 11*Math.sin(x*.047+y*.061) + 13*Math.cos(x*.028-y*.038);
          pixels.data.set([v*.94,v, v*.78,255],(y*n+x)*4);
          continue;
        }
        if (kind === 'Asphalt') v += 8*Math.sin(x*.049)*Math.cos(y*.074)+5*Math.cos((y+x)*.16);
        pixels.data.set([v,v,v,255], (y*n+x)*4);
      }
    }
    ctx.putImageData(pixels,0,0);
  });
}

// Project in model space once, before cars are cloned and moved.
function project(mesh, scale) {
  const geometry = mesh.geometry;
  const { position, normal } = geometry.attributes;
  const uv = new THREE.BufferAttribute(new Float32Array(position.count*2),2);
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i=0; i<position.count; i++) {
    p.fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld);
    n.fromBufferAttribute(normal,i).transformDirection(mesh.matrixWorld);
    if (Math.abs(n.y) > .7) uv.setXY(i,p.z/scale,p.x/scale);
    else uv.setXY(i,(Math.abs(n.x) > .7 ? p.z : p.x)/scale,p.y/scale);
  }
  geometry.setAttribute('uv',uv);
}

const roadPaintNames = {
  neighborhood: ['#dedbcb', '#e9e0c9', '#eae1ca', '#f5eee0'],
  junction: ['#f5f2dd', '#eca84d'],
  multilane: ['#f5f2dd', '#eca84d'],
  rural: ['#fff9e7'],
  etc: ['#f2eee1'],
  uturn: ['#f4f0df', '#eae1ca'],
};

export function roadPaintTexture() {
  return texture(256, (ctx, size, random) => {
    const image = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const grain = random();
        const wear = Math.sin(2 * Math.PI * (2 * x + y) / size)
          * Math.cos(2 * Math.PI * (x - 3 * y) / size);
        // Keep the stripes opaque and legible, with darker pores in the paint.
        const shade = grain < .022 + .014 * wear
          ? 106 + 76 * random()
          : 234 + 21 * grain - 9 * Math.max(0, wear);
        image.data.set([shade, shade, shade, 255], 4 * (y * size + x));
      }
    }
    ctx.putImageData(image, 0, 0);
  });
}

export function finishRoadMarkings(root, map, asset) {
  const names = roadPaintNames[asset] ?? ['Road paint'];
  root.updateWorldMatrix(true, true);
  root.traverse(mesh => {
    const material = mesh.material;
    if (!mesh.isMesh || !names.includes(material?.name)) return;
    material.userData.roadPaint = true;
    material.map = map;
    material.bumpMap = map;
    material.bumpScale = .001;
    material.roughness = .88;
    project(mesh, .72);
  });
}

function weatheredStucco(source, style) {
  const floors = style === 'house-2' ? 2 : 1;
  const booth = style === 'booth';
  return texture(512, (ctx, size, random) => {
    if (source?.image) {
      const tiles = booth ? 1 : 2;
      for (let y = 0; y < floors; y++) {
        for (let x = 0; x < tiles; x++) {
          ctx.drawImage(source.image, x * size / tiles, y * size / floors, size / tiles, size / floors);
        }
      }
    } else {
      ctx.fillStyle = '#a8a8a8';
      ctx.fillRect(0, 0, size, size);
    }
    const image = ctx.getImageData(0, 0, size, size);
    for (let y = 0; y < size; y++) {
      const height = 1 - y / (size - 1);
      const eave = (booth ? .20 : .27) * Math.exp(-(1 - height) * 22 * floors);
      const damp = .15 * Math.exp(-height * 13 * floors);
      for (let x = 0; x < size; x++) {
        const u = x / (size - 1);
        const edge = Math.min(u, 1 - u);
        const streak = .11 * Math.exp(-Math.abs(edge - .023 - .004 * Math.sin(height * 31)) * 85)
          * (.35 + .65 * Math.sin(height * Math.PI));
        const grain = .99 + .02 * random();
        const shade = grain * (1 - eave - damp - streak);
        const offset = 4 * (y * size + x);
        for (let channel = 0; channel < 3; channel++) image.data[offset + channel] *= shade;
      }
    }
    ctx.putImageData(image, 0, 0);
  });
}

export function springScene(scene, renderer, street, car, materials, sky, rural=false, night=false) {
  if (sky) {
    scene.environment = sky;
    scene.environmentIntensity = .38;
  }
  if (!night) {
    scene.fog = new THREE.FogExp2('#ccdef0',.0055);
    scene.add(new THREE.HemisphereLight('#dfedff','#f2d9c8',sky ? 1.12 : 1.94));
    const sun = new THREE.DirectionalLight('#ffe6c4',3.82);
    sun.position.set(-8,19,-12);
    sun.target.position.set(-3,0,7);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048,2048);
    Object.assign(sun.shadow.camera,{left:-20,right:20,top:20,bottom:-20,near:.5,far:65});
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.normalBias = .014;
    sun.shadow.bias = -.00014;
    sun.shadow.radius = 2.6;
    scene.add(sun,sun.target);
    scene.add(sunnySky(sun.position.clone().sub(sun.target.position).normalize()));
    // Only stationary scenery casts into the cached map.
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
  }

  if (!rural) {
    addCanopyShade(scene);
    fallenPetals(scene);
  }
  scene.updateMatrixWorld(true);
  const maps = new Map();
  const finished = new Set();
  const scales = { Asphalt:3.6, Stucco:1.2, Masonry:1.6, Tile:2.4, Window:1.88, Hedge:1, Leather:.24, Headliner:.42, Warm:.68, Grass:3.7, Bark:.78 };
  for (const root of [street,car]) root.traverse(mesh => {
    if (!mesh.isMesh) return;
    const m = mesh.material;
    const kind = m.name === 'Molded graphite' ? 'Leather' : m.name.split(' ')[0];
    if (kind === 'Sakura' || kind === 'Leaves') {
      // Shade the lower sprays and vary clusters without adding draw calls.
      const vertices = mesh.geometry.attributes.position;
      const colors = new THREE.BufferAttribute(new Float32Array(vertices.count*3),3);
      const point = new THREE.Vector3();
      const random = generator(52);
      let tint;
      for (let i=0; i<vertices.count; i++) {
        if (i%4 === 0) tint = .65+random()*.54;
        point.fromBufferAttribute(vertices,i).applyMatrix4(mesh.matrixWorld);
        // Warmer sunlit tips and cooler, shaded pockets between boughs.
        const sun = THREE.MathUtils.clamp((point.y-1.8)*.34,0,1);
        const light = tint * (THREE.MathUtils.clamp(.34+point.y*.29,.36,.72)+.34*sun);
        colors.setXYZ(i,light*(.94+.11*sun),light,light*(1.04-.09*sun));
      }
      mesh.geometry.setAttribute('color',colors);
      mesh.material = new THREE.MeshBasicMaterial({
        color:night ? '#535d75' : '#ffffff',
        vertexColors:true, map:sprays(kind === 'Sakura'), alphaTest:.24, side:THREE.DoubleSide, toneMapped:false,
      });
      mesh.castShadow = true;
      return;
    }
    mesh.castShadow = root === street && kind !== 'Asphalt' && !m.userData.roadPaint;
    mesh.receiveShadow = !m.transparent;
    if (kind === 'Automotive') m.opacity *= .49;
    if (kind === 'Leather') {
      m.color.set('#35373a');
      m.roughness = .7;
    }
    if (kind === 'Asphalt') m.color.set('#837e79');
    if (kind === 'Window') {
      m.color.set(night ? '#9fb6bf' : '#889fac');
      m.roughness = night ? .78 : .50;
    }
    if (m.name.startsWith('Stucco Weathered ')) {
      if (!maps.has(m.name)) {
        const style = m.name.split(' ').at(-1);
        const map = weatheredStucco(materials.Stucco?.map, style);
        const normalMap = materials.Stucco?.normalMap.clone();
        if (normalMap) {
          normalMap.repeat.set(style === 'booth' ? 1 : 2, style === 'house-2' ? 2 : 1);
        }
        maps.set(m.name, {map, normalMap: normalMap ?? null});
      }
      Object.assign(m, maps.get(m.name));
      m.normalScale.setScalar(.66);
      m.roughness = .96;
      if (!finished.has(m)) m.color.multiplyScalar(surfaces.Stucco.gain);
      finished.add(m);
      return;
    }
    if (materials[kind]) {
      const {width, normal, tint} = surfaces[kind];
      Object.assign(m, materials[kind]);
      m.normalScale.setScalar(normal);
      if (tint) m.color.set(tint).multiplyScalar(surfaces[kind].gain ?? 1);
      else if (!finished.has(m)) m.color.multiplyScalar(surfaces[kind].gain);
      finished.add(m);
      m.roughness = kind === 'Asphalt' ? .94 : 1;
      project(mesh,width);
    } else if (scales[kind]) {
      if (!maps.has(kind)) maps.set(kind,finish(kind));
      m.map = maps.get(kind);
      if (['Asphalt','Leather','Headliner','Stucco','Warm','Masonry','Bark','Grass','Tile'].includes(kind)) {
        m.bumpMap = m.map;
        m.bumpScale = ({Asphalt:.012,Bark:.012,Grass:.022,Tile:.009})[kind] ?? .00038;
      }
      project(mesh,scales[kind]);
    }
  });
}

// One printed strip across the flat dash, without separate louvers or housings.
export function fasciaVents(car) {
  const canvas = Object.assign(document.createElement('canvas'), {width:2048, height:48});
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#111419';
  ctx.fillRect(0,0,2048,48);
  ctx.fillStyle = '#44484c';
  for (const y of [12,24,36]) ctx.fillRect(0,y,2048,2);
  ctx.fillStyle = '#272a2d';
  for (let x=16; x<2048; x+=32) ctx.fillRect(x,3,2,42);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(1.344,.032),
    new THREE.MeshBasicMaterial({map,toneMapped:false}));
  strip.position.copy(car.getObjectByName('VentMount')?.position ?? new THREE.Vector3(0,.976,-.4025));
  car.add(strip);
}

// The screen sits on the top edge of the dash, inside the driver's wheel opening.
export function lightStalkMarkings(stalk) {
  stalk.traverse(mesh => {
    if (mesh.material?.name !== 'Key markings') return;
    const marking = mesh.material.clone();
    marking.emissive.set('#e4e5dd');
    marking.emissiveIntensity = .62;
    mesh.material = marking;
  });
}

export function instrumentPanel(car, lowBeamsOn = false) {
  const canvas = Object.assign(document.createElement('canvas'), {width:576,height:144});
  const ctx = canvas.getContext('2d');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(.316,.079),
    new THREE.MeshBasicMaterial({map,toneMapped:false}));
  panel.position.copy(car.getObjectByName('PanelMount')?.position ?? new THREE.Vector3(.327,1.089,-.4975));
  car.add(panel);

  function arrow(x, direction, lit) {
    ctx.fillStyle = lit ? '#4dff92' : '#34424a';
    ctx.beginPath();
    ctx.moveTo(x + direction*37,72);
    for (const [dx,y] of [[3,42],[3,60],[-35,60],[-35,84],[3,84],[3,102]]) {
      ctx.lineTo(x + direction*dx,y);
    }
    ctx.closePath();
    ctx.fill();
  }

  function lowBeamIndicator() {
    ctx.strokeStyle = '#62e8a1';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(404, 107);
    ctx.quadraticCurveTo(422, 105, 422, 117);
    ctx.quadraticCurveTo(422, 129, 404, 127);
    ctx.closePath();
    for (const y of [109, 116, 123]) {
      ctx.moveTo(399, y);
      ctx.lineTo(387, y+5);
    }
    ctx.stroke();
  }

  let previousSpeed, previousLight;
  return (speed, signal, blinkOn) => {
    const reading = Math.round(Math.abs(speed)*3.6);
    const light = blinkOn ? signal : null;
    if (reading === previousSpeed && light === previousLight) return;
    previousSpeed = reading;
    previousLight = light;
    ctx.fillStyle = '#070a0e';
    ctx.fillRect(0,0,576,144);
    ctx.textAlign = 'center';
    ctx.font = 'bold 101px sans-serif';
    ctx.fillStyle = '#f5fbff';
    ctx.fillText(String(reading),288,90);
    ctx.font = 'bold 30px sans-serif';
    ctx.fillStyle = '#c1cbd1';
    ctx.fillText('km/h',288,129);
    arrow(90,-1,light === 'left');
    arrow(486,1,light === 'right');
    if (lowBeamsOn) lowBeamIndicator();
    map.needsUpdate = true;
  };
}

// Capture the night street once, before any vehicles or reflective materials are added.
export function captureStreet(scene, renderer, car, x, z) {
  if (!renderer.extensions.has('EXT_color_buffer_float')) return;
  const target = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType });
  const probe = new THREE.CubeCamera(.15, 170, target);
  probe.position.set(x, 1.4, z);
  car.visible = false;
  probe.update(renderer, scene);
  car.visible = true;
  const filter = new THREE.PMREMGenerator(renderer);
  const reflection = filter.fromCubemap(target.texture);
  filter.dispose();
  target.dispose();
  car.traverse(mesh => {
    if (!mesh.isMesh) return;
    const m = mesh.material;
    if (m.name === 'Warm ivory roof paint') return;
    if (!/paint|glazing|alloy|nickel|Molded graphite|Switch trim/i.test(m.name)) return;
    m.envMap = reflection.texture;
    m.envMapIntensity = m.name === 'Molded graphite' ? .26 : .85;
    if (m.name.includes('paint')) {
      m.metalness = .43;
      m.roughness = .19;
    }
  });
}

export function positionRearCamera(camera, { x, z, heading }, lengthScale = 1) {
  const offset = 1.55 * lengthScale;
  camera.position.set(x+offset*Math.sin(heading), 1.32, z+offset*Math.cos(heading));
  camera.rotation.set(-.07, heading+Math.PI, 0, 'YXZ');
}

export function positionRightMirror(camera, state) {
  positionSideMirror(camera,state,1);
}

function positionSideMirror(camera, state, side, lengthScale = 1) {
  const {x,z,heading} = state;
  const s = Math.sin(heading), c = Math.cos(heading);
  const forward = .82 * lengthScale;
  camera.position.set(x+side*.85*c-forward*s,1.13,z-side*.85*s-forward*c);
  camera.rotation.set(-.065, heading+Math.PI+side*.31, 0, 'YXZ');
}

export function rearView(scene, renderer, car, rightView=false, leftView=false) {
  const target = new THREE.WebGLRenderTarget(256, 52);
  const camera = new THREE.PerspectiveCamera(18, 256/52, .08, 140);
  const geometry = new THREE.PlaneGeometry(.229,.042);
  const uv = geometry.attributes.uv;
  for (let i=0; i<uv.count; i++) uv.setX(i,1-uv.getX(i));
  const mirror = new THREE.Mesh(geometry,
    new THREE.MeshBasicMaterial({ map:target.texture, color:0xd3dbd9 }));
  mirror.position.copy(car.getObjectByName('MirrorMount')?.position ?? new THREE.Vector3(0,1.514,-.618));
  car.add(mirror);
  const sides = [];
  for (const side of [1,-1]) {
    if (!(side === 1 ? rightView : leftView)) continue;
    const target = new THREE.WebGLRenderTarget(192,96);
    const camera = new THREE.PerspectiveCamera(32,2,.08,140);
    const surface = new THREE.Mesh(new THREE.PlaneGeometry(.141,.069),
      new THREE.MeshBasicMaterial({map:target.texture,color:0xe2e8ec}));
    const coords = surface.geometry.attributes.uv;
    for (let i=0;i<coords.count;i++) coords.setX(i,1-coords.getX(i));
    surface.position.set(side*.849,1.133,-.814);
    car.add(surface);
    sides.push({side,target,camera});
  }
  return state => {
    // Each mirror follows the main renderer’s frame cadence.
    positionRearCamera(camera,state,car.scale.z);
    car.visible = false;
    renderer.setRenderTarget(target);
    renderer.render(scene,camera);
    for (const mirror of sides) {
      positionSideMirror(mirror.camera,state,mirror.side,car.scale.z);
      renderer.setRenderTarget(mirror.target);
      renderer.render(scene,mirror.camera);
    }
    renderer.setRenderTarget(null);
    car.visible = true;
  };
}
