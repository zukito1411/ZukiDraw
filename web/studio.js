import {BRUSHES, brushOptions, brushProfile} from './brushes.js';
import {
  SHAPES, MAX_LAYERS, MAX_DIMENSION, editLayer, makeLayer, reorderLayer, revise, uid, layersToMerge, mergeLayers
} from './model.js';
import {icon, escapeHtml} from './icons.js';
import {bucketMark, isShape, rasterizeLayers, Surface} from './paint.js';
import {colorHex, colorList, parseColor} from './colors.js';
import {anchoredPan, angleDelta, documentPoint} from './viewport.js';
import {createImageExporter} from './export.js';
import {readLocalImage} from './rasters.js';
import {createReferencePanel} from './reference.js';
import {createSelectionTools} from './selection.js';
import {taperOptions} from './taper.js';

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
const viewActions = ['back', 'zoom-out', 'zoom-in', 'rotate-left', 'rotate-right', 'fit', 'grid', 'hide-reference'];
const selectionToolNames = new Map([
  ['selection', 'Select'], ['rectangle-select', 'Rectangular selection'], ['lasso-select', 'Lasso']
]);

export function createStudio(callbacks) {
  const root = byId('studio');
  const viewport = byId('viewport');
  const stage = byId('canvas-stage');
  const paper = byId('paper');
  const canvasOnlyButton = byId('canvas-only-button');
  const grid = byId('canvas-grid');
  const gridButton = root.querySelector('[data-studio="grid"]');
  const surface = new Surface(byId('canvas'), error => {
    if (error) callbacks.notify('An image layer could not be displayed.');
    else queueRender();
  });
  const exporter = createImageExporter(surface);
  const panel = byId('layers-panel');
  const referencePanel = createReferencePanel();
  const referenceInput = byId('reference-file');
  const undo = [];
  const redo = [];
  const pointers = new Map();
  const brushSize = byId('brush-size');
  const brushSizePreview = byId('brush-size-preview');
  const toolFeedback = byId('tool-feedback');
  const colorButton = byId('brush-color');
  const opacityInput = byId('brush-opacity');
  let project, draft, gesture, frame, previewTimer, panelKey, previewOpacity, saveError;
  let operation, referenceRequest;
  let sizePointer, sizePreviewTimer, toolFeedbackTimer;
  let brush = 'ink';
  let priorBrush = 'ink';
  let color = swatches[0];
  let colorAlpha = 255;
  let preferences = {
    options: {}, custom: [], lastBrush: 'ink', color, colorAlpha, palette: [], recent: [],
    fill: {tolerance: 12, sampleVisible: true, contiguous: true},
    symmetry: 'off', filled: false, showGrid: false
  };
  let space = false;
  let zoom = 1;
  let rotation = 0;
  let panX = 0;
  let panY = 0;
  let fitScale = 1;
  let canvasCenter = {x: 0, y: 0};
  let save = Promise.resolve();

  const selection = createSelectionTools({
    root, surface, artwork: () => project, activeLayer, runEdit, change,
    notify: callbacks.notify, repaint: queueRender, refresh: renderControls
  });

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

  function toolName(current) {
    return current?.name || extraTools.find(tool => tool.id === brush)?.name || bucketTool.name;
  }

  function showToolName(name) {
    clearTimeout(toolFeedbackTimer);
    toolFeedback.textContent = name;
    if (name) toolFeedbackTimer = setTimeout(() => { toolFeedback.textContent = ''; }, 1200);
  }

  function updateSizePreview(scale) {
    brushSizePreview.style.setProperty('--brush-diameter', brushSize.valueAsNumber * scale + 'px');
  }

  function hideSizePreview() {
    clearTimeout(sizePreviewTimer);
    sizePointer = undefined;
    brushSizePreview.hidden = true;
  }

  function showSizePreview() {
    if (!project || brushSize.disabled) return;
    clearTimeout(sizePreviewTimer);
    updateSizePreview(fitScale * zoom);
    brushSizePreview.hidden = false;
    if (sizePointer === undefined) sizePreviewTimer = setTimeout(hideSizePreview, 1000);
  }

  function endSizeDrag(event) {
    if (event.pointerId !== sizePointer) return;
    sizePointer = undefined;
    showSizePreview();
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
      if (next.options.size !== values.options.size) showSizePreview();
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

  function showColors() {
    callbacks.colors({
      current: {hex: color, alpha: colorAlpha}, palette: preferences.palette, recent: preferences.recent
    }, next => setColor(next.hex, next.alpha), palette => {
      preferences.palette = palette;
      savePreferences();
    });
  }

  function renderControls() {
    byId('document-title').textContent = project.title;
    byId('document-info').textContent = project.width + ' × ' + project.height + (saveError ? ' · Unsaved' : '');
    const {size, opacity} = toolOptions();
    const current = recipe();
    const hasSize = !selection.enabled && Boolean(current || isShape(brush));
    const hasOpacity = hasSize || (!selection.enabled && brush === 'bucket');
    const busy = Boolean(operation);
    const editing = Boolean(selection.editing);
    brushSize.value = size;
    brushSize.disabled = !hasSize;
    byId('size-value').value = hasSize ? size + ' px' : '—';
    colorButton.style.setProperty('--chip-color', colorHex({hex: color, alpha: colorAlpha}));
    opacityInput.value = opacity;
    opacityInput.disabled = !hasOpacity;
    byId('opacity-value').value = hasOpacity ? opacityInput.value + '%' : '—';
    root.querySelectorAll('[data-tool]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.tool === brush && !selection.enabled));
    });
    root.querySelectorAll('[data-color]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.color === color && colorAlpha === 255));
    });
    root.querySelector('[data-studio="undo"]').disabled = undo.length === 0 || busy || editing;
    root.querySelector('[data-studio="redo"]').disabled = redo.length === 0 || busy || editing;
    for (const action of ['document', 'layers', 'export', 'reference']) {
      root.querySelector('[data-studio="' + action + '"]').disabled = busy || editing;
    }
    byId('reference-button-label').textContent = project.reference ? 'Reference' : 'Add reference';
    root.querySelector('.studio-footer').inert = editing;
    byId('tool-rail').inert = editing;
    panel.inert = editing;
    const label = toolName(current);
    byId('brush-library-name').textContent = label;
    byId('brush-library-name').title = label;
    grid.hidden = !preferences.showGrid;
    gridButton.setAttribute('aria-pressed', String(preferences.showGrid));
    paper.dataset.mirrorX = String(hasSize && (preferences.symmetry === 'lr' || preferences.symmetry === 'both'));
    paper.dataset.mirrorY = String(hasSize && (preferences.symmetry === 'tb' || preferences.symmetry === 'both'));
    viewport.dataset.bucket = String(brush === 'bucket' && !selection.enabled);
    viewport.dataset.hand = String(space || (brush === 'hand' && !selection.enabled));
    viewport.dataset.panning = String(gesture?.kind === 'pan');
    selection.syncControls(busy);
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

  function setCanvasOnly(enabled) {
    if (root.hasAttribute('data-canvas-only') === enabled) return;
    const view = zoom !== 1 || rotation || panX || panY
      ? {x: canvasCenter.x + panX, y: canvasCenter.y + panY, scale: fitScale * zoom}
      : null;
    const focused = document.activeElement;
    const label = enabled ? 'Show tools' : 'Hide tools';
    root.toggleAttribute('data-canvas-only', enabled);
    canvasOnlyButton.setAttribute('aria-label', label);
    canvasOnlyButton.title = label + ' (F)';
    canvasOnlyButton.querySelector('span').textContent = label;
    canvasOnlyButton.querySelector('i').innerHTML = icon(enabled ? 'collapse' : 'expand');
    if (root.contains(focused) && !focused.getClientRects().length) {
      canvasOnlyButton.focus({preventScroll: true});
    }
    hideSizePreview();
    layout(view);
  }

  function restoreToolbars() {
    if (!root.hasAttribute('data-canvas-only')) return false;
    setCanvasOnly(false);
    return true;
  }

  function layout(view) {
    if (!project || root.hidden) return;
    const {left, top, width, height} = stage.getBoundingClientRect();
    if (!width || !height) return;
    const canvasOnly = root.hasAttribute('data-canvas-only');
    const viewportRect = viewport.getBoundingClientRect();
    canvasCenter = {
      x: left - viewportRect.left + width / 2,
      y: top - viewportRect.top + height / 2
    };
    const roomWidth = Math.max(1, width - (canvasOnly ? 16 : 28));
    const roomHeight = Math.max(1, height - (canvasOnly ? 16 : 24));
    fitScale = Math.min(roomWidth / project.width, roomHeight / project.height, 3);
    if (view) {
      zoom = clamp(view.scale / fitScale, 0.25, 12);
      panX = view.x - canvasCenter.x;
      panY = view.y - canvasCenter.y;
    }
    const scale = fitScale * zoom;
    viewport.style.setProperty('--canvas-center-x', canvasCenter.x + 'px');
    viewport.style.setProperty('--canvas-center-y', canvasCenter.y + 'px');
    paper.style.width = project.width * scale + 'px';
    paper.style.height = project.height * scale + 'px';
    paper.style.transform = 'translate(' + panX + 'px,' + panY + 'px) translate(-50%, -50%) rotate(' + rotation + 'rad)';
    // Use whole canvas pixels and skip every other line if the grid gets too dense.
    const gridCell = 2 ** Math.ceil(Math.log2(Math.max(project.width / 24, project.height / 24, 8 / scale)));
    paper.style.setProperty('--grid-spacing', gridCell * scale + 'px');
    const degrees = Math.round(rotation * 180 / Math.PI);
    byId('zoom-fit').textContent = Math.max(1, Math.round(scale * 100)) + '%' + (degrees ? ' · ' + degrees + '°' : '');
    if (!brushSizePreview.hidden) updateSizePreview(scale);
    selection.drawOverlay(scale);
  }

  function render() {
    cancelAnimationFrame(frame);
    if (!project || root.hidden) return;
    const shown = previewOpacity === undefined ? project : editLayer(project, project.activeLayer, {opacity: previewOpacity});
    surface.render(shown, draft, selection.editing);
    selection.drawOverlay(fitScale * zoom);
  }

  function queueRender() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(render);
  }

  async function updateThumbnail() {
    clearTimeout(previewTimer);
    if (!project || draft || selection.editing) return;
    const current = project;
    await save;
    if (project !== current || draft || saveError || selection.editing) return;
    await surface.ready(current);
    if (project !== current || draft || selection.editing) return;
    render();
    const blob = await surface.thumbnail();
    await callbacks.thumbnail(current, blob);
  }

  function setProject(next) {
    exporter.reset();
    if (gesture?.kind === 'selection') cancelGesture();
    selection.clearRegion();
    project = revise(next);
    referencePanel.sync(project.reference);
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
    cancelGesture();
    selection.leave();
    brush = tool;
    const current = recipe();
    if (current && !current.erase) {
      preferences.lastBrush = tool;
      savePreferences();
    }
    renderControls();
    showToolName(toolName(current));
  }

  function selectAction(action) {
    if (!selection.action(action)) return false;
    const name = selectionToolNames.get(action);
    if (name) showToolName(selection.enabled ? name : toolName(recipe()));
    return true;
  }

  function setColor(value, alpha = 255) {
    const next = parseColor(value, alpha);
    if (!next) return;
    color = next.hex;
    colorAlpha = next.alpha;
    preferences.color = color;
    preferences.colorAlpha = colorAlpha;
    preferences.recent = colorList([next, ...preferences.recent], 12);
    savePreferences();
    renderControls();
  }

  function cancelGesture() {
    if (gesture?.kind === 'selection') selection.finish(gesture.drag, true);
    gesture = null;
    pointers.clear();
    hideSizePreview();
    cancelDraft();
    renderControls();
  }

  function fit() {
    zoom = 1;
    rotation = 0;
    panX = panY = 0;
    layout();
  }

  function centeredPoint(x, y) {
    const rect = viewport.getBoundingClientRect();
    return {x: x - rect.left - canvasCenter.x, y: y - rect.top - canvasCenter.y};
  }

  function zoomAbout(next, anchor) {
    const moved = anchoredPan({x: panX, y: panY}, anchor, anchor, next / zoom, 0);
    panX = moved.x;
    panY = moved.y;
    zoom = next;
    layout();
  }

  function zoomBy(multiplier) {
    zoomAbout(clamp(zoom * multiplier, 0.25, 12), {x: 0, y: 0});
  }

  function rotateBy(amount) {
    rotation = angleDelta(rotation + amount, 0);
    layout();
  }

  function pointFrom(event, pressureEnabled = toolOptions().pressure) {
    const pos = centeredPoint(event.clientX, event.clientY);
    const point = documentPoint(pos, {x: panX, y: panY}, rotation, fitScale * zoom, project.width, project.height);
    const rounded = point.map(value => Math.round(clamp(value, -MAX_DIMENSION, 2 * MAX_DIMENSION) * 100) / 100);
    const pressure = pressureEnabled && event.pointerType === 'pen' && event.pressure > 0 ? clamp(event.pressure, 0.08, 1) : 1;
    return [
      ...rounded,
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
    setColor('#' + [...pixels.slice(0, 3)].map(channel => channel.toString(16).padStart(2, '0')).join(''), pixels[3]);
    chooseTool(priorBrush);
  }

  function pinchFrame() {
    const points = [...pointers.entries()].filter(([, point]) => point.type === 'touch').slice(0, 2);
    if (points.length < 2) return null;
    const [[first, a], [second, b]] = points;
    return {
      pair: first + ':' + second,
      center: centeredPoint((a.x + b.x) / 2, (a.y + b.y) / 2),
      distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
      angle: Math.atan2(b.y - a.y, b.x - a.x)
    };
  }

  function startPinch(pinch) {
    if (gesture?.kind === 'selection') selection.finish(gesture.drag, true);
    cancelDraft();
    gesture = {...pinch, kind: 'pinch', zoom, rotation, pan: {x: panX, y: panY}};
  }

  function pointerDown(event) {
    if (!project || operation || root.hidden || (event.button !== 0 && event.button !== 1 && event.button !== 5)) return;
    hideSizePreview();
    const {pointerId: id, clientX: x, clientY: y, pointerType: type} = event;
    if (type === 'touch' && [...pointers.values()].some(point => point.type === 'pen')) return;
    event.preventDefault();
    const capture = () => {
      pointers.set(id, {x, y, type});
      viewport.setPointerCapture(id);
    };

    if (type === 'touch' && [...pointers.values()].some(point => point.type === 'touch')) {
      capture();
      const pinch = pinchFrame();
      if (gesture?.kind === 'pinch' && gesture.pair === pinch.pair) return;
      startPinch(pinch);
      renderControls();
      return;
    }
    if (pointers.size) return;
    if (space || (brush === 'hand' && !selection.enabled) || event.button === 1) {
      capture();
      gesture = {kind: 'pan', id, x, y, panX, panY};
      renderControls();
      return;
    }
    if (selection.enabled) {
      const point = pointFrom(event, false);
      const drag = (selection.editing || inPaper(point)) && selection.start(point, fitScale * zoom);
      if (drag || type === 'touch') capture();
      if (drag) gesture = {kind: 'selection', id, drag};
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
      if (type === 'touch') {
        capture();
        gesture = {kind: 'pick', id, x, y, point};
      } else sampleColor(point);
      return;
    }
    const layer = activeLayer();
    if (layer.locked || !layer.visible || layer.opacity === 0) {
      if (type === 'touch') capture();
      callbacks.notify('Select a visible, unlocked layer to draw.');
      return;
    }
    capture();
    const sourceBrush = recipe(tool);
    if (!colorAlpha && !sourceBrush?.erase) {
      callbacks.notify('Raise color alpha to paint.');
      return;
    }
    if (tool === 'bucket') {
      gesture = {kind: 'bucket', id, x, y, point};
      return;
    }
    const symmetry = preferences.symmetry;
    const stroke = {
      brush: sourceBrush?.base || tool, size: options.size, color,
      opacity: options.opacity / 100 * (sourceBrush?.erase ? 1 : colorAlpha / 255), spacing: options.spacing / 100,
      seed: crypto.getRandomValues(new Uint32Array(1))[0], points: [point]
    };
    const taper = sourceBrush && taperOptions(options);
    if (taper) stroke.taper = taper;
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
      if (pinch.pair !== gesture.pair) {
        startPinch(pinch);
        return;
      }
      const next = clamp(gesture.zoom * pinch.distance / gesture.distance, 0.25, 12);
      const turn = angleDelta(pinch.angle, gesture.angle);
      const moved = anchoredPan(gesture.pan, gesture.center, pinch.center, next / gesture.zoom, turn);
      panX = moved.x;
      panY = moved.y;
      zoom = next;
      rotation = angleDelta(gesture.rotation + turn, 0);
      layout();
      return;
    }
    if ((gesture?.kind === 'bucket' || gesture?.kind === 'pick') && gesture.id === event.pointerId) {
      if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 12) gesture = null;
      return;
    }
    if (gesture?.kind === 'pan' && gesture.id === event.pointerId) {
      panX = gesture.panX + event.clientX - gesture.x;
      panY = gesture.panY + event.clientY - gesture.y;
      layout();
      return;
    }
    if (gesture?.kind === 'selection' && gesture.id === event.pointerId) {
      selection.move(gesture.drag, pointFrom(event, false));
      return;
    }
    if (draft?.id !== event.pointerId) return;
    const samples = event.getCoalescedEvents?.();
    (samples?.length ? samples : [event]).forEach(sample => appendSample(sample));
    queueRender();
  }

  function pointerEnd(event, cancelled = false) {
    if (!pointers.delete(event.pointerId)) return;
    if (gesture?.kind === 'pick' && gesture.id === event.pointerId && !cancelled) sampleColor(gesture.point);
    if (gesture?.kind === 'bucket' && gesture.id === event.pointerId && !cancelled) {
      const point = gesture.point;
      const layer = activeLayer();
      const fill = {...preferences.fill};
      const fillColor = color;
      const fillAlpha = colorAlpha / 255;
      const {opacity} = toolOptions('bucket');
      runEdit('Filling area…', async current => {
        const mark = await bucketMark(current, layer, point, fill, fillColor, opacity / 100 * fillAlpha);
        return editLayer(current, layer.id, {strokes: [...layer.strokes, mark]});
      });
    }
    if (gesture?.kind === 'pinch') {
      const pinch = pinchFrame();
      if (pinch && pinch.pair !== gesture.pair) startPinch(pinch);
    }
    if (gesture?.kind === 'selection' && gesture.id === event.pointerId) {
      if (!cancelled) selection.move(gesture.drag, pointFrom(event, false));
      selection.finish(gesture.drag, cancelled);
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
    cancelGesture();
    showToolName('');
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

  function withLayer(current, layer) {
    const layers = current.layers.slice();
    const index = layers.findIndex(item => item.id === current.activeLayer);
    layers.splice(index + 1, 0, layer);
    return {...current, layers, activeLayer: layer.id};
  }

  function addLayer() {
    if (project.layers.length >= MAX_LAYERS) return;
    change(withLayer(project, makeLayer('Layer ' + (project.layers.length + 1))));
  }

  function duplicateLayer() {
    if (project.layers.length >= MAX_LAYERS) return;
    const layer = activeLayer();
    change(withLayer(project, {...layer, id: uid(), name: layer.name.slice(0, 75) + ' copy', locked: false}));
  }

  function showReferences() {
    callbacks.references({
      reference: project.reference, visible: referencePanel.visible, canAddLayer: project.layers.length < MAX_LAYERS
    }, action => {
      if (action === 'toggle') referencePanel.toggle();
      else if (action === 'remove') change({...project, reference: null});
      else {
        referenceRequest = {action, projectId: project.id};
        referenceInput.click();
      }
    });
  }

  referenceInput.addEventListener('change', () => {
    const request = referenceRequest;
    referenceRequest = null;
    const file = referenceInput.files[0];
    referenceInput.value = '';
    if (!file || !project || request?.projectId !== project.id || selection.editing) return;
    const pin = request.action === 'pin';
    if (!pin && project.layers.length >= MAX_LAYERS) return;
    runEdit('Opening image…', async current => {
      const asset = await readLocalImage(file, pin ? 1200 : current.width, pin ? 1200 : current.height);
      if (pin) return {...current, reference: asset};
      const {raster} = asset;
      const layer = makeLayer(asset.name);
      layer.strokes.push({
        kind: 'image', raster, x: current.width / 2, y: current.height / 2,
        width: raster.width, height: raster.height, angle: 0, flipX: false, flipY: false
      });
      return withLayer(current, layer);
    });
  });

  function merge(mode) {
    const selected = layersToMerge(project, mode);
    if (!selected.length) return;
    runEdit('Merging layers…', async current => {
      const hasArtwork = selected.some(layer => layer.opacity > 0 && (layer.raster || layer.strokes.length));
      const raster = hasArtwork ? await rasterizeLayers(current, selected, surface) : null;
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
    zoomAbout(clamp(zoom * Math.exp(-shift * 0.003), 0.25, 12), centeredPoint(event.clientX, event.clientY));
  }, {passive: false});
  const resize = new ResizeObserver(() => layout());
  resize.observe(viewport);
  resize.observe(stage);
  brushSize.addEventListener('pointerdown', event => {
    if (sizePointer !== undefined || event.button !== 0 || brushSize.disabled) return;
    sizePointer = event.pointerId;
    showSizePreview();
  });
  brushSize.addEventListener('lostpointercapture', endSizeDrag);
  window.addEventListener('pointerup', endSizeDrag);
  window.addEventListener('pointercancel', event => {
    if (event.pointerId === sizePointer) hideSizePreview();
  });
  brushSize.addEventListener('input', () => {
    setOptions({size: brushSize.valueAsNumber});
    byId('size-value').value = brushSize.value + ' px';
    showSizePreview();
  });
  opacityInput.addEventListener('input', () => {
    setOptions({opacity: Number(opacityInput.value)});
    byId('opacity-value').value = opacityInput.value + '%';
  });
  brushSize.addEventListener('change', savePreferences);
  opacityInput.addEventListener('change', savePreferences);
  const layerOpacity = byId('layer-opacity');
  layerOpacity.addEventListener('input', () => {
    if (operation || selection.editing) return;
    previewOpacity = Number(layerOpacity.value) / 100;
    byId('layer-opacity-value').value = layerOpacity.value + '%';
    queueRender();
  });
  layerOpacity.addEventListener('change', () => {
    previewOpacity = undefined;
    if (operation || selection.editing) return;
    change(editLayer(project, project.activeLayer, {opacity: Number(layerOpacity.value) / 100}));
  });

  root.addEventListener('click', event => {
    const button = event.target.closest('[data-studio]');
    if (!button || !project || operation) return;
    const action = button.dataset.studio;
    if (action === 'canvas-only') {
      if (!pointers.size) setCanvasOnly(!root.hasAttribute('data-canvas-only'));
      return;
    }
    if (action === 'selection' || gesture?.kind === 'selection') cancelGesture();
    if (selectAction(action)) return;
    if (selection.editing && !viewActions.includes(action)) return;
    const layer = project.layers.find(value => value.id === button.dataset.layer);
    switch (action) {
      case 'back': if (!selection.cancel()) callbacks.close(); break;
      case 'undo': step(undo, redo); break;
      case 'redo': step(redo, undo); break;
      case 'document': callbacks.settings(project, change); break;
      case 'export': callbacks.export(project, exporter.encode); break;
      case 'reference': showReferences(); break;
      case 'hide-reference': referencePanel.hide(); break;
      case 'brush-library': listBrushes(); break;
      case 'tool-settings': showToolSettings(); break;
      case 'tool': chooseTool(button.dataset.tool); break;
      case 'color': showColors(); break;
      case 'swatch': setColor(button.dataset.color); break;
      case 'zoom-out': zoomBy(0.8); break;
      case 'zoom-in': zoomBy(1.25); break;
      case 'rotate-left': rotateBy(-Math.PI / 12); break;
      case 'rotate-right': rotateBy(Math.PI / 12); break;
      case 'fit': fit(); break;
      case 'grid':
        preferences.showGrid = !preferences.showGrid;
        renderControls();
        savePreferences();
        break;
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
    if (!project || operation || byId('app-dialog').open) return;
    const key = event.key.toLowerCase();
    if (key === 'escape' && selection.enabled) {
      cancelGesture();
      selection.cancel();
      return;
    }
    if (key === 'escape' && !pointers.size && restoreToolbars()) {
      event.preventDefault();
      return;
    }
    if (event.target.matches('input, select, textarea, [contenteditable]')) return;
    const command = event.ctrlKey || event.metaKey;
    if ((command ? ['c', 'x', 'v'] : ['delete', 'backspace', 'enter']).includes(key) &&
        !(key === 'enter' && event.target.closest('button')) && selection.shortcut(key)) {
      event.preventDefault();
      return;
    }
    if (key === ' ' && !event.target.closest('button')) {
      event.preventDefault();
      space = true;
      renderControls();
    } else if (command && (key === 'z' || key === 'y')) {
      event.preventDefault();
      if (selection.editing) { cancelGesture(); selection.cancel(); }
      else if (key === 'y' || event.shiftKey) step(redo, undo);
      else step(undo, redo);
    } else if (!command && !event.altKey) {
      if (key === 'f' && !event.repeat && !pointers.size) {
        setCanvasOnly(!root.hasAttribute('data-canvas-only'));
      }
      if (key === '[') rotateBy(-Math.PI / 12);
      if (key === ']') rotateBy(Math.PI / 12);
      if (key === '0') fit();
      if (selection.editing) return;
      if (key === 'b') chooseTool(preferences.lastBrush);
      if (key === 'e') chooseTool('eraser');
      if (key === 'g') chooseTool('bucket');
      if (key === 'h') chooseTool('hand');
      if (key === 'i') chooseTool('picker');
      if (key === 'c') showColors();
      if (key === 's') { cancelGesture(); selectAction('selection'); }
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
    showToolName('');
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
        colorAlpha: Number.isInteger(saved.colorAlpha) ? clamp(saved.colorAlpha, 0, 255) : 255,
        palette: colorList(saved.palette), recent: colorList(saved.recent, 12),
        fill: {
          tolerance: Number.isInteger(saved.fill?.tolerance) ? clamp(saved.fill.tolerance, 0, 100) : 12,
          sampleVisible: saved.fill?.sampleVisible !== false,
          contiguous: saved.fill?.contiguous !== false
        },
        symmetry: ['lr', 'tb', 'both'].includes(saved.symmetry) ? saved.symmetry : 'off',
        filled: saved.filled === true,
        showGrid: saved.showGrid === true
      };
      brush = recipe(preferences.lastBrush) ? preferences.lastBrush : 'ink';
      priorBrush = brush;
      color = preferences.color;
      colorAlpha = preferences.colorAlpha;
    },
    show(value) {
      selection.leave();
      project = value;
      referencePanel.sync(project.reference);
      saveError = null;
      save = Promise.resolve();
      undo.length = redo.length = 0;
      previewOpacity = undefined;
      surface.reset();
      root.hidden = false;
      restoreToolbars();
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
      exporter.reset();
      clearTimeout(previewTimer);
      cancelGesture();
      showToolName('');
      selection.leave();
      referencePanel.sync(null);
      referenceRequest = null;
      cancelAnimationFrame(frame);
      root.hidden = true;
      surface.reset();
      project = null;
    },
    cancelSelection() {
      if (operation) return true;
      if (!selection.enabled) return false;
      cancelGesture();
      return selection.cancel();
    },
    closeLayerPanel() {
      if (panel.hidden) return false;
      setLayers(false);
      return true;
    },
    restoreToolbars,
    isOpen: () => Boolean(project)
  };
}
