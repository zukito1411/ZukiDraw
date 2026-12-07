import {BRUSHES, SHAPES, MAX_LAYERS, MAX_DIMENSION, editLayer, makeLayer, reorderLayer, revise} from './model.js';
import {icon, escapeHtml} from './icons.js';
import {isShape, Surface} from './paint.js';

const extraTools = [
  ...SHAPES.map(id => ({id, name: id[0].toUpperCase() + id.slice(1), icon: id})),
  {id: 'picker', name: 'Eyedropper', icon: 'picker'},
  {id: 'hand', name: 'Pan canvas', icon: 'hand'}
];
const swatches = ['#272923', '#ffffff', '#643d34', '#e2723c', '#e7af48', '#38947d', '#579fe4', '#a773c6'];
const byId = id => document.getElementById(id);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function createStudio(callbacks) {
  const root = byId('studio');
  const viewport = byId('viewport');
  const paper = byId('paper');
  const surface = new Surface(byId('canvas'));
  const panel = byId('layers-panel');
  const undo = [];
  const redo = [];
  const pointers = new Map();
  const sizes = Object.fromEntries(BRUSHES.map(brush => [brush.id, brush.size]));
  const brushSize = byId('brush-size');
  const colorInput = byId('brush-color');
  const opacityInput = byId('brush-opacity');
  let project, draft, gesture, frame, previewTimer, panelKey, previewOpacity, saveError;
  let brush = 'ink';
  let priorBrush = 'ink';
  let color = swatches[0];
  let opacity = 1;
  let space = false;
  let zoom = 1;
  let panX = 0;
  let panY = 0;
  let fitScale = 1;
  let save = Promise.resolve();

  byId('tool-rail').innerHTML = [BRUSHES, extraTools].map(group => group.map(tool =>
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

  function renderControls() {
    byId('document-title').textContent = project.title;
    byId('document-info').textContent = project.width + ' × ' + project.height + (saveError ? ' · Unsaved' : '');
    const size = sizes[brush] || sizes.ink;
    brushSize.value = size;
    byId('size-value').value = size + ' px';
    colorInput.value = color;
    opacityInput.value = Math.round(opacity * 100);
    byId('opacity-value').value = opacityInput.value + '%';
    root.querySelectorAll('[data-tool]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.tool === brush)));
    root.querySelectorAll('[data-color]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.color === color)));
    root.querySelector('[data-studio="undo"]').disabled = undo.length === 0;
    root.querySelector('[data-studio="redo"]').disabled = redo.length === 0;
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
    if (brush !== 'hand' && brush !== 'picker') priorBrush = brush;
    cancelDraft();
    brush = tool;
    renderControls();
  }

  function setColor(value) {
    color = value.toLowerCase();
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

  function pointFrom(event) {
    const bounds = paper.getBoundingClientRect();
    const position = (value, origin, span, size) => {
      const coordinate = clamp((value - origin) * size / span, -MAX_DIMENSION, 2 * MAX_DIMENSION);
      return Math.round(coordinate * 100) / 100;
    };
    const pressure = event.pointerType === 'pen' && event.pressure > 0 ? clamp(event.pressure, 0.08, 1) : 1;
    return [
      position(event.clientX, bounds.left, bounds.width, project.width),
      position(event.clientY, bounds.top, bounds.height, project.height),
      Math.round(pressure * 1000) / 1000
    ];
  }

  function appendSample(event) {
    const point = pointFrom(event);
    const {stroke} = draft;
    const previous = stroke.points.at(-1);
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
    if (!project || root.hidden || (event.button !== 0 && event.button !== 1 && event.button !== 5)) return;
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

    const point = pointFrom(event);
    if (!inPaper(point)) {
      // Capture the first finger even on the pasteboard to allow a two-finger zoom.
      if (type === 'touch') capture();
      return;
    }
    if (brush === 'picker') {
      sampleColor(point);
      return;
    }
    const layer = activeLayer();
    if (layer.locked || !layer.visible || layer.opacity === 0) {
      callbacks.notify('Select a visible, unlocked layer to draw.');
      return;
    }
    capture();
    const tool = event.button === 5 ? 'eraser' : brush;
    draft = {
      id,
      layerId: layer.id,
      stroke: {brush: tool, size: sizes[tool] || sizes.ink, color, opacity,
        seed: crypto.getRandomValues(new Uint32Array(1))[0], points: [point]}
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
    if (gesture?.id === event.pointerId) {
      panX = gesture.panX + event.clientX - gesture.x;
      panY = gesture.panY + event.clientY - gesture.y;
      layout();
      return;
    }
    if (draft?.id !== event.pointerId) return;
    const samples = event.getCoalescedEvents?.();
    (samples?.length ? samples : [event]).forEach(appendSample);
    queueRender();
  }

  function pointerEnd(event, cancelled = false) {
    if (!pointers.delete(event.pointerId)) return;
    if (draft?.id === event.pointerId) {
      if (!cancelled) {
        if (event.clientX || event.clientY) {
          const point = pointFrom(event);
          const last = draft.stroke.points.at(-1);
          if (point[0] !== last[0] || point[1] !== last[1]) appendSample(event);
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

  function addLayer() {
    if (project.layers.length >= MAX_LAYERS) return;
    const layer = makeLayer('Layer ' + (project.layers.length + 1));
    const layers = project.layers.slice();
    layers.splice(layers.indexOf(activeLayer()) + 1, 0, layer);
    change({...project, layers, activeLayer: layer.id});
  }

  function deleteLayer() {
    const layer = activeLayer();
    if (project.layers.length <= 1) return;
    callbacks.confirm('Delete layer?', 'This removes ' + layer.name + ' and all of its strokes.', 'Delete layer', () => {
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
  colorInput.addEventListener('input', () => setColor(colorInput.value));
  brushSize.addEventListener('input', () => {
    sizes[brush] = Number(brushSize.value);
    byId('size-value').value = brushSize.value + ' px';
  });
  opacityInput.addEventListener('input', () => {
    opacity = Number(opacityInput.value) / 100;
    byId('opacity-value').value = opacityInput.value + '%';
  });
  const layerOpacity = byId('layer-opacity');
  layerOpacity.addEventListener('input', () => {
    previewOpacity = Number(layerOpacity.value) / 100;
    byId('layer-opacity-value').value = layerOpacity.value + '%';
    queueRender();
  });
  layerOpacity.addEventListener('change', () => {
    previewOpacity = undefined;
    change(editLayer(project, project.activeLayer, {opacity: Number(layerOpacity.value) / 100}));
  });

  root.addEventListener('click', event => {
    const button = event.target.closest('[data-studio]');
    if (!button || !project) return;
    const layer = project.layers.find(value => value.id === button.dataset.layer);
    switch (button.dataset.studio) {
      case 'back': callbacks.close(); break;
      case 'undo': step(undo, redo); break;
      case 'redo': step(redo, undo); break;
      case 'document': callbacks.settings(project, change); break;
      case 'export': callbacks.export(project); break;
      case 'tool': chooseTool(button.dataset.tool); break;
      case 'swatch': setColor(button.dataset.color); break;
      case 'zoom-out': zoomBy(0.8); break;
      case 'zoom-in': zoomBy(1.25); break;
      case 'fit': fit(); break;
      case 'layers': setLayers(panel.hidden); break;
      case 'add-layer': addLayer(); break;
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
    if (!project || byId('app-dialog').open || event.target.matches('input, select, textarea, [contenteditable]')) return;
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
      if (key === 'b') chooseTool('ink');
      if (key === 'e') chooseTool('eraser');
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
