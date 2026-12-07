import {renderArtwork} from './paint.js';

export function createImageExporter(surface) {
  let worker;
  let pending;
  let cachedKey;
  let workerAvailable = typeof Worker === 'function' && typeof OffscreenCanvas === 'function';

  function finished(error, blob) {
    const request = pending;
    if (!request) return;
    pending = null;
    clearTimeout(request.startup);
    if (error) request.reject(error);
    else request.resolve(blob);
  }

  function reset() {
    worker?.terminate();
    worker = null;
    cachedKey = null;
    finished(new Error('The export was interrupted.'));
  }

  function background(project, options, progress) {
    if (!worker) {
      worker = new Worker(new URL('./export-worker.js', import.meta.url), {type: 'module'});
      worker.addEventListener('message', event => {
        if (!pending) return;
        const {stage, blob, error} = event.data;
        if (stage) {
          clearTimeout(pending.startup);
          pending.progress(stage);
        } else if (blob instanceof Blob) {
          cachedKey = pending.key;
          finished(null, blob);
        } else finished(new Error(error || 'The background export could not finish.'));
      });
      worker.addEventListener('error', event => {
        event.preventDefault();
        finished(new Error('The background export could not start.'));
      });
    }

    const key = [project.id, project.revision, options.width, options.height].join('/');
    return new Promise((resolve, reject) => {
      pending = {
        key, resolve, reject, progress,
        startup: setTimeout(() => finished(new Error('The background export did not respond.')), 4500)
      };
      worker.postMessage({key, project: key === cachedKey ? null : project, background: project.background, options});
    });
  }

  return {
    reset,
    async encode(project, options, progress) {
      if (options.width <= surface.canvas.width && options.height <= surface.canvas.height) {
        progress('Encoding image…');
        return surface.encodeFromLayers(project, options);
      }
      if (workerAvailable) {
        try {
          return await background(project, options, progress);
        } catch {
          reset();
          workerAvailable = false;
        }
      }
      progress('Rendering artwork…');
      await new Promise(resolve => setTimeout(resolve, 0));
      return renderArtwork(project, options, (layer, count) => progress('Rendering layer ' + layer + ' of ' + count + '…'));
    }
  };
}
