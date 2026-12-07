import {SHAPES} from './model.js';

const shapeNames = new Set(SHAPES);
export const isShape = brush => shapeNames.has(brush);

function widthOf(stroke, pressure) {
  return stroke.size * (0.28 + 0.72 * pressure);
}

function dot(context, x, y, radius) {
  context.beginPath();
  context.arc(x, y, radius, 0, 2 * Math.PI);
  context.fill();
}

function noise(seed) {
  let bits = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
  bits = Math.imul(bits ^ (bits >>> 16), 0x45d9f3b);
  return ((bits ^ (bits >>> 16)) >>> 0) / 4294967296;
}

function stamp(context, stroke, x, y, radius, seed) {
  if (stroke.brush === 'marker') {
    context.globalAlpha = stroke.opacity * 0.28;
    context.beginPath();
    context.ellipse(x, y, radius, radius * 0.38, -0.55, 0, 2 * Math.PI);
    context.fill();
    return;
  }
  if (stroke.brush === 'pencil') {
    context.globalAlpha = stroke.opacity * 0.19;
    dot(context, x, y, radius * 0.44);
    const specks = Math.min(25, 6 + Math.ceil(radius * 0.26));
    for (let i = 0; i < specks; i++) {
      const angle = 2 * Math.PI * noise(seed + 2 * i);
      const distance = radius * Math.sqrt(noise(seed + 2 * i + 1));
      dot(context, x + distance * Math.cos(angle), y + distance * Math.sin(angle), Math.max(0.45, radius * 0.14));
    }
    return;
  }
  const wash = stroke.brush === 'wash';
  const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, stroke.color + (wash ? '73' : '88'));
  gradient.addColorStop(wash ? 0.71 : 0.46, stroke.color + (wash ? '31' : '23'));
  gradient.addColorStop(1, stroke.color + '00');
  context.fillStyle = gradient;
  context.globalAlpha = stroke.opacity * (wash ? 0.32 : 0.24);
  dot(context, x, y, radius);
}

function paintShape(context, stroke) {
  const [x, y] = stroke.points[0];
  const [endX, endY] = stroke.points.at(-1);
  context.lineWidth = stroke.size;
  context.globalAlpha = stroke.opacity;
  context.beginPath();
  if (x === endX && y === endY) {
    dot(context, x, y, stroke.size / 2);
    return;
  }
  if (stroke.brush === 'line' || x === endX || y === endY) {
    context.moveTo(x, y);
    context.lineTo(endX, endY);
  } else if (stroke.brush === 'rectangle') {
    context.rect(Math.min(x, endX), Math.min(y, endY), Math.abs(endX - x), Math.abs(endY - y));
  } else {
    context.ellipse((x + endX) / 2, (y + endY) / 2, Math.abs(endX - x) / 2, Math.abs(endY - y) / 2, 0, 0, 2 * Math.PI);
  }
  context.stroke();
}

function paintPoint(context, stroke, index) {
  const [x, y, pressure] = stroke.points[index];
  const [lastX, lastY, lastPressure] = stroke.points[Math.max(0, index - 1)];
  const radius = Math.max(0.45, widthOf(stroke, pressure) / 2);
  if (stroke.brush === 'ink' || stroke.brush === 'eraser') {
    if (!index) dot(context, x, y, radius);
    else {
      context.lineWidth = widthOf(stroke, (pressure + lastPressure) / 2);
      context.beginPath();
      context.moveTo(lastX, lastY);
      context.lineTo(x, y);
      context.stroke();
    }
    return;
  }

  const distance = Math.hypot(x - lastX, y - lastY);
  const spacing = Math.max(stroke.brush === 'pencil' ? 1.15 : 2, radius * 0.33);
  const steps = Math.max(1, Math.ceil(distance / spacing));
  for (let step = 1; step <= steps; step++) {
    const fraction = step / steps;
    const seed = stroke.seed + Math.imul(index, 747796405) + Math.imul(step, 2891336453);
    stamp(context, stroke, lastX + (x - lastX) * fraction, lastY + (y - lastY) * fraction, radius, seed);
  }
}

export function paintStroke(context, stroke, start = 0) {
  context.save();
  context.globalCompositeOperation = stroke.brush === 'eraser' ? 'destination-out' : 'source-over';
  context.globalAlpha = stroke.opacity;
  context.strokeStyle = stroke.color;
  context.fillStyle = stroke.color;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  if (isShape(stroke.brush)) paintShape(context, stroke);
  else for (let index = start; index < stroke.points.length; index++) paintPoint(context, stroke, index);
  context.restore();
}

function newCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function clear(canvas) {
  canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
}

function inDocumentSpace(canvas, project, paint) {
  const context = canvas.getContext('2d');
  context.save();
  context.scale(canvas.width / project.width, canvas.height / project.height);
  paint(context);
  context.restore();
}

function fillPaper(canvas, project, transparent) {
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, canvas.width, canvas.height);
  if (transparent) return;
  context.fillStyle = project.background;
  context.fillRect(0, 0, canvas.width, canvas.height);
}

function composite(canvas, layerCanvas, opacity) {
  const context = canvas.getContext('2d');
  context.globalAlpha = opacity;
  context.drawImage(layerCanvas, 0, 0);
  context.globalAlpha = 1;
}

// The editor shows a bounded-resolution composite. The stroke data stays at the
// document's original dimensions, so full-size exports have their own render pass.
export class Surface {
  constructor(canvas) {
    this.canvas = canvas;
    this.cache = new Map();
    this.live = null;
  }

  reset() {
    this.cache.clear();
    this.live = null;
    this.sizeKey = '';
    this.canvas.width = this.canvas.height = 1;
  }

  sync(project) {
    const sizeKey = project.width + 'x' + project.height;
    if (this.sizeKey !== sizeKey) {
      this.reset();
      this.sizeKey = sizeKey;
      const scale = Math.min(1, 1440 / Math.max(project.width, project.height));
      this.canvas.width = Math.max(1, Math.round(project.width * scale));
      this.canvas.height = Math.max(1, Math.round(project.height * scale));
    }
    const ids = new Set(project.layers.map(layer => layer.id));
    for (const id of this.cache.keys()) {
      if (!ids.has(id)) this.cache.delete(id);
    }
  }

  layerBitmap(project, layer) {
    let entry = this.cache.get(layer.id);
    if (!entry) {
      entry = {canvas: newCanvas(this.canvas.width, this.canvas.height), strokes: []};
      this.cache.set(layer.id, entry);
    }
    if (entry.strokes !== layer.strokes) {
      const appended = entry.strokes.length < layer.strokes.length &&
        entry.strokes.every((stroke, index) => stroke === layer.strokes[index]);
      const strokes = appended ? layer.strokes.slice(entry.strokes.length) : layer.strokes;
      if (!appended) clear(entry.canvas);
      inDocumentSpace(entry.canvas, project, context => strokes.forEach(stroke => paintStroke(context, stroke)));
      entry.strokes = layer.strokes;
    }
    return entry.canvas;
  }

  liveBitmap(project, layer, base, stroke) {
    if (!this.live || this.live.stroke !== stroke || this.live.layer !== layer) {
      const canvas = this.live?.canvas || newCanvas(this.canvas.width, this.canvas.height);
      this.live = {canvas, layer, stroke, count: 0};
    }
    const live = this.live;
    if (live.count === 0 || isShape(stroke.brush)) {
      clear(live.canvas);
      live.canvas.getContext('2d').drawImage(base, 0, 0);
      live.count = 0;
    }
    inDocumentSpace(live.canvas, project, context => paintStroke(context, stroke, live.count));
    live.count = stroke.points.length;
    return live.canvas;
  }

  render(project, draft) {
    this.sync(project);
    fillPaper(this.canvas, project, project.transparent);
    for (const layer of project.layers) {
      if (!layer.visible || layer.opacity === 0) continue;
      const base = this.layerBitmap(project, layer);
      const bitmap = draft?.layerId === layer.id ? this.liveBitmap(project, layer, base, draft.stroke) : base;
      composite(this.canvas, bitmap, layer.opacity);
    }
    if (!draft) this.live = null;
  }

  async thumbnail() {
    const scale = Math.min(1, 440 / Math.max(this.canvas.width, this.canvas.height));
    const canvas = newCanvas(Math.max(1, Math.round(this.canvas.width * scale)), Math.max(1, Math.round(this.canvas.height * scale)));
    canvas.getContext('2d').drawImage(this.canvas, 0, 0, canvas.width, canvas.height);
    return canvasBlob(canvas, 'image/png');
  }
}

export function canvasBlob(canvas, mime, quality) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (blob?.type === mime) resolve(blob);
    else reject(new Error('This device could not create a ' + mime.split('/')[1].toUpperCase() + ' file.'));
  }, mime, quality));
}

export function renderArtwork(project, mime, transparent, quality) {
  const output = newCanvas(project.width, project.height);
  const layerCanvas = newCanvas(project.width, project.height);
  try {
    fillPaper(output, project, transparent && mime !== 'image/jpeg');
    for (const layer of project.layers) {
      if (!layer.visible || layer.opacity === 0 || !layer.strokes.length) continue;
      clear(layerCanvas);
      const context = layerCanvas.getContext('2d');
      layer.strokes.forEach(stroke => paintStroke(context, stroke));
      composite(output, layerCanvas, layer.opacity);
    }
    return canvasBlob(output, mime, quality);
  } finally {
    layerCanvas.width = layerCanvas.height = 1;
  }
}
