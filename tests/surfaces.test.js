import test from 'node:test';
import assert from 'node:assert/strict';
import { Texture, RepeatWrapping, SRGBColorSpace, NoColorSpace } from 'three';
import * as surfaces from '../resources/js/spring.js';

test('street and interior textures decode only colour data as sRGB', async () => {
  const paths = [];
  const maps = await surfaces.loadSurfaces({loadAsync: async path => {
    paths.push(path);
    return new Texture();
  }});
  for (const name of ['Asphalt','Leather','Stucco','Masonry']) {
    const {map,normalMap,roughnessMap} = maps[name];
    assert.equal(map.colorSpace, SRGBColorSpace);
    for (const data of [normalMap,roughnessMap]) assert.equal(data.colorSpace, NoColorSpace);
    for (const tex of [map,normalMap,roughnessMap]) {
      assert.equal(tex.wrapS, RepeatWrapping);
      assert.equal(tex.wrapT, RepeatWrapping);
    }
  }
  assert.ok(paths.every(path => path.startsWith('/assets/')));
  assert.equal(new Set(paths).size,12);
});

test('a missing normal map falls back for just that material', async () => {
  const maps = await surfaces.loadSurfaces({loadAsync: async path => {
    if (path.includes('asphalt_04_nor_gl')) throw new Error('unavailable');
    return new Texture();
  }});
  assert.equal(maps.Asphalt, undefined);
  assert.ok(maps.Leather.normalMap);
});
