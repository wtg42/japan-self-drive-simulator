import assert from 'node:assert/strict';
import test from 'node:test';
import * as driving from '../resources/js/driving.js';

test('speed advice covers every lesson and ends after the ETC collection lane', () => {
  const expected = {parking:null, signal:40, straight:null, right:null,
    'green-right':null, rural:30, etc:20, uturn:null};
  for (const [lesson, limit] of Object.entries(expected)) {
    for (const stage of [0, 1, 2, 3]) {
      const active = lesson === 'etc' && stage >= 2 ? null : limit;
      const base = active ?? 55;
      for (const [offset, exceeded] of [[-.01,false], [0,false], [.01,true]]) {
        for (const sign of [-1, 1]) {
          const advice = driving.speedAdvice(lesson, {stage, speed:sign*(base+offset)/3.6});
          assert.deepEqual(advice, active === null ? null : {limit:active, exceeded},
            `${lesson}, stage ${stage}, ${base+offset} km/h`);
        }
      }
    }
  }
});
