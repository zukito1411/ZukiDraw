import {escapeHtml as esc, icon} from './icons.js';
import {isShape, paintStroke} from './paint.js';
import {MAX_TAPER, taperOptions} from './taper.js';

function preview(canvas, profile) {
  const {options} = profile;
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, canvas.width, canvas.height);
  if (profile.erase) {
    context.fillStyle = '#6d4c3b';
    context.fillRect(2, 4, canvas.width - 4, canvas.height - 8);
  }
  const points = Array.from({length: 26}, (_, index) => {
    const portion = index / 25;
    return [11 + (canvas.width - 24) * portion, canvas.height / 2 - 8 * Math.sin(portion * 2.5 * Math.PI),
      options.pressure ? 0.3 + 0.7 * Math.sin(portion * Math.PI) : 1];
  });
  paintStroke(context, {
    brush: profile.base, points, seed: 3875, color: '#9f512f',
    size: Math.min(canvas.height * 0.68, Math.max(2.5, options.size * 0.53)),
    spacing: options.spacing / 100, opacity: options.opacity / 100, taper: taperOptions(options, 0.53)
  });
}

export function brushLibraryDialog(showDialog, profiles, selected, useBrush, removeBrush) {
  const groups = new Map();
  for (const profile of profiles) {
    if (!groups.has(profile.group)) groups.set(profile.group, []);
    groups.get(profile.group).push(profile);
  }
  const root = showDialog('Brush library', '<div class="brush-library">' + [...groups].map(([group, entries]) =>
    '<section class="brush-group"><h3>' + esc(group) + '</h3><div class="brush-grid">' +
    entries.map(profile => '<div class="brush-tile"><button class="brush-choice" type="button" data-brush-choice="' +
      esc(profile.id) + '" aria-pressed="' + (selected === profile.id) + '">' +
      '<canvas class="brush-sample" width="168" height="40" aria-hidden="true"></canvas>' +
      '<span>' + esc(profile.name) + '</span><small>' + profile.options.size + ' px</small></button>' +
      (profile.custom ? '<button type="button" class="icon-button remove-brush" data-remove-brush="' + esc(profile.id) +
        '" aria-label="' + esc('Remove ' + profile.name) + '" title="Remove custom brush">' + icon('trash', 16) + '</button>' : '') +
      '</div>').join('') + '</div></section>'
  ).join('') + '</div>');
  const catalog = new Map(profiles.map(profile => [profile.id, profile]));
  root.querySelectorAll('[data-brush-choice]').forEach(button => {
    const profile = catalog.get(button.dataset.brushChoice);
    preview(button.querySelector('canvas'), profile);
    button.onclick = () => {
      useBrush(profile.id);
      root.closest('dialog').close();
    };
  });
  root.querySelectorAll('[data-remove-brush]').forEach(button => {
    button.onclick = () => removeBrush(button.dataset.removeBrush);
  });
  root.querySelector('[aria-pressed="true"]')?.focus({preventScroll: true});
}

function numberField(name, title, value, min, max) {
  return '<label class="field">' + title + '<input type="number" name="' + name + '" min="' + min +
    '" max="' + max + '" step="1" inputmode="numeric" value="' + value + '" required></label>';
}

function checkbox(name, label, selected) {
  return '<label class="check-row"><input type="checkbox" name="' + name + '"' + (selected ? ' checked' : '') + '>' + label + '</label>';
}

export function toolSettingsDialog(formDialog, state, applySettings, addPreset) {
  const {tool, recipe, options, fill, symmetry, filled} = state;
  const bucket = tool === 'bucket';
  const shape = isShape(tool);
  const brushControls = recipe || shape ?
    '<div class="field-row brush-size-fields">' + numberField('size', 'Size (px)', options.size, 1, 256) +
    numberField('opacity', 'Opacity (%)', options.opacity, 1, 100) +
    '<div class="brush-size-sample" aria-hidden="true"><span class="brush-size-ring"></span></div></div>' : '';
  const advanced = recipe ?
    '<div class="field-row">' + numberField('smoothing', 'Smoothing (%)', options.smoothing, 0, 85) +
    (recipe.engine === 'round' ? '' : numberField('spacing', 'Spacing (%)', options.spacing, 50, 200)) + '</div>' +
    checkbox('pressure', 'Use pen pressure', options.pressure) : '';
  const taper = recipe ?
    '<fieldset class="taper-settings"><legend>Stroke taper</legend><div class="field-row">' +
    numberField('taperStart', 'Start taper (px)', options.taperStart, 0, MAX_TAPER) +
    numberField('taperEnd', 'End taper (px)', options.taperEnd, 0, MAX_TAPER) + '</div>' +
    numberField('tipWidth', 'Tip width (%)', options.tipWidth, 0, 100) + '</fieldset>' : '';
  const fillControls = bucket ?
    '<div class="field-row">' + numberField('tolerance', 'Color tolerance (%)', fill.tolerance, 0, 100) +
    numberField('opacity', 'Opacity (%)', options.opacity, 1, 100) + '</div>' +
    '<label class="field">Sample layers<select name="sample" aria-label="Sample layers">' +
    '<option value="visible"' + (fill.sampleVisible ? ' selected' : '') + '>Visible layers</option>' +
    '<option value="active"' + (!fill.sampleVisible ? ' selected' : '') + '>Current layer</option></select></label>' +
    checkbox('contiguous', 'Only fill connected areas', fill.contiguous) : '';
  const mirror = [['off', 'Off'], ['lr', 'Left and right'], ['tb', 'Top and bottom'], ['both', 'Both axes']];
  const aids = !bucket ?
    '<label class="field">Mirror drawing<select name="symmetry" aria-label="Mirror drawing">' +
    mirror.map(([id, text]) => '<option value="' + id + '"' + (symmetry === id ? ' selected' : '') + '>' + text + '</option>').join('') +
    '</select></label>' + (shape && tool !== 'line' ? checkbox('filled', 'Fill the shape', filled) : '') : '';

  function read(form) {
    const data = new FormData(form);
    const value = (name, fallback) => data.has(name) ? Number(data.get(name)) : fallback;
    return {
      options: {
        size: value('size', options.size), opacity: value('opacity', options.opacity),
        spacing: value('spacing', options.spacing), smoothing: value('smoothing', options.smoothing),
        taperStart: value('taperStart', options.taperStart), taperEnd: value('taperEnd', options.taperEnd),
        tipWidth: value('tipWidth', options.tipWidth),
        pressure: recipe ? data.has('pressure') : options.pressure
      },
      fill: bucket ? {
        tolerance: value('tolerance', fill.tolerance),
        sampleVisible: data.get('sample') === 'visible',
        contiguous: data.has('contiguous')
      } : fill,
      symmetry: data.get('symmetry') || symmetry,
      filled: shape && tool !== 'line' ? data.has('filled') : filled
    };
  }

  const form = formDialog(bucket ? 'Fill bucket settings' : recipe ? recipe.name + ' settings' : 'Drawing settings',
    (recipe ? '<canvas class="brush-sample settings-sample" width="320" height="48" aria-hidden="true"></canvas>' : '') +
    brushControls + advanced + taper + fillControls + aids +
    (addPreset ? '<button type="button" class="button quiet save-brush" data-save-brush>' + icon('plus') + 'Save as brush</button>' : ''),
    'Apply settings', element => applySettings(read(element)));
  if (brushControls) {
    const size = form.elements.size;
    const ring = form.querySelector('.brush-size-ring');
    const updateSize = () => {
      if (size.validity.valid) ring.style.setProperty('--brush-diameter', size.valueAsNumber / 4 + 'px');
    };
    size.addEventListener('input', updateSize);
    updateSize();
  }
  if (recipe) {
    const sample = form.querySelector('.settings-sample');
    let frame;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (sample.isConnected && form.checkValidity()) preview(sample, {...recipe, options: read(form).options});
      });
    };
    preview(sample, recipe);
    form.addEventListener('input', update);
    form.querySelector('[data-save-brush]')?.addEventListener('click', () => {
      if (form.reportValidity()) addPreset(read(form));
    });
  }
}
