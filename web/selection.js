import {
  handleScale, insideTransform, MAX_SELECTION_POINTS, MAX_TRANSFORM_SCALE, rectanglePath, selectionBounds, transformCorners
} from './edit-geometry.js';
import {MAX_DIMENSION, editLayer} from './model.js';
import {captureLayerSelection} from './paint.js';
import {decodeRaster} from './rasters.js';

const byId = id => document.getElementById(id);
const radians = degrees => degrees * Math.PI / 180;
const degrees = angle => Math.round(angle * 180 / Math.PI);

function boundedPoint(point, project) {
  return [Math.max(0, Math.min(project.width, point[0])), Math.max(0, Math.min(project.height, point[1]))];
}

function placeRaster(raster, x, y) {
  return {kind: 'image', raster, x, y, width: raster.width, height: raster.height, angle: 0, flipX: false, flipY: false};
}

export function createSelectionTools({root, surface, artwork, activeLayer, runEdit, change, notify, repaint, refresh}) {
  const selectBar = byId('selection-controls');
  const transformBar = byId('transform-controls');
  const overlay = byId('selection-overlay');
  const shadow = byId('selection-shadow');
  const outline = byId('selection-outline');
  const handles = [...overlay.querySelectorAll('circle')];
  const scaleField = byId('transform-scale');
  const rotationField = byId('transform-angle');
  let enabled = false;
  let rectangle = true;
  let region;
  let path;
  let outlineDraft;
  let clipboard;
  let session;

  function clearRegion() {
    session?.bitmap.close();
    session = null;
    outlineDraft = null;
    region = null;
    path = null;
  }

  function leave() {
    enabled = false;
    clearRegion();
  }

  function syncControls(busy) {
    const layer = activeLayer();
    const visible = layer?.visible && layer.opacity > 0;
    const writable = visible && !layer.locked;
    selectBar.hidden = !enabled || Boolean(session);
    transformBar.hidden = !session;
    root.dataset.selecting = String(enabled);
    root.dataset.transforming = String(Boolean(session));
    root.querySelector('[data-studio="selection"]').setAttribute('aria-pressed', String(enabled));
    const transform = root.querySelector('[data-studio="transform"]');
    transform.hidden = !enabled || Boolean(session);
    transform.disabled = !region || !writable || busy;
    const copy = root.querySelector('[data-studio="copy-selection"]');
    copy.disabled = !region || !visible || busy;
    for (const action of ['cut-selection', 'delete-selection']) {
      root.querySelector('[data-studio="' + action + '"]').disabled = !region || !writable || busy;
    }
    root.querySelector('[data-studio="paste-selection"]').disabled = !clipboard || !writable || busy;
    root.querySelector('[data-studio="deselect"]').disabled = !region || busy;
    root.querySelector('[data-studio="rectangle-select"]').setAttribute('aria-pressed', String(rectangle));
    root.querySelector('[data-studio="lasso-select"]').setAttribute('aria-pressed', String(!rectangle));
    for (const control of transformBar.querySelectorAll('button, input')) control.disabled = Boolean(busy);
    syncValues();
  }

  function syncValues() {
    if (!session) return;
    scaleField.value = Math.round(session.mark.width / session.initial.width * 100);
    rotationField.value = degrees(session.mark.angle);
    byId('transform-scale-value').value = scaleField.value + '%';
    byId('transform-angle-value').value = rotationField.value + '°';
    root.querySelector('[data-studio="flip-x"]').setAttribute('aria-pressed', String(session.mark.flipX));
    root.querySelector('[data-studio="flip-y"]').setAttribute('aria-pressed', String(session.mark.flipY));
  }

  function drawOverlay(scale) {
    const project = artwork();
    const points = session ? transformCorners(session.mark) :
      outlineDraft ? (rectangle ? rectanglePath(outlineDraft.first, outlineDraft.last) : outlineDraft.path) : path;
    const hidden = !points || points.length < 2;
    overlay.toggleAttribute('hidden', hidden);
    if (hidden) return;
    overlay.setAttribute('viewBox', '0 0 ' + project.width + ' ' + project.height);
    const shape = 'M' + points.map(point => point.join(',')).join('L') + 'Z';
    shadow.setAttribute('d', shape);
    outline.setAttribute('d', shape);
    handles.forEach((handle, index) => {
      handle.toggleAttribute('hidden', !session);
      if (!session) return;
      handle.setAttribute('cx', points[index][0]);
      handle.setAttribute('cy', points[index][1]);
      handle.setAttribute('r', Math.max(0.01, 5 / scale));
    });
  }

  function start(point, scale) {
    if (session) {
      const corners = transformCorners(session.mark);
      const inside = insideTransform(point, session.mark);
      const radius = inside ? Math.min(17 / scale, Math.min(session.mark.width, session.mark.height) / 3) : 17 / scale;
      let corner = -1;
      let nearest = radius;
      corners.forEach(([x, y], index) => {
        const distance = Math.hypot(x - point[0], y - point[1]);
        if (distance > nearest) return;
        nearest = distance;
        corner = index;
      });
      if (corner >= 0) {
        return {
          type: 'scale', corner: corners[corner], anchor: corners[(corner + 2) % 4], center: [session.mark.x, session.mark.y],
          initial: {...session.mark}, factor: session.mark.width / session.initial.width, point
        };
      }
      if (!inside) return null;
      return {type: 'move', point, initial: {...session.mark}};
    }
    const anchor = boundedPoint(point, artwork());
    outlineDraft = {type: 'outline', first: anchor, last: anchor, path: [anchor]};
    repaint();
    return outlineDraft;
  }

  function move(drag, point) {
    if (drag.type === 'outline') {
      const next = boundedPoint(point, artwork());
      if (drag.last[0] === next[0] && drag.last[1] === next[1]) return;
      drag.last = next;
      if (!rectangle) {
        if (drag.path.length === MAX_SELECTION_POINTS) drag.path = drag.path.filter((_, index) => index % 2 === 0);
        drag.path.push(next);
      }
    } else if (drag.type === 'move') {
      session.mark.x = boundedCoordinate(drag.initial.x + point[0] - drag.point[0]);
      session.mark.y = boundedCoordinate(drag.initial.y + point[1] - drag.point[1]);
    } else {
      const destination = [drag.corner[0] + point[0] - drag.point[0], drag.corner[1] + point[1] - drag.point[1]];
      const scale = handleScale(drag.anchor, drag.corner, destination, drag.factor);
      const ratio = scale / drag.factor;
      session.mark.x = boundedCoordinate(drag.anchor[0] + (drag.center[0] - drag.anchor[0]) * ratio);
      session.mark.y = boundedCoordinate(drag.anchor[1] + (drag.center[1] - drag.anchor[1]) * ratio);
      resize(scale);
      syncValues();
    }
    repaint();
  }

  function boundedCoordinate(value) {
    const max = MAX_DIMENSION * MAX_TRANSFORM_SCALE;
    return Math.max(-max, Math.min(max, value));
  }

  function finish(drag, cancelled) {
    if (drag.type === 'outline') {
      if (!cancelled) {
        const points = rectangle ? rectanglePath(drag.first, drag.last) : drag.path;
        region = selectionBounds(points, artwork().width, artwork().height);
        path = region ? points : null;
      }
      outlineDraft = null;
    } else if (cancelled && session) session.mark = drag.initial;
    refresh();
    repaint();
  }

  function writeMarks(project, id, marks) {
    const layer = project.layers.find(item => item.id === id);
    return editLayer(project, id, {strokes: [...layer.strokes, ...marks]});
  }

  function clearPixels() {
    const project = artwork();
    if (!region || !canWrite()) return;
    change(writeMarks(project, activeLayer().id, [{kind: 'cut', path}]));
  }

  function canWrite() {
    const layer = activeLayer();
    return layer.visible && !layer.locked && layer.opacity > 0;
  }

  function pickPixels(action) {
    const layer = activeLayer();
    if (!region || !layer.visible || layer.opacity === 0 || (action !== 'copy-selection' && !canWrite())) return;
    const cut = path;
    const bounds = region;
    const status = action === 'transform' ? 'Preparing selection…' : 'Copying selection…';
    runEdit(status, async project => {
      const raster = await captureLayerSelection(project, layer, cut, bounds, surface);
      const x = bounds.x + bounds.width / 2;
      const y = bounds.y + bounds.height / 2;
      if (action === 'transform') {
        await beginEdit(layer.id, placeRaster(raster, x, y), cut);
        return project;
      }
      clipboard = {raster, x, y, project: project.id};
      if (action === 'copy-selection') {
        notify('Selection copied.');
        return project;
      }
      notify('Selection cut.');
      return writeMarks(project, layer.id, [{kind: 'cut', path: cut}]);
    });
  }

  async function beginEdit(layerId, mark, cut) {
    const bitmap = await decodeRaster(mark.raster);
    session = {layerId, bitmap, mark, cut, initial: {...mark}};
    repaint();
  }

  function paste() {
    if (!clipboard || !canWrite()) return false;
    enabled = true;
    const source = clipboard;
    const target = activeLayer().id;
    runEdit('Preparing pasted selection…', async project => {
      const same = project.id === source.project;
      const x = same ? Math.max(0, Math.min(project.width, source.x + 12)) : project.width / 2;
      const y = same ? Math.max(0, Math.min(project.height, source.y + 12)) : project.height / 2;
      await beginEdit(target, placeRaster(source.raster, x, y), null);
      return project;
    });
    return true;
  }

  function cancel() {
    if (!enabled) return false;
    if (session) {
      session.bitmap.close();
      session = null;
    } else leave();
    refresh();
    repaint();
    return true;
  }

  function commit() {
    if (!session || !canWrite()) return;
    const {mark, initial, cut, layerId} = session;
    if (cut && ['x', 'y', 'width', 'height', 'angle', 'flipX', 'flipY'].every(key => mark[key] === initial[key])) {
      cancel();
      return;
    }
    const marks = cut ? [{kind: 'cut', path: cut}, {...mark}] : [{...mark}];
    change(writeMarks(artwork(), layerId, marks));
  }

  function resize(scale) {
    session.mark.width = session.initial.width * scale;
    session.mark.height = session.initial.height * scale;
  }

  scaleField.addEventListener('input', () => {
    if (!session) return;
    resize(Number(scaleField.value) / 100);
    syncValues();
    repaint();
  });
  rotationField.addEventListener('input', () => {
    if (!session) return;
    session.mark.angle = radians(Number(rotationField.value));
    syncValues();
    repaint();
  });

  const actions = {
    selection() {
      if (enabled) { cancel(); return; }
      enabled = true;
    },
    'rectangle-select': () => { rectangle = true; },
    'lasso-select': () => { rectangle = false; },
    transform: () => pickPixels('transform'),
    'copy-selection': () => pickPixels('copy-selection'),
    'cut-selection': () => pickPixels('cut-selection'),
    'paste-selection': paste,
    'delete-selection': clearPixels,
    deselect: clearRegion,
    'flip-x': () => { if (session) session.mark.flipX = !session.mark.flipX; },
    'flip-y': () => { if (session) session.mark.flipY = !session.mark.flipY; },
    'apply-transform': commit,
    'cancel-transform': cancel
  };

  return {
    get enabled() { return enabled; },
    get editing() { return session; },
    clearRegion, leave, syncControls, drawOverlay, start, move, finish, cancel,
    action(name) {
      if (!Object.hasOwn(actions, name)) return false;
      actions[name]();
      refresh();
      repaint();
      return true;
    },
    shortcut(key) {
      if (session) {
        if (key === 'enter') { commit(); return true; }
        return false;
      }
      if (key === 'v') return paste();
      if (!region || !activeLayer().visible) return false;
      if (key === 'c' || key === 'x') {
        pickPixels(key === 'c' ? 'copy-selection' : 'cut-selection');
        return true;
      }
      if (key === 'delete' || key === 'backspace') {
        clearPixels();
        return true;
      }
      return false;
    }
  };
}
