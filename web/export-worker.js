import {compositeArtwork, encodeComposite} from './paint.js';

let cachedCanvas;
let cachedKey;

self.addEventListener('message', async event => {
  const {key, project, background, options} = event.data;
  try {
    if (key !== cachedKey || !cachedCanvas) {
      if (!project) throw new Error('The export drawing has changed.');
      if (cachedCanvas) cachedCanvas.width = cachedCanvas.height = 1;
      cachedCanvas = null;
      self.postMessage({stage: 'Rendering artwork…'});
      cachedCanvas = await compositeArtwork(project, true, project.layers, options,
        (layer, count) => self.postMessage({stage: 'Rendering layer ' + layer + ' of ' + count + '…'}));
      cachedKey = key;
    }
    self.postMessage({stage: 'Encoding image…'});
    const blob = await encodeComposite(cachedCanvas, background, options);
    self.postMessage({blob});
  } catch (error) {
    self.postMessage({error: error?.message || 'The image could not be encoded.'});
  }
});
