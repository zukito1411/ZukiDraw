import {BRUSHES, brushOptions, brushProfile} from './brushes.js';
import {
  SHAPES, MAX_LAYERS, MAX_DIMENSION, editLayer, makeLayer, reorderLayer, revise, uid, layersToMerge, mergeLayers
} from './model.js';
import {icon, escapeHtml} from './icons.js';
import {bucketMark, isShape, rasterizeLayers, Surface} from './paint.js';

const extraTools = [
  ...SHAPES.map(id => ({id, name: id[0].toUpperCase() + id.slice(1), icon: id})),
  {id: 'picker', name: 'Eyedropper', icon: 'picker'},
  {id: 'hand', name: 'Pan canvas', icon: 'hand'}
];
const bucketTool = {id: 'bucket', name: 'Fill bucket', icon: 'bucket'};
const quickBrushes = ['ink', 'pencil', 'marker', 'eraser'].map(brushProfile);
const swatches = ['#272923', '#ffffff', '#643d34', '#e2723c', '#e7af48', '#38947d', '#579fe4', '#a773c6'];
const byId = id => document.getElementById(id);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function createStudio(callbacks) {
  const root = byId('studio');
  const viewport = byId('viewport');
  const paper = byId('paper');
  const surface = new Surface(byId('canvas'), error => {
    if (error) callbacks.notify('A merged layer could not be displayed.');
    else queueRender();
  });
  const panel = byId('layers-panel');
  const undo = [];
  const redo = [];
  const pointers = new Map();
  const brushSize = byId('brush-size');
  const colorInput = byId('brush-color');
  const opacityInput = byId('brush-opacity');
  let project, draft, gesture, frame, previewTimer, panelKey, previewOpacity, saveError;
  let operation;
  let brush = 'ink';
  let priorBrush = 'ink';
  let color = swatches[0];
  let preferences = {
    options: {}, custom: [], lastBrush: 'ink', color,
    fill: {tolerance: 12, sampleVisible: true, contiguous: true},
    symmetry: 'off', filled: false
  };
  let space = false;
  let zoom = 1;
  let panX = 0;
  let panY = 0;
  let fitScale = 1;
  let save = Promise.resolve();

  byId('tool-rail').innerHTML = '<button type="button" class="icon-button tool-button brush-library-button" ' +
    'data-studio="brush-library" aria-label="Brush library" title="Brush library">' + icon('brushes') + '</button>' +
    [[...quickBrushes, bucketTool], extraTools].map(group => group.map(tool =>
    '<button type="button" class="icon-button tool-button" data-studio="tool" data-tool="' + tool.id +
    '" aria-label="' + tool.name + '" title="' + tool.name + '" aria-pressed="false">' + icon(tool.icon) + '</button>'
  ).join('')).join('<span class="tool-divider" aria-hidden="true"></span>');
  byId('swatches').innerHTML = swatches.map(value =>
    '<button type="button" class="swatch" data-studio="swatch" data-color="' + value + '" style="--swatch:' + value +
    '" aria-label="Color ' + value + '" aria-pressed="false"></button>'
  ).join('');

  function activeLayer() {
    return project.layers.find(layer => layer.id === project.activeLayer);
  }

  function recipe(id = brush) {
    const custom = preferences.custom.find(value => value.id === id);
    const profile = brushProfile(custom?.base || id);
    if (!profile) return null;
    return {
      id,
      base: profile.id,
      name: custom?.name || profile.name,
      group: custom ? 'My brushes' : profile.group,
      engine: profile.engine,
      erase: Boolean(profile.erase),
      custom: Boolean(custom),
      options: brushOptions(profile, preferences.options[id] || custom?.options)
    };
  }

  function toolOptions(id = brush) {
    return recipe(id)?.options || brushOptions({size: 12}, preferences.options[id]);
  }

  function savePreferences() {
    callbacks.saveTools(preferences).catch(() => callbacks.notify('Could not save tool preferences.'));
  }

  function setOptions(options) {
    preferences.options[brush] = {...toolOptions(), ...options};
  }

  function listBrushes() {
    const choices = [...preferences.custom.map(value => value.id), ...BRUSHES.map(value => value.id)].map(recipe);
    callbacks.brushLibrary(choices, brush, choice => chooseTool(choice), id => {
      preferences.custom = preferences.custom.filter(value => value.id !== id);
      delete preferences.options[id];
      if (priorBrush === id) priorBrush = 'ink';
      if (brush === id) chooseTool('ink');
      else {
        if (preferences.lastBrush === id) preferences.lastBrush = 'ink';
        savePreferences();
      }
      listBrushes();
    });
  }

  function showToolSettings() {
    const current = recipe();
    const values = {
      tool: brush, recipe: current, options: toolOptions(), fill: {...preferences.fill},
      symmetry: preferences.symmetry, filled: preferences.filled
    };
    const apply = next => {
      setOptions(next.options);
      preferences.fill = next.fill;
      preferences.symmetry = next.symmetry;
      preferences.filled = next.filled;
      savePreferences();
      renderControls();
    };
    callbacks.toolSettings(values, apply, current ? next => {
      callbacks.rename('Save custom brush', current.name.slice(0, 75) + ' copy', name => {
        const id = 'custom-' + uid();
        preferences.custom.push({id, name, base: current.base, options: next.options});
        preferences.symmetry = next.symmetry;
        chooseTool(id);
      });
    } : null);
  }

  function renderControls() {
    byId('document-title').textContent = project.title;
    byId('document-info').textContent = project.width + ' × ' + project.height + (saveError ? ' · Unsaved' : '');
    const {size, opacity} = toolOptions();
    const current = recipe();
    const hasSize = Boolean(current || isShape(brush));
    const hasOpacity = hasSize || brush === 'bucket';
    brushSize.value = size;
    brushSize.disabled = !hasSize;
    byId('size-value').value = hasSize ? size + ' px' : '—';
    colorInput.value = color;
    opacityInput.value = opacity;
    opacityInput.disabled = !hasOpacity;
    byId('opacity-value').value = hasOpacity ? opacityInput.value + '%' : '—';
    root.querySelectorAll('[data-tool]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.tool === brush)));
    root.querySelectorAll('[data-color]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.color === color)));
    root.querySelector('[data-studio="undo"]').disabled = undo.length === 0 || Boolean(operation);
    root.querySelector('[data-studio="redo"]').disabled = redo.length === 0 || Boolean(operation);
    const label = current?.name || extraTools.find(tool => tool.id === brush)?.name || bucketTool.name;
    byId('brush-library-name').textContent = label;
    byId('brush-library-name').title = label;
    paper.dataset.mirrorX = String(hasSize && (preferences.symmetry === 'lr' || preferences.symmetry === 'both'));
    paper.dataset.mirrorY = String(hasSize && (preferences.symmetry === 'tb' || preferences.symmetry === 'both'));
    viewport.dataset.bucket = String(brush === 'bucket');
    viewport.dataset.hand = String(space || brush === 'hand');
    viewport.dataset.panning = String(gesture?.kind === 'pan');
  }

  function renderLayers() {
    if (panel.hidden) return;
    const active = activeLayer();
    const index = project.layers.indexOf(active);
    const key = JSON.stringify([active.id, ...project.layers.map(({id, name, locked, visible, opacity: alpha}) => [id, name, locked, visible, alpha])]);
    if (key !== panelKey) {
      panelKey = key;
      const list = byId('layer-list');
      const focusKey = list.contains(document.activeElement) ? {...document.activeElement.dataset} : null;
      list.innerHTML = project.layers.slice().reverse().map(layer => {
        const id = escapeHtml(layer.id);
        return '<div class="layer-row" data-selected="' + (layer.id === active.id) + '">' +
          '<button class="layer-label" data-studio="select-layer" data-layer="' + id +
          '" aria-pressed="' + (layer.id === active.id) + '">' + escapeHtml(layer.name) + '</button>' +
          '<button class="icon-button" data-studio="show-layer" data-layer="' + id +
          '" aria-label="' + (layer.visible ? 'Hide' : 'Show') + ' ' + escapeHtml(layer.name) + '">' + icon(layer.visible ? 'eye' : 'hide') + '</button>' +
          '<button class="icon-button" data-studio="lock-layer" data-layer="' + id +
          '" aria-label="' + (layer.locked ? 'Unlock' : 'Lock') + ' ' + escapeHtml(layer.name) + '">' + icon(layer.locked ? 'lock' : 'unlock') + '</button></div>';
      }).join('');
      if (focusKey) {
        [...list.querySelectorAll('[data-layer]')].find(button =>
          button.dataset.layer === focusKey.layer && button.dataset.studio === focusKey.studio)?.focus({preventScroll: true});
      }
    }
    const slider = byId('layer-opacity');
    slider.value = Math.round(active.opacity * 100);
    byId('layer-opacity-value').value = slider.value + '%';
    panel.querySelector('[data-studio="layer-up"]').disabled = index === project.layers.length - 1;
    panel.querySelector('[data-studio="layer-down"]').disabled = index === 0;
    panel.querySelector('[data-studio="delete-layer"]').disabled = project.layers.length === 1;
    panel.querySelector('[data-studio="add-layer"]').disabled = project.layers.length >= MAX_LAYERS;
    panel.querySelector('[data-studio="duplicate-layer"]').disabled = project.layers.length >= MAX_LAYERS;
    panel.querySelector('[data-studio="merge-down"]').disabled = !layersToMerge(project, 'down').length || Boolean(operation);
    panel.querySelector('[data-studio="merge-visible"]').disabled = !layersToMerge(project, 'visible').length || Boolean(operation);
  }

  function setLayers(open) {
    panel.hidden = !open;
    root.querySelector('.studio-header [data-studio="layers"]').setAttribute('aria-expanded', String(open));
    renderLayers();
    layout();
  }

  function layout() {
    if (!project || root.hidden) return;
    const {clientWidth: width, clientHeight: height} = viewport;
    if (!width || !height) return;
    const roomWidth = Math.max(1, width - 28);
    const roomHeight = Math.max(1, height - 54);
    fitScale = Math.min(roomWidth / project.width, roomHeight / project.height, 3);
    paper.style.width = project.width * fitScale * zoom + 'px';
    paper.style.height = project.height * fitScale * zoom + 'px';
    paper.style.transform = 'translate(' + panX + 'px,' + (panY - 11) + 'px) translate(-50%, -50%)';
    byId('zoom-fit').textContent = Math.max(1, Math.round(fitScale * zoom * 100)) + '%';
  }

  function render() {
    cancelAnimationFrame(frame);
    if (!project || root.hidden) return;
    const shown = previewOpacity === undefined ? project : editLayer(project, project.activeLayer, {opacity: previewOpacity});
    surface.render(shown, draft);
  }

  function queueRender() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(render);
  }

  async function updateThumbnail() {
    clearTimeout(previewTimer);
    if (!project || draft) return;
    const current = project;
    await save;
    if (project !== current || draft || saveError) return;
    await surface.ready(current);
    if (project !== current || draft) return;
    render();
    const blob = await surface.thumbnail();
    await callbacks.thumbnail(current, blob);
  }

  function setProject(next) {
    project = revise(next);
    const current = project;
    save = callbacks.save(current).then(() => {
      if (project === current && saveError) {
        saveError = null;
        renderControls();
      }
    }).catch(error => {
      if (project !== current) return;
      saveError = error;
      renderControls();
      callbacks.notify('Could not save this draft. Export an editable project file to keep it.');
    });
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => updateThumbnail().catch(() => {}), 420);
    renderControls();
    renderLayers();
    layout();
    queueRender();
  }

  function change(next, recorded = true) {
    if (next === project) return;
    if (recorded) {
      undo.push(project);
      if (undo.length > 70) undo.shift();
      redo.length = 0;
    }
    setProject(next);
  }

  function step(from, to) {
    if (!from.length) return;
    cancelDraft();
    to.push(project);
    setProject(from.pop());
  }

  function cancelDraft() {
    draft = null;
    queueRender();
  }

  function chooseTool(tool) {
    if (recipe()) priorBrush = brush;
    cancelDraft();
    brush = tool;
    const current = recipe();
    if (current && !current.erase) {
      preferences.lastBrush = tool;
      savePreferences();
    }
    renderControls();
  }

  function setColor(value, persist = true) {
    color = value.toLowerCase();
    preferences.color = color;
    if (persist) savePreferences();
    renderControls();
  }

  function cancelGesture() {
    gesture = null;
    pointers.clear();
    cancelDraft();
    renderControls();
  }

  function fit() {
    zoom = 1;
    panX = panY = 0;
    layout();
  }

  function zoomAbout(next, x, y) {
    const rect = viewport.getBoundingClientRect();
    const left = x - rect.left - rect.width / 2;
    const top = y - rect.top - rect.height / 2 + 11;
    const ratio = next / zoom;
    panX = left - (left - panX) * ratio;
    panY = top - (top - panY) * ratio;
    zoom = next;
    layout();
  }

  function zoomBy(multiplier) {
    const box = viewport.getBoundingClientRect();
    zoomAbout(clamp(zoom * multiplier, 0.25, 12), box.left + box.width / 2, box.top + box.height / 2 - 11);
  }

  function pointFrom(event, pressureEnabled = toolOptions().pressure) {
    const bounds = paper.getBoundingClientRect();
    const position = (value, origin, span, size) => {
      const coordinate = clamp((value - origin) * size / span, -MAX_DIMENSION, 2 * MAX_DIMENSION);
      return Math.round(coordinate * 100) / 100;
    };
    const pressure = pressureEnabled && event.pointerType === 'pen' && event.pressure > 0 ? clamp(event.pressure, 0.08, 1) : 1;
    return [
      position(event.clientX, bounds.left, bounds.width, project.width),
      position(event.clientY, bounds.top, bounds.height, project.height),
      Math.round(pressure * 1000) / 1000
    ];
  }

  function appendSample(event, final = false) {
    const point = pointFrom(event, draft.options.pressure);
    const {stroke} = draft;
    const previous = stroke.points.at(-1);
    if (!final && draft.options.smoothing && !isShape(stroke.brush)) {
      const blend = 1 - draft.options.smoothing / 100;
      point[0] = Math.round((previous[0] + (point[0] - previous[0]) * blend) * 100) / 100;
      point[1] = Math.round((previous[1] + (point[1] - previous[1]) * blend) * 100) / 100;
    }
    if (point[0] === previous[0] && point[1] === previous[1] && point[2] === previous[2]) return;
    if (isShape(stroke.brush) && stroke.points.length > 1) stroke.points[1] = point;
    else stroke.points.push(point);
  }

  function inPaper(point) {
    const [x, y] = point;
    return x >= 0 && x < project.width && y >= 0 && y < project.height;
  }

  function sampleColor(point) {
    render();
    const canvas = surface.canvas;
    const x = Math.floor(point[0] * canvas.width / project.width);
    const y = Math.floor(point[1] * canvas.height / project.height);
    const pixels = canvas.getContext('2d').getImageData(x, y, 1, 1).data;
    if (!pixels[3]) return;
    setColor('#' + [...pixels.slice(0, 3)].map(channel => channel.toString(16).padStart(2, '0')).join(''));
    chooseTool(priorBrush);
  }

  function pinchFrame() {
    const points = [...pointers.values()].filter(point => point.type === 'touch').slice(0, 2);
    if (points.length < 2) return null;
    const [a, b] = points;
    return {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))};
  }

  function pointerDown(event) {
    if (!project || operation || root.hidden || (event.button !== 0 && event.button !== 1 && event.button !== 5)) return;
    const {pointerId: id, clientX: x, clientY: y, pointerType: type} = event;
    if (type === 'touch' && [...pointers.values()].some(point => point.type === 'pen')) return;
    event.preventDefault();
    const capture = () => {
      pointers.set(id, {x, y, type});
      viewport.setPointerCapture(id);
    };

    if (type === 'touch' && [...pointers.values()].some(point => point.type === 'touch')) {
      capture();
      if (gesture?.kind === 'pinch') return;
      const pinch = pinchFrame();
      cancelDraft();
      gesture = {...pinch, kind: 'pinch', zoom, panX, panY};
      renderControls();
      return;
    }
    if (pointers.size) return;
    if (space || brush === 'hand' || event.button === 1) {
      capture();
      gesture = {kind: 'pan', id, x, y, panX, panY};
      renderControls();
      return;
    }

    const tool = event.button === 5 ? 'eraser' : brush;
    const options = toolOptions(tool);
    const point = pointFrom(event, options.pressure);
    if (!inPaper(point)) {
      // Capture the first finger even on the pasteboard to allow a two-finger zoom.
      if (type === 'touch') capture();
      return;
    }
    if (tool === 'picker') {
      sampleColor(point);
      return;
    }
    const layer = activeLayer();
    if (layer.locked || !layer.visible || layer.opacity === 0) {
      callbacks.notify('Select a visible, unlocked layer to draw.');
      return;
    }
    capture();
    if (tool === 'bucket') {
      gesture = {kind: 'bucket', id, x, y, point};
      return;
    }
    const symmetry = preferences.symmetry;
    const stroke = {
      brush: recipe(tool)?.base || tool, size: options.size, color,
      opacity: options.opacity / 100, spacing: options.spacing / 100,
      seed: crypto.getRandomValues(new Uint32Array(1))[0], points: [point]
    };
    if (preferences.filled && isShape(stroke.brush)) stroke.filled = true;
    if (symmetry !== 'off') {
      stroke.mirror = {
        x: symmetry === 'lr' || symmetry === 'both' ? project.width / 2 : null,
        y: symmetry === 'tb' || symmetry === 'both' ? project.height / 2 : null
      };
    }
    draft = {
      id,
      layerId: layer.id,
      options,
      stroke
    };
    queueRender();
  }

  function pointerMove(event) {
    const prior = pointers.get(event.pointerId);
    if (!prior) return;
    pointers.set(event.pointerId, {x: event.clientX, y: event.clientY, type: prior.type});
    if (gesture?.kind === 'pinch') {
      const pinch = pinchFrame();
      if (!pinch) return;
      const bounds = viewport.getBoundingClientRect();
      const centerX = bounds.left + bounds.width / 2;
      const centerY = bounds.top + bounds.height / 2 - 11;
      const next = clamp(gesture.zoom * pinch.distance / gesture.distance, 0.25, 12);
      const ratio = next / gesture.zoom;
      panX = pinch.x - centerX - ratio * (gesture.x - centerX - gesture.panX);
      panY = pinch.y - centerY - ratio * (gesture.y - centerY - gesture.panY);
      zoom = next;
      layout();
      return;
    }
    if (gesture?.kind === 'bucket' && gesture.id === event.pointerId) {
      if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 12) gesture = null;
      return;
    }
    if (gesture?.kind === 'pan' && gesture.id === event.pointerId) {
      panX = gesture.panX + event.clientX - gesture.x;
      panY = gesture.panY + event.clientY - gesture.y;
      layout();
      return;
    }
    if (draft?.id !== event.pointerId) return;
    const samples = event.getCoalescedEvents?.();
    (samples?.length ? samples : [event]).forEach(sample => appendSample(sample));
    queueRender();
  }

  function pointerEnd(event, cancelled = false) {
    if (!pointers.delete(event.pointerId)) return;
    if (gesture?.kind === 'bucket' && gesture.id === event.pointerId && !cancelled) {
      const point = gesture.point;
      const layer = activeLayer();
      const fill = {...preferences.fill};
      const fillColor = color;
      const {opacity} = toolOptions('bucket');
      runEdit('Filling area…', async current => {
        const mark = await bucketMark(current, layer, point, fill, fillColor, opacity / 100);
        return editLayer(current, layer.id, {strokes: [...layer.strokes, mark]});
      });
    }
    if (draft?.id === event.pointerId) {
      if (!cancelled) {
        if (event.clientX || event.clientY) {
          const point = pointFrom(event, draft.options.pressure);
          const last = draft.stroke.points.at(-1);
          if (point[0] !== last[0] || point[1] !== last[1]) appendSample(event, true);
        }
        const {layerId, stroke} = draft;
        const layer = project.layers.find(value => value.id === layerId);
        draft = null;
        change(editLayer(project, layerId, {strokes: [...layer.strokes, stroke]}));
      } else cancelDraft();
    }
    if (!pointers.size || gesture?.id === event.pointerId) {
      gesture = null;
      renderControls();
    }
  }

  function runEdit(message, transform) {
    if (operation) return;
    const original = project;
    const status = byId('operation-status');
    status.textContent = message;
    status.hidden = false;
    root.dataset.processing = 'true';
    operation = (async () => {
      await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
      const next = await transform(original);
      if (project === original) change(next);
    })().catch(error => callbacks.notify(error?.message || 'Could not complete this edit.')).finally(() => {
      operation = null;
      status.hidden = true;
      delete root.dataset.processing;
      if (project) { renderControls(); renderLayers(); }
    });
    renderControls();
    renderLayers();
  }

  function insertLayer(layer) {
    const layers = project.layers.slice();
    layers.splice(layers.indexOf(activeLayer()) + 1, 0, layer);
    change({...project, layers, activeLayer: layer.id});
  }

  function addLayer() {
    if (project.layers.length >= MAX_LAYERS) return;
    insertLayer(makeLayer('Layer ' + (project.layers.length + 1)));
  }

  function duplicateLayer() {
    if (project.layers.length >= MAX_LAYERS) return;
    const layer = activeLayer();
    insertLayer({...layer, id: uid(), name: layer.name.slice(0, 75) + ' copy', locked: false});
  }

  function merge(mode) {
    const selected = layersToMerge(project, mode);
    if (!selected.length) return;
    runEdit('Merging layers…', async current => {
      const hasArtwork = selected.some(layer => layer.opacity > 0 && (layer.raster || layer.strokes.length));
      const raster = hasArtwork ? await rasterizeLayers(current, selected) : null;
      return mergeLayers(current, selected, raster);
    });
  }

  function deleteLayer() {
    const layer = activeLayer();
    if (project.layers.length <= 1) return;
    callbacks.confirm('Delete layer?', 'This removes ' + layer.name + ' and its artwork.', 'Delete layer', () => {
      const layers = project.layers.filter(value => value.id !== layer.id);
      const index = Math.min(project.layers.indexOf(layer), layers.length - 1);
      change({...project, layers, activeLayer: layers[index].id});
    });
  }

  viewport.addEventListener('contextmenu', event => event.preventDefault());
  viewport.addEventListener('pointerdown', pointerDown);
  viewport.addEventListener('pointermove', pointerMove);
  viewport.addEventListener('pointerup', pointerEnd);
  viewport.addEventListener('pointercancel', event => pointerEnd(event, true));
  viewport.addEventListener('lostpointercapture', event => pointerEnd(event, true));
  viewport.addEventListener('wheel', event => {
    if (!project) return;
    event.preventDefault();
    cancelDraft();
    const shift = clamp(event.deltaY * (event.deltaMode === 1 ? 16 : 1), -220, 220);
    zoomAbout(clamp(zoom * Math.exp(-shift * 0.003), 0.25, 12), event.clientX, event.clientY);
  }, {passive: false});
  new ResizeObserver(layout).observe(viewport);
  colorInput.addEventListener('input', () => setColor(colorInput.value, false));
  colorInput.addEventListener('change', savePreferences);
  brushSize.addEventListener('input', () => {
    setOptions({size: Number(brushSize.value)});
    byId('size-value').value = brushSize.value + ' px';
  });
  opacityInput.addEventListener('input', () => {
    setOptions({opacity: Number(opacityInput.value)});
    byId('opacity-value').value = opacityInput.value + '%';
  });
  brushSize.addEventListener('change', savePreferences);
  opacityInput.addEventListener('change', savePreferences);
  const layerOpacity = byId('layer-opacity');
  layerOpacity.addEventListener('input', () => {
    if (operation) return;
    previewOpacity = Number(layerOpacity.value) / 100;
    byId('layer-opacity-value').value = layerOpacity.value + '%';
    queueRender();
  });
  layerOpacity.addEventListener('change', () => {
    previewOpacity = undefined;
    if (operation) return;
    change(editLayer(project, project.activeLayer, {opacity: Number(layerOpacity.value) / 100}));
  });

  root.addEventListener('click', event => {
    const button = event.target.closest('[data-studio]');
    if (!button || !project || operation) return;
    const layer = project.layers.find(value => value.id === button.dataset.layer);
    switch (button.dataset.studio) {
      case 'back': callbacks.close(); break;
      case 'undo': step(undo, redo); break;
      case 'redo': step(redo, undo); break;
      case 'document': callbacks.settings(project, change); break;
      case 'export': callbacks.export(project); break;
      case 'brush-library': listBrushes(); break;
      case 'tool-settings': showToolSettings(); break;
      case 'tool': chooseTool(button.dataset.tool); break;
      case 'swatch': setColor(button.dataset.color); break;
      case 'zoom-out': zoomBy(0.8); break;
      case 'zoom-in': zoomBy(1.25); break;
      case 'fit': fit(); break;
      case 'layers': setLayers(panel.hidden); break;
      case 'add-layer': addLayer(); break;
      case 'duplicate-layer': duplicateLayer(); break;
      case 'merge-down': merge('down'); break;
      case 'merge-visible': merge('visible'); break;
      case 'select-layer': change({...project, activeLayer: layer.id}, false); break;
      case 'show-layer': change(editLayer(project, layer.id, {visible: !layer.visible})); break;
      case 'lock-layer': change(editLayer(project, layer.id, {locked: !layer.locked})); break;
      case 'layer-up': change(reorderLayer(project, project.activeLayer, 1)); break;
      case 'layer-down': change(reorderLayer(project, project.activeLayer, -1)); break;
      case 'rename-layer': {
        const selected = activeLayer();
        callbacks.rename('Rename layer', selected.name, name => change(editLayer(project, selected.id, {name})));
        break;
      }
      case 'delete-layer': deleteLayer(); break;
    }
  });

  function shortcut(event) {
    if (!project || operation || byId('app-dialog').open || event.target.matches('input, select, textarea, [contenteditable]')) return;
    const key = event.key.toLowerCase();
    if (key === ' ' && !event.target.closest('button')) {
      event.preventDefault();
      space = true;
      renderControls();
    } else if ((event.ctrlKey || event.metaKey) && (key === 'z' || key === 'y')) {
      event.preventDefault();
      if (key === 'y' || event.shiftKey) step(redo, undo);
      else step(undo, redo);
    } else if (!event.ctrlKey && !event.metaKey && !event.altKey) {
      if (key === 'b') chooseTool(preferences.lastBrush);
      if (key === 'e') chooseTool('eraser');
      if (key === 'g') chooseTool('bucket');
      if (key === 'h') chooseTool('hand');
      if (key === 'i') chooseTool('picker');
      if (key === '0') fit();
    }
  }

  document.addEventListener('keydown', shortcut);
  document.addEventListener('keyup', event => {
    if (event.code !== 'Space' || !project) return;
    space = false;
    renderControls();
  });
  window.addEventListener('blur', () => {
    if (!project) return;
    space = false;
    cancelGesture();
  });

  return {
    restoreTools(saved) {
      if (!saved || typeof saved !== 'object') return;
      const custom = Array.isArray(saved.custom) ? saved.custom.filter(item =>
        item && /^custom-[a-f0-9-]+$/.test(item.id) && brushProfile(item.base) && typeof item.name === 'string') : [];
      const ids = [...BRUSHES.map(value => value.id), ...custom.map(value => value.id), ...extraTools.map(value => value.id), bucketTool.id];
      preferences = {
        ...preferences,
        options: Object.fromEntries(ids.filter(id => saved.options?.[id]).map(id => [id, saved.options[id]])),
        custom,
        lastBrush: ids.includes(saved.lastBrush) ? saved.lastBrush : 'ink',
        color: /^#[a-f0-9]{6}$/i.test(saved.color) ? saved.color : preferences.color,
        fill: {
          tolerance: Number.isInteger(saved.fill?.tolerance) ? clamp(saved.fill.tolerance, 0, 100) : 12,
          sampleVisible: saved.fill?.sampleVisible !== false,
          contiguous: saved.fill?.contiguous !== false
        },
        symmetry: ['lr', 'tb', 'both'].includes(saved.symmetry) ? saved.symmetry : 'off',
        filled: saved.filled === true
      };
      brush = recipe(preferences.lastBrush) ? preferences.lastBrush : 'ink';
      priorBrush = brush;
      color = preferences.color;
    },
    show(value) {
      project = value;
      saveError = null;
      save = Promise.resolve();
      undo.length = redo.length = 0;
      previewOpacity = undefined;
      surface.reset();
      root.hidden = false;
      setLayers(false);
      fit();
      renderControls();
      render();
    },
    async flush() {
      if (!project) return true;
      await operation;
      await save;
      if (saveError) return false;
      await updateThumbnail().catch(() => {});
      return true;
    },
    hide() {
      clearTimeout(previewTimer);
      cancelGesture();
      cancelAnimationFrame(frame);
      root.hidden = true;
      surface.reset();
      project = null;
    },
    closeLayerPanel() {
      if (panel.hidden) return false;
      setLayers(false);
      return true;
    },
    isOpen: () => Boolean(project)
  };
}
