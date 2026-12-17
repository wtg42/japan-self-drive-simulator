import test from 'node:test';
import assert from 'node:assert/strict';
import * as driving from '../resources/js/driving.js';

test('direct links start all four exercises without any previous lesson state', () => {
  for (const id of ['parking','signal','straight','right']) {
    const lesson = driving.lessonFromSearch('?source=menu&lesson='+id);
    assert.equal(lesson,id);
    const car = driving.createDrive(Math.random,lesson);
    assert.equal(car.stage,0);
    assert.equal(driving.lessonScore(car),0);
    assert.equal(Boolean(car.light),id!=='parking');
    assert.equal(car.light?.route, ['straight','right'].includes(id) ? id : undefined);
  }
});

test('missing and unknown exercise links default to parking', () => {
  for (const search of ['', '?lesson=', '?lesson=constructor','?lesson=unknown']) {
    assert.equal(driving.lessonFromSearch(search),'parking');
  }
});
