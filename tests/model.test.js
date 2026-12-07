import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PRESETS, THEMES, artworkFile, dimensions, duplicateProject, editLayer, exportName,
  makeLayer, makeProject, reorderLayer, restoreArtwork
} from '../web/model.js';

function brush(brush = 'ink') {
  return {brush, color: '#cf4a20', opacity: 0.8, size: 12, seed: 225, points: [[10, 14, 0.7], [100, 120, 1]]};
}

test('every preset and both custom dimension boundaries are accepted', () => {
  for (const {width, height} of PRESETS) assert.deepEqual(dimensions(width, height), {width, height});
  assert.deepEqual(dimensions('4096', '16'), {width: 4096, height: 16});
  for (const bad of ['', 'x', '16.4', 0, -5, 4097, Infinity, 1e10]) {
    assert.throws(() => dimensions(bad, 512), /16 to 4096/);
  }
  assert.equal(new Set(THEMES.map(theme => theme.id)).size, 5);
});

test('editable export restores strokes, ordered layers, visibility and transparency', () => {
  const original = makeProject({title: 'Study', width: 192, height: 278, transparent: true, collection: 'drafts'});
  const top = {...makeLayer('Colors'), opacity: 0.47, locked: true, visible: false, strokes: [brush('wash')]};
  original.layers[0].strokes.push(brush(), brush('eraser'), brush('ellipse'));
  original.layers.push(top);
  original.activeLayer = top.id;
  const imported = restoreArtwork(JSON.parse(JSON.stringify(artworkFile(original))), 'another-folder');
  assert.notEqual(imported.id, original.id);
  assert.notEqual(imported.layers[1].id, original.layers[1].id);
  assert.equal(imported.collection, 'another-folder');
  assert.equal(imported.activeLayer, imported.layers[1].id);
  assert.equal(imported.transparent, true);
  assert.equal(imported.layers[1].locked, true);
  assert.equal(imported.layers[1].visible, false);
  assert.equal(imported.layers[1].opacity, 0.47);
  assert.deepEqual(imported.layers.map(layer => layer.strokes), original.layers.map(layer => layer.strokes));
});

test('corrupted or unrecognized project data is rejected', () => {
  assert.throws(() => restoreArtwork({format: 'unknown'}), /valid ZukiDraw/);
  const original = makeProject({width: 20, height: 20});
  original.layers[0].strokes.push({...brush(), color: 'url(remote)'});
  assert.throws(() => restoreArtwork(artworkFile(original)), /unsupported/);
  original.layers[0].strokes[0] = {...brush(), points: [[20, 4, -12]]};
  assert.throws(() => restoreArtwork(artworkFile(original)), /unsupported/);
});

test('changing, reordering and duplicating a layer stack preserves the original', () => {
  const first = makeProject({width: 100, height: 100});
  const id = first.activeLayer;
  const upper = makeLayer('Shadows');
  const previous = {...first, layers: [first.layers[0], upper]};
  const updated = editLayer(previous, id, {strokes: [brush()]});
  const shifted = reorderLayer(updated, id, 1);
  assert.deepEqual(shifted.layers.map(layer => layer.id), [upper.id, id]);
  assert.equal(previous.layers[0].strokes.length, 0);
  assert.equal(updated.layers[0].strokes.length, 1);
  assert.equal(reorderLayer(shifted, id, 1), shifted);
  const copy = duplicateProject(shifted);
  assert.notEqual(copy.id, shifted.id);
  assert.notEqual(copy.revision, shifted.revision);
  assert.deepEqual(copy.layers, shifted.layers);
});

test('file names stay nonempty and platform-safe', () => {
  assert.equal(exportName('///', 'webp'), '---.webp');
  assert.equal(exportName('..', 'png'), 'ZukiDraw.png');
  assert.equal(exportName('Sun:moon?  ', 'jpg'), 'Sun-moon-.jpg');
});
