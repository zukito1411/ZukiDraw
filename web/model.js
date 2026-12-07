import {brushProfile} from './brushes.js';
import {MAX_FILL_RUNS} from './fill.js';
import {MAX_SELECTION_POINTS, MAX_TRANSFORM_SCALE} from './edit-geometry.js';
import {MAX_TAPER} from './taper.js';

export const PRESETS = [
  {name: 'Square', width: 1080, height: 1080, icon: 'square'},
  {name: 'Portrait', width: 1440, height: 1920, icon: 'portrait'},
  {name: 'Landscape', width: 1920, height: 1080, icon: 'landscape'},
  {name: 'Phone', width: 1080, height: 1920, icon: 'phone'},
  {name: 'A4 print', width: 2480, height: 3508, icon: 'page'},
  {name: 'Small', width: 512, height: 512, icon: 'small'}
];

export const THEMES = [
  {id: 'gallery', name: 'Art gallery', shelf: 'All artwork'},
  {id: 'manga', name: 'Manga', shelf: 'All panels'},
  {id: 'comics', name: 'Comics', shelf: 'All artwork'},
  {id: 'book', name: 'Old book', shelf: 'All pages'},
  {id: 'museum', name: 'Museum', shelf: 'All artwork'}
];

export const SHAPES = ['line', 'rectangle', 'ellipse', 'triangle'];
export const MIN_DIMENSION = 16;
export const MAX_DIMENSION = 4096;
export const MAX_LAYERS = 12;
export const MAX_FILE_BYTES = 40 * 1024 * 1024;
const MAX_POINTS = 2_000_000;
const colorPattern = /^#[a-f0-9]{6}$/i;

export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), part => part.toString(16).padStart(8, '0')).join('-');
}

export function dimensions(width, height) {
  const values = [Number(width), Number(height)];
  if (!values.every(value => Number.isInteger(value) && value >= MIN_DIMENSION && value <= MAX_DIMENSION)) {
    throw new Error('Enter a width and height from 16 to 4096 pixels.');
  }
  return {width: values[0], height: values[1]};
}

export function nameOf(value, fallback = 'Untitled') {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 80) : fallback;
}

export function makeLayer(name = 'Layer 1') {
  return {id: uid(), name, opacity: 1, visible: true, locked: false, strokes: []};
}

export function makeProject(options) {
  const layer = makeLayer();
  const now = Date.now();
  return {
    schema: 1,
    id: uid(),
    revision: uid(),
    title: nameOf(options.title),
    ...dimensions(options.width, options.height),
    background: colorPattern.test(options.background) ? options.background : '#ffffff',
    transparent: Boolean(options.transparent),
    collection: options.collection || '',
    createdAt: now,
    updatedAt: now,
    activeLayer: layer.id,
    layers: [layer]
  };
}

export function revise(project, patch = {}) {
  return {...project, ...patch, updatedAt: Date.now(), revision: uid()};
}

export function duplicateProject(project) {
  return revise(project, {id: uid(), title: nameOf(project.title.slice(0, 75) + ' copy'), createdAt: Date.now()});
}

export function editLayer(project, layerId, patch) {
  return {...project, layers: project.layers.map(layer => layer.id === layerId ? {...layer, ...patch} : layer)};
}

export function reorderLayer(project, layerId, offset) {
  const index = project.layers.findIndex(layer => layer.id === layerId);
  const destination = index + offset;
  if (index < 0 || destination < 0 || destination >= project.layers.length) return project;
  const layers = project.layers.slice();
  const [layer] = layers.splice(index, 1);
  layers.splice(destination, 0, layer);
  return {...project, layers};
}

export function layersToMerge(project, mode) {
  const index = project.layers.findIndex(layer => layer.id === project.activeLayer);
  const selected = mode === 'visible' ? project.layers.filter(layer => layer.visible) :
    index > 0 ? project.layers.slice(index - 1, index + 1) : [];
  return selected.length > 1 && selected.every(layer => layer.visible && !layer.locked) ? selected : [];
}

export function mergeLayers(project, selected, raster) {
  if (selected.length < 2) return project;
  const base = selected[0];
  const ids = new Set(selected.map(layer => layer.id));
  const merged = {...base, opacity: 1, strokes: [], raster};
  const layers = project.layers.flatMap(layer => layer.id === base.id ? [merged] : ids.has(layer.id) ? [] : [layer]);
  return {...project, layers, activeLayer: merged.id};
}

export function artworkFile(project) {
  const {title, width, height, background, transparent, layers, reference} = project;
  const active = layers.findIndex(layer => layer.id === project.activeLayer);
  const version = reference || layers.some(layer => layer.strokes.some(mark =>
    mark.kind === 'cut' || mark.kind === 'image' || mark.taper)) ? 3 : 2;
  return {format: 'ZukiDraw', version, title, width, height, background, transparent, active, layers,
    ...(reference ? {reference} : {})};
}

function numberWithin(value, low, high) {
  return typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high;
}

function integerWithin(value, low, high) {
  return Number.isInteger(value) && numberWithin(value, low, high);
}

function malformed() {
  return new Error('The project contains unsupported drawing data.');
}

function restoreFill(source) {
  const {x, y, width, height, color, opacity, runs} = source;
  if (!integerWithin(width, 1, MAX_DIMENSION) || !integerWithin(height, 1, MAX_DIMENSION) ||
      !integerWithin(x, 0, MAX_DIMENSION - width) || !integerWithin(y, 0, MAX_DIMENSION - height) ||
      !colorPattern.test(color) || !numberWithin(opacity, 0, 1) || !Array.isArray(runs) ||
      !runs.length || runs.length % 2 || runs.length > MAX_FILL_RUNS * 2) throw malformed();
  let end = 0;
  for (let index = 0; index < runs.length; index += 2) {
    const start = runs[index];
    const length = runs[index + 1];
    if (!integerWithin(start, end, width * height - 1) || !integerWithin(length, 1, width * height - start)) throw malformed();
    end = start + length;
  }
  return {kind: 'fill', x, y, width, height, color, opacity, runs};
}

function restoreRaster(source) {
  const {width, height, png} = source;
  if (!integerWithin(width, 1, MAX_DIMENSION) || !integerWithin(height, 1, MAX_DIMENSION) ||
      typeof png !== 'string' || png.length < 48 || png.length > MAX_FILE_BYTES ||
      png.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(png)) throw malformed();
  const header = atob(png.slice(0, 32));
  const integer = offset => (
    header.charCodeAt(offset) * 16777216 + header.charCodeAt(offset + 1) * 65536 +
    header.charCodeAt(offset + 2) * 256 + header.charCodeAt(offset + 3)
  );
  if (header.slice(0, 8) !== '\x89PNG\r\n\x1a\n' || header.slice(12, 16) !== 'IHDR' ||
      integer(16) !== width || integer(20) !== height) throw malformed();
  return {width, height, png};
}

function restoreMirror(source) {
  if (!source || typeof source !== 'object' ||
      (source.x !== null && !numberWithin(source.x, 0, MAX_DIMENSION)) ||
      (source.y !== null && !numberWithin(source.y, 0, MAX_DIMENSION))) throw malformed();
  return {x: source.x, y: source.y};
}

function restoreCut(source) {
  const {path} = source;
  if (!Array.isArray(path) || path.length < 3 || path.length > MAX_SELECTION_POINTS ||
      !path.every(point => Array.isArray(point) && point.length === 2 &&
        point.every(value => numberWithin(value, 0, MAX_DIMENSION)))) throw malformed();
  return {kind: 'cut', path};
}

function restorePlacedImage(source) {
  const {x, y, width, height, angle, raster} = source;
  const max = MAX_DIMENSION * MAX_TRANSFORM_SCALE;
  if (!numberWithin(x, -max, max) || !numberWithin(y, -max, max) ||
      !numberWithin(width, 0.1, max) || !numberWithin(height, 0.1, max) ||
      !numberWithin(angle, -Math.PI, Math.PI) || !raster) throw malformed();
  return {kind: 'image', raster: restoreRaster(raster), x, y, width, height, angle,
    flipX: source.flipX === true, flipY: source.flipY === true};
}

function restoreTaper(source) {
  if (!source || !integerWithin(source.start, 0, MAX_TAPER) || !integerWithin(source.end, 0, MAX_TAPER) ||
      !integerWithin(source.tip, 0, 100)) throw malformed();
  return {start: source.start, end: source.end, tip: source.tip};
}

export function restoreArtwork(raw, collection = '') {
  if (raw?.format !== 'ZukiDraw' || ![1, 2, 3].includes(raw.version) ||
      !Array.isArray(raw.layers) || !raw.layers.length || raw.layers.length > MAX_LAYERS) {
    throw new Error('Choose a valid ZukiDraw project file.');
  }
  const project = makeProject({...raw, collection});
  if (raw.reference != null) {
    if (!raw.reference.raster) throw malformed();
    project.reference = {name: nameOf(raw.reference.name, 'Reference'), raster: restoreRaster(raw.reference.raster)};
  }
  let points = 0;
  project.layers = raw.layers.map(source => {
    if (!source || !Array.isArray(source.strokes) || !numberWithin(source.opacity, 0, 1)) throw malformed();
    const layer = makeLayer(nameOf(source.name, 'Layer'));
    layer.opacity = source.opacity;
    layer.visible = source.visible !== false;
    layer.locked = source.locked === true;
    if (source.raster != null) layer.raster = restoreRaster(source.raster);
    layer.strokes = source.strokes.map(stroke => {
      if (stroke?.kind === 'fill') return restoreFill(stroke);
      if (stroke?.kind === 'cut') return restoreCut(stroke);
      if (stroke?.kind === 'image') return restorePlacedImage(stroke);
      if (!stroke || (!brushProfile(stroke.brush) && !SHAPES.includes(stroke.brush)) || !colorPattern.test(stroke.color) ||
          !numberWithin(stroke.size, 1, 256) || !numberWithin(stroke.opacity, 0, 1) ||
          !Number.isInteger(stroke.seed) || stroke.seed < 0 || stroke.seed > 0xffffffff ||
          !Array.isArray(stroke.points) || !stroke.points.length) throw malformed();
      points += stroke.points.length;
      if (points > MAX_POINTS) throw new Error('This project has too many brush points to open on this device.');
      if (!stroke.points.every(point => Array.isArray(point) && point.length === 3 &&
          numberWithin(point[0], -MAX_DIMENSION, MAX_DIMENSION * 2) &&
          numberWithin(point[1], -MAX_DIMENSION, MAX_DIMENSION * 2) &&
          numberWithin(point[2], 0, 1))) throw malformed();
      const {brush, color, size, opacity, seed} = stroke;
      const restored = {brush, color, size, opacity, seed, points: stroke.points};
      if (stroke.spacing !== undefined) {
        if (!numberWithin(stroke.spacing, 0.5, 2)) throw malformed();
        restored.spacing = stroke.spacing;
      }
      if (stroke.filled === true && brush !== 'line' && SHAPES.includes(brush)) restored.filled = true;
      if (stroke.mirror != null) restored.mirror = restoreMirror(stroke.mirror);
      if (stroke.taper != null) restored.taper = restoreTaper(stroke.taper);
      return restored;
    });
    return layer;
  });
  project.activeLayer = project.layers[raw.active]?.id || project.layers[0].id;
  return project;
}

export function exportName(title, extension) {
  const safe = nameOf(title, 'ZukiDraw').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/^[.\s]+|[.\s]+$/g, '');
  return (safe || 'ZukiDraw') + '.' + extension;
}
