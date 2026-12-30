import { BatchedMesh, Color, InstancedMesh, Matrix4 } from 'three';

// Each library root is a model in local coordinates. The map owns placement
// and paint, so a shared model can change without rebuilding the maps.
export async function placeScenery(street, loader) {
  const placements = new Map();
  street.updateMatrixWorld(true);
  const local = street.matrixWorld.clone().invert();
  street.traverse(node => {
    const key = node.userData.model;
    if (!key) return;
    if (!placements.has(key)) placements.set(key, []);
    placements.get(key).push(node);
  });
  const libraries = new Set([...placements.keys()].map(key =>
    key.startsWith('fixture_') ? 'fixtures' : key.startsWith('tree_') ? 'trees' : 'houses'));
  const models = new Map();
  await Promise.all([...libraries].map(async name => {
    const {scene} = await loader.loadAsync(`/assets/${name}.glb?v=${name === 'fixtures' ? 1 : name === 'houses' ? 3 : 2}`);
    scene.updateMatrixWorld(true);
    for (const root of scene.children) models.set(root.name, root);
  }));

  const groups = new Map();
  for (const [key, markers] of placements) {
    const root = models.get(key);
    if (!root) throw new Error(`Missing scenery model: ${key}`);
    root.traverse(part => {
      if (!part.isMesh) return;
      const {material,geometry} = part;
      const kind = material.name.split(' ')[0];
      const paint = kind === 'Stucco' ? 'wall' : kind === 'Tile' ? 'tile' : null;
      if (!groups.has(material)) groups.set(material, []);
      for (const marker of markers) {
        const matrix = new Matrix4().multiplyMatrices(local,marker.matrixWorld).multiply(part.matrixWorld);
        groups.get(material).push({geometry,matrix,color:paint && marker.userData[paint]});
      }
    });
  }
  for (const [material,parts] of groups) street.add(batchParts(material,parts));
  for (const markers of placements.values()) for (const node of markers) node.removeFromParent();
}

// Reuse identical meshes directly. For different shapes with the same finish,
// store each shape just once in a shared buffer, retaining per-instance culling.
function batchParts(material, parts) {
  const shapes = new Set(parts.map(part => part.geometry));
  const ids = new Map();
  let batch;
  if (shapes.size === 1) {
    batch = new InstancedMesh(parts[0].geometry, material, parts.length);
  } else {
    let vertices=0, indices=0;
    for (const shape of shapes) {
      vertices += shape.attributes.position.count;
      indices += shape.index?.count ?? 0;
    }
    batch = new BatchedMesh(parts.length,vertices,indices,material);
    batch.sortObjects = false;
    for (const shape of shapes) ids.set(shape,batch.addGeometry(shape));
  }
  parts.forEach(({geometry,matrix,color},i) => {
    const id = batch.isBatchedMesh ? batch.addInstance(ids.get(geometry)) : i;
    batch.setMatrixAt(id,matrix);
    if (color) batch.setColorAt(id,new Color(color));
  });
  return batch;
}
