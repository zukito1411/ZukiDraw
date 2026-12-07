import {MAX_TAPER} from './taper.js';

export const BRUSHES = [
  {id: 'ink', name: 'Ink pen', group: 'Ink', size: 12, icon: 'pen', engine: 'round'},
  {id: 'fineliner', name: 'Fineliner', group: 'Ink', size: 4, icon: 'pen', engine: 'round', pressure: false},
  {id: 'brush-pen', name: 'Brush pen', group: 'Ink', size: 27, icon: 'pen', engine: 'round', pressureCurve: 1.65},
  {id: 'calligraphy', name: 'Calligraphy nib', group: 'Ink', size: 30, icon: 'pen', engine: 'nib', ratio: 0.15, angle: -0.85, strength: 0.9},
  {id: 'pencil', name: 'Graphite', group: 'Pencil & dry media', size: 9, icon: 'pencil', engine: 'graphite'},
  {id: 'mechanical', name: 'Mechanical pencil', group: 'Pencil & dry media', size: 5, icon: 'pencil', engine: 'grain', spread: 0.57, strength: 0.37, grains: 7, pressure: false},
  {id: 'charcoal', name: 'Charcoal', group: 'Pencil & dry media', size: 38, icon: 'pencil', engine: 'grain', spread: 1, strength: 0.23, grains: 19},
  {id: 'chalk', name: 'Chalk', group: 'Pencil & dry media', size: 41, icon: 'pencil', engine: 'grain', spread: 0.93, strength: 0.45, grains: 12},
  {id: 'pastel', name: 'Soft pastel', group: 'Pencil & dry media', size: 56, icon: 'marker', engine: 'grain', spread: 0.82, strength: 0.32, grains: 22},
  {id: 'marker', name: 'Marker', group: 'Markers', size: 35, icon: 'marker', engine: 'nib', ratio: 0.38, angle: -0.55, strength: 0.28},
  {id: 'felt-tip', name: 'Felt tip', group: 'Markers', size: 20, icon: 'marker', engine: 'nib', ratio: 0.73, angle: -0.28, strength: 0.65},
  {id: 'highlighter', name: 'Highlighter', group: 'Markers', size: 50, icon: 'marker', engine: 'highlight', ratio: 0.36, angle: -1.0, strength: 0.15, pressure: false},
  {id: 'wash', name: 'Watercolor', group: 'Paint', size: 60, icon: 'droplet', engine: 'soft', soft: 'wash'},
  {id: 'gouache', name: 'Gouache', group: 'Paint', size: 45, icon: 'droplet', engine: 'bristle', strength: 0.76, bristles: 9},
  {id: 'dry-brush', name: 'Dry brush', group: 'Paint', size: 60, icon: 'droplet', engine: 'bristle', strength: 0.34, bristles: 13},
  {id: 'airbrush', name: 'Airbrush', group: 'Effects', size: 55, icon: 'spray', engine: 'soft'},
  {id: 'spatter', name: 'Ink spatter', group: 'Effects', size: 77, icon: 'spray', engine: 'scatter', strength: 0.76},
  {id: 'eraser', name: 'Eraser', group: 'Erasers', size: 32, icon: 'eraser', engine: 'round', erase: true},
  {id: 'soft-eraser', name: 'Soft eraser', group: 'Erasers', size: 70, icon: 'eraser', engine: 'soft', erase: true}
];

const byId = new Map(BRUSHES.map(profile => [profile.id, profile]));

export function brushProfile(id) {
  return byId.get(id);
}

export function brushOptions(profile, values = {}) {
  const integer = (name, min, max, fallback) => {
    const value = values?.[name];
    return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
  };
  return {
    size: integer('size', 1, 256, profile.size),
    opacity: integer('opacity', 1, 100, 100),
    smoothing: integer('smoothing', 0, 85, 0),
    spacing: integer('spacing', 50, 200, 100),
    taperStart: integer('taperStart', 0, MAX_TAPER, 0),
    taperEnd: integer('taperEnd', 0, MAX_TAPER, 0),
    tipWidth: integer('tipWidth', 0, 100, 8),
    pressure: typeof values?.pressure === 'boolean' ? values.pressure : profile.pressure !== false
  };
}
