import {rotatePoint} from './viewport.js';

export const MAX_SELECTION_POINTS = 4096;
export const MAX_TRANSFORM_SCALE = 4;
export const MIN_TRANSFORM_SCALE = 0.1;

export function rectanglePath(first, last) {
  return [first, [last[0], first[1]], last, [first[0], last[1]]];
}

export function selectionBounds(points, width, height) {
  let x0 = width;
  let y0 = height;
  let x1 = 0;
  let y1 = 0;
  for (const [x, y] of points) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  if (points.length < 3 || x1 - x0 < 1 || y1 - y0 < 1) return null;
  const x = Math.max(0, Math.floor(x0));
  const y = Math.max(0, Math.floor(y0));
  const right = Math.min(width, Math.ceil(x1));
  const bottom = Math.min(height, Math.ceil(y1));
  return right > x && bottom > y ? {x, y, width: right - x, height: bottom - y} : null;
}

export function transformCorners({x, y, width, height, angle}) {
  const offsets = [[-width / 2, -height / 2], [width / 2, -height / 2], [width / 2, height / 2], [-width / 2, height / 2]];
  return offsets.map(([left, top]) => {
    const rotated = rotatePoint(left, top, angle);
    return [x + rotated.x, y + rotated.y];
  });
}

export function insideTransform(point, transform) {
  const local = rotatePoint(point[0] - transform.x, point[1] - transform.y, -transform.angle);
  return Math.abs(local.x) <= transform.width / 2 && Math.abs(local.y) <= transform.height / 2;
}

export function handleScale(anchor, corner, position, initial) {
  const x = corner[0] - anchor[0];
  const y = corner[1] - anchor[1];
  const factor = ((position[0] - anchor[0]) * x + (position[1] - anchor[1]) * y) / (x * x + y * y);
  return Math.min(MAX_TRANSFORM_SCALE, Math.max(MIN_TRANSFORM_SCALE, factor * initial));
}
