import {MAX_FILE_BYTES, nameOf} from './model.js';

function pngBlob(png) {
  if (typeof Uint8Array.fromBase64 === 'function') return new Blob([Uint8Array.fromBase64(png)], {type: 'image/png'});
  const binary = atob(png);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], {type: 'image/png'});
}

export function decodeRaster(raster, options, region) {
  const blob = pngBlob(raster.png);
  return region ? createImageBitmap(blob, 0, 0, region.width, region.height, options) : createImageBitmap(blob, options);
}

export async function canvasBlob(canvas, mime, quality) {
  const blob = typeof canvas.convertToBlob === 'function' ? await canvas.convertToBlob({type: mime, quality}) :
    await new Promise(resolve => canvas.toBlob(resolve, mime, quality));
  if (blob?.type !== mime) throw new Error('This device could not create a ' + mime.split('/')[1].toUpperCase() + ' file.');
  return blob;
}

export async function rasterFromBlob(blob, width, height) {
  if (Math.ceil(blob.size / 3) * 4 > MAX_FILE_BYTES) throw new Error('This image uses too much space for an editable project.');
  const reader = new FileReader();
  const png = await new Promise((resolve, reject) => {
    reader.addEventListener('load', () => resolve(String(reader.result).split(',')[1]));
    reader.addEventListener('error', () => reject(reader.error));
    reader.readAsDataURL(blob);
  });
  return {width, height, png};
}

function supportedImage(bytes) {
  const starts = (...signature) => signature.every((byte, index) => bytes[index] === byte);
  const tag = (offset, length) => String.fromCharCode(...bytes.slice(offset, offset + length));
  return starts(137, 80, 78, 71, 13, 10, 26, 10) || starts(255, 216, 255) ||
    (tag(0, 4) === 'RIFF' && tag(8, 4) === 'WEBP');
}

export async function readLocalImage(file, maxWidth, maxHeight) {
  if (!file.size || file.size > MAX_FILE_BYTES) {
    throw new Error('Choose an image up to ' + MAX_FILE_BYTES / (1024 * 1024) + ' MB.');
  }
  if (!supportedImage(new Uint8Array(await file.slice(0, 12).arrayBuffer()))) {
    throw new Error('Choose a PNG, JPG, or WebP image.');
  }
  let image;
  try { image = await createImageBitmap(file); }
  catch { throw new Error('This image could not be opened.'); }
  const canvas = document.createElement('canvas');
  try {
    const scale = Math.min(1, maxWidth / image.width, maxHeight / image.height);
    const width = canvas.width = Math.max(1, Math.round(image.width * scale));
    const height = canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, width, height);
    const raster = await rasterFromBlob(await canvasBlob(canvas, 'image/png'), width, height);
    return {name: nameOf(file.name.replace(/\.[a-z0-9]+$/i, ''), 'Reference'), raster};
  } finally {
    image.close();
    canvas.width = canvas.height = 1;
  }
}
