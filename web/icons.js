const icons = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  collection: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
  folder: '<path d="M3 8a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  palette: '<path d="M12 3a9 9 0 0 0 0 18h1.3a1.6 1.6 0 0 0 1.3-2.5 1.6 1.6 0 0 1 1.3-2.5h2.2A2.9 2.9 0 0 0 21 13a9 9 0 0 0-9-10z"/><path d="M7.5 11h.01M10 7.5h.01m4.5 0h.01m3 3.5h.01" stroke-width="2.7"/>',
  upload: '<path d="M12 16V4m-4 4 4-4 4 4M5 15v5h14v-5"/>',
  download: '<path d="M12 4v12m-4-4 4 4 4-4M5 16v4h14v-4"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  back: '<path d="M19 12H5m6-6-6 6 6 6"/>',
  more: '<path d="M5 12h.01m7 0h.01m7 0h.01" stroke-width="3"/>',
  edit: '<path d="m4 16 11-11 4 4L8 20H4zM13 7l4 4"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 5 5"/>',
  move: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3m-6 12 3 3 3-3M6 9l-3 3 3 3m12-6 3 3-3 3"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 4H6a2 2 0 0 0-2 2v10"/>',
  cut: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.2 8.2 20 20M8.2 15.8 20 4"/>',
  paste: '<path d="M8 5H5v16h14V5h-3"/><path d="M9 5V3h6v2l1 2H8zM8 12h8m-8 4h6"/>',
  select: '<path d="M3 7V3h4m10 0h4v4m0 10v4h-4m-10 0H3v-4m0-8v4m18-4v4M10 3h4m-4 18h4"/>',
  trash: '<path d="M4 6h16M10 10v7m4-7v7M6 6l1 14h10l1-14M9 6V3h6v3"/>',
  undo: '<path d="M8 7 3 12l5 5m-5-5h12a5 5 0 0 1 5 5v2"/>',
  'rotate-left': '<path d="M3 4v6h6m-5 0a8 8 0 1 1 .9 8.3"/>',
  'rotate-right': '<path d="M21 4v6h-6m5 0a8 8 0 1 0-.9 8.3"/>',
  redo: '<path d="m16 7 5 5-5 5m5-5H9a5 5 0 0 0-5 5v2"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
  settings: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2" fill="var(--icon-fill, currentColor)" stroke="none"/><circle cx="15" cy="12" r="2" fill="var(--icon-fill, currentColor)" stroke="none"/><circle cx="10" cy="18" r="2" fill="var(--icon-fill, currentColor)" stroke="none"/>',
  pen: '<path d="m12 3 6 6-4 9-8 3-3-3 3-8zM12 3l9 9M5 19l6-6"/><circle cx="12" cy="12" r="1.4"/>',
  pencil: '<path d="m4 16 11-11 4 4L8 20H4zm9-9 4 4M4 16l4 4"/>',
  marker: '<path d="M4 19l2-5L16 4l4 4-9 10-6 2zM8 12l4 4m2-10 4 4M4 22h16"/>',
  brushes: '<path d="M4 16c3 0 2-4 5-4s3 4 6 4 3-4 5-4M4 8c3 0 2-4 5-4s3 4 6 4 3-4 5-4M4 22h16"/>',
  bucket: '<path d="M4 5l10 10m-5-4 3-5 7 7-7 7-8-8 5-5m9 10c1.6 1.9 2 2.7 2 3.5a2 2 0 0 1-4 0c0-.8.4-1.6 2-3.5z"/>',
  triangle: '<path d="M12 4 21 20H3z"/>',
  merge: '<path d="M5 5v5c0 3 3 4 7 4h7M19 5v5c0 3-3 4-7 4H5m7 0v7m-3-3 3 3 3-3"/>',
  droplet: '<path d="M12 3c4 6 7 9 7 12a7 7 0 0 1-14 0c0-3 3-6 7-12zM8 15a4 4 0 0 0 4 4"/>',
  spray: '<path d="M6 10h9v11H6zM7 10V7h7v3m-4-3V4h3m3 1h.01M19 3h.01M19 7h.01"/>',
  eraser: '<path d="m4 13 8-9a2 2 0 0 1 3-.1l4 3.6a2 2 0 0 1 .1 3L11 20H8l-4-3.5a2 2 0 0 1 0-3.5zm4-4 7 6M10 20h10"/>',
  hand: '<path d="M8 13V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-5a1.5 1.5 0 0 1 3 0v6-2a1.5 1.5 0 0 1 3 0v5a6 6 0 0 1-6 6h-2a5 5 0 0 1-4-2l-4-5a1.5 1.5 0 0 1 2-2z"/>',
  picker: '<path d="m14 9 5-5a1.4 1.4 0 0 1 2 2l-5 5m-4-3 5 5M13 9l-8 8v2h2l8-8M5 19l-2 2"/>',
  line: '<path d="m5 19 14-14"/>',
  rectangle: '<rect x="4" y="6" width="16" height="12" rx="1"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="9" ry="6"/>',
  expand: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/>',
  collapse: '<path d="M4 9h5V4m11 5h-5V4M4 15h5v5m11-5h-5v5"/>',
  minus: '<path d="M5 12h14"/>',
  eye: '<path d="M3 12s3-6 9-6 9 6 9 6-3 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2"/>',
  hide: '<path d="m4 4 16 16M3 12s3-6 9-6 9 6 9 6a15 15 0 0 1-3 4m-4 1.8a9 9 0 0 1-2 .2c-6 0-9-6-9-6"/>',
  lock: '<rect x="6" y="10" width="12" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  unlock: '<rect x="6" y="10" width="12" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 7.4-2"/>',
  up: '<path d="m6 14 6-6 6 6"/>',
  down: '<path d="m6 10 6 6 6-6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m4 17 5-5 4 4 3-3 4 4"/><circle cx="16" cy="9" r="1.5"/>'
};

export function icon(name, size = 20) {
  return '<svg aria-hidden="true" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' + (icons[name] || '') + '</svg>';
}

export function hydrateIcons(root) {
  root.querySelectorAll('[data-icon]').forEach(element => {
    element.innerHTML = icon(element.dataset.icon);
  });
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[char]);
}
