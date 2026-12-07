import {SHAPES} from './model.js';
import {brushProfile} from './brushes.js';
import {paintFill, traceFill} from './fill.js';
import {taperMetrics} from './taper.js';
import {canvasBlob, decodeRaster, rasterFromBlob} from './rasters.js';

export {canvasBlob} from './rasters.js';

const shapeNames = new Set(SHAPES);
export const isShape = brush => shapeNames.has(brush);

function widthOf(stroke, profile, pressure) {
  return profile.pressureCurve ? stroke.size * (0.16 + 0.84 * pressure ** profile.pressureCurve) :
    stroke.size * (0.28 + 0.72 * pressure);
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

function stamp(context, stroke, profile, x, y, radius, seed, angle) {
  if (profile.engine === 'nib' || profile.engine === 'highlight') {
    context.globalAlpha = stroke.opacity * profile.strength;
    if (profile.engine === 'highlight') {
      context.save();
      context.translate(x, y);
      context.rotate(profile.angle);
      context.fillRect(-radius, -radius * profile.ratio, radius * 2, radius * profile.ratio * 2);
      context.restore();
      return;
    }
    context.beginPath();
    context.ellipse(x, y, radius, radius * profile.ratio, profile.angle, 0, 2 * Math.PI);
    context.fill();
    return;
  }
  if (profile.engine === 'graphite') {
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
  if (profile.engine === 'grain' || profile.engine === 'scatter') {
    const scatter = profile.engine === 'scatter';
    const chalk = profile.id === 'chalk';
    const dots = scatter ? Math.min(30, Math.max(9, Math.round(radius * 0.58))) : profile.grains;
    const spread = scatter ? 1 : profile.spread;
    context.globalAlpha = stroke.opacity * profile.strength;
    if (profile.id === 'pastel') dot(context, x, y, radius * 0.45);
    for (let index = 0; index < dots; index++) {
      const bearing = 2 * Math.PI * noise(seed + 3 * index);
      const distance = radius * spread * Math.sqrt(noise(seed + 3 * index + 1));
      const grain = Math.max(0.38, radius * (scatter ? 0.11 : 0.18) * (0.28 + noise(seed + 3 * index + 2)));
      const cx = x + distance * Math.cos(bearing);
      const cy = y + distance * Math.sin(bearing);
      if (chalk) context.fillRect(cx - grain, cy - grain * 0.65, grain * 2, grain * 1.25);
      else dot(context, cx, cy, grain);
    }
    return;
  }
  if (profile.engine === 'bristle') {
    context.save();
    context.translate(x, y);
    context.rotate(angle);
    context.globalAlpha = stroke.opacity * profile.strength;
    if (profile.id === 'gouache') context.fillRect(-radius * 0.48, -radius * 0.6, radius, radius * 1.2);
    for (let index = 0; index < profile.bristles; index++) {
      const yOffset = radius * (index * 2 / (profile.bristles - 1) - 1);
      const length = radius * (0.28 + noise(seed + index) * 1.08);
      context.fillRect(-length / 2, yOffset, length, Math.max(0.6, radius * 0.12));
    }
    context.restore();
    return;
  }
  const wash = profile.soft === 'wash';
  const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, stroke.color + (wash ? '73' : '88'));
  gradient.addColorStop(wash ? 0.71 : 0.46, stroke.color + (wash ? '31' : '23'));
  gradient.addColorStop(1, stroke.color + '00');
  context.fillStyle = gradient;
  context.globalAlpha = stroke.opacity * (profile.erase ? 0.56 : wash ? 0.32 : 0.24);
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
  } else if (stroke.brush === 'triangle') {
    context.moveTo((x + endX) / 2, y);
    context.lineTo(endX, endY);
    context.lineTo(x, endY);
    context.closePath();
  } else {
    context.ellipse((x + endX) / 2, (y + endY) / 2, Math.abs(endX - x) / 2, Math.abs(endY - y) / 2, 0, 0, 2 * Math.PI);
  }
  if (stroke.filled && stroke.brush !== 'line' && x !== endX && y !== endY) context.fill();
  else context.stroke();
}

function paintPoint(context, stroke, profile, index, taper) {
  const [x, y, pressure] = stroke.points[index];
  const [lastX, lastY, lastPressure] = stroke.points[Math.max(0, index - 1)];
  const radius = Math.max(0.45, widthOf(stroke, profile, pressure) / 2);
  if (profile.engine === 'round') {
    if (!index) dot(context, x, y, radius);
    else {
      context.lineWidth = widthOf(stroke, profile, (pressure + lastPressure) / 2);
      context.beginPath();
      context.moveTo(lastX, lastY);
      context.lineTo(x, y);
      context.stroke();
    }
    return;
  }

  const distance = Math.hypot(x - lastX, y - lastY);
  const spacing = Math.max(profile.engine === 'graphite' ? 1.15 : 2, radius * 0.33) * (stroke.spacing || 1);
  const steps = Math.max(distance === taper?.length ? 2 : 1, Math.ceil(distance / spacing));
  const angle = Math.atan2(y - lastY, x - lastX);
  for (let step = 1; step <= steps; step++) {
    const fraction = step / steps;
    const seed = stroke.seed + Math.imul(index, 747796405) + Math.imul(step, 2891336453);
    const weight = taper ? taper.weight(taper.distances[index] - distance * (1 - fraction)) : 1;
    if (weight > 0) {
      stamp(context, stroke, profile, lastX + (x - lastX) * fraction, lastY + (y - lastY) * fraction, radius * weight, seed, angle);
    }
  }
}

function paintTaperedRound(context, stroke, profile, taper) {
  const stepLength = Math.max(1, Math.min(8, (taper.start || Infinity) / 4, (taper.end || Infinity) / 4));
  let [previousX, previousY, previousPressure] = stroke.points[0];
  let previousRadius = widthOf(stroke, profile, previousPressure) * taper.weight(0) / 2;
  context.beginPath();
  if (previousRadius) {
    context.moveTo(previousX + previousRadius, previousY);
    context.arc(previousX, previousY, previousRadius, 0, 2 * Math.PI);
  }
  for (let index = 1; index < stroke.points.length; index++) {
    const [x, y, pressure] = stroke.points[index];
    const dx = x - previousX;
    const dy = y - previousY;
    const length = Math.hypot(dx, dy);
    if (!length) continue;
    const start = taper.distances[index - 1];
    const end = taper.distances[index];
    const steps = start < taper.start || end > taper.length - taper.end ?
      Math.max(length === taper.length ? 2 : 1, Math.ceil(length / stepLength)) : 1;
    const nx = -dy / length;
    const ny = dx / length;
    let lastX = previousX;
    let lastY = previousY;
    let lastRadius = previousRadius;
    for (let step = 1; step <= steps; step++) {
      const portion = step / steps;
      const nextX = previousX + dx * portion;
      const nextY = previousY + dy * portion;
      const force = previousPressure + (pressure - previousPressure) * portion;
      const radius = widthOf(stroke, profile, force) * taper.weight(start + length * portion) / 2;
      context.moveTo(lastX - nx * lastRadius, lastY - ny * lastRadius);
      context.lineTo(nextX - nx * radius, nextY - ny * radius);
      context.lineTo(nextX + nx * radius, nextY + ny * radius);
      context.lineTo(lastX + nx * lastRadius, lastY + ny * lastRadius);
      context.closePath();
      if (radius && step === steps) {
        context.moveTo(nextX + radius, nextY);
        context.arc(nextX, nextY, radius, 0, 2 * Math.PI);
      }
      lastX = nextX;
      lastY = nextY;
      lastRadius = radius;
    }
    previousX = x;
    previousY = y;
    previousPressure = pressure;
    previousRadius = lastRadius;
  }
  context.fill();
}

export function paintStroke(context, stroke, start = 0) {
  const profile = brushProfile(stroke.brush);
  const shape = isShape(stroke.brush);
  if (!profile && !shape) return;
  context.save();
  context.globalCompositeOperation = profile?.erase ? 'destination-out' : 'source-over';
  context.globalAlpha = stroke.opacity;
  context.strokeStyle = stroke.color;
  context.fillStyle = stroke.color;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  const taper = profile ? taperMetrics(stroke.points, stroke.taper) : null;
  const path = () => {
    if (shape) paintShape(context, stroke);
    else if (taper && profile.engine === 'round') paintTaperedRound(context, stroke, profile, taper);
    else for (let index = start; index < stroke.points.length; index++) paintPoint(context, stroke, profile, index, taper);
  };
  path();
  const mirror = stroke.mirror;
  if (mirror) {
    const reflect = (horizontal, vertical) => {
      context.save();
      context.translate(horizontal ? 2 * mirror.x : 0, vertical ? 2 * mirror.y : 0);
      context.scale(horizontal ? -1 : 1, vertical ? -1 : 1);
      path();
      context.restore();
    };
    if (mirror.x != null) reflect(true, false);
    if (mirror.y != null) reflect(false, true);
    if (mirror.x != null && mirror.y != null) reflect(true, true);
  }
  context.restore();
}

function outlinePath(context, path) {
  context.beginPath();
  context.moveTo(path[0][0], path[0][1]);
  for (let index = 1; index < path.length; index++) context.lineTo(path[index][0], path[index][1]);
  context.closePath();
}

function paintCut(context, path) {
  context.save();
  context.globalCompositeOperation = 'destination-out';
  context.globalAlpha = 1;
  context.fillStyle = '#000';
  outlinePath(context, path);
  context.fill('evenodd');
  context.restore();
}

function paintImage(context, mark, bitmap) {
  if (!bitmap) return;
  context.save();
  context.translate(mark.x, mark.y);
  context.rotate(mark.angle);
  context.scale(mark.flipX ? -1 : 1, mark.flipY ? -1 : 1);
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, -mark.width / 2, -mark.height / 2, mark.width, mark.height);
  context.restore();
}

function paintMark(context, mark, bitmap) {
  if (mark.kind === 'fill') paintFill(context, mark);
  else if (mark.kind === 'cut') paintCut(context, mark.path);
  else if (mark.kind === 'image') paintImage(context, mark, bitmap);
  else paintStroke(context, mark);
}

function newCanvas(width, height) {
  if (typeof document === 'undefined') return new OffscreenCanvas(width, height);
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
  context.drawImage(layerCanvas, 0, 0, canvas.width, canvas.height);
  context.globalAlpha = 1;
}

function layerSources(layers) {
  const sources = new Map();
  for (const layer of layers) {
    if (layer.raster) sources.set(layer.raster, true);
    for (const mark of layer.strokes) {
      if (mark.kind === 'image') sources.set(mark.raster, false);
    }
  }
  return sources;
}

function rasterExtent(raster, project) {
  return {width: Math.min(raster.width, project.width), height: Math.min(raster.height, project.height)};
}

export async function validateArtworkRasters(project) {
  const options = {resizeWidth: 1, resizeHeight: 1};
  const sources = layerSources(project.layers);
  if (project.reference) sources.set(project.reference.raster, false);
  for (const raster of sources.keys()) {
    const image = await decodeRaster(raster, options);
    image.close();
  }
}

function drawLayerRaster(context, image, region) {
  if (image) context.drawImage(image, 0, 0, region.width, region.height);
}

async function drawLayerPixels(context, project, layer) {
  if (layer.raster) {
    const region = rasterExtent(layer.raster, project);
    const image = await decodeRaster(layer.raster, undefined, region);
    try { drawLayerRaster(context, image, region); }
    finally { image.close(); }
  }
  for (const mark of layer.strokes) {
    if (mark.kind !== 'image') {
      paintMark(context, mark);
      continue;
    }
    const image = await decodeRaster(mark.raster);
    try { paintMark(context, mark, image); }
    finally { image.close(); }
  }
}

// The editor shows a bounded-resolution composite. The stroke data stays at the
// document's original dimensions, so full-size exports have their own render pass.
export class Surface {
  constructor(canvas, invalidate = () => {}) {
    this.canvas = canvas;
    this.invalidate = invalidate;
    this.cache = new Map();
    this.images = new Map();
    this.imageVersion = 0;
    this.live = null;
  }

  reset() {
    this.cache.clear();
    for (const entry of this.images.values()) entry.image?.close();
    this.images.clear();
    this.layers = null;
    this.live = null;
    this.editPreview = null;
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
    if (this.layers === project.layers) return;
    this.layers = project.layers;
    const ids = new Set(this.layers.map(layer => layer.id));
    for (const id of this.cache.keys()) {
      if (!ids.has(id)) this.cache.delete(id);
    }
    const rasters = layerSources(this.layers);
    for (const [raster, entry] of this.images) {
      if (!rasters.has(raster)) {
        entry.image?.close();
        this.images.delete(raster);
      }
    }
  }

  rasterEntry(project, raster, clipped = true) {
    if (this.images.has(raster)) return this.images.get(raster);
    const entry = {image: null};
    this.images.set(raster, entry);
    const region = clipped ? rasterExtent(raster, project) : raster;
    const resizeWidth = Math.max(1, Math.round(region.width * this.canvas.width / project.width));
    const resizeHeight = Math.max(1, Math.round(region.height * this.canvas.height / project.height));
    const options = resizeWidth !== region.width || resizeHeight !== region.height ?
      {resizeWidth, resizeHeight, resizeQuality: 'high'} : undefined;
    entry.ready = decodeRaster(raster, options, clipped ? region : undefined).then(image => {
      if (this.images.get(raster) !== entry) {
        image.close();
        return;
      }
      entry.image = image;
      this.imageVersion++;
      this.live = null;
      this.invalidate();
    }).catch(error => {
      entry.error = error;
      if (this.images.get(raster) === entry) this.invalidate(error);
    });
    return entry;
  }

  async ready(project) {
    this.sync(project);
    const sources = layerSources(project.layers.filter(layer => layer.visible && layer.opacity > 0));
    const entries = [...sources].map(([raster, clipped]) => this.rasterEntry(project, raster, clipped));
    await Promise.all(entries.map(entry => entry.ready));
    if (entries.some(entry => entry.error)) throw new Error('An image in this artwork could not be opened.');
  }

  layerBitmap(project, layer) {
    let entry = this.cache.get(layer.id);
    if (!entry) {
      entry = {canvas: newCanvas(this.canvas.width, this.canvas.height), strokes: []};
      this.cache.set(layer.id, entry);
    }
    const image = layer.raster ? this.rasterEntry(project, layer.raster).image : null;
    const imagesCurrent = entry.image === image && entry.imageVersion === this.imageVersion;
    if (entry.strokes !== layer.strokes || !imagesCurrent) {
      const appended = imagesCurrent && entry.strokes.length < layer.strokes.length &&
        entry.strokes.every((stroke, index) => stroke === layer.strokes[index]);
      const strokes = appended ? layer.strokes.slice(entry.strokes.length) : layer.strokes;
      if (!appended) clear(entry.canvas);
      inDocumentSpace(entry.canvas, project, context => {
        if (!appended && image) drawLayerRaster(context, image, rasterExtent(layer.raster, project));
        strokes.forEach(mark => {
          const bitmap = mark.kind === 'image' ? this.rasterEntry(project, mark.raster, false).image : null;
          paintMark(context, mark, bitmap);
        });
      });
      entry.strokes = layer.strokes;
      entry.image = image;
      entry.imageVersion = this.imageVersion;
    }
    return entry.canvas;
  }

  liveBitmap(project, layer, base, stroke) {
    if (!this.live || this.live.stroke !== stroke || this.live.layer !== layer) {
      const canvas = this.live?.canvas || newCanvas(this.canvas.width, this.canvas.height);
      this.live = {canvas, layer, stroke, count: 0};
    }
    const live = this.live;
    if (live.count === 0 || isShape(stroke.brush) || stroke.taper) {
      clear(live.canvas);
      live.canvas.getContext('2d').drawImage(base, 0, 0);
      live.count = 0;
    }
    inDocumentSpace(live.canvas, project, context => paintStroke(context, stroke, live.count));
    live.count = stroke.points.length;
    return live.canvas;
  }

  editedBitmap(project, base, edit) {
    const canvas = this.editPreview || (this.editPreview = newCanvas(this.canvas.width, this.canvas.height));
    clear(canvas);
    canvas.getContext('2d').drawImage(base, 0, 0);
    inDocumentSpace(canvas, project, context => {
      if (edit.cut) paintCut(context, edit.cut);
      paintImage(context, edit.mark, edit.bitmap);
    });
    return canvas;
  }

  render(project, draft, edit) {
    this.sync(project);
    fillPaper(this.canvas, project, project.transparent);
    for (const layer of project.layers) {
      if (!layer.visible || layer.opacity === 0) continue;
      const base = this.layerBitmap(project, layer);
      const bitmap = edit?.layerId === layer.id ? this.editedBitmap(project, base, edit) :
        draft?.layerId === layer.id ? this.liveBitmap(project, layer, base, draft.stroke) : base;
      composite(this.canvas, bitmap, layer.opacity);
    }
    if (!draft) this.live = null;
    if (!edit) this.editPreview = null;
  }

  async thumbnail() {
    const scale = Math.min(1, 440 / Math.max(this.canvas.width, this.canvas.height));
    const canvas = newCanvas(Math.max(1, Math.round(this.canvas.width * scale)), Math.max(1, Math.round(this.canvas.height * scale)));
    canvas.getContext('2d').drawImage(this.canvas, 0, 0, canvas.width, canvas.height);
    return canvasBlob(canvas, 'image/png');
  }

  async encodeFromLayers(project, {width, height, mime, transparent, quality}, layers = project.layers) {
    await this.ready(project);
    const output = newCanvas(width, height);
    try {
      fillPaper(output, project, transparent && mime !== 'image/jpeg');
      for (const layer of layers) {
        if (layer.visible && layer.opacity > 0) composite(output, this.layerBitmap(project, layer), layer.opacity);
      }
      return await canvasBlob(output, mime, quality);
    } finally {
      output.width = output.height = 1;
    }
  }
}

export async function compositeArtwork(project, transparent, layers = project.layers, size = project, progress = () => {}) {
  const output = newCanvas(size.width, size.height);
  const layerCanvas = newCanvas(size.width, size.height);
  try {
    fillPaper(output, project, transparent);
    const visible = layers.filter(layer => layer.visible && layer.opacity > 0 && (layer.raster || layer.strokes.length));
    for (const [index, layer] of visible.entries()) {
      progress(index + 1, visible.length);
      clear(layerCanvas);
      const context = layerCanvas.getContext('2d');
      context.save();
      try {
        context.scale(layerCanvas.width / project.width, layerCanvas.height / project.height);
        await drawLayerPixels(context, project, layer);
      } finally {
        context.restore();
      }
      composite(output, layerCanvas, layer.opacity);
    }
    return output;
  } catch (error) {
    output.width = output.height = 1;
    throw error;
  } finally {
    layerCanvas.width = layerCanvas.height = 1;
  }
}

export async function encodeComposite(canvas, background, {mime, transparent, quality}) {
  if (transparent && mime !== 'image/jpeg') return canvasBlob(canvas, mime, quality);
  const output = newCanvas(canvas.width, canvas.height);
  try {
    fillPaper(output, {background}, false);
    composite(output, canvas, 1);
    return await canvasBlob(output, mime, quality);
  } finally {
    output.width = output.height = 1;
  }
}

export async function renderArtwork(project, options, progress = () => {}) {
  const {mime, transparent, quality} = options;
  const output = await compositeArtwork(project, transparent && mime !== 'image/jpeg', project.layers, options, progress);
  try { return await canvasBlob(output, mime, quality); }
  finally { output.width = output.height = 1; }
}

export async function rasterizeLayers(project, layers, surface) {
  const {width, height} = project;
  let blob;
  if (surface && surface.canvas.width === width && surface.canvas.height === height) {
    blob = await surface.encodeFromLayers(project, {width, height, mime: 'image/png', transparent: true}, layers);
  } else {
    const output = await compositeArtwork(project, true, layers);
    try { blob = await canvasBlob(output, 'image/png'); }
    finally { output.width = output.height = 1; }
  }
  return rasterFromBlob(blob, width, height);
}

export async function captureLayerSelection(project, layer, path, region, surface) {
  const output = newCanvas(region.width, region.height);
  try {
    const context = output.getContext('2d', {willReadFrequently: true});
    context.translate(-region.x, -region.y);
    if (surface.canvas.width === project.width && surface.canvas.height === project.height) {
      await surface.ready(project);
      context.drawImage(surface.layerBitmap(project, layer), 0, 0);
    } else await drawLayerPixels(context, project, layer);
    context.globalCompositeOperation = 'destination-in';
    context.fillStyle = '#000';
    outlinePath(context, path);
    context.fill('evenodd');
    const pixels = context.getImageData(0, 0, region.width, region.height).data;
    let found = false;
    for (let i = 3; i < pixels.length; i += 4) {
      if (pixels[i]) { found = true; break; }
    }
    if (!found) throw new Error('There are no painted pixels in this selection.');
    return rasterFromBlob(await canvasBlob(output, 'image/png'), region.width, region.height);
  } finally {
    output.width = output.height = 1;
  }
}

export async function bucketMark(project, layer, point, settings, color, opacity) {
  const layers = settings.sampleVisible ? project.layers : [{...layer, opacity: 1}];
  const reference = await compositeArtwork(project, !settings.sampleVisible || project.transparent, layers);
  let pixels;
  try {
    pixels = reference.getContext('2d').getImageData(0, 0, reference.width, reference.height).data;
  } finally {
    reference.width = reference.height = 1;
  }
  const region = traceFill(pixels, project.width, project.height, Math.floor(point[0]), Math.floor(point[1]), settings);
  return {kind: 'fill', color, opacity, ...region};
}
