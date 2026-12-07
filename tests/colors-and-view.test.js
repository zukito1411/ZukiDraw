import test from 'node:test';
import assert from 'node:assert/strict';
import {colorHex, colorList, fromHsv, mixColors, parseColor, toHsv} from '../web/colors.js';
import {anchoredPan, angleDelta, documentPoint} from '../web/viewport.js';

test('HEX supports all RGB bytes, shorthand, and exact alpha', () => {
  assert.deepEqual(parseColor('#F27'), {hex: '#ff2277', alpha: 255});
  assert.deepEqual(parseColor('fa04'), {hex: '#ffaa00', alpha: 68});
  assert.deepEqual(parseColor('  #12457801  '), {hex: '#124578', alpha: 1});
  assert.equal(colorHex(parseColor('#12457801')), '#12457801');
  assert.equal(parseColor('rgb(123,0,4)'), null);
  assert.equal(parseColor('#aabbc'), null);
});

test('HSV converts sRGB colors back at byte precision and retains a gray hue', () => {
  for (const code of ['#ff0000', '#00ff00', '#0000ff', '#ffd438', '#272923', '#a5b9ce80', '#000000', '#fafafa']) {
    const color = parseColor(code);
    assert.deepEqual(fromHsv(toHsv(color), color.alpha), color);
  }
  assert.equal(toHsv(parseColor('#888'), 203).hue, 203);
  assert.equal(fromHsv({hue: 360, saturation: 1, value: 1}).hex, '#ff0000');
});

test('mix ratio interpolates RGB and alpha while preserving endpoints', () => {
  const a = parseColor('#ff000020');
  const b = parseColor('#0000ff');
  assert.deepEqual(mixColors(a, b, 0), a);
  assert.deepEqual(mixColors(a, b, 1), b);
  assert.deepEqual(mixColors(a, b, 0.5), {hex: '#800080', alpha: 144});
  assert.deepEqual(colorList([a, a, {...a, alpha: 255}, {hex: 'bad CSS', alpha: 999}]),
    [a, {...a, alpha: 255}]);
});

test('rotation and pinch preserve the artwork point beneath the gesture center', () => {
  const before = {x: 42, y: -19};
  const after = {x: 77, y: 31};
  const pan = {x: 8, y: 10};
  const zoom = 1.8;
  const angle = -Math.PI / 5;
  const scale = 1.6;
  const turn = Math.PI * 0.63;
  const nextPan = anchoredPan(pan, before, after, scale, turn);
  const previousPoint = documentPoint(before, pan, angle, zoom, 320, 560);
  const nextPoint = documentPoint(after, nextPan, angle + turn, zoom * scale, 320, 560);
  nextPoint.forEach((coordinate, index) => assert.ok(Math.abs(coordinate - previousPoint[index]) < 1e-10));
});

test('angle wrapping keeps a twist continuous across the half-turn boundary', () => {
  const crossed = angleDelta(-Math.PI + 0.1, Math.PI - 0.1);
  assert.ok(Math.abs(crossed - 0.2) < 1e-10);
  const point = documentPoint({x: 0, y: -80}, {x: 0, y: 0}, Math.PI / 2, 2, 200, 150);
  assert.ok(Math.abs(point[0] - 60) < 1e-10);
  assert.ok(Math.abs(point[1] - 75) < 1e-10);
});
