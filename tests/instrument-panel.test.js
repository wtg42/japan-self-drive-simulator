import test from 'node:test';
import assert from 'node:assert/strict';
import { Group } from 'three';
import { instrumentPanel } from '../resources/js/spring.js';

test('digital panel shows speed and flashes either arrow even while stopped', t => {
  const texts = [];
  const arrows = [];
  let x;
  const ctx = {
    fillRect() {}, save() {}, restore() {}, translate() {}, rotate() {},
    beginPath() {}, lineTo() {}, closePath() {},
    moveTo(tip) { x = tip; },
    fill() { arrows.push({ x, color: this.fillStyle }); },
    fillText(text) { texts.push(text); },
  };
  globalThis.document = { createElement: () => ({getContext: () => ctx}) };
  t.after(() => { delete globalThis.document; });
  const update = instrumentPanel(new Group());
  function frame(speed, signal, on) {
    arrows.length = texts.length = 0;
    update(speed, signal, on);
    return [...arrows].sort((a,b) => a.x-b.x).map(a => a.color);
  }
  const off = frame(0, null, false);
  assert.equal(off.length, 2);
  assert.equal(off[0], off[1]);
  assert.deepEqual(texts, ['0','km/h']);
  const left = frame(0, 'left', true);
  assert.notEqual(left[0], off[0]);
  assert.equal(left[1], off[1]);
  assert.deepEqual(frame(0, 'left', false), off);
  assert.deepEqual(frame(0, 'right', true), left.reverse());
  assert.deepEqual(frame(0, 'right', true), []);
  assert.deepEqual(frame(-3, null, false), off);
  assert.deepEqual(texts, ['11','km/h']);
});

test('the display, vents and mirror use their Blender mounting points', async t => {
  const { fasciaVents, rearView } = await import('../resources/js/spring.js');
  globalThis.document = { createElement: () => ({getContext: () => ({fillRect() {}})}) };
  t.after(() => { delete globalThis.document; });
  const car = new Group();
  for (const [name, mount, z] of [
    ['PanelMount', instrumentPanel, -.8775],
    ['VentMount', fasciaVents, -.7825],
    ['MirrorMount', car => rearView(null, null, car), -.998],
  ]) {
    const anchor = new Group();
    anchor.name = name;
    anchor.position.set(.1, 1.2, z);
    car.add(anchor);
    mount(car);
    assert.ok(car.children.at(-1).isMesh);
    assert.deepEqual(car.children.at(-1).position, anchor.position);
  }
});
