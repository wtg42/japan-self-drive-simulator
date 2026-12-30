import assert from 'node:assert/strict';
import test from 'node:test';
import { bladeCoversDrop, sweptWindshieldRange, wiperSweepAngle } from '../resources/js/windshield-rain.js';
import * as weather from '../resources/js/rain-practice.js';
import {createDrive, lessonPoints, lessonScore, stepDrive} from '../resources/js/driving.js';

test('each attempt can get random rain within one second', () => {
  assert.equal(weather.createRainPractice(() => .5), null);
  const rain = weather.createRainPractice(() => 0);
  assert.equal(weather.rainPracticeResult(rain), null);
  assert.equal(weather.advanceRainPractice(rain, .10, false), false);
  assert.equal(weather.advanceRainPractice(rain, .06, false), true);
  assert.equal(weather.rainPracticeResult(rain), false);
  const laterRain = weather.createRainPractice(() => .49);
  assert.ok(weather.advanceRainPractice(laterRain, 1, false));
});

test('rain passes only if the wipers are kept on once enabled', () => {
  for (const lesson of ['parking', 'signal', 'straight', 'right', 'green-right', 'rural', 'etc', 'uturn']) {
    const car = createDrive(() => .5, lesson);
    const expected = [lessonPoints(car), lessonScore(car)];
    const rain = weather.createRainPractice(() => 0);
    weather.advanceRainPractice(rain, 1, car.wiping);
    stepDrive(car, {wiperOn:true}, 1/60);
    weather.advanceRainPractice(rain, 1/60, car.wiping);
    assert.equal(weather.rainPracticeResult(rain), true);

    stepDrive(car, {wiperOff:true}, 1/60);
    weather.advanceRainPractice(rain, 1/60, car.wiping);
    assert.equal(weather.rainPracticeResult(rain), false);
    stepDrive(car, {wiperOn:true}, 1/60);
    weather.advanceRainPractice(rain, 1/60, car.wiping);
    assert.equal(weather.rainPracticeResult(rain), false);
    assert.deepEqual([lessonPoints(car), lessonScore(car)], expected);
  }
});

test('wipers already running at rain onset count and earlier dry input does not', () => {
  const rain = weather.createRainPractice(() => 0);
  weather.advanceRainPractice(rain, .04, true);
  weather.advanceRainPractice(rain, .04, false);
  assert.equal(weather.rainPracticeResult(rain), null);
  weather.advanceRainPractice(rain, .10, true);
  assert.equal(weather.rainPracticeResult(rain), true);
});


test('the same blade sweep clears only the drops in its path, even across frame gaps', () => {
  const outward = sweptWindshieldRange(.1,.3,.28);
  assert.deepEqual(outward, [wiperSweepAngle(.1),wiperSweepAngle(.3)]);
  assert.equal(bladeCoversDrop(.45,.35,outward), true);
  assert.equal(bladeCoversDrop(.45,.65,outward), false);
  assert.equal(bladeCoversDrop(1.5,.35,outward), false);
  assert.equal(sweptWindshieldRange(0,0,.1), null);
  assert.equal(sweptWindshieldRange(.4,.6,.28)[1], wiperSweepAngle(.5));
  assert.equal(sweptWindshieldRange(.9,.1,.28)[0], 0);
});
