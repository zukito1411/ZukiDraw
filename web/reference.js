export function createReferencePanel() {
  const panel = document.getElementById('pinned-reference');
  const label = document.getElementById('reference-name');
  const image = document.getElementById('reference-image');
  const stage = panel.parentElement;
  let reference, drag;

  function position(left, top) {
    const maxLeft = Math.max(0, stage.clientWidth - panel.offsetWidth);
    const maxTop = Math.max(0, stage.clientHeight - panel.offsetHeight);
    panel.style.left = Math.min(maxLeft, Math.max(0, left)) + 'px';
    panel.style.top = Math.min(maxTop, Math.max(0, top)) + 'px';
    panel.style.right = 'auto';
  }

  label.addEventListener('pointerdown', event => {
    if (event.button !== 0 || drag) return;
    label.setPointerCapture(event.pointerId);
    drag = {id: event.pointerId, x: event.clientX - panel.offsetLeft, y: event.clientY - panel.offsetTop};
  });
  label.addEventListener('pointermove', event => {
    if (drag?.id === event.pointerId) position(event.clientX - drag.x, event.clientY - drag.y);
  });
  label.addEventListener('lostpointercapture', () => { drag = null; });
  const resize = new ResizeObserver(() => {
    if (panel.offsetWidth && panel.style.left) position(panel.offsetLeft, panel.offsetTop);
  });
  resize.observe(stage);
  resize.observe(panel);

  return {
    get visible() { return !panel.hidden; },
    hide() { panel.hidden = true; },
    toggle() { if (reference) panel.hidden = !panel.hidden; },
    sync(next) {
      if (reference === next) return;
      reference = next;
      panel.hidden = !next;
      panel.removeAttribute('style');
      if (!next) {
        image.removeAttribute('src');
        return;
      }
      label.textContent = next.name;
      image.src = 'data:image/png;base64,' + next.raster.png;
    }
  };
}
