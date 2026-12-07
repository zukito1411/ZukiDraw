import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {handleScale, insideTransform, rectanglePath, selectionBounds, transformCorners} from '../web/edit-geometry.js';
import {artworkFile, makeProject, restoreArtwork} from '../web/model.js';
import {taperMetrics, taperOptions} from '../web/taper.js';

test('stroke taper measures distance and applies independent tip lengths', () => {
  const taper = taperOptions({taperStart: 20, taperEnd: 40, tipWidth: 10});
  const metrics = taperMetrics([[0, 0], [10, 0], [10, 50], [50, 50]], taper);
  assert.deepEqual([...metrics.distances], [0, 10, 60, 100]);
  assert.equal(metrics.weight(0), 0.1);
  assert.equal(metrics.weight(10), 0.55);
  assert.equal(metrics.weight(20), 1);
  assert.equal(metrics.weight(60), 1);
  assert.equal(metrics.weight(80), 0.55);
  assert.equal(metrics.weight(100), 0.1);
  assert.equal(taperOptions({taperStart: 20, taperEnd: 40, tipWidth: 100}), undefined);
  assert.equal(taperMetrics([[0, 0]], taper), null);
});

test('short brush flicks can still reach their set width', () => {
  const metrics = taperMetrics([[0, 0], [15, 0]], {start: 20, end: 40, tip: 0});
  assert.equal(metrics.weight(0), 0);
  assert.equal(metrics.start, 5);
  assert.equal(metrics.end, 10);
  assert.equal(metrics.weight(5), 1);
  assert.equal(metrics.weight(15), 0);
  const oneTip = taperMetrics([[0, 0], [15, 0]], {start: 0, end: 40, tip: 0});
  assert.equal(oneTip.weight(0), 1);
  assert.equal(oneTip.weight(15), 0);
});

test('selection bounds cover full pixels and clip to the canvas', () => {
  assert.deepEqual(selectionBounds(rectanglePath([40.2, 22.3], [10.8, 8.9]), 32, 28),
    {x: 10, y: 8, width: 22, height: 15});
  assert.equal(selectionBounds(rectanglePath([10, 10], [10, 25]), 32, 28), null);
});

test('transform handles scale from their opposite corner in the rotated frame', () => {
  const transform = {x: 20, y: 25, width: 10, height: 20, angle: Math.PI / 2};
  const [corner, , anchor] = transformCorners(transform);
  assert.deepEqual(corner, [30, 20]);
  assert.deepEqual(anchor, [10, 30]);
  const doubled = corner.map((value, index) => 2 * value - anchor[index]);
  assert.equal(handleScale(anchor, corner, doubled, 1), 2);
  assert.equal(handleScale(anchor, corner, anchor, 1), 0.1);
  assert.equal(insideTransform([29, 25], transform), true);
  assert.equal(insideTransform([20, 34], transform), false);
});

test('editable projects preserve selections, placed images, references and brush taper', () => {
  const project = makeProject({width: 320, height: 250, transparent: true});
  const png = readFileSync(new URL('../web/assets/icon-192.png', import.meta.url)).toString('base64');
  const raster = {width: 192, height: 192, png};
  const stroke = {brush: 'ink', color: '#123456', size: 16, opacity: 1, seed: 42,
    points: [[12, 12, 1], [24, 24, 0.5]], taper: {start: 12, end: 24, tip: 0}};
  const cut = {kind: 'cut', path: [[10, 10], [30, 10], [20, 30]]};
  const image = {kind: 'image', raster, x: 145.5, y: 70, width: 96, height: 96,
    angle: 0.3, flipX: true, flipY: false};
  assert.equal(artworkFile(project).version, 2);
  project.layers[0].strokes.push(stroke, cut, image);
  project.reference = {name: 'Study', raster};
  const file = artworkFile(project);
  assert.equal(file.version, 3);
  const restored = restoreArtwork(JSON.parse(JSON.stringify(file)));
  assert.deepEqual(restored.layers[0].strokes, [stroke, cut, image]);
  assert.deepEqual(restored.reference, project.reference);
  for (const invalid of [
    {...stroke, taper: {start: 12, end: 600, tip: 0}},
    {...cut, path: [[-1, 10], [20, 10], [20, 20]]},
    {...image, width: 0},
    {...image, raster: {...raster, height: 180}}
  ]) {
    file.layers[0].strokes = [invalid];
    assert.throws(() => restoreArtwork(file), /unsupported drawing data/);
  }
});
