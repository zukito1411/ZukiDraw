import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {artworkFile, layersToMerge, makeLayer, makeProject, mergeLayers, restoreArtwork} from '../web/model.js';
import {BRUSHES, brushOptions, brushProfile} from '../web/brushes.js';
import {traceFill} from '../web/fill.js';

function makePixels(rows) {
  return Uint8ClampedArray.from(rows.flatMap(row => row.flatMap(value => [value, value, value, 255])));
}

test('bucket traces connected regions without crossing a boundary', () => {
  const pixels = makePixels(Array.from({length: 3}, () => [255, 255, 0, 255, 255]));
  assert.deepEqual(traceFill(pixels, 5, 3, 0, 0, {tolerance: 0, contiguous: true}),
    {x: 0, y: 0, width: 2, height: 3, runs: [0, 6]});
  assert.deepEqual(traceFill(pixels, 5, 3, 0, 0, {tolerance: 0, contiguous: false}),
    {x: 0, y: 0, width: 5, height: 3, runs: [0, 2, 3, 4, 8, 4, 13, 2]});
});

test('bucket honors tolerance and treats invisible RGB as transparent', () => {
  const pixels = Uint8ClampedArray.from([
    255, 0, 0, 0, 0, 255, 0, 0, 0, 0, 0, 20, 0, 0, 0, 255
  ]);
  assert.deepEqual(traceFill(pixels, 4, 1, 0, 0, {tolerance: 0, contiguous: true}).runs, [0, 2]);
  assert.deepEqual(traceFill(pixels, 4, 1, 0, 0, {tolerance: 10, contiguous: true}).runs, [0, 3]);
});

test('brush profiles use distinct recipes and accept bounded settings', () => {
  assert.equal(new Set(BRUSHES.map(profile => profile.id)).size, 19);
  assert.equal(brushOptions(brushProfile('fineliner')).pressure, false);
  const recipe = brushProfile('charcoal');
  assert.deepEqual(brushOptions(recipe, {size: 27, smoothing: 55, spacing: 72, pressure: false, opacity: 44}),
    {size: 27, smoothing: 55, spacing: 72, pressure: false, opacity: 44, taperStart: 0, taperEnd: 0, tipWidth: 8});
  assert.deepEqual(brushOptions(recipe, {size: -1, opacity: Infinity, smoothing: '80', spacing: 400, taperStart: -1, taperEnd: 513}),
    brushOptions(recipe));
});

test('legacy projects open with the same stroke data', () => {
  const legacy = {
    brush: 'marker', color: '#ba1f42', opacity: 0.7, size: 12, seed: 42,
    points: [[6, 14, 1], [18, 54, 0.5]]
  };
  const project = makeProject({width: 320, height: 200});
  project.layers[0].strokes.push(legacy);
  const file = {...artworkFile(project), version: 1};
  const restored = restoreArtwork(file);
  assert.deepEqual(restored.layers[0].strokes, [legacy]);
});

test('new project files preserve filled shapes, bucket regions, and merged pixels', () => {
  const project = makeProject({width: 256, height: 256, transparent: true});
  const shape = {
    brush: 'triangle', color: '#dd4e19', opacity: 0.7, size: 12, seed: 4,
    points: [[2, 5, 1], [90, 130, 1]], filled: true, mirror: {x: 128, y: null}, spacing: 0.8
  };
  const fill = {kind: 'fill', x: 5, y: 6, width: 2, height: 2, color: '#337799', opacity: 0.8, runs: [0, 1, 3, 1]};
  const bytes = readFileSync(new URL('../web/assets/icon-192.png', import.meta.url));
  const raster = {width: 192, height: 192, png: bytes.toString('base64')};
  project.layers[0] = {...project.layers[0], raster, strokes: [shape, fill]};
  const saved = restoreArtwork(JSON.parse(JSON.stringify(artworkFile(project))));
  assert.deepEqual(saved.layers[0].raster, raster);
  assert.deepEqual(saved.layers[0].strokes, [shape, fill]);

  project.layers[0].raster = {...raster, width: 200};
  assert.throws(() => restoreArtwork(artworkFile(project)), /unsupported/);
  project.layers[0].raster = raster;
  project.layers[0].strokes[1] = {...fill, runs: [0, 2, 1, 2]};
  assert.throws(() => restoreArtwork(artworkFile(project)), /unsupported/);
});

test('merge retains hidden layers, prevents locked merges, and leaves history untouched', () => {
  const project = makeProject({width: 45, height: 45});
  const bottom = {...project.layers[0], opacity: 0.8};
  const hidden = {...makeLayer('Hidden'), visible: false};
  const top = makeLayer('Top');
  const chosen = {...project, layers: [bottom, hidden, top], activeLayer: top.id};
  assert.deepEqual(layersToMerge(chosen, 'down'), []);
  assert.deepEqual(layersToMerge(chosen, 'visible').map(layer => layer.id), [bottom.id, top.id]);
  const raster = {width: 45, height: 45, png: 'test raster'};
  const merged = mergeLayers(chosen, layersToMerge(chosen, 'visible'), raster);
  assert.deepEqual(merged.layers.map(layer => layer.id), [bottom.id, hidden.id]);
  assert.equal(merged.layers[0].opacity, 1);
  assert.equal(merged.layers[0].raster, raster);
  assert.equal(merged.layers[1], hidden);
  assert.equal(chosen.layers.length, 3);
  assert.deepEqual(layersToMerge({...chosen, layers: [bottom, {...top, locked: true}]}, 'visible'), []);
});
