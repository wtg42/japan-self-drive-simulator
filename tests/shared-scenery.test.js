import test from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, Vector3} from 'three';
import * as scenery from '../resources/js/scenery.js';

function marker(scene, model, x, z, extras={}) {
  const anchor=new Group();
  anchor.userData={model,...extras};
  anchor.position.set(x,0,z);
  scene.add(anchor);
  return anchor;
}

function library(name,material) {
  const scene=new Group();
  const root=new Group();
  root.name=name;
  const part=new Mesh(new BoxGeometry(),new MeshStandardMaterial({name:material}));
  part.position.y=2;
  root.add(part);
  scene.add(root);
  return {scene,part};
}

test('repeated trees share one model load and draw, preserving marker and mesh transforms',async()=>{
  const street=new Group();
  marker(street,'tree_0',1,4);
  const second=marker(street,'tree_0',8,-12);
  second.rotation.y=Math.PI/2;
  second.scale.set(1,1.2,1);
  const trees=library('tree_0','Leaves');
  const paths=[];
  await scenery.placeScenery(street,{loadAsync:async path=>{paths.push(path);return trees;}});
  assert.equal(paths.length,1);
  assert.match(paths[0],/trees\.glb/);
  assert.equal(street.children.length,1);
  const batch=street.children[0];
  assert.ok(batch.isInstancedMesh);
  assert.equal(batch.count,2);
  assert.equal(batch.geometry,trees.part.geometry);
  const matrix=new Matrix4();
  batch.getMatrixAt(1,matrix);
  assert.ok(new Vector3(1,0,0).applyMatrix4(matrix).distanceTo(new Vector3(8,2.4,-13))<1e-5);
});

test('houses preserve plot colours and load independently of the tree library',async()=>{
  const street=new Group();
  marker(street,'house_1_0',0,0,{wall:'#aabbcc',tile:'#112233'});
  marker(street,'house_1_0',10,0,{wall:'#ccbbaa',tile:'#332211'});
  const homes=library('house_1_0','Stucco');
  const roof=homes.part.clone();
  roof.material=new MeshStandardMaterial({name:'Tile'});
  homes.part.parent.add(roof);
  await scenery.placeScenery(street,{loadAsync:async path=>{
    assert.match(path,/houses\.glb/);
    return homes;
  }});
  for(const batch of street.children) {
    const field=batch.material.name==='Stucco'?'wall':'tile';
    const colors=field==='wall'?['aabbcc','ccbbaa']:['112233','332211'];
    for(const [index,value] of colors.entries()){
      const color=batch.material.color.clone();
      batch.getColorAt(index,color);
      assert.equal(color.getHexString(),value);
    }
  }
  assert.equal(street.children.length,2);
});

test('empty maps skip shared downloads and unknown model references fail visibly',async()=>{
  const street=new Group();
  await scenery.placeScenery(street,{loadAsync:()=>assert.fail('unexpected download')});
  marker(street,'tree_missing',0,0);
  await assert.rejects(scenery.placeScenery(street,{loadAsync:async()=>library('tree_1','Leaves')}),/tree_missing/);
});

test('different house shapes sharing a finish are batched and keep their own geometry',async()=>{
  const street=new Group();
  marker(street,'house_1_0',4,5);
  marker(street,'house_2_1',-9,6);
  const homes=library('house_1_0','Window');
  const other=homes.part.parent.clone();
  other.name='house_2_1';
  other.children[0].geometry=new BoxGeometry(2,3,4);
  homes.scene.add(other);
  await scenery.placeScenery(street,{loadAsync:async()=>homes});
  assert.equal(street.children.length,1);
  const batch=street.children[0];
  assert.ok(batch.isBatchedMesh);
  assert.equal(batch.instanceCount,2);
  batch.computeBoundingBox();
  assert.equal(batch.boundingBox.min.x,-10);
  assert.equal(batch.boundingBox.max.x,4.5);
});

test('road fixtures load independently from houses and trees',async()=>{
  const street=new Group();
  marker(street,'fixture_drain',3,-12);
  const fixtures=library('fixture_drain','Steel');
  await scenery.placeScenery(street,{loadAsync:async path=>{
    assert.match(path,/fixtures\.glb/);
    return fixtures;
  }});
  assert.equal(street.children[0].count,1);
});
