const pending = new Map();

window.zukiExportResult = (id, status) => {
  const resolve = pending.get(id);
  if (!resolve) return;
  pending.delete(id);
  resolve(status);
};

function base64Chunk(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function saveFile(blob, filename, progress = () => {}) {
  const bridge = window.ZukiFiles;
  if (bridge) {
    const id = bridge.begin(filename, blob.type, blob.size);
    if (!id) throw new Error('Could not prepare a file on this device.');
    const result = new Promise(resolve => pending.set(id, resolve));
    try {
      const chunkSize = 256 * 1024;
      let lastReported = -5;
      for (let offset = 0; offset < blob.size; offset += chunkSize) {
        const chunk = await base64Chunk(blob.slice(offset, offset + chunkSize));
        if (!bridge.append(id, chunk)) throw new Error('Could not write the export file.');
        const percent = Math.min(100, Math.round((offset + chunkSize) / blob.size * 100));
        if (percent - lastReported >= 5) {
          lastReported = percent;
          progress('Preparing Android file · ' + percent + '%');
        }
      }
      progress('Choose where to save the file…');
      if (!bridge.chooseDestination(id)) throw new Error('Could not open the Android file picker.');
      const status = await result;
      if (status === 'error') throw new Error('Android could not save this file.');
      return status === 'saved';
    } finally {
      bridge.discard(id);
      pending.delete(id);
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}
