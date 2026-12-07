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

export const BRUSHES = [
  {id: 'ink', name: 'Ink pen', size: 12, icon: 'pen'},
  {id: 'pencil', name: 'Graphite', size: 9, icon: 'pencil'},
  {id: 'marker', name: 'Marker', size: 35, icon: 'marker'},
  {id: 'wash', name: 'Watercolor', size: 60, icon: 'droplet'},
  {id: 'airbrush', name: 'Airbrush', size: 55, icon: 'spray'},
  {id: 'eraser', name: 'Eraser', size: 32, icon: 'eraser'}
];

export const SHAPES = ['line', 'rectangle', 'ellipse'];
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

export function artworkFile(project) {
  const {title, width, height, background, transparent, layers} = project;
  const active = layers.findIndex(layer => layer.id === project.activeLayer);
  return {format: 'ZukiDraw', version: 1, title, width, height, background, transparent, active, layers};
}

function numberWithin(value, low, high) {
  return typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high;
}

export function restoreArtwork(raw, collection = '') {
  if (raw?.format !== 'ZukiDraw' || raw.version !== 1 ||
      !Array.isArray(raw.layers) || !raw.layers.length || raw.layers.length > MAX_LAYERS) {
    throw new Error('Choose a valid ZukiDraw project file.');
  }
  const project = makeProject({...raw, collection});
  const brushNames = new Set([...BRUSHES.map(brush => brush.id), ...SHAPES]);
  let points = 0;
  const malformed = () => new Error('The project contains unsupported drawing data.');
  project.layers = raw.layers.map(source => {
    if (!source || !Array.isArray(source.strokes) || !numberWithin(source.opacity, 0, 1)) throw malformed();
    const layer = makeLayer(nameOf(source.name, 'Layer'));
    layer.opacity = source.opacity;
    layer.visible = source.visible !== false;
    layer.locked = source.locked === true;
    layer.strokes = source.strokes.map(stroke => {
      if (!stroke || !brushNames.has(stroke.brush) || !colorPattern.test(stroke.color) ||
          !numberWithin(stroke.size, 1, 256) || !numberWithin(stroke.opacity, 0.01, 1) ||
          !Number.isInteger(stroke.seed) || stroke.seed < 0 || stroke.seed > 0xffffffff ||
          !Array.isArray(stroke.points) || !stroke.points.length) throw malformed();
      points += stroke.points.length;
      if (points > MAX_POINTS) throw new Error('This project has too many brush points to open on this device.');
      if (!stroke.points.every(point => Array.isArray(point) && point.length === 3 &&
          numberWithin(point[0], -MAX_DIMENSION, MAX_DIMENSION * 2) &&
          numberWithin(point[1], -MAX_DIMENSION, MAX_DIMENSION * 2) &&
          numberWithin(point[2], 0, 1))) throw malformed();
      const {brush, color, size, opacity, seed} = stroke;
      return {brush, color, size, opacity, seed, points: stroke.points};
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
