import {
  PRESETS, THEMES, MAX_FILE_BYTES, artworkFile, dimensions, duplicateProject,
  exportName, makeProject, nameOf, restoreArtwork, uid
} from './model.js';
import {escapeHtml as esc, hydrateIcons, icon} from './icons.js';
import {openLibrary} from './storage.js';
import {createStudio} from './studio.js';
import {validateArtworkRasters} from './paint.js';
import {brushLibraryDialog, toolSettingsDialog} from './tools-ui.js';
import {colorWorkspaceDialog} from './colors-ui.js';
import {saveFile} from './download.js';

const byId = id => document.getElementById(id);
const library = byId('library');
const grid = byId('artwork-grid');
const dialog = byId('app-dialog');
const dialogContent = byId('dialog-content');
const importFile = byId('import-file');
const date = new Intl.DateTimeFormat(undefined, {month: 'short', day: 'numeric', year: 'numeric'});
const formats = {
  png: {mime: 'image/png', label: 'PNG'},
  webp: {mime: 'image/webp', label: 'WebP'},
  jpg: {mime: 'image/jpeg', label: 'JPG'},
  zukidraw: {mime: 'application/json', label: 'Editable ZukiDraw project'}
};
let settings = {theme: 'gallery', collections: []};
let cards = [];
let filter = 'all';
let database;
let busy = false;
let toastTimer;
let thumbnailUrls = [];

function notify(message) {
  const toast = byId('toast');
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3800);
}

function showDialog(title, content) {
  dialogContent.innerHTML = '<div class="dialog-inner"><div class="dialog-head"><h2 id="dialog-title">' +
    esc(title) + '</h2><button class="icon-button" data-action="close" aria-label="Close">' + icon('close') +
    '</button></div>' + content + '</div>';
  if (!dialog.open) dialog.showModal();
  return dialogContent;
}

function formDialog(title, fields, submitLabel, submit) {
  const root = showDialog(title, '<form class="dialog-form">' + fields +
    '<p class="form-error" role="status"></p><div class="dialog-actions">' +
    '<button class="button quiet" type="button" data-action="close">Cancel</button>' +
    '<button class="button primary" type="submit">' + esc(submitLabel) + '</button></div></form>');
  const form = root.querySelector('form');
  const button = form.querySelector('[type="submit"]');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled) return;
    const errorField = form.querySelector('.form-error');
    errorField.textContent = '';
    button.disabled = true;
    form.setAttribute('aria-busy', 'true');
    try {
      if (await submit(form) !== false && form.isConnected && dialog.open) dialog.close();
    } catch (error) {
      errorField.textContent = error?.message || 'Something went wrong. Please try again.';
    } finally {
      button.disabled = false;
      form.removeAttribute('aria-busy');
    }
  });
  return form;
}

function confirm(title, copy, label, action) {
  const form = formDialog(title, '<p class="dialog-copy">' + esc(copy) + '</p>', label, action);
  form.querySelector('[type="submit"]').className = 'button danger';
}

function rename(title, original, action) {
  formDialog(title, '<label class="field">Name<input name="title" type="text" required maxlength="80" value="' +
    esc(original) + '"></label>', 'Save name', form => action(nameOf(new FormData(form).get('title'))));
}

function presetButtons(action) {
  return PRESETS.map((preset, index) =>
    '<button class="preset" type="button" data-action="' + action + '" data-preset="' + index + '" aria-label="' +
    esc(preset.name + ', ' + preset.width + ' by ' + preset.height + ' pixels') + '">' +
    '<span class="preset-symbol" data-shape="' + preset.icon + '" aria-hidden="true"></span>' +
    '<strong>' + esc(preset.name) + '</strong><span>' + preset.width + ' × ' + preset.height + '</span></button>'
  ).join('');
}

function canvasDialog(project = null, preset = PRESETS[0], apply) {
  const width = project?.width || preset.width;
  const height = project?.height || preset.height;
  const form = formDialog(project ? 'Canvas settings' : 'New canvas', (project ? '' :
    '<div class="preset-grid" role="group" aria-label="Canvas size presets">' + presetButtons('preset-size') + '</div>') +
    '<label class="field">Artwork name<input name="title" placeholder="Untitled" maxlength="80" value="' + esc(project?.title || '') +
    '"></label><div class="field-row">' +
    '<label class="field">Width (px)<input name="width" type="number" inputmode="numeric" min="16" max="4096" step="1" required value="' + width + '"></label>' +
    '<label class="field">Height (px)<input name="height" type="number" inputmode="numeric" min="16" max="4096" step="1" required value="' + height + '"></label></div>' +
    (project ? '<p class="dialog-copy">Resizing keeps your marks at their original size and position.</p>' : '') +
    '<div class="field-row"><label class="field">Paper color<input name="background" type="color" value="' +
    esc(project?.background || '#ffffff') + '"></label>' +
    '<label class="check-row"><input name="transparent" type="checkbox"' + (project?.transparent ? ' checked' : '') +
    '>Transparent canvas</label></div>', project ? 'Apply changes' : 'Create canvas', async currentForm => {
      const formData = new FormData(currentForm);
      const options = {
        title: nameOf(formData.get('title')),
        ...dimensions(formData.get('width'), formData.get('height')),
        background: formData.get('background'),
        transparent: formData.has('transparent')
      };
      if (project) apply({...project, ...options});
      else {
        options.collection = filter === 'all' ? '' : filter;
        const created = makeProject(options);
        await database.save(created);
        openStudio(created);
      }
    });

  function updateSelection() {
    const {width: formWidth, height: formHeight} = form.elements;
    form.querySelectorAll('[data-preset]').forEach(button => {
      const selected = PRESETS[Number(button.dataset.preset)];
      button.setAttribute('aria-pressed', String(selected.width === Number(formWidth.value) && selected.height === Number(formHeight.value)));
    });
  }

  form.addEventListener('input', updateSelection);
  form.addEventListener('click', event => {
    const button = event.target.closest('[data-action="preset-size"]');
    if (!button) return;
    const choice = PRESETS[Number(button.dataset.preset)];
    form.elements.width.value = choice.width;
    form.elements.height.value = choice.height;
    updateSelection();
  });
  updateSelection();
}

function exportDialog(project, encodeImage) {
  const formatOptions = Object.entries(formats).map(([value, format]) => '<option value="' + value + '">' + format.label + '</option>').join('');
  const sizeFor = ratio => ({
    width: Math.max(1, Math.round(project.width * ratio)), height: Math.max(1, Math.round(project.height * ratio))
  });
  const sizeOptions = [[1, 'Original'], [0.5, '50%'], [0.25, '25%']].map(([ratio, label]) => {
    const size = sizeFor(ratio);
    return '<option value="' + ratio + '">' + label + ' · ' + size.width + ' × ' + size.height + ' px</option>';
  }).join('');
  const form = formDialog('Export artwork',
    '<p class="dialog-copy">' + esc(project.title) + ' · ' + project.width + ' × ' + project.height + ' px</p>' +
    '<label class="field">Format<select name="format" aria-label="Format">' + formatOptions + '</select></label>' +
    '<label class="field" data-export-size>Image size<select name="size" aria-label="Image size">' + sizeOptions + '</select></label>' +
    '<label class="check-row" data-export-alpha><input type="checkbox" name="alpha"' + (project.transparent ? ' checked' : '') +
    '>Transparent background</label>' +
    '<label class="field" data-export-quality hidden>Quality <output>92%</output><input type="range" name="quality" min="10" max="100" value="92"></label>' +
    '<p class="dialog-copy" data-export-hint hidden>Editable project files keep your layer stack and drawing data.</p>' +
    '<p class="export-status" data-export-status role="status" hidden></p>',
    'Save file', async currentForm => {
      const {format, alpha, quality, size} = currentForm.elements;
      const extension = format.value;
      const filename = exportName(project.title, extension);
      const {mime} = formats[extension];
      const submit = currentForm.querySelector('[type="submit"]');
      const status = currentForm.querySelector('[data-export-status]');
      const options = {
        mime, transparent: alpha.checked, quality: Number(quality.value) / 100, ...sizeFor(Number(size.value))
      };
      const progress = message => {
        status.hidden = false;
        status.textContent = message;
      };
      submit.textContent = 'Exporting…';
      for (const control of [format, alpha, quality, size]) control.disabled = true;
      progress(extension === 'zukidraw' ? 'Preparing editable project…' : 'Preparing image…');
      try {
        await new Promise(resolve => setTimeout(resolve, 0));
        const blob = extension === 'zukidraw' ?
          new Blob([JSON.stringify(artworkFile(project))], {type: mime}) :
          await encodeImage(project, options, progress);
        const saved = await saveFile(blob, filename, progress);
        if (saved) notify(window.ZukiFiles ? 'File saved.' : 'Download started.');
        return saved;
      } finally {
        submit.textContent = 'Save file';
        status.hidden = true;
        for (const control of [format, alpha, quality, size]) control.disabled = false;
      }
    });

  const sync = () => {
    const type = form.elements.format.value;
    form.querySelector('[data-export-alpha]').hidden = type !== 'png' && type !== 'webp';
    form.querySelector('[data-export-size]').hidden = type === 'zukidraw';
    form.querySelector('[data-export-quality]').hidden = type !== 'webp' && type !== 'jpg';
    form.querySelector('[data-export-hint]').hidden = type !== 'zukidraw';
    form.querySelector('output').value = form.elements.quality.value + '%';
  };
  form.addEventListener('input', sync);
  form.addEventListener('change', sync);
}

function referenceDialog({reference, visible, canAddLayer}, apply) {
  const menu = showDialog('Image references', '<p class="reference-hint">Pin an image beside the canvas or import it as a layer for tracing.</p>' +
    '<div class="modal-list"><button class="button quiet" data-reference="pin">' + icon('image') +
    (reference ? 'Replace pinned reference' : 'Pin beside canvas') + '</button>' +
    '<button class="button quiet" data-reference="layer"' + (!canAddLayer ? ' disabled' : '') + '>' +
    icon('layers') + 'Import as layer</button>' + (reference ?
      '<button class="button quiet" data-reference="toggle">' + icon(visible ? 'hide' : 'eye') +
      (visible ? 'Hide pinned reference' : 'Show pinned reference') + '</button>' +
      '<button class="button quiet" data-reference="remove">' + icon('trash') + 'Remove reference</button>' : '') + '</div>');
  for (const button of menu.querySelectorAll('[data-reference]')) {
    button.onclick = () => { dialog.close(); apply(button.dataset.reference); };
  }
}

const studio = createStudio({
  save: project => database.save(project),
  thumbnail: (project, blob) => database.thumbnail(project.id, project.revision, blob),
  settings: (project, apply) => canvasDialog(project, null, apply),
  close: closeStudio,
  export: exportDialog,
  saveTools: value => database.setSettings(value, 'tools'),
  brushLibrary: (...args) => brushLibraryDialog(showDialog, ...args),
  toolSettings: (...args) => toolSettingsDialog(formDialog, ...args),
  colors: (...args) => colorWorkspaceDialog(showDialog, ...args),
  references: referenceDialog,
  confirm,
  rename,
  notify
});

function openStudio(project) {
  lastOpened = project.id;
  library.hidden = true;
  document.body.classList.add('editing');
  studio.show(project);
  requestAnimationFrame(() => {
    if (studio.isOpen()) byId('document-title').parentElement.focus({preventScroll: true});
  });
}

async function closeStudio() {
  if (busy || !studio.isOpen()) return;
  busy = true;
  try {
    if (!await studio.flush()) {
      notify('This draft is unsaved. Export an editable project file before leaving.');
      return;
    }
    studio.hide();
    document.body.classList.remove('editing');
    library.hidden = false;
    await refresh();
    const card = [...grid.querySelectorAll('[data-action="open"]')].find(button => button.dataset.id === lastOpened);
    (card || library.querySelector('[data-action="new"]')).focus({preventScroll: true});
  } finally {
    busy = false;
  }
}

let lastOpened;

async function loadArtwork(id) {
  if (busy) return;
  busy = true;
  try {
    const project = await database.project(id);
    if (!project) { await refresh(); return; }
    openStudio(project);
  } finally {
    busy = false;
  }
}

function themeDialog() {
  const root = showDialog('Gallery themes', '<div class="theme-grid">' +
    THEMES.map(theme => '<button class="theme-choice" data-action="theme" data-theme-id="' + theme.id +
      '" aria-pressed="' + (settings.theme === theme.id) + '"><span class="theme-thumb" data-preview="' + theme.id +
      '" aria-hidden="true"><span></span><span></span><span></span></span>' + theme.name + '</button>').join('') + '</div>');
  root.querySelector('[aria-pressed="true"]')?.focus();
}

async function themeTo(id) {
  if (!THEMES.some(theme => theme.id === id)) return;
  const next = {...settings, theme: id};
  await database.setSettings(next);
  settings = next;
  renderLibrary();
  dialog.close();
}

function collectionDialog() {
  rename('New collection', '', async name => {
    if (settings.collections.some(collection => collection.name.toLowerCase() === name.toLowerCase())) {
      throw new Error('A collection with this name already exists.');
    }
    const created = {id: uid(), name};
    const next = {...settings, collections: [...settings.collections, created]};
    await database.setSettings(next);
    settings = next;
    selectCollection(created.id);
  });
}

function editCollection() {
  const collection = settings.collections.find(item => item.id === filter);
  if (!collection) return;
  const menu = showDialog(collection.name, '<div class="modal-list">' +
    '<button class="button quiet" data-part="rename">' + icon('edit') + 'Rename collection</button>' +
    '<button class="button danger" data-part="remove">' + icon('trash') + 'Remove collection</button></div>');
  menu.querySelector('[data-part="rename"]').onclick = () => rename('Rename collection', collection.name, async name => {
    if (settings.collections.some(item => item.id !== collection.id && item.name.toLowerCase() === name.toLowerCase())) {
      throw new Error('A collection with this name already exists.');
    }
    const next = {...settings, collections: settings.collections.map(item => item.id === collection.id ? {...item, name} : item)};
    await database.setSettings(next);
    settings = next;
    renderLibrary();
  });
  menu.querySelector('[data-part="remove"]').onclick = () => confirm('Remove collection?',
    'Artwork in this collection will move to Unfiled.', 'Remove collection', async () => {
      const next = {...settings, collections: settings.collections.filter(item => item.id !== collection.id)};
      await database.removeCollection(collection.id, next);
      settings = next;
      filter = 'all';
      await refresh();
    });
}

function galleryMenu(id) {
  const card = cards.find(item => item.id === id);
  if (!card) return;
  const menu = showDialog(card.title, '<div class="modal-list">' +
    '<button class="button quiet" data-action="move" data-id="' + esc(id) + '">' + icon('folder') + 'Move to collection</button>' +
    '<button class="button quiet" data-action="rename" data-id="' + esc(id) + '">' + icon('edit') + 'Rename artwork</button>' +
    '<button class="button quiet" data-action="duplicate" data-id="' + esc(id) + '">' + icon('copy') + 'Duplicate artwork</button>' +
    '<button class="button danger" data-action="delete" data-id="' + esc(id) + '">' + icon('trash') + 'Delete artwork</button></div>');
  menu.querySelector('[data-action="move"]').focus();
}

function moveDialog(id) {
  const card = cards.find(item => item.id === id);
  if (!card) return;
  const options = [{id: '', name: 'Unfiled'}, ...settings.collections]
    .map(option => '<option value="' + esc(option.id) + '"' + (card.collection === option.id ? ' selected' : '') + '>' + esc(option.name) + '</option>');
  formDialog('Move artwork', '<label class="field">Collection<select name="destination" aria-label="Collection">' + options.join('') +
    '</select></label>', 'Move artwork', form => moveArtwork(id, form.elements.destination.value));
}

async function moveArtwork(id, collection) {
  if (collection && !settings.collections.some(item => item.id === collection)) return;
  await database.move(id, collection);
  await refresh();
  notify('Artwork moved to ' + (settings.collections.find(item => item.id === collection)?.name || 'Unfiled') + '.');
}

function renameArtwork(id) {
  const card = cards.find(item => item.id === id);
  if (!card) return;
  rename('Rename artwork', card.title, async title => {
    const project = await database.project(id);
    if (project) await database.save({...project, title});
    await refresh();
  });
}

async function duplicateArtwork(id) {
  if (busy) return;
  busy = true;
  try {
    const project = await database.project(id);
    if (!project) return;
    const copy = duplicateProject(project);
    await database.save(copy);
    const card = cards.find(item => item.id === id);
    if (card?.thumbnail) await database.thumbnail(copy.id, copy.revision, card.thumbnail);
    dialog.close();
    await refresh();
    notify('Artwork duplicated.');
  } finally {
    busy = false;
  }
}

function deleteArtwork(id) {
  const card = cards.find(item => item.id === id);
  if (!card) return;
  confirm('Delete artwork?', '“' + card.title + '” will be removed from this device.', 'Delete artwork', async () => {
    await database.remove(id);
    await refresh();
    notify('Artwork deleted.');
  });
}

async function importArtwork(file) {
  if (!file || busy) return;
  busy = true;
  try {
    if (file.size > MAX_FILE_BYTES) throw new Error('Choose a project file smaller than 40 MB.');
    let payload;
    try { payload = JSON.parse(await file.text()); }
    catch { throw new Error('This file is not a readable ZukiDraw project.'); }
    const project = restoreArtwork(payload, filter === 'all' ? '' : filter);
    try { await validateArtworkRasters(project); }
    catch { throw new Error('This project has a damaged image.'); }
    await database.save(project);
    openStudio(project);
  } catch (error) {
    notify(error.message || 'Could not open this file.');
  } finally {
    busy = false;
    importFile.value = '';
  }
}

function selectCollection(id) {
  filter = id;
  byId('search').value = '';
  renderLibrary();
  if (id !== 'all') byId('shelf-title').scrollIntoView({behavior: 'instant', block: 'nearest'});
}

function renderCollections(theme) {
  const counts = new Map();
  for (const card of cards) counts.set(card.collection, (counts.get(card.collection) || 0) + 1);
  const sections = [{id: 'all', name: theme.shelf}, ...settings.collections, {id: '', name: 'Unfiled'}];
  byId('collection-list').innerHTML = sections.map(section =>
    '<button class="collection-item" data-action="collection" data-collection="' + esc(section.id) +
    '" aria-current="' + (section.id === filter) + '">' +
    icon(section.id === 'all' ? 'collection' : 'folder', 17) + '<span class="collection-label">' + esc(section.name) +
    '</span><span class="collection-count">' + (section.id === 'all' ? cards.length : counts.get(section.id) || 0) + '</span></button>'
  ).join('');
}

function renderCard(card) {
  const image = card.thumbnail instanceof Blob ? URL.createObjectURL(card.thumbnail) : '';
  if (image) thumbnailUrls.push(image);
  const aspect = card.width + '/' + card.height;
  const background = esc(card.background);
  const paper = '<span class="blank-page" style="aspect-ratio:' + aspect +
    ';background:' + (card.transparent ? '#e6e6e3' : background) + '">' + icon('image') + '</span>';
  return '<article class="art-card" draggable="true" data-project-id="' + esc(card.id) +
    '"><button class="art-open" data-action="open" data-id="' + esc(card.id) + '" aria-label="' + esc('Open ' + card.title) +
    '"><span class="art-thumb">' + (image ? '<img src="' + image + '" alt="" loading="lazy" draggable="false">' : paper) +
    '</span><span class="art-caption"><strong>' + esc(card.title) + '</strong><small>' +
    card.width + ' × ' + card.height + ' · ' + esc(date.format(card.updatedAt)) + '</small></span></button>' +
    '<button class="icon-button art-more" data-action="art-menu" data-id="' + esc(card.id) +
    '" aria-label="' + esc('Options for ' + card.title) + '">' + icon('more') + '</button></article>';
}

function renderCards() {
  const search = byId('search').value.trim().toLocaleLowerCase();
  const visible = cards.filter(card => (filter === 'all' || card.collection === filter) && card.title.toLocaleLowerCase().includes(search));
  for (const url of thumbnailUrls) URL.revokeObjectURL(url);
  thumbnailUrls = [];
  grid.innerHTML = visible.map(renderCard).join('');
  const empty = byId('shelf-empty');
  empty.hidden = visible.length > 0;
  if (!visible.length) {
    const message = search ? 'No artwork matches your search.' : filter === 'all' ?
      'Your drawings appear here automatically.' : 'Use Move to collection from an artwork menu.';
    empty.innerHTML = '<i>' + icon('image') + '</i><div><strong>' +
      (search ? 'No matches' : 'No artwork yet') + '</strong>' + message + '</div>';
  }
}

function renderLibrary() {
  const theme = THEMES.find(value => value.id === settings.theme) || THEMES[0];
  document.body.dataset.theme = theme.id;
  const collection = settings.collections.find(item => item.id === filter);
  byId('shelf-title').textContent = collection?.name || (filter === '' ? 'Unfiled' : theme.shelf);
  byId('collection-edit').hidden = !collection;
  renderCollections(theme);
  renderCards();
}

async function refresh() {
  cards = (await database.cards()).sort((a, b) => b.updatedAt - a.updatedAt);
  renderLibrary();
}

const actions = {
  new: () => canvasDialog(),
  'new-preset': button => canvasDialog(null, PRESETS[Number(button.dataset.preset)]),
  themes: themeDialog,
  theme: button => themeTo(button.dataset.themeId),
  import: () => importFile.click(),
  open: button => loadArtwork(button.dataset.id),
  close: () => { if (!dialog.querySelector('[aria-busy="true"]')) dialog.close(); },
  'add-collection': collectionDialog,
  'edit-collection': editCollection,
  collection: button => selectCollection(button.dataset.collection),
  'art-menu': button => galleryMenu(button.dataset.id),
  move: button => moveDialog(button.dataset.id),
  rename: button => renameArtwork(button.dataset.id),
  duplicate: button => duplicateArtwork(button.dataset.id),
  delete: button => deleteArtwork(button.dataset.id)
};

document.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]');
  const action = actions[button?.dataset.action];
  if (!action) return;
  if (!database) { notify('Local art storage is unavailable.'); return; }
  try { await action(button); }
  catch (error) { notify(error?.message || 'Could not finish this action.'); }
});

let dragging;
library.addEventListener('dragstart', event => {
  const card = event.target.closest('[data-project-id]');
  if (!card) return;
  dragging = card.dataset.projectId;
  event.dataTransfer.setData('text/x-zukidraw-project', dragging);
  event.dataTransfer.effectAllowed = 'move';
});
library.addEventListener('dragover', event => {
  const destination = event.target.closest('[data-collection]');
  if (!dragging || !destination || destination.dataset.collection === 'all') return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  destination.classList.add('drop-active');
});
library.addEventListener('dragleave', event => {
  const destination = event.target.closest('[data-collection]');
  if (destination && !destination.contains(event.relatedTarget)) destination.classList.remove('drop-active');
});
library.addEventListener('drop', event => {
  const destination = event.target.closest('[data-collection]');
  if (!destination || !dragging || destination.dataset.collection === 'all') return;
  event.preventDefault();
  destination.classList.remove('drop-active');
  if (dragging === event.dataTransfer.getData('text/x-zukidraw-project')) {
    moveArtwork(dragging, destination.dataset.collection).catch(() => notify('Could not move this artwork.'));
  }
  dragging = '';
});
library.addEventListener('dragend', () => {
  dragging = '';
  library.querySelectorAll('.drop-active').forEach(destination => destination.classList.remove('drop-active'));
});

byId('quick-presets').innerHTML = presetButtons('new-preset');
byId('search').addEventListener('input', renderCards);
importFile.addEventListener('change', () => importArtwork(importFile.files[0]));
dialog.addEventListener('cancel', event => {
  if (dialog.querySelector('[aria-busy="true"]')) event.preventDefault();
});
hydrateIcons(document);

window.zukiBack = () => {
  if (dialog.open) {
    if (!dialog.querySelector('[aria-busy="true"]')) dialog.close();
    return true;
  }
  if (studio.isOpen()) {
    if (!studio.cancelSelection() && !studio.restoreToolbars() && !studio.closeLayerPanel()) closeStudio();
    return true;
  }
  if (filter !== 'all') { selectCollection('all'); return true; }
  return false;
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden && studio.isOpen()) studio.flush().catch(() => {});
});

try {
  database = await openLibrary();
  const [saved, savedTools] = await Promise.all([database.settings(), database.settings('tools')]);
  if (saved) settings = saved;
  studio.restoreTools(savedTools);
  await refresh();
} catch {
  byId('shelf-empty').textContent = 'ZukiDraw could not open local art storage.';
  notify('Local storage is unavailable. Try reopening ZukiDraw.');
}

if (!window.ZukiFiles && 'serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
