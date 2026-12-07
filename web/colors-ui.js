import {colorFromRgb, colorHex, fromHsv, mixColors, parseColor, rgbValues, toHsv} from './colors.js';
import {escapeHtml as esc, icon} from './icons.js';

const opaque = hex => ({hex, alpha: 255});
const bounded = value => Math.min(1, Math.max(0, value));
const percent = alpha => Math.round(alpha * 100 / 255) + '%';

function swatch(color, label, attr, remove = false) {
  const hex = colorHex(color);
  return '<span class="color-swatch-wrap"><button type="button" class="color-swatch checker-color" ' +
    attr + '="' + hex + '" aria-label="' + esc(label + ' ' + hex.toUpperCase()) + '" title="' + hex.toUpperCase() +
    '"><i style="--chip-color:' + hex + '"></i></button>' +
    (remove ? '<button type="button" class="remove-swatch" data-remove="' + hex +
      '" aria-label="' + esc('Remove ' + hex.toUpperCase() + ' from palette') + '">' + icon('close', 11) + '</button>' : '') + '</span>';
}

export function colorWorkspaceDialog(showDialog, state, apply, savePalette) {
  const root = showDialog('Color workspace',
    '<div class="color-workspace">' +
    '<div class="color-tabs" role="tablist" aria-label="Color tools">' +
      ['Pick', 'Mix', 'Palette'].map((label, index) =>
        '<button type="button" role="tab" data-color-tab="' + index + '" id="color-tab-' + index +
        '" aria-controls="color-pane-' + index + '" aria-selected="' + (index === 0) + '" tabindex="' +
        (index === 0 ? '0' : '-1') + '">' + label + '</button>').join('') + '</div>' +
    '<section id="color-pane-0" role="tabpanel" aria-labelledby="color-tab-0">' +
      '<div class="color-picker-grid">' +
        '<div class="color-axis-stack"><div class="color-field" tabindex="0" role="group" ' +
          'aria-label="Saturation and brightness. Use the arrow keys to adjust." data-color-field>' +
          '<span class="color-crosshair" aria-hidden="true"></span></div>' +
          '<label class="range-row color-range">Hue <output data-hue-value></output>' +
          '<input class="hue-slider" aria-label="Hue" data-hue type="range" min="0" max="360" value="0"></label></div>' +
        '<div class="color-input-stack"><label class="field">HEX<input aria-label="HEX color" data-color-hex type="text" maxlength="9" ' +
          'spellcheck="false" autocomplete="off" placeholder="#RRGGBB"></label>' +
          '<div class="channel-grid">' + ['Red', 'Green', 'Blue'].map((channel, index) =>
            '<label class="field"><span>' + channel[0] + '</span><input aria-label="' + channel +
            '" data-channel="' + index + '" type="number" min="0" max="255" step="1" inputmode="numeric"></label>').join('') +
          '</div><label class="range-row color-range">Alpha <output data-alpha-value></output>' +
            '<input class="alpha-slider" aria-label="Color alpha" data-alpha type="range" min="0" max="255" value="255"></label>' +
        '</div></div>' +
      '<div class="color-subsection"><h3>Related colors</h3><div class="color-swatch-row" data-harmonies></div></div>' +
    '</section>' +
    '<section id="color-pane-1" role="tabpanel" aria-labelledby="color-tab-1" hidden>' +
      '<div class="mix-inputs">' + ['A', 'B'].map((label, index) =>
        '<div class="mix-slot"><label class="field">Color ' + label + '<input data-mix-hex="' + index + '" aria-label="Color ' +
        label + '" type="text" maxlength="9" spellcheck="false" autocomplete="off"></label>' +
        '<label class="mix-native" title="Quick color for ' + label + '"><input data-mix-native="' + index +
        '" aria-label="Quick color for ' + label + '" type="color"></label>' +
        '<button class="button quiet mix-source" type="button" data-use-picked="' + index +
        '" aria-label="Use picked color for ' + label + '">Use picked color</button></div>').join('') + '</div>' +
      '<label class="range-row color-range mix-range">Mix ratio <output data-mix-value>50% B</output>' +
      '<input aria-label="Mix ratio" data-mix-ratio type="range" min="0" max="100" value="50"></label>' +
      '<button class="button quiet mix-edit" type="button" data-edit-mix>' + icon('edit', 17) + 'Adjust mixed color</button>' +
    '</section>' +
    '<section id="color-pane-2" role="tabpanel" aria-labelledby="color-tab-2" hidden>' +
      '<div class="color-subsection"><h3>Saved colors</h3><div class="color-swatch-row" data-saved-colors></div></div>' +
      '<div class="color-subsection"><h3>Recent colors</h3><div class="color-swatch-row" data-recent-colors></div></div>' +
    '</section>' +
    '<div class="color-summary" aria-label="Current and selected color comparison">' +
      '<span class="color-split checker-color" aria-hidden="true"><i></i><b></b></span><output data-selected-hex></output></div>' +
    '<p class="form-error" data-color-error role="status"></p>' +
    '<div class="dialog-actions"><button class="button quiet" type="button" data-save-color>' +
      icon('plus', 17) + 'Save to palette</button><button class="button primary" type="button" data-use-color>Use color</button></div>' +
    '</div>');
  const all = selector => [...root.querySelectorAll(selector)];
  const element = selector => root.querySelector(selector);
  const tabs = all('[data-color-tab]');
  const panes = all('[role="tabpanel"]');
  const channelFields = all('[data-channel]');
  const mixedHex = all('[data-mix-hex]');
  const mixedNative = all('[data-mix-native]');
  const field = element('[data-color-field]');
  const hexField = element('[data-color-hex]');
  const hueSlider = element('[data-hue]');
  const alphaSlider = element('[data-alpha]');
  const mixSlider = element('[data-mix-ratio]');
  const current = state.current;
  const mix = [current, state.recent.find(color => color.hex !== current.hex) || opaque('#579fe4')];
  let picked = current;
  let hsv = toHsv(picked);
  let tab = 0;
  let palette = [...state.palette];
  let captured;

  function mixedColor() {
    return mixColors(...mix, Number(mixSlider.value) / 100);
  }

  function selection() {
    return tab === 1 ? mixedColor() : picked;
  }

  function displaySummary() {
    const selected = selection();
    element('.color-split i').style.backgroundColor = colorHex(current);
    element('.color-split b').style.backgroundColor = colorHex(selected);
    element('[data-selected-hex]').value = colorHex(selected).toUpperCase();
    element('[data-save-color]').disabled = palette.some(item => colorHex(item) === colorHex(selected));
  }

  function syncPicker(except) {
    const {hue, saturation, value} = hsv;
    field.style.setProperty('--hue-color', 'hsl(' + hue + ' 100% 50%)');
    field.style.setProperty('--cross-x', saturation * 100 + '%');
    field.style.setProperty('--cross-y', (1 - value) * 100 + '%');
    hueSlider.value = Math.round(hue);
    element('[data-hue-value]').value = Math.round(hue) + '°';
    alphaSlider.value = picked.alpha;
    alphaSlider.style.setProperty('--alpha-color', picked.hex);
    alphaSlider.setAttribute('aria-valuetext', percent(picked.alpha));
    element('[data-alpha-value]').value = percent(picked.alpha);
    if (except !== hexField) {
      hexField.value = colorHex(picked).toUpperCase();
      hexField.removeAttribute('aria-invalid');
    }
    const channels = rgbValues(picked.hex);
    channelFields.forEach((input, index) => {
      if (input === except) return;
      input.value = channels[index];
      input.removeAttribute('aria-invalid');
    });

    const choices = [
      ['Warmer hue', fromHsv({...hsv, hue: hue - 30}, picked.alpha)],
      ['Cooler hue', fromHsv({...hsv, hue: hue + 30}, picked.alpha)],
      ['Complement', fromHsv({...hsv, hue: hue + 180}, picked.alpha)],
      ['Tint', mixColors(picked, {hex: '#ffffff', alpha: picked.alpha}, 0.45)],
      ['Shade', mixColors(picked, {hex: '#000000', alpha: picked.alpha}, 0.35)]
    ];
    element('[data-harmonies]').innerHTML = choices.map(([name, color]) => swatch(color, name, 'data-choose')).join('');
    displaySummary();
  }

  function updateMix(except) {
    mix.forEach((color, index) => {
      mixedNative[index].value = color.hex;
      if (mixedHex[index] === except) return;
      mixedHex[index].value = colorHex(color).toUpperCase();
      mixedHex[index].removeAttribute('aria-invalid');
    });
    mixSlider.style.setProperty('--mix-a', mix[0].hex);
    mixSlider.style.setProperty('--mix-b', mix[1].hex);
    element('[data-mix-value]').value = mixSlider.value + '% B';
    displaySummary();
  }

  function savedAndRecent() {
    element('[data-saved-colors]').innerHTML = palette.length ?
      palette.map(color => swatch(color, 'Saved color', 'data-choose', true)).join('') :
      '<p class="dialog-copy">Save a color to keep it here.</p>';
    element('[data-recent-colors]').innerHTML = state.recent.length ?
      state.recent.map(color => swatch(color, 'Recent color', 'data-choose')).join('') :
      '<p class="dialog-copy">Colors you use appear here.</p>';
  }

  function openTab(index) {
    tab = index;
    tabs.forEach((button, position) => {
      button.setAttribute('aria-selected', String(index === position));
      button.tabIndex = index === position ? 0 : -1;
      panes[position].hidden = index !== position;
    });
    element('[data-color-error]').textContent = '';
    displaySummary();
  }

  function updatePicked(color, except) {
    picked = color;
    hsv = toHsv(picked, hsv.hue);
    syncPicker(except);
  }

  function updateHsv() {
    picked = fromHsv(hsv, picked.alpha);
    syncPicker();
  }

  function mark(input, valid) {
    if (!valid) input.setAttribute('aria-invalid', 'true');
    else {
      input.removeAttribute('aria-invalid');
      if (!panes[tab].querySelector('[aria-invalid="true"]')) element('[data-color-error]').textContent = '';
    }
  }

  function canUse() {
    const invalid = panes[tab].querySelector('[aria-invalid="true"]');
    if (!invalid) return true;
    element('[data-color-error]').textContent = invalid.matches('[type="number"]') ?
      'Enter a whole number from 0 to 255.' : 'Enter a 3, 4, 6 or 8 digit HEX color.';
    invalid.focus();
    return false;
  }

  function fieldMove(event) {
    const bounds = field.getBoundingClientRect();
    hsv.saturation = bounded((event.clientX - bounds.left) / bounds.width);
    hsv.value = 1 - bounded((event.clientY - bounds.top) / bounds.height);
    updateHsv();
  }

  field.addEventListener('pointerdown', event => {
    if (event.button !== 0 || captured !== undefined) return;
    captured = event.pointerId;
    field.setPointerCapture(captured);
    fieldMove(event);
  });
  field.addEventListener('pointermove', event => {
    if (captured === event.pointerId) fieldMove(event);
  });
  field.addEventListener('lostpointercapture', () => { captured = undefined; });
  field.addEventListener('keydown', event => {
    const directions = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1]};
    const direction = directions[event.key];
    if (!direction) return;
    event.preventDefault();
    const step = event.shiftKey ? 0.10 : 0.02;
    hsv.saturation = bounded(hsv.saturation + direction[0] * step);
    hsv.value = bounded(hsv.value + direction[1] * step);
    updateHsv();
  });

  hueSlider.addEventListener('input', () => { hsv.hue = Number(hueSlider.value); updateHsv(); });
  alphaSlider.addEventListener('input', () => { picked = {...picked, alpha: Number(alphaSlider.value)}; syncPicker(); });
  hexField.addEventListener('input', () => {
    const color = parseColor(hexField.value);
    mark(hexField, color !== null);
    if (color) updatePicked(color, hexField);
  });
  channelFields.forEach((input, index) => input.addEventListener('input', () => {
    const valid = input.value !== '' && input.validity.valid;
    mark(input, valid);
    if (!valid) return;
    const rgb = rgbValues(picked.hex);
    rgb[index] = Number(input.value);
    updatePicked(colorFromRgb(rgb, picked.alpha), input);
  }));
  mixedHex.forEach((input, index) => input.addEventListener('input', () => {
    const color = parseColor(input.value);
    mark(input, color !== null);
    if (!color) return;
    mix[index] = color;
    updateMix(input);
  }));
  mixedNative.forEach((input, index) => input.addEventListener('input', () => {
    mix[index] = {...mix[index], hex: input.value};
    updateMix();
  }));
  mixSlider.addEventListener('input', displaySummary);
  mixSlider.addEventListener('input', () => { element('[data-mix-value]').value = mixSlider.value + '% B'; });
  element('.color-tabs').addEventListener('keydown', event => {
    const move = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (!move) return;
    event.preventDefault();
    openTab((tab + move + tabs.length) % tabs.length);
    tabs[tab].focus();
  });

  root.querySelector('.color-workspace').addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.colorTab !== undefined) openTab(Number(button.dataset.colorTab));
    else if (button.dataset.choose) {
      updatePicked(parseColor(button.dataset.choose));
      openTab(0);
    } else if (button.dataset.usePicked !== undefined) {
      mix[Number(button.dataset.usePicked)] = picked;
      updateMix();
    } else if (button.dataset.remove) {
      palette = palette.filter(item => colorHex(item) !== button.dataset.remove);
      savePalette(palette);
      savedAndRecent();
      displaySummary();
    } else if (button.hasAttribute('data-edit-mix') && canUse()) {
      updatePicked(mixedColor());
      openTab(0);
    } else if (button.hasAttribute('data-save-color') && canUse()) {
      palette = [selection(), ...palette];
      savePalette(palette);
      savedAndRecent();
      displaySummary();
    } else if (button.hasAttribute('data-use-color') && canUse()) {
      apply(selection());
      root.closest('dialog').close();
    }
  });

  syncPicker();
  updateMix();
  savedAndRecent();
}
